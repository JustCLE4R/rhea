-- AlterTable
-- Additive only (D41): the previous release never reads or writes this column, so a rollback is safe.
ALTER TABLE `short_links` ADD COLUMN `previewCount` INTEGER NOT NULL DEFAULT 0;
