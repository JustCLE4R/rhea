-- CreateTable
CREATE TABLE `short_links` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(32) NOT NULL,
    `targetUrl` VARCHAR(2048) NOT NULL,
    `ownerTokenHash` CHAR(64) NOT NULL,
    `clientKey` CHAR(64) NOT NULL,
    `clickCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NULL,

    UNIQUE INDEX `short_links_code_key`(`code`),
    INDEX `short_links_expiresAt_idx`(`expiresAt`),
    INDEX `short_links_clientKey_createdAt_idx`(`clientKey`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

