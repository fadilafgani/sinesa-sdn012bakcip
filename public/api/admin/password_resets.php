<?php
/**
 * SINESA REST API: Admin Management of Password Recovery Requests (Opsi 1)
 * Path: /api/admin/password-resets
 *
 * Security:
 * - Strictly requires Admin role (require_role('admin') -> 401/403).
 * - Only manages recovery requests for 'teacher' and 'student' accounts ('admin' rejected 403).
 * - Generates 8-char cryptographic one-time code (XXXX-XXXX), stores ONLY SHA-256 hash.
 * - Never writes plaintext codes to DB or activity_logs.
 * - Uses UTC_TIMESTAMP() consistently for expiry checks.
 */

declare(strict_types=1);

require_once __DIR__ . '/../utils/response.php';
require_once __DIR__ . '/../utils/request.php';
require_once __DIR__ . '/../utils/password_reset_schema.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/jwt.php';
require_once __DIR__ . '/../middleware/auth.php';

handle_cors_preflight();

$admin = require_role('admin');
$adminId = (string)($admin['sub'] ?? '');

$pdo = get_db();
ensure_password_resets_schema($pdo);

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

const RECOVERY_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECOVERY_TTL_MINUTES = 30;

/**
 * Generate unambiguous 8-character cryptographic recovery code and return [raw8, formatted XXXX-XXXX]
 */
function generate_recovery_code(): array {
    $alphabet = RECOVERY_CODE_ALPHABET;
    $maxIdx = strlen($alphabet) - 1;
    $raw = '';
    for ($i = 0; $i < 8; $i++) {
        $raw .= $alphabet[random_int(0, $maxIdx)];
    }
    return [$raw, substr($raw, 0, 4) . '-' . substr($raw, 4, 4)];
}

/**
 * Record admin activity safely (never store secret codes/passwords).
 */
