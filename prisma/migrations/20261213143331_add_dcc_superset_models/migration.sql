-- CreateTable
CREATE TABLE "SupersetConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cookieHeader" TEXT NOT NULL DEFAULT '',
    "csrfToken" TEXT,
    "stockOnhandUrl" TEXT,
    "slocMasterUrl" TEXT,
    "msltcUrl" TEXT,
    "rackMasterUrl" TEXT,
    "lastSyncAt" DATETIME,
    "lastSyncStatus" TEXT,
    "updatedBy" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "StockOnhand" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "locationName" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "skuNumber" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "inventoryStatus" TEXT NOT NULL,
    "rackName" TEXT NOT NULL,
    "qty" REAL NOT NULL DEFAULT 0,
    "sloc" TEXT,
    "rawJson" TEXT NOT NULL DEFAULT '{}',
    "syncedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "SlocMaster" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slocCode" TEXT NOT NULL,
    "slocName" TEXT,
    "locationName" TEXT,
    "category" TEXT,
    "rawJson" TEXT NOT NULL DEFAULT '{}',
    "syncedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "MsltcItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "skuNumber" TEXT NOT NULL,
    "productName" TEXT,
    "locationName" TEXT,
    "rackName" TEXT,
    "expiredDate" TEXT,
    "remainingDays" INTEGER,
    "statusMsltc" TEXT,
    "qty" REAL NOT NULL DEFAULT 0,
    "rawJson" TEXT NOT NULL DEFAULT '{}',
    "syncedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "RackMaster" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rackName" TEXT NOT NULL,
    "zone" TEXT,
    "aisle" TEXT,
    "level" TEXT,
    "locationName" TEXT,
    "slocCode" TEXT,
    "rawJson" TEXT NOT NULL DEFAULT '{}',
    "syncedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "StockOnhand_skuNumber_idx" ON "StockOnhand"("skuNumber");

-- CreateIndex
CREATE INDEX "StockOnhand_rackName_idx" ON "StockOnhand"("rackName");

-- CreateIndex
CREATE INDEX "StockOnhand_locationName_idx" ON "StockOnhand"("locationName");

-- CreateIndex
CREATE INDEX "StockOnhand_inventoryStatus_idx" ON "StockOnhand"("inventoryStatus");

-- CreateIndex
CREATE INDEX "StockOnhand_qty_idx" ON "StockOnhand"("qty");

-- CreateIndex
CREATE INDEX "StockOnhand_sloc_idx" ON "StockOnhand"("sloc");

-- CreateIndex
CREATE INDEX "SlocMaster_slocCode_idx" ON "SlocMaster"("slocCode");

-- CreateIndex
CREATE INDEX "MsltcItem_skuNumber_idx" ON "MsltcItem"("skuNumber");

-- CreateIndex
CREATE INDEX "MsltcItem_rackName_idx" ON "MsltcItem"("rackName");

-- CreateIndex
CREATE INDEX "RackMaster_rackName_idx" ON "RackMaster"("rackName");

-- CreateIndex
CREATE INDEX "RackMaster_zone_idx" ON "RackMaster"("zone");

-- CreateIndex
CREATE INDEX "RackMaster_slocCode_idx" ON "RackMaster"("slocCode");
