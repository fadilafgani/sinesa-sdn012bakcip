-- =========================================================================
-- Migration: Add `classes` table and `class_id`, `class_name`, `nisn`, `nip`
-- columns to `profiles` table for Excel Bulk User Import (SINESA)
-- Non-destructive & idempotent for MySQL 8.0+ and MariaDB
-- =========================================================================

SET @dbname = DATABASE();

-- 1. Create `classes` reference table if not exists
CREATE TABLE IF NOT EXISTS `classes` (
    `id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(50) NOT NULL,
    `grade_level` VARCHAR(20) NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_classes_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Seed standard elementary classes idempotently
INSERT IGNORE INTO `classes` (`id`, `name`, `grade_level`, `created_at`) VALUES
    ('cls-0000-0000-0000-00000000001a', '1A', '1', NOW()),
    ('cls-0000-0000-0000-00000000001b', '1B', '1', NOW()),
    ('cls-0000-0000-0000-00000000002a', '2A', '2', NOW()),
    ('cls-0000-0000-0000-00000000002b', '2B', '2', NOW()),
    ('cls-0000-0000-0000-00000000003a', '3A', '3', NOW()),
    ('cls-0000-0000-0000-00000000003b', '3B', '3', NOW()),
    ('cls-0000-0000-0000-00000000004a', '4A', '4', NOW()),
    ('cls-0000-0000-0000-00000000004b', '4B', '4', NOW()),
    ('cls-0000-0000-0000-00000000005a', '5A', '5', NOW()),
    ('cls-0000-0000-0000-00000000005b', '5B', '5', NOW()),
    ('cls-0000-0000-0000-00000000006a', '6A', '6', NOW()),
    ('cls-0000-0000-0000-00000000006b', '6B', '6', NOW());

-- 3. Add `class_id` column to `profiles` if not exists
SET @col_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = @dbname AND TABLE_NAME = 'profiles' AND COLUMN_NAME = 'class_id'
);
SET @sql = IF(@col_exists = 0,
    'ALTER TABLE `profiles` ADD COLUMN `class_id` VARCHAR(36) NULL AFTER `status`, ADD INDEX `idx_profiles_class_id` (`class_id`)',
    'SELECT "profiles.class_id already exists" AS info'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4. Add `class_name` column to `profiles` if not exists
SET @col_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = @dbname AND TABLE_NAME = 'profiles' AND COLUMN_NAME = 'class_name'
);
SET @sql = IF(@col_exists = 0,
    'ALTER TABLE `profiles` ADD COLUMN `class_name` VARCHAR(50) NULL AFTER `class_id`',
    'SELECT "profiles.class_name already exists" AS info'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 5. Add or widen `nisn` column to `profiles` (VARCHAR(100) NULL — no digit length limit)
SET @col_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = @dbname AND TABLE_NAME = 'profiles' AND COLUMN_NAME = 'nisn'
);
SET @sql = IF(@col_exists = 0,
    'ALTER TABLE `profiles` ADD COLUMN `nisn` VARCHAR(100) NULL AFTER `class_name`, ADD INDEX `idx_profiles_nisn` (`nisn`)',
    'ALTER TABLE `profiles` MODIFY COLUMN `nisn` VARCHAR(100) NULL'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 6. Add or widen `nip` column to `profiles` (VARCHAR(100) NULL — no digit length limit)
SET @col_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = @dbname AND TABLE_NAME = 'profiles' AND COLUMN_NAME = 'nip'
);
SET @sql = IF(@col_exists = 0,
    'ALTER TABLE `profiles` ADD COLUMN `nip` VARCHAR(100) NULL AFTER `nisn`, ADD INDEX `idx_profiles_nip` (`nip`)',
    'ALTER TABLE `profiles` MODIFY COLUMN `nip` VARCHAR(100) NULL'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
