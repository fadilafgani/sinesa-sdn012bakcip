<?php
/**
 * SINESA Runtime Idempotent Schema Guard for `password_resets` table.
 */

declare(strict_types=1);

function ensure_password_resets_schema(PDO $pdo): void {
    static $checked = false;
    if ($checked) {
        return;
    }
    $checked = true;

    try {
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS `password_resets` (
                `id` VARCHAR(36) NOT NULL,
                `user_id` VARCHAR(36) NOT NULL,
                `email` VARCHAR(255) NOT NULL,
                `role` ENUM('teacher','student') NOT NULL,
                `status` ENUM('pending','approved','used','expired','rejected') NOT NULL DEFAULT 'pending',
                `code_hash` VARCHAR(64) NULL,
                `attempts` INT NOT NULL DEFAULT 0,
                `max_attempts` INT NOT NULL DEFAULT 5,
                `requested_ip` VARCHAR(45) NULL,
                `approved_by` VARCHAR(36) NULL,
                `approved_at` DATETIME NULL,
                `expires_at` DATETIME NULL,
                `used_at` DATETIME NULL,
                `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (`id`),
                INDEX `idx_pr_user_status` (`user_id`, `status`),
                INDEX `idx_pr_email_status` (`email`, `status`),
                INDEX `idx_pr_created` (`created_at`),
                CONSTRAINT `fk_password_resets_user`
                    FOREIGN KEY (`user_id`) REFERENCES `profiles`(`id`) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        ");
    } catch (\Throwable $e) {
        error_log('[PASSWORD_RESET_SCHEMA_GUARD] ' . $e->getMessage());
    }
}
