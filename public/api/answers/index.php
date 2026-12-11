<?php
/**
 * SINESA REST API: Answers Management Endpoint
 * Handlers:
 * - GET: get answers by session_id, question_id, participant_id, or participant_ids
 * - POST: delegates to submit.php for atomic server-side scoring and answer storage
 */

declare(strict_types=1);

require_once __DIR__ . '/../utils/response.php';
require_once __DIR__ . '/../utils/request.php';
require_once __DIR__ . '/../utils/excel_helper.php';
require_once __DIR__ . '/../utils/user_schema.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/jwt.php';
require_once __DIR__ . '/../middleware/auth.php';

// Handle CORS Preflight
handle_cors_preflight();

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// Route POST directly to submit.php
if ($method === 'POST') {
    require __DIR__ . '/submit.php';
    exit(0);
}

/**
 * Format answer database row into typed JSON contract
 */
function format_answer_row(array $row): array {
    $optIds = null;
    if (!empty($row['selected_option_ids'])) {
        $decoded = is_string($row['selected_option_ids'])
            ? json_decode($row['selected_option_ids'], true)
            : $row['selected_option_ids'];
        if (is_array($decoded)) {
            $optIds = $decoded;
        }
    }

    $matchingAns = null;
    if (!empty($row['matching_answers'])) {
        $decoded = is_string($row['matching_answers'])
            ? json_decode($row['matching_answers'], true)
            : $row['matching_answers'];
        if (is_array($decoded)) {
            $matchingAns = $decoded;
        }
    }

    $res = [
        'id'                  => (string)$row['id'],
        'participant_id'      => (string)$row['participant_id'],
        'question_id'         => (string)$row['question_id'],
        'selected_option_id'  => $row['selected_option_id'] !== null ? (string)$row['selected_option_id'] : null,
        'selected_option_ids' => $optIds,
        'matching_answers'    => $matchingAns,
        'is_correct'          => (bool)$row['is_correct'],
        'response_time_ms'    => (int)$row['response_time_ms'],
        'score_awarded'       => (int)$row['score_awarded'],
        'answered_at'         => (string)$row['answered_at'],
    ];

    if (isset($row['display_name'])) {
        $res['participants'] = [
            'id'           => (string)$row['participant_id'],
            'display_name' => (string)$row['display_name'],
            'session_id'   => (string)($row['session_id'] ?? ''),
        ];
    }

    return $res;
}

/**
 * Verify session exists and, for teachers, enforce ownership via host_id or quiz teacher_id.
 */
