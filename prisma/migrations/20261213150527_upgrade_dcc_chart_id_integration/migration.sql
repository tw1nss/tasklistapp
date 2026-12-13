/*
  Warnings:

  - You are about to drop the column `msltcUrl` on the `SupersetConfig` table. All the data in the column will be lost.
  - You are about to drop the column `rackMasterUrl` on the `SupersetConfig` table. All the data in the column will be lost.
  - You are about to drop the column `slocMasterUrl` on the `SupersetConfig` table. All the data in the column will be lost.
  - You are about to drop the column `stockOnhandUrl` on the `SupersetConfig` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "StockOnhand" ADD COLUMN "l1CategoryName" TEXT;
ALTER TABLE "StockOnhand" ADD COLUMN "sohLatestTimestamp" TEXT;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_SupersetConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "baseUrl" TEXT NOT NULL DEFAULT 'https://dash.astronauts.id',
    "cookieHeader" TEXT NOT NULL DEFAULT '',
    "csrfToken" TEXT,
    "stockOnhandChart" TEXT,
    "slocMasterChart" TEXT,
    "msltcChart" TEXT,
    "rackMasterChart" TEXT,
    "lastSyncAt" DATETIME,
    "lastSyncStatus" TEXT,
    "updatedBy" TEXT,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_SupersetConfig" ("cookieHeader", "csrfToken", "id", "lastSyncAt", "lastSyncStatus", "updatedAt", "updatedBy") SELECT "cookieHeader", "csrfToken", "id", "lastSyncAt", "lastSyncStatus", "updatedAt", "updatedBy" FROM "SupersetConfig";
DROP TABLE "SupersetConfig";
ALTER TABLE "new_SupersetConfig" RENAME TO "SupersetConfig";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "StockOnhand_l1CategoryName_idx" ON "StockOnhand"("l1CategoryName");
