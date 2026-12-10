<?php
/**
 * SINESA REST API: Public Password Recovery (Admin-Approved One-Time Code)
 * Path: /api/auth/password-reset
 *
 * Security:
 * - Supports ONLY 'teacher' and 'student' accounts ('admin' is never reset here).
 * - Anti-enumeration on 'request': always returns generic HTTP 200.
 * - Rate-limited per IP (max 5 / 15m) and per email (max 3 / 15m).
 * - One-time code stored strictly as SHA-256 hash with UTC expiry and attempt ceiling (max 5).
 * - Constant-time hash_equals() verification.
 * - New password hashed with PASSWORD_BCRYPT (cost 10); never logged or returned.
 */

declare(strict_types=1);

require_once __DIR__ . '/../utils/response.php';
require_once __DIR__ . '/../utils/request.php';
require_once __DIR__ . '/../utils/password_reset_schema.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/jwt.php';

handle_cors_preflight();

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    send_error_response('Metode permintaan tidak valid. Gunakan POST.', 405);
}

$input = get_json_input();
if (empty($input)) {
    $input = $_POST;
}

$action = strtolower(sanitize_string((string)($input['action'] ?? '')));
$email  = strtolower(trim(sanitize_string((string)($input['email'] ?? ''))));

$pdo = get_db();
ensure_password_resets_schema($pdo);

/**
 * Determine client IP for rate limiting
 */
function get_client_ip_addr(): string {
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
    return substr(trim($ip), 0, 45);
}

