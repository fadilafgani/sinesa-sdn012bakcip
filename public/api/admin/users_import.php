<?php
/**
 * SINESA REST API: Bulk User Import via Excel (.xlsx / .xls)
 * Path: /api/admin/users-import (rewritten to /api/admin/users_import.php)
 *
 * Security:
 * - Strictly enforces require_role('admin') on ALL endpoints (401 unauthenticated, 403 non-admin)
 * - Validates file extension, size (<= 5 MB), binary magic bytes, zip-bomb ceilings, and headers
 * - Re-validates every row on backend during mode=import (never trusts client preview)
 * - Hashes passwords with PASSWORD_BCRYPT (cost 10) matching existing auth/login.php
 * - Never returns passwords in preview, import response, activity logs, or exported Excel reports
 * - Formula injection neutralization on all exported Excel reports
 *
 * Endpoints:
 * - GET  ?action=template       : Download multi-sheet .xlsx template (Data Pengguna + Petunjuk Pengisian)
 * - GET  ?action=classes        : List registered classes from database
 * - POST (multipart, mode=preview) : Upload Excel, validate all rows, return preview JSON (no DB writes)
 * - POST (multipart, mode=import)  : Re-validate Excel, batch-insert valid users in DB transactions, return summary
 * - POST ?action=export-report  : Generate downloadable .xlsx Validation Report or Import Result Report
 */

declare(strict_types=1);

require_once __DIR__ . '/../utils/response.php';
require_once __DIR__ . '/../utils/request.php';
require_once __DIR__ . '/../utils/user_schema.php';
require_once __DIR__ . '/../utils/excel_helper.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/jwt.php';
require_once __DIR__ . '/../middleware/auth.php';

handle_cors_preflight();

// Strict RBAC: Admin only
$admin = require_role('admin');
$adminId = (string)($admin['sub'] ?? '');

$pdo = get_db();
ensure_user_import_schema($pdo);

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = strtolower(sanitize_string($_GET['action'] ?? ''));

const IMPORT_EXPECTED_HEADERS = ['nama', 'email', 'password', 'role', 'kelas', 'nisn', 'nip'];
const IMPORT_MAX_ROWS = 1000;
const IMPORT_BATCH_SIZE = 50;

/**
 * Map role input (Indonesian or English canonical) to DB enum value.
 */
function normalize_import_role(string $raw): ?string {
    $r = strtolower(trim($raw));
    $map = [
        'admin'   => 'admin',
        'guru'    => 'teacher',
        'teacher' => 'teacher',
        'siswa'   => 'student',
        'student' => 'student',
    ];
    return $map[$r] ?? null;
}

/**
 * Human-readable Indonesian role label for display & reports.
 */
function role_display_label(?string $dbRole, string $rawFallback = ''): string {
    if ($dbRole === 'admin') return 'admin';
    if ($dbRole === 'teacher') return 'guru';
    if ($dbRole === 'student') return 'siswa';
    return $rawFallback;
}

/**
 * Stream binary .xlsx file with safe download headers.
 */
function stream_xlsx_download(string $binary, string $filename): void {
    if (ob_get_level() > 0) {
        @ob_end_clean();
    }
    set_cors_headers();
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . preg_replace('/[^a-zA-Z0-9._-]/', '_', $filename) . '"');
    header('Content-Length: ' . strlen($binary));
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('X-Content-Type-Options: nosniff');
    echo $binary;
    exit;
}

/**
 * Record admin activity log safely (never include passwords).
 */
