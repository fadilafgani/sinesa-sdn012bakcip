<?php
/**
 * SINESA REST API: Participants Management Endpoint
 * Handlers:
 * - GET: list by session_id, get by id, get with quiz details, get by name/student_id, or get student history
 * - POST: join session with duplicate display_name detection (409 Conflict)
 * - PUT/PATCH: update score, lives, progress, skipped questions, violations, completion
 * - DELETE: remove participant (leave session)
 */

declare(strict_types=1);

require_once __DIR__ . '/../utils/response.php';
require_once __DIR__ . '/../utils/request.php';
require_once __DIR__ . '/../utils/user_schema.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/jwt.php';
require_once __DIR__ . '/../middleware/auth.php';

// Handle CORS Preflight
handle_cors_preflight();

$pdo = get_db();
ensure_user_import_schema($pdo);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

/**
 * Detect available columns in `quiz_sessions` table and auto-migrate missing countdown columns
 */
function ensure_session_countdown_columns(PDO $pdo): bool {
    static $hasCountdown = null;
    if ($hasCountdown !== null) return $hasCountdown;

    try {
        $cols = $pdo->query("SHOW COLUMNS FROM quiz_sessions")->fetchAll(PDO::FETCH_COLUMN);
        $colMap = array_fill_keys($cols, true);

        $missing = [];
        if (!isset($colMap['countdown_started_at'])) {
            $missing[] = "ADD COLUMN `countdown_started_at` DATETIME(3) NULL AFTER `current_question_index`";
        }
        if (!isset($colMap['countdown_expires_at'])) {
            $missing[] = "ADD COLUMN `countdown_expires_at` DATETIME(3) NULL AFTER `countdown_started_at`";
        }
        if (!isset($colMap['countdown_duration'])) {
            $missing[] = "ADD COLUMN `countdown_duration` INT NOT NULL DEFAULT 3 AFTER `countdown_expires_at`";
        }

        if (!empty($missing)) {
            try {
                $pdo->exec("ALTER TABLE quiz_sessions " . implode(', ', $missing));
                $cols = $pdo->query("SHOW COLUMNS FROM quiz_sessions")->fetchAll(PDO::FETCH_COLUMN);
                $colMap = array_fill_keys($cols, true);
            } catch (Throwable $t) {
                foreach ($missing as $mSql) {
                    try {
                        $pdo->exec("ALTER TABLE quiz_sessions " . $mSql);
                    } catch (Throwable $e) {}
                }
                try {
                    $cols = $pdo->query("SHOW COLUMNS FROM quiz_sessions")->fetchAll(PDO::FETCH_COLUMN);
                    $colMap = array_fill_keys($cols, true);
                } catch (Throwable $e) {}
            }
        }
        $hasCountdown = isset($colMap['countdown_started_at']);
    } catch (Throwable $t) {
        $hasCountdown = false;
    }
    return $hasCountdown;
}

/**
 * Compute participant statistics (correct, incorrect, unanswered, accuracy)
 */