function log_admin_reset_activity(PDO $pdo, string $adminId, string $action, string $details): void {
    try {
        $stmt = $pdo->prepare("
            INSERT INTO activity_logs (id, user_id, action, details, created_at)
            VALUES (:id, :uid, :act, :det, NOW())
        ");
        $stmt->execute([
            ':id'  => generate_uuid(),
            ':uid' => $adminId !== '' ? $adminId : null,
            ':act' => $action,
            ':det' => $details,
        ]);
    } catch (\Throwable $e) {
        error_log('[ADMIN_RESET_LOG_ERROR] ' . $e->getMessage());
    }
}

try {
    // =========================================================================
    // GET: List Password Recovery Requests (with automatic stale expiration)
    // =========================================================================
    if ($method === 'GET') {
        $pdo->exec("
            UPDATE password_resets
            SET status = 'expired', code_hash = NULL
            WHERE status = 'approved' AND expires_at IS NOT NULL AND expires_at <= UTC_TIMESTAMP()
        ");

        $stmt = $pdo->query("
            SELECT
                pr.id,
                pr.user_id,
                pr.email,
                pr.role,
                pr.status,
                pr.attempts,
                pr.max_attempts,
                pr.approved_by,
                pr.approved_at,
                pr.expires_at,
                pr.used_at,
                pr.created_at,
                p.full_name,
                p.class_name
            FROM password_resets pr
            INNER JOIN profiles p ON p.id = pr.user_id
            ORDER BY FIELD(pr.status, 'pending', 'approved', 'used', 'expired', 'rejected'), pr.created_at DESC
            LIMIT 50
        ");
        $rows = $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];

        $formatted = array_map(static function (array $r): array {
            return [
                'id'           => (string)$r['id'],
                'user_id'      => (string)$r['user_id'],
                'full_name'    => (string)$r['full_name'],
                'email'        => (string)$r['email'],
                'role'         => (string)$r['role'],
                'class_name'   => isset($r['class_name']) ? (string)$r['class_name'] : null,
                'status'       => (string)$r['status'],
                'attempts'     => (int)$r['attempts'],
                'max_attempts' => (int)$r['max_attempts'],
                'approved_by'  => $r['approved_by'] !== null ? (string)$r['approved_by'] : null,
                'approved_at'  => $r['approved_at'] !== null ? (string)$r['approved_at'] : null,
                'expires_at'   => $r['expires_at'] !== null ? (string)$r['expires_at'] : null,
                'used_at'      => $r['used_at'] !== null ? (string)$r['used_at'] : null,
                'created_at'   => (string)$r['created_at'],
            ];
        }, $rows);

        send_success_response($formatted);
    }

    // =========================================================================
    // POST: Approve & Generate One-Time Code OR Reject Request
    // =========================================================================
    if ($method === 'POST') {
        $input = get_json_input();
        $action = strtolower(sanitize_string((string)($input['action'] ?? '')));
        $reqId  = sanitize_string((string)($input['id'] ?? ''));
        $userId = sanitize_string((string)($input['user_id'] ?? ''));

        if ($action === 'approve') {
            $targetUser = null;
            $existingReq = null;

            if ($reqId !== '') {
                $rStmt = $pdo->prepare("
                    SELECT pr.*, p.full_name, p.role AS profile_role, p.email AS profile_email, p.status AS profile_status
                    FROM password_resets pr
                    INNER JOIN profiles p ON p.id = pr.user_id
                    WHERE pr.id = :id
                    LIMIT 1
                ");
                $rStmt->execute([':id' => $reqId]);
                $existingReq = $rStmt->fetch();
                if (!$existingReq) {
                    send_error_response('Permintaan pemulihan kata sandi tidak ditemukan.', 404);
                }
                $targetUser = [
                    'id'        => (string)$existingReq['user_id'],
                    'full_name' => (string)$existingReq['full_name'],
                    'role'      => (string)$existingReq['profile_role'],
                    'email'     => (string)$existingReq['profile_email'],
                    'status'    => (string)$existingReq['profile_status'],
                ];
            } elseif ($userId !== '') {
                $uStmt = $pdo->prepare("SELECT id, full_name, role, email, status FROM profiles WHERE id = :id LIMIT 1");
                $uStmt->execute([':id' => $userId]);
                $targetUser = $uStmt->fetch();
                if (!$targetUser) {
                    send_error_response('Pengguna tidak ditemukan.', 404);
                }
            } else {
                send_error_response('Parameter id permintaan atau user_id wajib disertakan.', 400);
            }

            if (!in_array((string)$targetUser['role'], ['teacher', 'student'], true)) {
                send_error_response('Fitur kode pemulihan hanya tersedia untuk akun Guru dan Murid.', 403);
            }

            if (($targetUser['status'] ?? 'active') !== 'active') {
                send_error_response('Akun pengguna sedang nonaktif.', 400);
            }

            [$rawCode, $formattedCode] = generate_recovery_code();
            $codeHash = hash('sha256', $rawCode);

            $pdo->beginTransaction();
            try {
                // Expire any other active/pending rows for this user
                if ($existingReq) {
                    $expOthers = $pdo->prepare("
                        UPDATE password_resets
                        SET status = 'expired', code_hash = NULL
                        WHERE user_id = :uid AND id != :id AND status IN ('pending', 'approved')
                    ");
                    $expOthers->execute([':uid' => $targetUser['id'], ':id' => $existingReq['id']]);

                    $updStmt = $pdo->prepare("
                        UPDATE password_resets
                        SET status = 'approved',
                            code_hash = :chash,
                            attempts = 0,
                            approved_by = :aby,
                            approved_at = UTC_TIMESTAMP(),
                            expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL " . RECOVERY_TTL_MINUTES . " MINUTE)
                        WHERE id = :id
                    ");
                    $updStmt->execute([
                        ':chash' => $codeHash,
                        ':aby'   => $adminId,
                        ':id'    => $existingReq['id'],
                    ]);
                    $finalReqId = (string)$existingReq['id'];
                } else {
                    $expAll = $pdo->prepare("
                        UPDATE password_resets
                        SET status = 'expired', code_hash = NULL
                        WHERE user_id = :uid AND status IN ('pending', 'approved')
                    ");
                    $expAll->execute([':uid' => $targetUser['id']]);

                    $finalReqId = generate_uuid();
                    $insStmt = $pdo->prepare("
                        INSERT INTO password_resets (
                            id, user_id, email, role, status, code_hash, attempts, max_attempts,
                            approved_by, approved_at, expires_at, created_at
                        ) VALUES (
                            :id, :uid, :email, :role, 'approved', :chash, 0, 5,
                            :aby, UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL " . RECOVERY_TTL_MINUTES . " MINUTE), NOW()
                        )
                    ");
                    $insStmt->execute([
                        ':id'    => $finalReqId,
                        ':uid'   => $targetUser['id'],
                        ':email' => strtolower((string)$targetUser['email']),
                        ':role'  => (string)$targetUser['role'],
                        ':chash' => $codeHash,
                        ':aby'   => $adminId,
                    ]);
                }

                log_admin_reset_activity(
                    $pdo,
                    $adminId,
                    'PASSWORD_RESET_APPROVED',
                    "Menyetujui kode pemulihan sekali pakai untuk {$targetUser['full_name']} ({$targetUser['role']})"
                );

                $pdo->commit();
            } catch (\Throwable $txErr) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $txErr;
            }

            send_success_response([
                'id'                 => $finalReqId,
                'user_id'            => (string)$targetUser['id'],
                'full_name'          => (string)$targetUser['full_name'],
                'email'              => (string)$targetUser['email'],
                'role'               => (string)$targetUser['role'],
                'recovery_code'      => $formattedCode,
                'expires_in_minutes' => RECOVERY_TTL_MINUTES,
            ]);
        }

        if ($action === 'reject') {
            if ($reqId === '') {
                send_error_response('Parameter id permintaan wajib disertakan.', 400);
            }

            $rStmt = $pdo->prepare("
                SELECT pr.id, pr.user_id, pr.role, p.full_name
                FROM password_resets pr
                INNER JOIN profiles p ON p.id = pr.user_id
                WHERE pr.id = :id
                LIMIT 1
            ");
            $rStmt->execute([':id' => $reqId]);
            $reqRow = $rStmt->fetch();

            if (!$reqRow) {
                send_error_response('Permintaan pemulihan tidak ditemukan.', 404);
            }

            $upd = $pdo->prepare("UPDATE password_resets SET status = 'rejected', code_hash = NULL WHERE id = :id");
            $upd->execute([':id' => $reqId]);

            log_admin_reset_activity(
                $pdo,
                $adminId,
                'PASSWORD_RESET_REJECTED',
                "Menolak permintaan pemulihan kata sandi untuk {$reqRow['full_name']} ({$reqRow['role']})"
            );

            send_success_response(['id' => $reqId, 'status' => 'rejected']);
        }

        send_error_response('Aksi admin pemulihan tidak dikenali.', 400);
    }

    send_error_response('Metode HTTP tidak didukung.', 405);

} catch (\Throwable $e) {
    error_log('[ADMIN_PASSWORD_RESETS_ERROR] ' . $e->getMessage());
    send_error_response('Terjadi kesalahan sistem saat mengelola permintaan pemulihan kata sandi.', 500);
}
