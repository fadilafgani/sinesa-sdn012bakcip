<?php
/**
 * SINESA Runtime Idempotent Schema Guard for User Import & Classes
 * Ensures `classes` table and `profiles` columns (`class_id`, `class_name`, `nisn`, `nip`)
 * exist without breaking legacy deployments.
 */

declare(strict_types=1);

/**
 * Ensure classes table and extended profile columns exist.
 * Idempotent and non-destructive.
 */
function ensure_user_import_schema(PDO $pdo): void {
    static $checked = false;
    if ($checked) {
        return;
    }
    $checked = true;

    try {
        // 1. Ensure `classes` table exists
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS `classes` (
                `id` VARCHAR(36) NOT NULL,
                `name` VARCHAR(50) NOT NULL,
                `grade_level` VARCHAR(20) NULL,
                `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`id`),
                UNIQUE KEY `uk_classes_name` (`name`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        ");

        // Seed default classes only when table is empty
        $cnt = (int)$pdo->query("SELECT COUNT(*) FROM `classes`")->fetchColumn();
        if ($cnt === 0) {
            $defaults = [
                ['cls-0000-0000-0000-00000000001a', '1A', '1'],
                ['cls-0000-0000-0000-00000000001b', '1B', '1'],
                ['cls-0000-0000-0000-00000000002a', '2A', '2'],
                ['cls-0000-0000-0000-00000000002b', '2B', '2'],
                ['cls-0000-0000-0000-00000000003a', '3A', '3'],
                ['cls-0000-0000-0000-00000000003b', '3B', '3'],
                ['cls-0000-0000-0000-00000000004a', '4A', '4'],
                ['cls-0000-0000-0000-00000000004b', '4B', '4'],
                ['cls-0000-0000-0000-00000000005a', '5A', '5'],
                ['cls-0000-0000-0000-00000000005b', '5B', '5'],
                ['cls-0000-0000-0000-00000000006a', '6A', '6'],
                ['cls-0000-0000-0000-00000000006b', '6B', '6'],
            ];
            $seedStmt = $pdo->prepare("INSERT IGNORE INTO `classes` (`id`, `name`, `grade_level`, `created_at`) VALUES (:id, :name, :grade, NOW())");
            foreach ($defaults as $d) {
                $seedStmt->execute([':id' => $d[0], ':name' => $d[1], ':grade' => $d[2]]);
            }
        }

        // 2. Ensure columns on `profiles`
        $colsStmt = $pdo->query("SHOW COLUMNS FROM `profiles`");
        $existing = [];
        if ($colsStmt) {
            foreach ($colsStmt->fetchAll(PDO::FETCH_ASSOC) as $c) {
                $existing[(string)$c['Field']] = strtolower((string)$c['Type']);
            }
        }

        $alters = [];
        if (!isset($existing['class_id'])) {
            $alters[] = "ADD COLUMN `class_id` VARCHAR(36) NULL AFTER `status`, ADD INDEX `idx_profiles_class_id` (`class_id`)";
        }
        if (!isset($existing['class_name'])) {
            $alters[] = "ADD COLUMN `class_name` VARCHAR(50) NULL AFTER `class_id`";
        }
        if (!isset($existing['nisn'])) {
            $alters[] = "ADD COLUMN `nisn` VARCHAR(100) NULL AFTER `class_name`, ADD INDEX `idx_profiles_nisn` (`nisn`)";
        } elseif ($existing['nisn'] !== 'varchar(100)') {
            $alters[] = "MODIFY COLUMN `nisn` VARCHAR(100) NULL";
        }
        if (!isset($existing['nip'])) {
            $alters[] = "ADD COLUMN `nip` VARCHAR(100) NULL AFTER `nisn`, ADD INDEX `idx_profiles_nip` (`nip`)";
        } elseif ($existing['nip'] !== 'varchar(100)') {
            $alters[] = "MODIFY COLUMN `nip` VARCHAR(100) NULL";
        }

        if (!empty($alters)) {
            $pdo->exec("ALTER TABLE `profiles` " . implode(', ', $alters));
        }
    } catch (\Throwable $e) {
        error_log('[USER_IMPORT_SCHEMA_GUARD] ' . $e->getMessage());
    }
}

/**
 * Fetch registered classes keyed by lowercase trimmed name.
 * @return array<string, array{id: string, name: string, grade_level: ?string}>
 */
function get_registered_classes_map(PDO $pdo): array {
    ensure_user_import_schema($pdo);
    $stmt = $pdo->query("SELECT id, name, grade_level FROM `classes` ORDER BY grade_level ASC, name ASC");
    $map = [];
    if ($stmt) {
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $key = strtolower(trim((string)$row['name']));
            $map[$key] = [
                'id'          => (string)$row['id'],
                'name'        => (string)$row['name'],
                'grade_level' => $row['grade_level'] !== null ? (string)$row['grade_level'] : null,
            ];
        }
    }
    return $map;
}