function assert_teacher_owns_session(PDO $pdo, string $sessionId, array $auth): array {
    $stmt = $pdo->prepare("
        SELECT s.id, s.quiz_id, s.host_id, s.status, s.quiz_mode, s.created_at, s.completed_at,
               q.teacher_id, q.title AS quiz_title, q.subject, q.target_class, q.pin_code
        FROM quiz_sessions s
        LEFT JOIN quizzes q ON s.quiz_id = q.id
        WHERE s.id = :sid
        LIMIT 1
    ");
    $stmt->execute([':sid' => $sessionId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$row) {
        send_error_response('Sesi kuis tidak ditemukan.', 404);
    }

    $userId = (string)($auth['sub'] ?? '');
    $userRole = (string)($auth['role'] ?? '');
    if ($userRole === 'teacher' && (string)$row['host_id'] !== $userId && (string)($row['teacher_id'] ?? '') !== $userId) {
        send_error_response('Akses ditolak. Anda tidak memiliki izin mengakses hasil sesi ini.', 403);
    }

    return $row;
}

/**
 * Format correct answer, student answer, and status label for spreadsheet export.
 */
function format_answer_text_for_export(array $question, array $qOptions, ?array $answer, ?string $qStatus): array {
    $qType = (string)($question['question_type'] ?? 'multiple_choice');
    $optById = [];
    $labelById = [];
    $correctParts = [];

    foreach (array_values($qOptions) as $idx => $opt) {
        $optId = (string)$opt['id'];
        $label = chr(65 + $idx);
        $optById[$optId] = $opt;
        $labelById[$optId] = $label;

        if ($qType === 'matching') {
            $matchText = trim((string)($opt['match_text'] ?? ''));
            if ($matchText !== '') {
                $correctParts[] = trim((string)$opt['option_text']) . ' -> ' . $matchText;
            }
        } elseif (!empty($opt['is_correct'])) {
            $correctParts[] = $label . '. ' . trim((string)$opt['option_text']);
        }
    }

    $correctAnswerText = !empty($correctParts) ? implode('; ', $correctParts) : '-';

    if ($answer === null) {
        return [
            'student_answer' => '-',
            'correct_answer' => $correctAnswerText,
            'status_label'   => $qStatus === 'timeout' ? 'Timeout' : 'Tidak Dijawab',
        ];
    }

    $studentText = 'Tidak Dijawab';
    $hasSelection = false;

    if ($qType === 'multiple_answer') {
        $ids = $answer['selected_option_ids'] ?? [];
        if (is_array($ids) && !empty($ids)) {
            $parts = [];
            foreach ($ids as $sid) {
                $sidStr = (string)$sid;
                if (isset($optById[$sidStr])) {
                    $parts[] = $labelById[$sidStr] . '. ' . trim((string)$optById[$sidStr]['option_text']);
                } elseif ($sidStr !== '') {
                    $parts[] = $sidStr;
                }
            }
            if (!empty($parts)) {
                $studentText = implode('; ', $parts);
                $hasSelection = true;
            }
        }
    } elseif ($qType === 'matching') {
        $matches = $answer['matching_answers'] ?? [];
        if (is_array($matches) && !empty($matches)) {
            $parts = [];
            foreach ($matches as $optId => $selectedMatch) {
                $optIdStr = (string)$optId;
                $left = isset($optById[$optIdStr]) ? trim((string)$optById[$optIdStr]['option_text']) : $optIdStr;
                $parts[] = $left . ' -> ' . trim((string)$selectedMatch);
            }
            if (!empty($parts)) {
                $studentText = implode('; ', $parts);
                $hasSelection = true;
            }
        }
    } else {
        $optId = $answer['selected_option_id'] ?? null;
        if ($optId !== null && $optId !== '') {
            $optIdStr = (string)$optId;
            $hasSelection = true;
            if (isset($optById[$optIdStr])) {
                $studentText = $labelById[$optIdStr] . '. ' . trim((string)$optById[$optIdStr]['option_text']);
            } else {
                $studentText = $optIdStr;
            }
        }
    }

    if (!$hasSelection) {
        $statusLabel = $qStatus === 'timeout' ? 'Timeout' : 'Tidak Dijawab';
    } else {
        $statusLabel = !empty($answer['is_correct']) ? 'Benar' : 'Salah';
    }

    return [
        'student_answer' => $studentText,
        'correct_answer' => $correctAnswerText,
        'status_label'   => $statusLabel,
    ];
}

/**
 * Stream multi-sheet .xlsx download of session results & student answers.
 */
function handle_export_session_xlsx(PDO $pdo, array $session, string $participantId = ''): void {
    ensure_user_import_schema($pdo);

    $quizId = (string)$session['quiz_id'];
    $sessionId = (string)$session['id'];

    // Fetch questions ordered by order_index ASC, created_at ASC
    $qStmt = $pdo->prepare("
        SELECT id, question_text, question_type, points, order_index
        FROM questions
        WHERE quiz_id = :qid
        ORDER BY order_index ASC, created_at ASC
    ");
    $qStmt->execute([':qid' => $quizId]);
    $questions = $qStmt->fetchAll(PDO::FETCH_ASSOC);

    $optionsByQid = [];
    if (!empty($questions)) {
        $qIds = array_column($questions, 'id');
        $ph = implode(',', array_fill(0, count($qIds), '?'));
        $optStmt = $pdo->prepare("SELECT id, question_id, option_text, is_correct, match_text FROM options WHERE question_id IN ($ph) ORDER BY id ASC");
        $optStmt->execute($qIds);
        foreach ($optStmt->fetchAll(PDO::FETCH_ASSOC) as $opt) {
            $optionsByQid[(string)$opt['question_id']][] = $opt;
        }
    }

    // Fetch participants with full_name and class_name from profiles
    $pSql = "
        SELECT p.*, pr.full_name AS profile_full_name, pr.class_name AS profile_class_name
        FROM participants p
        LEFT JOIN profiles pr ON p.student_id = pr.id
        WHERE p.session_id = :sid
    ";
    $pParams = [':sid' => $sessionId];
    if ($participantId !== '') {
        $pSql .= " AND p.id = :pid";
        $pParams[':pid'] = $participantId;
    }
    $pSql .= " ORDER BY p.score DESC, p.joined_at ASC";

    $pStmt = $pdo->prepare($pSql);
    $pStmt->execute($pParams);
    $rawParticipants = $pStmt->fetchAll(PDO::FETCH_ASSOC);

    if ($participantId !== '' && empty($rawParticipants)) {
        send_error_response('Peserta tidak ditemukan pada sesi kuis ini.', 404);
    }

    // Deduplicate participants matching frontend logic (student_id priority, else participant id)
    $seenKeys = [];
    $participants = [];
    foreach ($rawParticipants as $p) {
        $key = !empty($p['student_id']) ? 'student_' . (string)$p['student_id'] : 'part_' . (string)$p['id'];
        if (!isset($seenKeys[$key])) {
            $seenKeys[$key] = true;
            $participants[] = $p;
        }
    }

    // Fetch answers indexed by participant_id -> question_id
    $answersMap = [];
    if (!empty($participants)) {
        $pIds = array_column($participants, 'id');
        $ph = implode(',', array_fill(0, count($pIds), '?'));
        $aStmt = $pdo->prepare("SELECT * FROM answers WHERE participant_id IN ($ph) ORDER BY answered_at ASC");
        $aStmt->execute($pIds);
        foreach ($aStmt->fetchAll(PDO::FETCH_ASSOC) as $aRow) {
            $formattedAns = format_answer_row($aRow);
            $answersMap[(string)$aRow['participant_id']][(string)$aRow['question_id']] = $formattedAns;
        }
    }

    // Build Sheet 1 (Ringkasan Hasil) & Sheet 2 (Detail Jawaban Siswa)
    $summaryRows = [[
        'Peringkat', 'Nama Siswa', 'Kelas', 'Tipe Peserta', 'Status',
        'Skor Akhir', 'Benar', 'Salah', 'Tidak Dijawab', 'Akurasi (%)',
        'Pelanggaran', 'Waktu Gabung'
    ]];

    $detailRows = [[
        'Nama Siswa', 'Kelas', 'No. Soal', 'Pertanyaan', 'Tipe Soal',
        'Jawaban Siswa', 'Kunci Jawaban', 'Status', 'Skor Soal', 'Waktu Jawab (dtk)'
    ]];

    $questionStatsAgg = [];
    foreach ($questions as $idx => $q) {
        $qid = (string)$q['id'];
        $fmtMeta = format_answer_text_for_export($q, $optionsByQid[$qid] ?? [], null, null);
        $questionStatsAgg[$qid] = [
            'no'             => $idx + 1,
            'text'           => (string)$q['question_text'],
            'type'           => (string)($q['question_type'] ?? 'multiple_choice'),
            'correct_answer' => $fmtMeta['correct_answer'],
            'total_answered' => 0,
            'correct'        => 0,
            'incorrect'      => 0,
            'unanswered'     => 0,
        ];
    }

    $totalQuestions = count($questions);
    foreach ($participants as $rankIdx => $p) {
        $pid = (string)$p['id'];
        $pAnswers = $answersMap[$pid] ?? [];
        $realName = trim((string)($p['profile_full_name'] ?? ''));
        $dispName = trim((string)($p['display_name'] ?? ''));
        $studentLabel = $realName !== ''
            ? ($dispName !== '' && $dispName !== $realName ? "{$realName} ({$dispName})" : $realName)
            : ($dispName !== '' ? $dispName : 'Peserta');
        $className = !empty($p['profile_class_name']) ? (string)$p['profile_class_name'] : '-';
        $studentType = !empty($p['student_id']) ? 'Akun Terdaftar' : 'Tamu';
        $pStatusLabel = !empty($p['is_completed']) ? 'Selesai' : 'Aktif';

        $decodedQStatus = [];
        if (!empty($p['question_status'])) {
            $tmp = is_string($p['question_status']) ? json_decode($p['question_status'], true) : $p['question_status'];
            if (is_array($tmp)) {
                $decodedQStatus = $tmp;
            }
        }

        $correctCount = 0;
        $incorrectCount = 0;

        foreach ($questions as $qIdx => $q) {
            $qid = (string)$q['id'];
            $ans = $pAnswers[$qid] ?? null;
            $qSt = isset($decodedQStatus[$qid]) ? (string)$decodedQStatus[$qid] : null;
            $formatted = format_answer_text_for_export($q, $optionsByQid[$qid] ?? [], $ans, $qSt);

            if ($ans !== null) {
                if ($formatted['status_label'] === 'Benar') {
                    $correctCount++;
                    $questionStatsAgg[$qid]['total_answered']++;
                    $questionStatsAgg[$qid]['correct']++;
                } elseif ($formatted['status_label'] === 'Salah') {
                    $incorrectCount++;
                    $questionStatsAgg[$qid]['total_answered']++;
                    $questionStatsAgg[$qid]['incorrect']++;
                } else {
                    $questionStatsAgg[$qid]['unanswered']++;
                }
            } else {
                $questionStatsAgg[$qid]['unanswered']++;
            }

            $scoreAwarded = $ans !== null ? (int)($ans['score_awarded'] ?? 0) : 0;
            $respSec = $ans !== null ? round(((int)($ans['response_time_ms'] ?? 0)) / 1000, 1) : 0;

            $detailRows[] = [
                $studentLabel,
                $className,
                (string)($qIdx + 1),
                (string)$q['question_text'],
                (string)($q['question_type'] ?? 'multiple_choice'),
                $formatted['student_answer'],
                $formatted['correct_answer'],
                $formatted['status_label'],
                (string)$scoreAwarded,
                $ans !== null ? (string)$respSec : '-',
            ];
        }

        $unansweredCount = max(0, $totalQuestions - ($correctCount + $incorrectCount));
        $denom = $totalQuestions > 0 ? $totalQuestions : max(1, count($pAnswers));
        $accuracy = (int)round(($correctCount / $denom) * 100);

        $summaryRows[] = [
            (string)($rankIdx + 1),
            $studentLabel,
            $className,
            $studentType,
            $pStatusLabel,
            (string)(int)($p['score'] ?? 0),
            (string)$correctCount,
            (string)$incorrectCount,
            (string)$unansweredCount,
            $accuracy . '%',
            (string)(int)($p['violation_count'] ?? 0),
            (string)($p['joined_at'] ?? ''),
        ];
    }

    $sheets = [
        [
            'name'              => 'Ringkasan Hasil',
            'rows'              => $summaryRows,
            'widths'            => [12, 26, 12, 16, 12, 12, 10, 10, 14, 14, 14, 22],
            'sanitize_formulas' => true,
        ],
        [
            'name'              => 'Detail Jawaban Siswa',
            'rows'              => $detailRows,
            'widths'            => [24, 12, 10, 42, 18, 34, 34, 16, 12, 16],
            'sanitize_formulas' => true,
        ],
    ];

    if ($participantId === '') {
        $analysisRows = [[
            'No. Soal', 'Pertanyaan', 'Tipe Soal', 'Kunci Jawaban',
            'Total Menjawab', 'Benar', 'Salah', 'Tidak Dijawab', 'Akurasi (%)'
        ]];
        $totalPart = count($participants);
        foreach ($questionStatsAgg as $agg) {
            $accPct = $totalPart > 0 ? round(($agg['correct'] / $totalPart) * 100, 1) : 0;
            $analysisRows[] = [
                (string)$agg['no'],
                $agg['text'],
                $agg['type'],
                $agg['correct_answer'],
                (string)$agg['total_answered'],
                (string)$agg['correct'],
                (string)$agg['incorrect'],
                (string)$agg['unanswered'],
                $accPct . '%',
            ];
        }
        $sheets[] = [
            'name'              => 'Analisis Soal',
            'rows'              => $analysisRows,
            'widths'            => [10, 44, 18, 36, 16, 10, 10, 14, 14],
            'sanitize_formulas' => true,
        ];
    }

    $binary = build_xlsx_binary($sheets);
    $rawSlug = preg_replace('/[^a-z0-9]+/i', '-', strtolower((string)($session['quiz_title'] ?? 'kuis')));
    $slug = trim((string)$rawSlug, '-') ?: 'kuis';
    $filename = "hasil-jawaban-{$slug}.xlsx";

    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    header('Content-Length: ' . strlen($binary));
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    echo $binary;
    exit(0);
}

try {
    if ($method === 'GET') {
        $sessionId = sanitize_string($_GET['session_id'] ?? '');
        $questionId = sanitize_string($_GET['question_id'] ?? '');
        $participantId = sanitize_string($_GET['participant_id'] ?? '');
        $participantIdsParam = $_GET['participant_ids'] ?? null;
        $exportFormat = strtolower(sanitize_string($_GET['export'] ?? ''));

        // 0. Multi-sheet Excel (.xlsx) export for Teacher (own sessions/quizzes) or Admin
        if ($exportFormat === 'xlsx') {
            if ($sessionId === '') {
                send_error_response('Parameter session_id wajib disertakan untuk ekspor Excel.', 400);
            }
            $auth = require_role(['teacher', 'admin']);
            $session = assert_teacher_owns_session($pdo, $sessionId, $auth);
            handle_export_session_xlsx($pdo, $session, $participantId);
        }

        // 1. Get answers for session & specific question (AnswerService.getAnswersForQuestion)
        if ($sessionId !== '' && $questionId !== '') {
            $auth = get_optional_auth();
            if (($auth['role'] ?? '') === 'teacher') {
                assert_teacher_owns_session($pdo, $sessionId, $auth);
            }
            $stmt = $pdo->prepare("
                SELECT a.*, p.display_name, p.session_id
                FROM answers a
                INNER JOIN participants p ON a.participant_id = p.id
                WHERE p.session_id = :sid AND a.question_id = :qid
                ORDER BY a.answered_at ASC
            ");
            $stmt->execute([':sid' => $sessionId, ':qid' => $questionId]);
            $rows = $stmt->fetchAll();
            send_success_response(array_map('format_answer_row', $rows));
        }

        // 2. Get answers for entire session (AnswerService.getAnswersForSession — Host/Admin only)
        if ($sessionId !== '') {
            $auth = require_role(['teacher', 'admin']);
            assert_teacher_owns_session($pdo, $sessionId, $auth);
            $stmt = $pdo->prepare("
                SELECT a.*, p.display_name, p.session_id
                FROM answers a
                INNER JOIN participants p ON a.participant_id = p.id
                WHERE p.session_id = :sid
                ORDER BY a.answered_at ASC
            ");
            $stmt->execute([':sid' => $sessionId]);
            $rows = $stmt->fetchAll();
            send_success_response(array_map('format_answer_row', $rows));
        }

        // 3. Get answers for single participant (AnswerService.getParticipantAnswers)
        if ($participantId !== '') {
            $auth = get_optional_auth();
            if (($auth['role'] ?? '') === 'teacher') {
                $userId = (string)($auth['sub'] ?? '');
                $pChk = $pdo->prepare("
                    SELECT s.host_id, q.teacher_id
                    FROM participants p
                    INNER JOIN quiz_sessions s ON p.session_id = s.id
                    LEFT JOIN quizzes q ON s.quiz_id = q.id
                    WHERE p.id = :pid
                    LIMIT 1
                ");
                $pChk->execute([':pid' => $participantId]);
                $pOwner = $pChk->fetch(PDO::FETCH_ASSOC);
                if (!$pOwner) {
                    send_error_response('Peserta kuis tidak ditemukan.', 404);
                }
                if ((string)$pOwner['host_id'] !== $userId && (string)($pOwner['teacher_id'] ?? '') !== $userId) {
                    send_error_response('Akses ditolak. Anda tidak memiliki izin melihat jawaban peserta ini.', 403);
                }
            }
            $stmt = $pdo->prepare("
                SELECT * FROM answers
                WHERE participant_id = :pid
                ORDER BY answered_at ASC
            ");
            $stmt->execute([':pid' => $participantId]);
            $rows = $stmt->fetchAll();
            send_success_response(array_map('format_answer_row', $rows));
        }

        // 4. Get answers by list of participant IDs (AnswerService.getAnswersByParticipantIds — Teacher/Admin only)
        if ($participantIdsParam !== null) {
            $auth = require_role(['teacher', 'admin']);
            $userId = (string)($auth['sub'] ?? '');
            $userRole = (string)($auth['role'] ?? '');
            $ids = is_array($participantIdsParam)
                ? $participantIdsParam
                : explode(',', (string)$participantIdsParam);
            $cleanIds = array_values(array_filter(array_map('sanitize_string', $ids)));

            if (empty($cleanIds)) {
                send_success_response([]);
            }

            $placeholders = implode(',', array_fill(0, count($cleanIds), '?'));
            if ($userRole === 'teacher') {
                $chkStmt = $pdo->prepare("
                    SELECT p.id, s.host_id, q.teacher_id
                    FROM participants p
                    INNER JOIN quiz_sessions s ON p.session_id = s.id
                    LEFT JOIN quizzes q ON s.quiz_id = q.id
                    WHERE p.id IN ($placeholders)
                ");
                $chkStmt->execute($cleanIds);
                foreach ($chkStmt->fetchAll(PDO::FETCH_ASSOC) as $ownRow) {
                    if ((string)$ownRow['host_id'] !== $userId && (string)($ownRow['teacher_id'] ?? '') !== $userId) {
                        send_error_response('Akses ditolak. Anda tidak memiliki izin melihat jawaban peserta ini.', 403);
                    }
                }
            }
            $stmt = $pdo->prepare("
                SELECT * FROM answers 
                WHERE participant_id IN ($placeholders) 
                ORDER BY answered_at ASC
            ");
            $stmt->execute($cleanIds);
            $rows = $stmt->fetchAll();
            send_success_response(array_map('format_answer_row', $rows));
        }

        send_error_response('Parameter session_id, participant_id, atau participant_ids wajib disertakan.', 400);
    }

    send_error_response("Metode HTTP {$method} tidak didukung.", 405);

} catch (Throwable $t) {
    error_log("[SINESA_ANSWERS_API_ERROR] {$t->getMessage()} in {$t->getFile()}:{$t->getLine()}");
    send_error_response("Terjadi kesalahan pada pemrosesan jawaban: {$t->getMessage()}", 500);
}