try {
    // =========================================================================
    // ACTION 1: REQUEST PASSWORD RECOVERY (creates pending approval for Admin)
    // =========================================================================
    if ($action === 'request') {
        if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            send_error_response('Alamat email tidak valid.', 400);
        }

        $clientIp = get_client_ip_addr();

        // Rate limit: max 5 requests per IP or max 3 requests per email within 15 minutes
        $ipStmt = $pdo->prepare("
            SELECT COUNT(*) FROM password_resets
            WHERE requested_ip = :ip AND created_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)
        ");
        $ipStmt->execute([':ip' => $clientIp]);
        if ((int)$ipStmt->fetchColumn() >= 5) {
            send_error_response('Terlalu banyak permintaan pemulihan kata sandi. Silakan coba lagi dalam 15 menit.', 429);
        }

        $emailStmt = $pdo->prepare("
            SELECT COUNT(*) FROM password_resets
            WHERE LOWER(email) = :email AND created_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)
        ");
        $emailStmt->execute([':email' => $email]);
        if ((int)$emailStmt->fetchColumn() >= 3) {
            send_error_response('Terlalu banyak permintaan pemulihan kata sandi untuk email ini. Silakan coba lagi dalam 15 menit.', 429);
        }

        // Only active teacher & student accounts are eligible (admin never allowed via public flow)
        $userStmt = $pdo->prepare("
            SELECT id, role, email, full_name, status
            FROM profiles
            WHERE LOWER(email) = :email AND role IN ('teacher', 'student') AND status = 'active'
            LIMIT 1
        ");
        $userStmt->execute([':email' => $email]);
        $user = $userStmt->fetch();

        if ($user) {
            // Expire any previous pending requests for this user so only latest stays pending
            $expStmt = $pdo->prepare("
                UPDATE password_resets
                SET status = 'expired', code_hash = NULL
                WHERE user_id = :uid AND status = 'pending'
            ");
            $expStmt->execute([':uid' => $user['id']]);

            $reqId = generate_uuid();
            $insStmt = $pdo->prepare("
                INSERT INTO password_resets (id, user_id, email, role, status, requested_ip, created_at)
                VALUES (:id, :uid, :email, :role, 'pending', :ip, NOW())
            ");
            $insStmt->execute([
                ':id'    => $reqId,
                ':uid'   => (string)$user['id'],
                ':email' => strtolower((string)$user['email']),
                ':role'  => (string)$user['role'],
                ':ip'    => $clientIp,
            ]);

            try {
                $logStmt = $pdo->prepare("
                    INSERT INTO activity_logs (id, user_id, action, details, created_at)
                    VALUES (:id, :uid, 'PASSWORD_RESET_REQUEST', :det, NOW())
                ");
                $logStmt->execute([
                    ':id'  => generate_uuid(),
                    ':uid' => (string)$user['id'],
                    ':det' => "Permintaan pemulihan kata sandi diajukan ({$user['role']})",
                ]);
            } catch (\Throwable $t) {
                error_log('[RESET_REQ_LOG_ERROR] ' . $t->getMessage());
            }
        }

        // Anti-enumeration: identical HTTP 200 message whether account exists or not
        send_success_response([
            'message' => 'Jika email terdaftar sebagai akun Guru atau Murid aktif, permintaan pemulihan kata sandi telah dikirim ke Administrator sekolah.',
        ]);
    }

    // =========================================================================
    // ACTION 2: CONFIRM RECOVERY CODE & SET NEW PASSWORD
    // =========================================================================
    if ($action === 'confirm') {
        $rawCode     = (string)($input['code'] ?? '');
        $newPassword = (string)($input['new_password'] ?? ($input['password'] ?? ''));

        if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            send_error_response('Alamat email tidak valid.', 400);
        }

        $normalizedCode = strtoupper(preg_replace('/[^A-Z0-9]/i', '', $rawCode) ?? '');
        if ($normalizedCode === '') {
            send_error_response('Kode pemulihan wajib diisi.', 400);
        }

        if (strlen($newPassword) < 6 || strlen($newPassword) > 128) {
            send_error_response('Kata sandi baru harus terdiri dari 6 hingga 128 karakter.', 400);
        }

        $providedHash = hash('sha256', $normalizedCode);

        $stmt = $pdo->prepare("
            SELECT pr.*, p.status AS account_status, p.role AS account_role,
                   (pr.expires_at IS NOT NULL AND pr.expires_at <= UTC_TIMESTAMP()) AS is_expired
            FROM password_resets pr
            INNER JOIN profiles p ON p.id = pr.user_id
            WHERE LOWER(pr.email) = :email
              AND pr.status = 'approved'
              AND pr.used_at IS NULL
              AND pr.code_hash IS NOT NULL
              AND p.role IN ('teacher', 'student')
              AND p.status = 'active'
            ORDER BY pr.approved_at DESC
            LIMIT 1
        ");
        $stmt->execute([':email' => $email]);
        $row = $stmt->fetch();

        if (!$row) {
            send_error_response('Kode pemulihan tidak valid atau sudah kedaluwarsa.', 400);
        }

        if (!empty($row['is_expired']) || (int)$row['attempts'] >= (int)$row['max_attempts']) {
            $markExp = $pdo->prepare("UPDATE password_resets SET status = 'expired', code_hash = NULL WHERE id = :id");
            $markExp->execute([':id' => $row['id']]);
            send_error_response('Kode pemulihan tidak valid atau sudah kedaluwarsa.', 400);
        }

        if (!hash_equals((string)$row['code_hash'], $providedHash)) {
            $newAttempts = (int)$row['attempts'] + 1;
            $maxAttempts = (int)$row['max_attempts'];
            if ($newAttempts >= $maxAttempts) {
                $updAtt = $pdo->prepare("UPDATE password_resets SET attempts = :att, status = 'expired', code_hash = NULL WHERE id = :id");
            } else {
                $updAtt = $pdo->prepare("UPDATE password_resets SET attempts = :att WHERE id = :id");
            }
            $updAtt->execute([':att' => $newAttempts, ':id' => $row['id']]);
            send_error_response('Kode pemulihan tidak valid atau sudah kedaluwarsa.', 400);
        }

        // Valid code! Update password atomically inside DB transaction & burn code
        $newHash = password_hash($newPassword, PASSWORD_BCRYPT, ['cost' => 10]);

        $pdo->beginTransaction();
        try {
            $updUser = $pdo->prepare("UPDATE profiles SET password_hash = :phash, updated_at = NOW() WHERE id = :uid AND role IN ('teacher', 'student')");
            $updUser->execute([
                ':phash' => $newHash,
                ':uid'   => $row['user_id'],
            ]);

            $updReset = $pdo->prepare("UPDATE password_resets SET status = 'used', used_at = UTC_TIMESTAMP(), code_hash = NULL WHERE id = :id");
            $updReset->execute([':id' => $row['id']]);

            // Also expire any leftover pending/approved rows for the same user
            $cleanOthers = $pdo->prepare("UPDATE password_resets SET status = 'expired', code_hash = NULL WHERE user_id = :uid AND id != :id AND status IN ('pending', 'approved')");
            $cleanOthers->execute([':uid' => $row['user_id'], ':id' => $row['id']]);

            $logStmt = $pdo->prepare("
                INSERT INTO activity_logs (id, user_id, action, details, created_at)
                VALUES (:id, :uid, 'PASSWORD_RESET_COMPLETED', 'Pengaturan ulang kata sandi via kode pemulihan berhasil', NOW())
            ");
            $logStmt->execute([
                ':id'  => generate_uuid(),
                ':uid' => $row['user_id'],
            ]);

            $pdo->commit();
        } catch (\Throwable $txErr) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $txErr;
        }

        send_success_response([
            'message' => 'Kata sandi berhasil diatur ulang. Silakan masuk menggunakan kata sandi baru Anda.',
        ]);
    }

    send_error_response('Aksi pemulihan kata sandi tidak valid.', 400);

} catch (\Throwable $e) {
    error_log('[PASSWORD_RESET_PUBLIC_ERROR] ' . $e->getMessage());
    send_error_response('Terjadi kesalahan saat memproses pemulihan kata sandi.', 500);
}