function compute_participant_statistics(PDO $pdo, string $participantId, string $sessionId): array {
    static $sessionTotalQuestionsCache = [];

    if (!isset($sessionTotalQuestionsCache[$sessionId])) {
        $qStmt = $pdo->prepare("
            SELECT COUNT(q.id) 
            FROM questions q 
            JOIN quiz_sessions s ON s.quiz_id = q.quiz_id 
            WHERE s.id = :session_id
        ");
        $qStmt->execute([':session_id' => $sessionId]);
        $sessionTotalQuestionsCache[$sessionId] = (int)$qStmt->fetchColumn();
    }
    $totalQuestions = $sessionTotalQuestionsCache[$sessionId];

    // Count answers: correct vs incorrect
    $ansStmt = $pdo->prepare("
        SELECT 
            COALESCE(SUM(CASE WHEN is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct_count,
            COALESCE(SUM(CASE WHEN is_correct = 0 THEN 1 ELSE 0 END), 0) AS incorrect_count
        FROM answers
        WHERE participant_id = :pid
    ");
    $ansStmt->execute([':pid' => $participantId]);
    $counts = $ansStmt->fetch(PDO::FETCH_ASSOC);

    $correctCount = (int)($counts['correct_count'] ?? 0);
    $incorrectCount = (int)($counts['incorrect_count'] ?? 0);
    $unansweredCount = max(0, $totalQuestions - ($correctCount + $incorrectCount));

    $accuracy = $totalQuestions > 0 
        ? round(($correctCount / $totalQuestions) * 100, 1) 
        : 0.0;

    return [
        'total_questions'  => $totalQuestions,
        'correct_count'    => $correctCount,
        'incorrect_count'  => $incorrectCount,
        'unanswered_count' => $unansweredCount,
        'accuracy'         => $accuracy,
    ];
}

/**
 * Format a participant database row into typed JSON contract
 */
function format_participant_row(array $row, ?array $stats = null): array {
    global $pdo;
    if ($stats === null && $pdo instanceof PDO && !empty($row['id']) && !empty($row['session_id'])) {
        $stats = compute_participant_statistics($pdo, (string)$row['id'], (string)$row['session_id']);
    }

    $statsData = $stats ?? [
        'total_questions'  => 0,
        'correct_count'    => 0,
        'incorrect_count'  => 0,
        'unanswered_count' => 0,
        'accuracy'         => 0.0,
    ];

    $skipped = [];
    if (!empty($row['skipped_questions'])) {
        $decoded = is_string($row['skipped_questions'])
            ? json_decode($row['skipped_questions'], true)
            : $row['skipped_questions'];
        if (is_array($decoded)) {
            $skipped = $decoded;
        }
    }

    $qStatus = new stdClass();
    if (!empty($row['question_status'])) {
        $decoded = is_string($row['question_status'])
            ? json_decode($row['question_status'], true)
            : $row['question_status'];
        if (is_array($decoded) && !empty($decoded)) {
            $qStatus = (object)$decoded;
        }
    }

    return [
        'id'                => (string)$row['id'],
        'session_id'        => (string)$row['session_id'],
        'student_id'        => $row['student_id'] !== null ? (string)$row['student_id'] : null,
        'display_name'      => (string)$row['display_name'],
        'student_full_name' => !empty($row['student_full_name']) ? (string)$row['student_full_name'] : null,
        'class_name'        => !empty($row['class_name']) ? (string)$row['class_name'] : null,
        'score'             => (int)($row['score'] ?? 0),
        'lives'             => (int)($row['lives'] ?? 3),
        'skipped_questions' => $skipped,
        'question_status'   => $qStatus,
        'current_progress'  => (int)($row['current_progress'] ?? 0),
        'violation_count'   => (int)($row['violation_count'] ?? 0),
        'is_completed'      => (bool)($row['is_completed'] ?? 0),
        'joined_at'         => (string)$row['joined_at'],
        'stats'             => $statsData,
        'total_correct'     => (int)$statsData['correct_count'],
        'total_incorrect'   => (int)$statsData['incorrect_count'],
        'total_unanswered'  => (int)$statsData['unanswered_count'],
        'accuracy'          => (float)$statsData['accuracy'],
    ];
}

try {
    // -------------------------------------------------------------------------
    // GET: Detail, Query by Session, or History
    // -------------------------------------------------------------------------
    if ($method === 'GET') {
        $id = sanitize_string($_GET['id'] ?? '');
        $sessionId = sanitize_string($_GET['session_id'] ?? '');
        $studentId = sanitize_string($_GET['student_id'] ?? '');
        $displayName = sanitize_string($_GET['display_name'] ?? '');
        $action = sanitize_string($_GET['action'] ?? '');
        $sessionIdsParam = $_GET['session_ids'] ?? null;
        $withDetails = !empty($_GET['details']) || !empty($_GET['with_quiz']);

        // 0. Teacher/Admin Student Attempt History (scoped strictly to teacher's quizzes/hosted sessions)
        if ($action === 'teacher_history') {
            $auth = require_role(['teacher', 'admin']);
            $userId = (string)($auth['sub'] ?? '');
            $userRole = (string)($auth['role'] ?? '');
            ensure_user_import_schema($pdo);

            $quizIdFilter = sanitize_string($_GET['quiz_id'] ?? '');
            $studentIdFilter = sanitize_string($_GET['student_id'] ?? '');
            $searchFilter = sanitize_string($_GET['search'] ?? '');

            // If filtering by specific quiz_id as teacher, enforce quiz ownership (or hosted session)
            if ($quizIdFilter !== '' && $userRole === 'teacher') {
                $qStmt = $pdo->prepare("SELECT teacher_id FROM quizzes WHERE id = :qid LIMIT 1");
                $qStmt->execute([':qid' => $quizIdFilter]);
                $qRow = $qStmt->fetch(PDO::FETCH_ASSOC);
                if (!$qRow) {
                    send_error_response('Kuis tidak ditemukan.', 404);
                }
                if ((string)$qRow['teacher_id'] !== $userId) {
                    $hStmt = $pdo->prepare("SELECT 1 FROM quiz_sessions WHERE quiz_id = :qid AND host_id = :uid LIMIT 1");
                    $hStmt->execute([':qid' => $quizIdFilter, ':uid' => $userId]);
                    if (!$hStmt->fetch()) {
                        send_error_response('Akses ditolak. Anda tidak memiliki izin memantau riwayat kuis ini.', 403);
                    }
                }
            }

            $where = ['1=1'];
            $params = [];

            if ($userRole === 'teacher') {
                $where[] = '(q.teacher_id = :auth_uid OR s.host_id = :auth_uid_host)';
                $params[':auth_uid'] = $userId;
                $params[':auth_uid_host'] = $userId;
            }
            if ($quizIdFilter !== '') {
                $where[] = 'q.id = :quiz_id';
                $params[':quiz_id'] = $quizIdFilter;
            }
            if ($studentIdFilter !== '') {
                $where[] = 'p.student_id = :student_id';
                $params[':student_id'] = $studentIdFilter;
            }
            if ($searchFilter !== '') {
                $like = '%' . $searchFilter . '%';
                $where[] = '(p.display_name LIKE :q1 OR pr.email LIKE :q2 OR pr.class_name LIKE :q3 OR q.title LIKE :q4 OR pr.full_name LIKE :q5)';
                $params[':q1'] = $like;
                $params[':q2'] = $like;
                $params[':q3'] = $like;
                $params[':q4'] = $like;
                $params[':q5'] = $like;
            }

            $whereSql = implode(' AND ', $where);
            $stmt = $pdo->prepare("
                SELECT
                    p.id AS participant_id,
                    p.session_id,
                    p.student_id,
                    p.display_name,
                    p.score,
                    p.violation_count,
                    p.is_completed,
                    p.joined_at,
                    pr.full_name AS student_full_name,
                    pr.email AS student_email,
                    pr.class_name AS class_name,
                    s.status AS session_status,
                    s.quiz_mode,
                    s.created_at AS session_created_at,
                    s.completed_at AS session_completed_at,
                    q.id AS quiz_id,
                    q.title AS quiz_title,
                    q.subject AS quiz_subject,
                    (SELECT COUNT(*) FROM questions qq WHERE qq.quiz_id = q.id) AS total_questions,
                    (SELECT COALESCE(SUM(CASE WHEN a.is_correct = 1 THEN 1 ELSE 0 END), 0) FROM answers a WHERE a.participant_id = p.id) AS correct_count,
                    (SELECT COALESCE(SUM(CASE WHEN a.is_correct = 0 THEN 1 ELSE 0 END), 0) FROM answers a WHERE a.participant_id = p.id) AS incorrect_count
                FROM participants p
                INNER JOIN quiz_sessions s ON p.session_id = s.id
                INNER JOIN quizzes q ON s.quiz_id = q.id
                LEFT JOIN profiles pr ON p.student_id = pr.id
                WHERE {$whereSql}
                ORDER BY p.joined_at DESC
                LIMIT 500
            ");
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $items = array_map(function (array $row): array {
                $totalQ = (int)($row['total_questions'] ?? 0);
                $correct = (int)($row['correct_count'] ?? 0);
                $incorrect = (int)($row['incorrect_count'] ?? 0);
                $unanswered = max(0, $totalQ - ($correct + $incorrect));
                $accuracy = $totalQ > 0 ? round(($correct / $totalQ) * 100, 1) : 0.0;

                return [
                    'participant_id'       => (string)$row['participant_id'],
                    'session_id'           => (string)$row['session_id'],
                    'quiz_id'              => (string)$row['quiz_id'],
                    'quiz_title'           => (string)$row['quiz_title'],
                    'quiz_subject'         => $row['quiz_subject'] !== null ? (string)$row['quiz_subject'] : null,
                    'quiz_mode'            => (string)($row['quiz_mode'] ?? 'serius'),
                    'session_status'       => (string)($row['session_status'] ?? 'lobby'),
                    'session_created_at'   => (string)$row['session_created_at'],
                    'session_completed_at' => $row['session_completed_at'] !== null ? (string)$row['session_completed_at'] : null,
                    'student_id'           => $row['student_id'] !== null ? (string)$row['student_id'] : null,
                    'display_name'         => (string)$row['display_name'],
                    'student_full_name'    => !empty($row['student_full_name']) ? (string)$row['student_full_name'] : null,
                    'student_email'        => $row['student_email'] !== null ? (string)$row['student_email'] : null,
                    'class_name'           => $row['class_name'] !== null ? (string)$row['class_name'] : null,
                    'student_type'         => !empty($row['student_id']) ? 'Akun Terdaftar' : 'Tamu',
                    'score'                => (int)($row['score'] ?? 0),
                    'is_completed'         => (bool)($row['is_completed'] ?? 0),
                    'violation_count'      => (int)($row['violation_count'] ?? 0),
                    'joined_at'            => (string)$row['joined_at'],
                    'total_questions'      => $totalQ,
                    'correct_count'        => $correct,
                    'incorrect_count'      => $incorrect,
                    'unanswered_count'     => $unanswered,
                    'accuracy'             => (float)$accuracy,
                ];
            }, $rows);

            send_success_response($items);
        }

        // 1. Participant with Quiz Details (for post-quiz summary & review)
        if ($id !== '' && $withDetails) {
            $hasCountdown = ensure_session_countdown_columns($pdo);
            $cSelect = $hasCountdown
                ? "s.countdown_started_at AS s_countdown_started_at,
                   s.countdown_expires_at AS s_countdown_expires_at,
                   s.countdown_duration AS s_countdown_duration,"
                : "NULL AS s_countdown_started_at,
                   NULL AS s_countdown_expires_at,
                   3 AS s_countdown_duration,";

            $stmt = $pdo->prepare("
                SELECT p.*,
                       pr.full_name AS student_full_name,
                       pr.class_name AS class_name,
                       s.id AS s_id, s.quiz_id AS s_quiz_id, s.host_id AS s_host_id,
                       s.status AS s_status, s.current_stage AS s_current_stage,
                       s.current_question_index AS s_current_question_index,
                       {$cSelect}
                       s.question_started_at AS s_question_started_at,
                       s.question_expires_at AS s_question_expires_at,
                       s.quiz_mode AS s_quiz_mode, s.lives_count AS s_lives_count,
                       s.show_final_result AS s_show_final_result,
                       s.show_leaderboard AS s_show_leaderboard,
                       s.show_correct_answer AS s_show_correct_answer,
                       s.show_answer_review AS s_show_answer_review,
                       s.show_question_result AS s_show_question_result,
                       s.show_explanation AS s_show_explanation,
                       s.show_score_per_question AS s_show_score_per_question,
                       s.show_question_statistics AS s_show_question_statistics,
                       s.anti_cheat_enabled AS s_anti_cheat_enabled,
                       s.fullscreen_required AS s_fullscreen_required,
                       s.auto_submit_on_violation AS s_auto_submit_on_violation,
                       s.created_at AS s_created_at, s.completed_at AS s_completed_at,
                       q.id AS q_id, q.title AS q_title, q.description AS q_description,
                       q.teacher_id AS q_teacher_id, q.pin_code AS q_pin_code,
                       q.duration_per_question AS q_duration_per_question,
                       q.thumbnail_url AS q_thumbnail_url
                FROM participants p
                LEFT JOIN profiles pr ON p.student_id = pr.id
                LEFT JOIN quiz_sessions s ON p.session_id = s.id
                LEFT JOIN quizzes q ON s.quiz_id = q.id
                WHERE p.id = :id
                LIMIT 1
            ");
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch();

            if (!$row) {
                send_error_response('Peserta kuis tidak ditemukan.', 404);
            }

            $partFormatted = format_participant_row($row);
            $partFormatted['quiz_sessions'] = [
                'id'                       => (string)$row['s_id'],
                'quiz_id'                  => (string)$row['s_quiz_id'],
                'host_id'                  => (string)$row['s_host_id'],
                'status'                   => (string)($row['s_status'] ?? 'lobby'),
                'current_stage'            => (string)($row['s_current_stage'] ?? 'waiting'),
                'current_question_index'   => (int)($row['s_current_question_index'] ?? -1),
                'countdown_started_at'     => !empty($row['s_countdown_started_at']) ? gmdate('Y-m-d\TH:i:s\Z', strtotime((string)$row['s_countdown_started_at'])) : null,
                'countdown_expires_at'     => !empty($row['s_countdown_expires_at']) ? gmdate('Y-m-d\TH:i:s\Z', strtotime((string)$row['s_countdown_expires_at'])) : null,
                'countdown_duration'       => (int)($row['s_countdown_duration'] ?? 3),
                'server_time'              => round(microtime(true) * 1000),
                'question_started_at'      => !empty($row['s_question_started_at']) ? gmdate('Y-m-d\TH:i:s\Z', strtotime((string)$row['s_question_started_at'])) : null,
                'question_expires_at'      => !empty($row['s_question_expires_at']) ? gmdate('Y-m-d\TH:i:s\Z', strtotime((string)$row['s_question_expires_at'])) : null,
                'quiz_mode'                => (string)($row['s_quiz_mode'] ?? 'serius'),
                'lives_count'              => (int)($row['s_lives_count'] ?? 3),
                'show_final_result'        => (bool)($row['s_show_final_result'] ?? 1),
                'show_leaderboard'         => (bool)($row['s_show_leaderboard'] ?? 1),
                'show_correct_answer'      => (bool)($row['s_show_correct_answer'] ?? 1),
                'show_answer_review'       => (bool)($row['s_show_answer_review'] ?? 1),
                'show_question_result'     => (bool)($row['s_show_question_result'] ?? 1),
                'show_explanation'         => (bool)($row['s_show_explanation'] ?? 1),
                'show_score_per_question'  => (bool)($row['s_show_score_per_question'] ?? 1),
                'show_question_statistics' => (bool)($row['s_show_question_statistics'] ?? 1),
                'anti_cheat_enabled'       => (bool)($row['s_anti_cheat_enabled'] ?? 0),
                'fullscreen_required'      => (bool)($row['s_fullscreen_required'] ?? 0),
                'auto_submit_on_violation' => (int)($row['s_auto_submit_on_violation'] ?? 3),
                'created_at'               => (string)$row['s_created_at'],
                'completed_at'             => $row['s_completed_at'] !== null ? (string)$row['s_completed_at'] : null,
                'quizzes'                  => [
                    'id'                    => (string)$row['q_id'],
                    'title'                 => (string)$row['q_title'],
                    'description'           => $row['q_description'] !== null ? (string)$row['q_description'] : null,
                    'teacher_id'            => (string)$row['q_teacher_id'],
                    'pin_code'              => (string)$row['q_pin_code'],
                    'duration_per_question' => (int)($row['q_duration_per_question'] ?? 30),
                    'thumbnail_url'         => $row['q_thumbnail_url'] !== null ? (string)$row['q_thumbnail_url'] : null,
                ],
            ];

            send_success_response($partFormatted);
        }

        // 2. Single Participant by ID
        if ($id !== '') {
            $stmt = $pdo->prepare("
                SELECT p.*, pr.full_name AS student_full_name, pr.class_name AS class_name
                FROM participants p
                LEFT JOIN profiles pr ON p.student_id = pr.id
                WHERE p.id = :id
                LIMIT 1
            ");
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch();

            if (!$row) {
                send_error_response('Peserta kuis tidak ditemukan.', 404);
            }

            send_success_response(format_participant_row($row));
        }

        // 3. Student Evaluation History (dashboard.tsx)
        if ($studentId !== '' && $action === 'history') {
            $auth = get_optional_auth();
            $authUserId = (string)($auth['sub'] ?? '');
            $authUserRole = (string)($auth['role'] ?? '');
            if ($authUserId === '' || ($authUserRole !== 'admin' && $authUserId !== $studentId)) {
                send_error_response('Otorisasi gagal: Anda tidak memiliki akses ke riwayat murid ini.', 403);
            }

            $stmt = $pdo->prepare("
                SELECT p.id, p.score, p.joined_at,
                       s.id AS session_id, s.completed_at,
                       s.show_final_result, s.show_answer_review,
                       q.id AS quiz_id, q.title AS quiz_title
                FROM participants p
                INNER JOIN quiz_sessions s ON p.session_id = s.id
                INNER JOIN quizzes q ON s.quiz_id = q.id
                WHERE p.student_id = :sid
                ORDER BY p.joined_at DESC
            ");
            $stmt->execute([':sid' => $studentId]);
            $historyRows = $stmt->fetchAll();

            $history = [];
            foreach ($historyRows as $h) {
                // Fetch answers count and correct answers
                $ansStmt = $pdo->prepare("SELECT id, is_correct FROM answers WHERE participant_id = :pid");
                $ansStmt->execute([':pid' => $h['id']]);
                $answers = $ansStmt->fetchAll();

                $history[] = [
                    'id'            => (string)$h['id'],
                    'score'         => (int)$h['score'],
                    'joined_at'     => (string)$h['joined_at'],
                    'quiz_sessions' => [
                        'id'                 => (string)$h['session_id'],
                        'completed_at'       => $h['completed_at'] !== null ? (string)$h['completed_at'] : null,
                        'show_final_result'  => (bool)$h['show_final_result'],
                        'show_answer_review' => (bool)$h['show_answer_review'],
                        'quizzes'            => [
                            'id'    => (string)$h['quiz_id'],
                            'title' => (string)$h['quiz_title'],
                        ],
                    ],
                    'answers'       => array_map(function($a) {
                        return [
                            'id'         => (string)$a['id'],
                            'is_correct' => (bool)$a['is_correct'],
                        ];
                    }, $answers),
                ];
            }

            send_success_response($history);
        }

        // 4. By Session ID & Display Name (maybeSingle)
        if ($sessionId !== '' && $displayName !== '') {
            $stmt = $pdo->prepare("
                SELECT p.*, pr.full_name AS student_full_name, pr.class_name AS class_name
                FROM participants p
                LEFT JOIN profiles pr ON p.student_id = pr.id
                WHERE p.session_id = :sid AND p.display_name = :dname 
                LIMIT 1
            ");
            $stmt->execute([':sid' => $sessionId, ':dname' => $displayName]);
            $row = $stmt->fetch();

            if (!$row) {
                send_success_response(null);
            }
            send_success_response(format_participant_row($row));
        }

        // 5. By Session ID & Student ID (maybeSingle)
        if ($sessionId !== '' && $studentId !== '') {
            $stmt = $pdo->prepare("
                SELECT p.*, pr.full_name AS student_full_name, pr.class_name AS class_name
                FROM participants p
                LEFT JOIN profiles pr ON p.student_id = pr.id
                WHERE p.session_id = :sid AND p.student_id = :stid 
                LIMIT 1
            ");
            $stmt->execute([':sid' => $sessionId, ':stid' => $studentId]);
            $row = $stmt->fetch();

            if (!$row) {
                send_success_response(null);
            }
            send_success_response(format_participant_row($row));
        }

        // 6. Bulk by Session IDs (ParticipantService.getParticipantsBySessionIds)
        if ($sessionIdsParam !== null) {
            $ids = is_array($sessionIdsParam)
                ? $sessionIdsParam
                : explode(',', (string)$sessionIdsParam);
            $cleanIds = array_values(array_filter(array_map('sanitize_string', $ids)));

            if (empty($cleanIds)) {
                send_success_response([]);
            }

            $placeholders = implode(',', array_fill(0, count($cleanIds), '?'));
            $stmt = $pdo->prepare("
                SELECT p.*, pr.full_name AS student_full_name, pr.class_name AS class_name
                FROM participants p
                LEFT JOIN profiles pr ON p.student_id = pr.id
                WHERE p.session_id IN ($placeholders)
                ORDER BY p.joined_at ASC
            ");
            $stmt->execute($cleanIds);
            $rows = $stmt->fetchAll();
            send_success_response(array_map('format_participant_row', $rows));
        }

        // 7. All participants for a session (Session lobby or leaderboard)
        if ($sessionId !== '') {
            $stmt = $pdo->prepare("
                SELECT p.*, pr.full_name AS student_full_name, pr.class_name AS class_name
                FROM participants p
                LEFT JOIN profiles pr ON p.student_id = pr.id
                WHERE p.session_id = :sid 
                ORDER BY p.score DESC, p.joined_at ASC
            ");
            $stmt->execute([':sid' => $sessionId]);
            $rows = $stmt->fetchAll();
            send_success_response(array_map('format_participant_row', $rows));
        }

        send_error_response('Parameter session_id, id, atau student_id wajib disertakan.', 400);
    }

    // -------------------------------------------------------------------------
    // POST: Join Session
    // -------------------------------------------------------------------------
    if ($method === 'POST') {
        $input = get_json_input();
        $sessionId = sanitize_string($input['session_id'] ?? '');
        $displayName = sanitize_string($input['display_name'] ?? '');
        $studentId = isset($input['student_id']) && $input['student_id'] !== ''
            ? sanitize_string((string)$input['student_id'])
            : null;

        if ($sessionId === '' || $displayName === '') {
            send_error_response('ID Sesi (session_id) dan nama tampilan (display_name) wajib diisi.', 400);
        }

        // ponytail: Security check & Guest participation policy enforcement (UAT-033)
        $auth = get_optional_auth();
        $authUserId = (string)($auth['sub'] ?? '');
        $authUserRole = (string)($auth['role'] ?? '');

        // Authenticated students always link to their real profile if client omitted student_id
        if ($studentId === null && $authUserId !== '' && $authUserRole === 'student') {
            $studentId = $authUserId;
        }

        // If client claims a student_id, verify auth token matches
        if ($studentId !== null) {
            if ($authUserId === '') {
                // Unauthenticated request claiming to be a student: demote to guest
                $studentId = null;
            } elseif ($authUserId !== $studentId && $authUserRole !== 'admin') {
                send_error_response('ID murid tidak valid atau tidak sesuai dengan token sesi.', 403);
            }
        }

        // If guest (student_id is null): strictly verify allow_guest_participants setting on server
        if ($studentId === null) {
            $guestStmt = $pdo->query("SELECT `value` FROM settings WHERE `key` = 'allow_guest_participants' LIMIT 1");
            $allowGuestVal = $guestStmt ? (string)$guestStmt->fetchColumn() : 'false';
            if ($allowGuestVal !== 'true') {
                send_error_response('Partisipan tamu dinonaktifkan oleh Administrator. Silakan masuk menggunakan akun murid.', 403);
            }
        }

        // 1. Verify session exists
        $sessStmt = $pdo->prepare("SELECT id, status, lives_count FROM quiz_sessions WHERE id = :sid LIMIT 1");
        $sessStmt->execute([':sid' => $sessionId]);
        $session = $sessStmt->fetch();

        if (!$session) {
            send_error_response('Sesi kuis tidak ditemukan.', 404);
        }

        if ($session['status'] === 'completed') {
            send_error_response('Sesi kuis telah berakhir dan tidak menerima peserta baru.', 400);
        }

        // 2. Check for duplicate display_name in the same session
        $dupStmt = $pdo->prepare("
            SELECT p.*, pr.full_name AS student_full_name, pr.class_name AS class_name
            FROM participants p
            LEFT JOIN profiles pr ON p.student_id = pr.id
            WHERE p.session_id = :sid AND p.display_name = :dname 
            LIMIT 1
        ");
        $dupStmt->execute([':sid' => $sessionId, ':dname' => $displayName]);
        $existingPart = $dupStmt->fetch();

        if ($existingPart) {
            // If the existing participant matches the student_id or guest is reconnecting
            if ($studentId !== null && $existingPart['student_id'] === $studentId) {
                send_success_response(format_participant_row($existingPart));
            }
            if ($studentId === null && $existingPart['student_id'] === null) {
                send_success_response(format_participant_row($existingPart));
            }

            // Conflict: display name is already taken in this lobby
            send_error_response([
                'message' => 'Nama tampilan sudah digunakan di lobby ini.',
                'code'    => '23505',
            ], 409);
        }

        // 3. Insert new participant (Server-authoritative defaults: never trust client score/lives/progress)
        $id = sanitize_string($input['id'] ?? generate_uuid());
        $score = 0;
        $lives = isset($session['lives_count']) ? max(0, (int)$session['lives_count']) : 3;
        $skippedQuestions = '[]';
        $questionStatus = '{}';
        $currentProgress = 0;
        $violationCount  = 0;
        $isCompleted     = 0;

        $insSql = "
            INSERT INTO participants (
                id, session_id, student_id, display_name, score, lives,
                skipped_questions, question_status, current_progress, violation_count,
                is_completed, joined_at
            ) VALUES (
                :id, :session_id, :student_id, :display_name, :score, :lives,
                :skipped_questions, :question_status, :current_progress, :violation_count,
                :is_completed, NOW()
            )
        ";

        $insStmt = $pdo->prepare($insSql);
        $insStmt->execute([
            ':id'                => $id,
            ':session_id'        => $sessionId,
            ':student_id'        => $studentId,
            ':display_name'      => $displayName,
            ':score'             => $score,
            ':lives'             => $lives,
            ':skipped_questions' => $skippedQuestions,
            ':question_status'   => $questionStatus,
            ':current_progress'  => $currentProgress,
            ':violation_count'   => $violationCount,
            ':is_completed'      => $isCompleted,
        ]);

        $selStmt = $pdo->prepare("
            SELECT p.*, pr.full_name AS student_full_name, pr.class_name AS class_name
            FROM participants p
            LEFT JOIN profiles pr ON p.student_id = pr.id
            WHERE p.id = :id
            LIMIT 1
        ");
        $selStmt->execute([':id' => $id]);
        $newPart = $selStmt->fetch();

        send_json_response(format_participant_row($newPart), 201);
    }

    // -------------------------------------------------------------------------
    // PUT/PATCH: Update Participant
    // -------------------------------------------------------------------------
    if ($method === 'PUT' || $method === 'PATCH') {
        $input = get_json_input();
        $id = sanitize_string($_GET['id'] ?? $input['id'] ?? '');

        if ($id === '') {
            send_error_response('ID peserta (id) wajib disertakan.', 400);
        }

        // Verify participant exists along with session host_id for authorization
        $chkStmt = $pdo->prepare("
            SELECT p.*, s.host_id AS s_host_id
            FROM participants p
            LEFT JOIN quiz_sessions s ON p.session_id = s.id
            WHERE p.id = :id
            LIMIT 1
        ");
        $chkStmt->execute([':id' => $id]);
        $existing = $chkStmt->fetch();

        if (!$existing) {
            send_error_response('Peserta kuis tidak ditemukan.', 404);
        }

        $auth = get_optional_auth();
        $authUserId = (string)($auth['sub'] ?? '');
        $authUserRole = (string)($auth['role'] ?? '');
        $isPrivileged = ($authUserRole === 'admin')
            || ($authUserRole === 'teacher' && (string)($existing['s_host_id'] ?? '') === $authUserId);

        // Enforce ownership for registered student participants
        if (!$isPrivileged && !empty($existing['student_id'])) {
            if ($authUserId === '') {
                send_error_response('Otentikasi diperlukan untuk memperbarui data peserta terdaftar.', 401);
            }
            if ((string)$existing['student_id'] !== $authUserId) {
                send_error_response('Akses ditolak. Anda tidak memiliki izin mengubah data peserta lain.', 403);
            }
        }

        // Reject attempts by non-privileged callers to tamper with server-authoritative fields
        $tamperedPrivileged = !$isPrivileged && (
            isset($input['score']) ||
            isset($input['lives']) ||
            array_key_exists('student_id', $input)
        );
        if ($tamperedPrivileged) {
            send_error_response('Akses ditolak. Skor, nyawa, dan identitas akun peserta hanya dikelola secara otomatis oleh server.', 403);
        }

        $fields = [];
        $params = [':id' => $id];

        if ($isPrivileged && isset($input['score'])) {
            $fields[] = "`score` = :score";
            $params[':score'] = (int)$input['score'];
        }

        if ($isPrivileged && isset($input['lives'])) {
            $fields[] = "`lives` = :lives";
            $params[':lives'] = (int)$input['lives'];
        }

        if ($isPrivileged && array_key_exists('student_id', $input)) {
            $fields[] = "`student_id` = :student_id";
            $params[':student_id'] = $input['student_id'] !== null ? sanitize_string((string)$input['student_id']) : null;
        }

        if ($isPrivileged && isset($input['display_name'])) {
            $fields[] = "`display_name` = :display_name";
            $params[':display_name'] = sanitize_string((string)$input['display_name']);
        }

        if (array_key_exists('skipped_questions', $input)) {
            $fields[] = "`skipped_questions` = :skipped_questions";
            $params[':skipped_questions'] = is_array($input['skipped_questions'])
                ? json_encode($input['skipped_questions'])
                : '[]';
        }

        if (array_key_exists('question_status', $input)) {
            $fields[] = "`question_status` = :question_status";
            $params[':question_status'] = (is_array($input['question_status']) || is_object($input['question_status']))
                ? json_encode($input['question_status'])
                : '{}';
        }

        if (isset($input['current_progress'])) {
            $fields[] = "`current_progress` = :current_progress";
            $params[':current_progress'] = max(0, (int)$input['current_progress']);
        }

        if (isset($input['violation_count'])) {
            $newViolationCount = (int)$input['violation_count'];
            $oldViolationCount = (int)($existing['violation_count'] ?? 0);
            // Non-privileged callers may only increment violation count, never reset/decrease it
            if ($isPrivileged || $newViolationCount > $oldViolationCount) {
                $fields[] = "`violation_count` = :violation_count";
                $params[':violation_count'] = $newViolationCount;
            }

            // Log confirmed violation to activity_logs for Admin audit & live telemetry
            if ($newViolationCount > $oldViolationCount) {
                try {
                    $reason = sanitize_string($input['violation_reason'] ?? $input['reason'] ?? 'Pelanggaran anti-cheat / keluar layar kuis');
                    $logStmt = $pdo->prepare("
                        INSERT INTO activity_logs (id, user_id, action, details, created_at)
                        VALUES (:lid, :luid, 'CHEAT_VIOLATION', :ldet, NOW())
                    ");
                    $logStmt->execute([
                        ':lid'  => generate_uuid(),
                        ':luid' => $existing['student_id'] !== null ? (string)$existing['student_id'] : null,
                        ':ldet' => "Peserta '{$existing['display_name']}' terkonfirmasi melakukan pelanggaran anti-cheat: {$reason} (Sesi: {$existing['session_id']}, Ke-{$newViolationCount})."
                    ]);
                } catch (\Throwable $e) {
                    error_log('Failed to log CHEAT_VIOLATION: ' . $e->getMessage());
                }
            }
        }

        if (isset($input['is_completed'])) {
            $wantCompleted = !empty($input['is_completed']) ? 1 : 0;
            // Non-privileged callers may only transition false -> true (finish/auto-submit)
            if ($isPrivileged || $wantCompleted === 1) {
                $fields[] = "`is_completed` = :is_completed";
                $params[':is_completed'] = $wantCompleted;
            }
        }

        if (!empty($fields)) {
            $sql = "UPDATE participants SET " . implode(', ', $fields) . " WHERE id = :id";
            $updStmt = $pdo->prepare($sql);
            $updStmt->execute($params);
        }

        $refStmt = $pdo->prepare("
            SELECT p.*, pr.full_name AS student_full_name, pr.class_name AS class_name
            FROM participants p
            LEFT JOIN profiles pr ON p.student_id = pr.id
            WHERE p.id = :id
            LIMIT 1
        ");
        $refStmt->execute([':id' => $id]);
        $updated = $refStmt->fetch();

        send_success_response(format_participant_row($updated));
    }

    // -------------------------------------------------------------------------
    // DELETE: Leave / Remove Participant (Requires Auth: Admin, Session Host, or Self)
    // -------------------------------------------------------------------------
    if ($method === 'DELETE') {
        $auth = require_auth();
        $authUserId = (string)($auth['sub'] ?? '');
        $authUserRole = (string)($auth['role'] ?? '');

        $id = sanitize_string($_GET['id'] ?? '');

        if ($id === '') {
            $input = get_json_input();
            $id = sanitize_string($input['id'] ?? '');
        }

        if ($id === '') {
            send_error_response('ID peserta (id) wajib disertakan.', 400);
        }

        $chkStmt = $pdo->prepare("
            SELECT p.id, p.student_id, s.host_id
            FROM participants p
            LEFT JOIN quiz_sessions s ON p.session_id = s.id
            WHERE p.id = :id
            LIMIT 1
        ");
        $chkStmt->execute([':id' => $id]);
        $targetPart = $chkStmt->fetch();

        if (!$targetPart) {
            send_error_response('Peserta kuis tidak ditemukan.', 404);
        }

        $canDelete = ($authUserRole === 'admin')
            || ($authUserRole === 'teacher' && (string)($targetPart['host_id'] ?? '') === $authUserId)
            || (!empty($targetPart['student_id']) && (string)$targetPart['student_id'] === $authUserId);

        if (!$canDelete) {
            send_error_response('Akses ditolak. Anda tidak memiliki izin untuk menghapus peserta ini.', 403);
        }

        $stmt = $pdo->prepare("DELETE FROM participants WHERE id = :id");
        $stmt->execute([':id' => $id]);

        send_success_response(['id' => $id, 'deleted' => true]);
    }

    send_error_response("Metode HTTP {$method} tidak didukung.", 405);

} catch (Throwable $t) {
    error_log("[SINESA_PARTICIPANT_API_ERROR] {$t->getMessage()} in {$t->getFile()}:{$t->getLine()}");
    send_error_response("Terjadi kesalahan pada pemrosesan peserta: {$t->getMessage()}", 500);
}
