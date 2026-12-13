-- CreateTable
CREATE TABLE "DccTaskItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "taskId" TEXT NOT NULL,
    "locationName" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "skuNumber" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "rackName" TEXT NOT NULL,
    "inventoryStatus" TEXT NOT NULL,
    "systemQty" REAL NOT NULL,
    "actualQty" REAL,
    "varianceQty" REAL,
    "itemNotes" TEXT,
    "isCounted" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DccTaskItem_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Task" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "templateId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "taskType" TEXT NOT NULL DEFAULT 'GENERAL',
    "divisionId" TEXT NOT NULL,
    "assignedTo" TEXT NOT NULL,
    "priority" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "dueAt" DATETIME NOT NULL,
    "proofPhotoPath" TEXT,
    "staffNotes" TEXT,
    "revisionNotes" TEXT,
    "completedAt" DATETIME,
    "approvedAt" DATETIME,
    "approvedBy" TEXT,
    "createdBy" TEXT NOT NULL,
    "updatedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Task_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "TaskTemplate" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Task_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "Division" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Task_assignedTo_fkey" FOREIGN KEY ("assignedTo") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Task_approvedBy_fkey" FOREIGN KEY ("approvedBy") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Task" ("approvedAt", "approvedBy", "assignedTo", "completedAt", "createdAt", "createdBy", "description", "divisionId", "dueAt", "id", "priority", "proofPhotoPath", "revisionNotes", "staffNotes", "status", "templateId", "title", "updatedAt", "updatedBy") SELECT "approvedAt", "approvedBy", "assignedTo", "completedAt", "createdAt", "createdBy", "description", "divisionId", "dueAt", "id", "priority", "proofPhotoPath", "revisionNotes", "staffNotes", "status", "templateId", "title", "updatedAt", "updatedBy" FROM "Task";
DROP TABLE "Task";
ALTER TABLE "new_Task" RENAME TO "Task";
CREATE INDEX "Task_divisionId_idx" ON "Task"("divisionId");
CREATE INDEX "Task_assignedTo_idx" ON "Task"("assignedTo");
CREATE INDEX "Task_status_idx" ON "Task"("status");
CREATE INDEX "Task_dueAt_idx" ON "Task"("dueAt");
CREATE INDEX "Task_templateId_idx" ON "Task"("templateId");
CREATE INDEX "Task_taskType_idx" ON "Task"("taskType");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "DccTaskItem_taskId_idx" ON "DccTaskItem"("taskId");

-- CreateIndex
CREATE INDEX "DccTaskItem_rackName_idx" ON "DccTaskItem"("rackName");

-- CreateIndex
CREATE INDEX "DccTaskItem_skuNumber_idx" ON "DccTaskItem"("skuNumber");