function log_import_activity(PDO $pdo, string $userId, string $actionName, string $details): void {
    try {
        $stmt = $pdo->prepare("
            INSERT INTO activity_logs (id, user_id, action, details, created_at)
            VALUES (:id, :uid, :act, :det, NOW())
        ");
        $stmt->execute([
            ':id'  => generate_uuid(),
            ':uid' => $userId !== '' ? $userId : null,
            ':act' => $actionName,
            ':det' => $details,
        ]);
    } catch (\Throwable $e) {
        error_log('[IMPORT_ACTIVITY_LOG_ERROR] ' . $e->getMessage());
    }
}

/**
 * Parse and validate uploaded Excel file against database state.
 * Returns structured validation output; raw passwords are kept strictly inside
 * internal `valid_payloads` and NEVER exposed in `preview_rows`.
 *
 * @throws RuntimeException for file-level or header-level errors
 */
function parse_and_validate_uploaded_excel(PDO $pdo, array $file): array {
    if (!isset($file['error']) || is_array($file['error'])) {
        throw new RuntimeException('Parameter file unggahan tidak valid.');
    }
    if ($file['error'] !== UPLOAD_ERR_OK) {
        $uploadErrors = [
            UPLOAD_ERR_INI_SIZE   => 'Ukuran file melebihi batas maksimum konfigurasi server.',
            UPLOAD_ERR_FORM_SIZE  => 'Ukuran file melebihi batas maksimum 5 MB.',
            UPLOAD_ERR_PARTIAL    => 'File hanya terunggah sebagian. Silakan coba lagi.',
            UPLOAD_ERR_NO_FILE    => 'Tidak ada file Excel yang dipilih.',
            UPLOAD_ERR_NO_TMP_DIR => 'Direktori sementara server tidak tersedia.',
            UPLOAD_ERR_CANT_WRITE => 'Gagal menulis file sementara di server.',
        ];
        throw new RuntimeException($uploadErrors[$file['error']] ?? 'Gagal mengunggah file Excel.');
    }

    $tmpPath = (string)($file['tmp_name'] ?? '');
    $origName = (string)($file['name'] ?? '');
    $size = (int)($file['size'] ?? 0);

    if ($size <= 0) {
        throw new RuntimeException('File Excel kosong (0 byte).');
    }
    if ($size > EXCEL_MAX_FILE_BYTES) {
        throw new RuntimeException('Ukuran file melebihi batas maksimum 5 MB.');
    }

    $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
    if (!in_array($ext, ['xlsx', 'xls'], true)) {
        throw new RuntimeException('Format file tidak didukung. Hanya file Excel (.xlsx atau .xls) yang diperbolehkan.');
    }

    if ($tmpPath === '' || !is_file($tmpPath)) {
        throw new RuntimeException('File sementara unggahan tidak ditemukan.');
    }

    // Parse spreadsheet (validates magic bytes, zip-bomb limits, XML/BIFF8 integrity)
    $rawRows = read_excel_file($tmpPath, $ext, IMPORT_MAX_ROWS);

    if (empty($rawRows)) {
        throw new RuntimeException('File Excel kosong atau tidak memiliki data.');
    }

    // Extract header row (first non-empty row)
    $rowNumbers = array_keys($rawRows);
    $headerRowNum = $rowNumbers[0];
    $rawHeader = $rawRows[$headerRowNum];

    // Normalize header cells (strip UTF-8 BOM, trim, lowercase)
    $normalizedHeader = [];
    foreach ($rawHeader as $h) {
        $clean = preg_replace('/^\xEF\xBB\xBF/', '', (string)$h);
        $normalizedHeader[] = strtolower(trim($clean));
    }
    // Trim trailing empty header columns
    while (!empty($normalizedHeader) && end($normalizedHeader) === '') {
        array_pop($normalizedHeader);
    }

    // Strict template header validation
    if ($normalizedHeader !== IMPORT_EXPECTED_HEADERS) {
        $missing = array_values(array_diff(IMPORT_EXPECTED_HEADERS, $normalizedHeader));
        $extra   = array_values(array_diff($normalizedHeader, IMPORT_EXPECTED_HEADERS));
        $parts = [];
        if (!empty($missing)) {
            $parts[] = 'Kolom hilang: ' . implode(', ', $missing);
        }
        if (!empty($extra)) {
            $parts[] = 'Kolom tidak dikenal: ' . implode(', ', $extra);
        }
        if (empty($parts)) {
            $parts[] = 'Urutan kolom harus persis: ' . implode(', ', IMPORT_EXPECTED_HEADERS);
        }
        throw new RuntimeException('Header file Excel tidak sesuai template. ' . implode('. ', $parts) . '.');
    }

    // Collect data rows after header
    $dataRowNumbers = array_slice($rowNumbers, 1);
    if (empty($dataRowNumbers)) {
        throw new RuntimeException('File Excel hanya berisi header tanpa baris data pengguna.');
    }
    if (count($dataRowNumbers) > IMPORT_MAX_ROWS) {
        throw new RuntimeException('Jumlah data melebihi batas maksimum ' . IMPORT_MAX_ROWS . ' baris per proses import.');
    }

    // Preload DB reference sets in O(1) lookup maps (avoids N+1 queries!)
    $classesMap = get_registered_classes_map($pdo);

    $existingEmails = [];
    $existingNisns  = [];
    $existingNips   = [];
    $profStmt = $pdo->query("SELECT LOWER(email) AS email_l, nisn, nip FROM profiles");
    if ($profStmt) {
        foreach ($profStmt->fetchAll(PDO::FETCH_ASSOC) as $p) {
            if (!empty($p['email_l'])) {
                $existingEmails[(string)$p['email_l']] = true;
            }
            if (!empty($p['nisn'])) {
                $existingNisns[(string)$p['nisn']] = true;
            }
            if (!empty($p['nip'])) {
                $existingNips[(string)$p['nip']] = true;
            }
        }
    }

    $seenFileEmails = [];
    $seenFileNisns  = [];
    $seenFileNips   = [];

    $previewRows   = [];
    $validPayloads = [];

    $validCount     = 0;
    $invalidCount   = 0;
    $duplicateCount = 0;

    foreach ($dataRowNumbers as $excelRow) {
        $cols = $rawRows[$excelRow];
        $nama     = sanitize_string((string)($cols[0] ?? ''));
        $emailRaw = trim((string)($cols[1] ?? ''));
        $email    = strtolower(sanitize_string($emailRaw));
        $password = (string)($cols[2] ?? '');
        $roleRaw  = sanitize_string((string)($cols[3] ?? ''));
        $kelasRaw = sanitize_string((string)($cols[4] ?? ''));
        $nisn     = sanitize_string((string)($cols[5] ?? ''));
        $nip      = sanitize_string((string)($cols[6] ?? ''));

        // Skip completely blank rows
        if ($nama === '' && $email === '' && trim($password) === '' && $roleRaw === '' && $kelasRaw === '' && $nisn === '' && $nip === '') {
            continue;
        }

        $errors = [];
        $errorFields = [];
        $isDuplicateEmail = false;

        // 1. Validate nama
        if ($nama === '') {
            $errors[] = 'Nama wajib diisi.';
            $errorFields[] = 'nama';
        } elseif (mb_strlen($nama) < 2) {
            $errors[] = 'Nama minimal 2 karakter.';
            $errorFields[] = 'nama';
        } elseif (mb_strlen($nama) > 255) {
            $errors[] = 'Nama maksimal 255 karakter.';
            $errorFields[] = 'nama';
        }

        // 2. Validate email (primary login identity)
        if ($email === '') {
            $errors[] = 'Email wajib diisi.';
            $errorFields[] = 'email';
        } elseif (mb_strlen($email) > 255 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $errors[] = 'Format email tidak valid.';
            $errorFields[] = 'email';
        } else {
            if (isset($existingEmails[$email])) {
                $isDuplicateEmail = true;
                $errors[] = 'Email sudah terdaftar di database.';
                $errorFields[] = 'email';
            } elseif (isset($seenFileEmails[$email])) {
                $isDuplicateEmail = true;
                $errors[] = 'Email duplikat dengan baris ' . $seenFileEmails[$email] . ' dalam file.';
                $errorFields[] = 'email';
            } else {
                $seenFileEmails[$email] = $excelRow;
            }
        }

        // 3. Validate password (never echoed in output)
        if (trim($password) === '') {
            $errors[] = 'Password wajib diisi.';
            $errorFields[] = 'password';
        } elseif (strlen($password) < 6) {
            $errors[] = 'Password minimal 6 karakter.';
            $errorFields[] = 'password';
        } elseif (strlen($password) > 128) {
            $errors[] = 'Password maksimal 128 karakter.';
            $errorFields[] = 'password';
        }

        // 4. Validate role
        $dbRole = null;
        if ($roleRaw === '') {
            $errors[] = 'Role wajib diisi.';
            $errorFields[] = 'role';
        } else {
            $dbRole = normalize_import_role($roleRaw);
            if ($dbRole === null) {
                $errors[] = "Role '{$roleRaw}' tidak dikenal. Gunakan: admin, guru, atau siswa.";
                $errorFields[] = 'role';
            }
        }

        // 5. Validate kelas (required for siswa, must be registered in DB)
        $matchedClassId   = null;
        $matchedClassName = null;
        if ($dbRole === 'student') {
            if ($kelasRaw === '') {
                $errors[] = 'Kelas wajib diisi untuk role siswa.';
                $errorFields[] = 'kelas';
            } else {
                $kKey = strtolower($kelasRaw);
                if (!isset($classesMap[$kKey])) {
                    $errors[] = "Kelas '{$kelasRaw}' tidak terdaftar dalam database.";
                    $errorFields[] = 'kelas';
                } else {
                    $matchedClassId   = $classesMap[$kKey]['id'];
                    $matchedClassName = $classesMap[$kKey]['name'];
                }
            }
        } elseif ($kelasRaw !== '') {
            $kKey = strtolower($kelasRaw);
            if (!isset($classesMap[$kKey])) {
                $errors[] = "Kelas '{$kelasRaw}' tidak terdaftar dalam database (kosongkan jika bukan siswa).";
                $errorFields[] = 'kelas';
            } else {
                $matchedClassId   = $classesMap[$kKey]['id'];
                $matchedClassName = $classesMap[$kKey]['name'];
            }
        }

        // 6. Validate NISN (optional; if provided must be 10 digits and unique)
        if ($nisn !== '') {
            if (!preg_match('/^\d{10}$/', $nisn)) {
                $errors[] = 'NISN harus terdiri dari 10 digit angka.';
                $errorFields[] = 'nisn';
            } elseif (isset($existingNisns[$nisn])) {
                $errors[] = 'NISN sudah terdaftar di database.';
                $errorFields[] = 'nisn';
            } elseif (isset($seenFileNisns[$nisn])) {
                $errors[] = 'NISN duplikat dengan baris ' . $seenFileNisns[$nisn] . ' dalam file.';
                $errorFields[] = 'nisn';
            } else {
                $seenFileNisns[$nisn] = $excelRow;
            }
        }

        // 7. Validate NIP (optional; if provided must be 8-20 digits and unique)
        if ($nip !== '') {
            if (!preg_match('/^\d{8,20}$/', $nip)) {
                $errors[] = 'NIP harus berupa angka 8 hingga 20 digit.';
                $errorFields[] = 'nip';
            } elseif (isset($existingNips[$nip])) {
                $errors[] = 'NIP sudah terdaftar di database.';
                $errorFields[] = 'nip';
            } elseif (isset($seenFileNips[$nip])) {
                $errors[] = 'NIP duplikat dengan baris ' . $seenFileNips[$nip] . ' dalam file.';
                $errorFields[] = 'nip';
            } else {
                $seenFileNips[$nip] = $excelRow;
            }
        }

        $uniqueErrorFields = array_values(array_unique($errorFields));

        if (empty($errors)) {
            $status = 'valid';
            $validCount++;
            $validPayloads[] = [
                'row_number' => $excelRow,
                'full_name'  => $nama,
                'email'      => $email,
                'password'   => $password, // Strictly internal — NEVER returned in JSON or logs
                'role'       => $dbRole,
                'role_label' => role_display_label($dbRole, $roleRaw),
                'class_id'   => $matchedClassId,
                'class_name' => $matchedClassName,
                'nisn'       => $nisn !== '' ? $nisn : null,
                'nip'        => $nip !== '' ? $nip : null,
            ];
        } elseif ($isDuplicateEmail && count($errors) === 1) {
            $status = 'duplicate';
            $duplicateCount++;
        } else {
            if ($isDuplicateEmail) {
                $duplicateCount++;
            }
            $status = $isDuplicateEmail ? 'duplicate' : 'invalid';
            if (!$isDuplicateEmail) {
                $invalidCount++;
            }
        }

        // Sanitized preview row — NEVER includes password!
        $previewRows[] = [
            'row_number'   => $excelRow,
            'nama'         => $nama,
            'email'        => $email !== '' ? $email : $emailRaw,
            'role'         => role_display_label($dbRole, $roleRaw),
            'db_role'      => $dbRole,
            'kelas'        => $matchedClassName ?? $kelasRaw,
            'nisn'         => $nisn,
            'nip'          => $nip,
            'status'       => $status, // 'valid' | 'duplicate' | 'invalid'
            'error_fields' => $uniqueErrorFields,
            'errors'       => $errors,
        ];
    }

    if (empty($previewRows)) {
        throw new RuntimeException('Tidak ditemukan baris data pengguna yang terisi pada file Excel.');
    }

    return [
        'summary' => [
            'total_rows'      => count($previewRows),
            'valid_count'     => $validCount,
            'invalid_count'   => $invalidCount,
            'duplicate_count' => $duplicateCount,
            'ready_count'     => $validCount,
        ],
        'rows'               => $previewRows,
        'valid_payloads'     => $validPayloads,
        'registered_classes' => array_values(array_map(static fn($c) => $c['name'], $classesMap)),
    ];
}

try {
    // =========================================================================
    // GET: Download Template Excel or Registered Classes
    // =========================================================================
    if ($method === 'GET') {
        if ($action === 'classes') {
            $classesMap = get_registered_classes_map($pdo);
            send_success_response(array_values($classesMap));
        }

        if ($action === 'template' || $action === '') {
            $classesMap = get_registered_classes_map($pdo);
            $classListStr = implode(', ', array_map(static fn($c) => $c['name'], $classesMap));

            $dataSheet = [
                'name' => 'Data Pengguna',
                'widths' => [24, 28, 18, 12, 12, 16, 18],
                'sanitize_formulas' => true,
                'rows' => [
                    ['nama', 'email', 'password', 'role', 'kelas', 'nisn', 'nip'],
                    ['Ahmad Fauzi', 'ahmad@gmail.com', 'Siswa123!', 'siswa', '5A', '0123456789', ''],
                    ['Siti Aminah', 'siti@gmail.com', 'Siswa123!', 'siswa', '5A', '0123456790', ''],
                    ['Budi Santoso', 'budi@gmail.com', 'Guru123!', 'guru', '', '', '1987654321'],
                    ['Admin Sekolah', 'admin@sekolah.id', 'Admin123!', 'admin', '', '', ''],
                ],
            ];

            $guideSheet = [
                'name' => 'Petunjuk Pengisian',
                'widths' => [18, 16, 68],
                'sanitize_formulas' => true,
                'rows' => [
                    ['Kolom / Aturan', 'Status', 'Keterangan & Ketentuan Pengisian SINESA'],
                    ['nama', 'Wajib', 'Nama lengkap pengguna (2 - 255 karakter).'],
                    ['email', 'Wajib', 'Alamat email unik yang digunakan sebagai identitas utama login SINESA. Tidak perlu kolom username.'],
                    ['password', 'Wajib', 'Kata sandi awal pengguna (minimal 6 karakter, disarankan kombinasi huruf besar, kecil, angka, dan simbol). Disimpan dalam bentuk hash aman.'],
                    ['role', 'Wajib', 'Peran akun yang diizinkan: admin, guru, atau siswa (huruf kecil).'],
                    ['kelas', 'Kondisional', 'Wajib diisi untuk role siswa. Harus sesuai dengan kelas yang terdaftar di sistem: ' . ($classListStr ?: '5A, 5B')],
                    ['nisn', 'Opsional', 'Nomor Induk Siswa Nasional (10 digit angka, unik jika diisi). Boleh dikosongkan.'],
                    ['nip', 'Opsional', 'Nomor Induk Pegawai (8 - 20 digit angka, unik jika diisi). Boleh dikosongkan.'],
                    ['Catatan Penting', 'Info', 'Jangan mengubah nama atau urutan header pada baris 1 sheet "Data Pengguna". Maksimal 1.000 baris dan ukuran file 5 MB per unggahan.'],
                    ['Hapus Contoh', 'Info', 'Hapus atau timpa 4 baris contoh pada sheet "Data Pengguna" sebelum mengunggah data produksi.'],
                ],
            ];

            $binary = build_xlsx_binary([$dataSheet, $guideSheet]);
            stream_xlsx_download($binary, 'template_import_pengguna_sinesa.xlsx');
        }

        send_error_response('Aksi GET tidak dikenali.', 400);
    }

    // =========================================================================
    // POST: Export Validation / Import Result Report (.xlsx)
    // =========================================================================
    if ($method === 'POST' && $action === 'export-report') {
        $input = get_json_input();
        $reportType = strtolower(sanitize_string((string)($input['report_type'] ?? 'validation')));
        $rowsInput = $input['rows'] ?? [];
        $summaryInput = $input['summary'] ?? [];

        if (!is_array($rowsInput)) {
            send_error_response('Data laporan tidak valid.', 400);
        }

        if ($reportType === 'import') {
            $sheetRows = [
                ['Baris Excel', 'Nama', 'Email', 'Role', 'Kelas', 'Status Import', 'Keterangan'],
            ];
            foreach ($rowsInput as $r) {
                if (!is_array($r)) continue;
                $errText = is_array($r['errors'] ?? null)
                    ? implode('; ', array_map('strval', $r['errors']))
                    : (string)($r['reason'] ?? '');
                $sheetRows[] = [
                    (string)($r['row_number'] ?? ''),
                    (string)($r['nama'] ?? $r['full_name'] ?? ''),
                    (string)($r['email'] ?? ''),
                    (string)($r['role'] ?? ''),
                    (string)($r['kelas'] ?? $r['class_name'] ?? ''),
                    (string)($r['status'] ?? ''),
                    $errText !== '' ? $errText : 'Berhasil diimport',
                ];
            }

            $summarySheet = [
                'name' => 'Ringkasan Import',
                'widths' => [32, 20],
                'sanitize_formulas' => true,
                'rows' => [
                    ['Metrik', 'Jumlah'],
                    ['Total Baris', (string)($summaryInput['total_rows'] ?? count($rowsInput))],
                    ['Berhasil Diimport', (string)($summaryInput['success_count'] ?? 0)],
                    ['Gagal (Tidak Valid)', (string)($summaryInput['failed_count'] ?? 0)],
                    ['Dilewati (Duplikat)', (string)($summaryInput['skipped_duplicate_count'] ?? 0)],
                    ['Waktu Ekspor', date('Y-m-d H:i:s')],
                ],
            ];

            $detailSheet = [
                'name' => 'Hasil Import Pengguna',
                'widths' => [12, 24, 28, 12, 12, 18, 46],
                'sanitize_formulas' => true,
                'rows' => $sheetRows,
            ];

            $binary = build_xlsx_binary([$detailSheet, $summarySheet]);
            stream_xlsx_download($binary, 'laporan_hasil_import_pengguna_sinesa.xlsx');
        }

        // Default: Validation report (NEVER includes password!)
        $sheetRows = [
            ['Baris Excel', 'Nama', 'Email', 'Role', 'Kelas', 'NISN', 'NIP', 'Status Validasi', 'Kolom Bermasalah', 'Alasan Kesalahan'],
        ];
        foreach ($rowsInput as $r) {
            if (!is_array($r)) continue;
            $statusRaw = (string)($r['status'] ?? '');
            $statusLabel = $statusRaw === 'valid'
                ? 'Valid'
                : ($statusRaw === 'duplicate' ? 'Duplikat' : 'Tidak Valid');
            $fieldsStr = is_array($r['error_fields'] ?? null)
                ? implode(', ', array_map('strval', $r['error_fields']))
                : '';
            $errorsStr = is_array($r['errors'] ?? null)
                ? implode('; ', array_map('strval', $r['errors']))
                : '';

            $sheetRows[] = [
                (string)($r['row_number'] ?? ''),
                (string)($r['nama'] ?? ''),
                (string)($r['email'] ?? ''),
                (string)($r['role'] ?? ''),
                (string)($r['kelas'] ?? ''),
                (string)($r['nisn'] ?? ''),
                (string)($r['nip'] ?? ''),
                $statusLabel,
                $fieldsStr,
                $errorsStr !== '' ? $errorsStr : 'Siap diimport',
            ];
        }

        $valSheet = [
            'name' => 'Laporan Validasi',
            'widths' => [12, 24, 28, 12, 12, 16, 18, 16, 22, 46],
            'sanitize_formulas' => true,
            'rows' => $sheetRows,
        ];

        $binary = build_xlsx_binary([$valSheet]);
        stream_xlsx_download($binary, 'laporan_validasi_import_pengguna_sinesa.xlsx');
    }

    // =========================================================================
    // POST: Preview or Execute Bulk Import (multipart/form-data)
    // =========================================================================
    if ($method === 'POST') {
        $mode = strtolower(sanitize_string((string)($_POST['mode'] ?? $_GET['mode'] ?? 'preview')));
        if (!in_array($mode, ['preview', 'import'], true)) {
            send_error_response('Parameter mode tidak valid. Gunakan preview atau import.', 400);
        }

        if (!isset($_FILES['file'])) {
            send_error_response('File Excel wajib diunggah menggunakan field "file".', 400);
        }

        $parsed = parse_and_validate_uploaded_excel($pdo, $_FILES['file']);

        // MODE 1: PREVIEW (strictly read-only, zero DB writes, zero passwords returned)
        if ($mode === 'preview') {
            send_success_response([
                'mode'               => 'preview',
                'summary'            => $parsed['summary'],
                'rows'               => $parsed['rows'],
                'registered_classes' => $parsed['registered_classes'],
            ]);
        }

        // MODE 2: EXECUTE IMPORT (re-validated from scratch, batched transactions)
        if (function_exists('set_time_limit')) {
            @set_time_limit(180);
        }

        $validPayloads = $parsed['valid_payloads'];
        if (empty($validPayloads)) {
            send_error_response('Tidak ada baris data valid yang siap diimport. Perbaiki data terlebih dahulu.', 400);
        }

        $importedUsers = [];
        $failedRows    = [];
        $skippedRows   = [];
        $allResultRows = [];

        // Record pre-validated invalid & duplicate rows for transparent reporting
        foreach ($parsed['rows'] as $pr) {
            if ($pr['status'] === 'duplicate') {
                $skippedRows[] = [
                    'row_number' => $pr['row_number'],
                    'nama'       => $pr['nama'],
                    'email'      => $pr['email'],
                    'role'       => $pr['role'],
                    'kelas'      => $pr['kelas'],
                    'status'     => 'Dilewati (Duplikat)',
                    'errors'     => $pr['errors'],
                ];
                $allResultRows[] = [
                    'row_number' => $pr['row_number'],
                    'nama'       => $pr['nama'],
                    'email'      => $pr['email'],
                    'role'       => $pr['role'],
                    'kelas'      => $pr['kelas'],
                    'status'     => 'Dilewati (Duplikat)',
                    'errors'     => $pr['errors'],
                ];
            } elseif ($pr['status'] === 'invalid') {
                $failedRows[] = [
                    'row_number' => $pr['row_number'],
                    'nama'       => $pr['nama'],
                    'email'      => $pr['email'],
                    'role'       => $pr['role'],
                    'kelas'      => $pr['kelas'],
                    'status'     => 'Gagal (Tidak Valid)',
                    'errors'     => $pr['errors'],
                ];
                $allResultRows[] = [
                    'row_number' => $pr['row_number'],
                    'nama'       => $pr['nama'],
                    'email'      => $pr['email'],
                    'role'       => $pr['role'],
                    'kelas'      => $pr['kelas'],
                    'status'     => 'Gagal (Tidak Valid)',
                    'errors'     => $pr['errors'],
                ];
            }
        }

        // Batch-process valid payloads in chunks inside DB transactions
        $chunks = array_chunk($validPayloads, IMPORT_BATCH_SIZE);
        $checkEmailStmt = $pdo->prepare("SELECT id FROM profiles WHERE LOWER(email) = :email LIMIT 1");
        $insertStmt = $pdo->prepare("
            INSERT INTO profiles (
                id, role, full_name, email, password_hash, username,
                avatar_url, status, class_id, class_name, nisn, nip, created_at
            ) VALUES (
                :id, :role, :full_name, :email, :password_hash, NULL,
                :avatar_url, 'active', :class_id, :class_name, :nisn, :nip, NOW()
            )
        ");

        foreach ($chunks as $chunk) {
            // Hash passwords outside DB lock so transaction stays fast
            $preparedChunk = [];
            foreach ($chunk as $item) {
                $preparedChunk[] = [
                    'item'          => $item,
                    'id'            => generate_uuid(),
                    'password_hash' => password_hash($item['password'], PASSWORD_BCRYPT, ['cost' => 10]),
                    'avatar_url'    => 'https://api.dicebear.com/7.x/adventurer/svg?seed=' . urlencode($item['full_name']),
                ];
            }

            $pdo->beginTransaction();
            try {
                foreach ($preparedChunk as $entry) {
                    $item = $entry['item'];

                    // Race-condition safety check right before insert
                    $checkEmailStmt->execute([':email' => $item['email']]);
                    if ($checkEmailStmt->fetch()) {
                        $dupEntry = [
                            'row_number' => $item['row_number'],
                            'nama'       => $item['full_name'],
                            'email'      => $item['email'],
                            'role'       => $item['role_label'],
                            'kelas'      => $item['class_name'] ?? '',
                            'status'     => 'Dilewati (Duplikat)',
                            'errors'     => ['Email sudah terdaftar di database saat proses penyimpanan.'],
                        ];
                        $skippedRows[] = $dupEntry;
                        $allResultRows[] = $dupEntry;
                        continue;
                    }

                    $insertStmt->execute([
                        ':id'            => $entry['id'],
                        ':role'          => $item['role'],
                        ':full_name'     => $item['full_name'],
                        ':email'         => $item['email'],
                        ':password_hash' => $entry['password_hash'],
                        ':avatar_url'    => $entry['avatar_url'],
                        ':class_id'      => $item['class_id'],
                        ':class_name'    => $item['class_name'],
                        ':nisn'          => $item['nisn'],
                        ':nip'           => $item['nip'],
                    ]);

                    $importedUsers[] = [
                        'id'         => $entry['id'],
                        'row_number' => $item['row_number'],
                        'full_name'  => $item['full_name'],
                        'email'      => $item['email'],
                        'role'       => $item['role'],
                        'class_id'   => $item['class_id'],
                        'class_name' => $item['class_name'],
                        'nisn'       => $item['nisn'],
                        'nip'        => $item['nip'],
                        'status'     => 'active',
                    ];
                    $allResultRows[] = [
                        'row_number' => $item['row_number'],
                        'nama'       => $item['full_name'],
                        'email'      => $item['email'],
                        'role'       => $item['role_label'],
                        'kelas'      => $item['class_name'] ?? '',
                        'status'     => 'Berhasil',
                        'errors'     => [],
                    ];
                }
                $pdo->commit();
            } catch (\Throwable $batchErr) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                error_log('[USER_IMPORT_BATCH_ERROR] ' . $batchErr->getMessage());
                foreach ($preparedChunk as $entry) {
                    $item = $entry['item'];
                    $errEntry = [
                        'row_number' => $item['row_number'],
                        'nama'       => $item['full_name'],
                        'email'      => $item['email'],
                        'role'       => $item['role_label'],
                        'kelas'      => $item['class_name'] ?? '',
                        'status'     => 'Gagal (Database)',
                        'errors'     => ['Transaksi batch dibatalkan karena kesalahan penyimpanan database.'],
                    ];
                    $failedRows[] = $errEntry;
                    $allResultRows[] = $errEntry;
                }
            }
        }

        // Sort combined result rows by Excel row number for clean report readability
        usort($allResultRows, static fn($a, $b) => ((int)$a['row_number']) <=> ((int)$b['row_number']));

        $summary = [
            'total_rows'              => $parsed['summary']['total_rows'],
            'success_count'           => count($importedUsers),
            'failed_count'            => count($failedRows),
            'skipped_duplicate_count' => count($skippedRows),
        ];

        log_import_activity(
            $pdo,
            $adminId,
            'IMPORT_USERS',
            sprintf(
                'Import Excel pengguna: %d berhasil, %d gagal, %d duplikat dilewati (total %d baris)',
                $summary['success_count'],
                $summary['failed_count'],
                $summary['skipped_duplicate_count'],
                $summary['total_rows']
            )
        );

        send_json_response([
            'mode'           => 'import',
            'summary'        => $summary,
            'imported_users' => $importedUsers,
            'failed_rows'    => $failedRows,
            'skipped_rows'   => $skippedRows,
            'report_rows'    => $allResultRows,
        ], 201);
    }

    send_error_response('Metode HTTP tidak didukung.', 405);

} catch (\RuntimeException $e) {
    send_error_response($e->getMessage(), 400);
} catch (\Throwable $e) {
    error_log('[USER_IMPORT_FATAL] ' . $e->getMessage());
    send_error_response('Terjadi kesalahan sistem saat memproses import Excel.', 500);
}
