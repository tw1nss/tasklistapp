import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireAllDivisions, requireLeaderSpv } from "@/lib/api-auth";
import { getWibDayRange } from "@/lib/date-time";
import { prisma } from "@/lib/prisma";

const DEFAULT_SOURCES = [
  "Stock Update Onhand",
  "Rack Master",
  "SLOC Master",
  "MSLTC",
];

function parsePositiveInt(raw: string | null, fallback: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const params = request.nextUrl.searchParams;

    // Filter Tab 1: SyncLog
    const triggerType = params.get("triggerType")?.trim() || "";
    const status = params.get("status")?.trim() || "";
    const sourceName = params.get("sourceName")?.trim() || "";
    const syncPage = parsePositiveInt(params.get("syncPage"), 1, 500);
    const syncPageSize = parsePositiveInt(params.get("syncPageSize"), 50, 100);

    // Filter Tab 2: TaskAuditLog
    const userId = params.get("userId")?.trim() || "";
    const q = params.get("q")?.trim() || "";
    const auditPage = parsePositiveInt(params.get("auditPage"), 1, 500);
    const auditPageSize = parsePositiveInt(params.get("auditPageSize"), 50, 100);

    const { startOfDay, endOfDay } = getWibDayRange();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    // Build SyncLog where
    const syncWhere: Prisma.SyncLogWhereInput = {};
    if (triggerType === "AUTO_30M" || triggerType === "MANUAL") {
      syncWhere.triggerType = triggerType;
    }
    if (
      status === "SUCCESS" ||
      status === "FAILED" ||
      status === "COOKIE_EXPIRED"
    ) {
      syncWhere.status = status;
    }
    if (sourceName) {
      syncWhere.sourceName = sourceName;
    }

    // Build TaskAuditLog where (wajib patuh divisiAkses!)
    const auditAnd: Prisma.TaskAuditLogWhereInput[] = [];
    if (!ctx.isAllDivisions) {
      auditAnd.push({
        task: {
          divisionId: ctx.allowedDivisionId ?? "__none__",
        },
      });
    }
    if (userId) {
      auditAnd.push({ actorId: userId });
    }
    if (q) {
      auditAnd.push({
        OR: [
          { notes: { contains: q } },
          { action: { contains: q } },
          { task: { title: { contains: q } } },
          { actor: { name: { contains: q } } },
          { actor: { username: { contains: q } } },
        ],
      });
    }
    const auditWhere: Prisma.TaskAuditLogWhereInput =
      auditAnd.length > 0 ? { AND: auditAnd } : {};

    const [
      config,
      lastAutoSyncLog,
      todaySuccessCount,
      todayFailedCount,
      oldSyncLogsCount,
      syncLogsTotal,
      syncLogs,
      distinctSources,
      auditLogsTotal,
      auditLogs,
      userOptions,
    ] = await Promise.all([
      prisma.supersetConfig.findFirst({
        orderBy: { updatedAt: "desc" },
        select: {
          autoSyncEnabled: true,
          autoSyncIntervalMinutes: true,
          lastSyncAt: true,
          nextAutoSyncAt: true,
          lastSyncStatus: true,
        },
      }),
      prisma.syncLog.findFirst({
        where: { triggerType: "AUTO_30M" },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, status: true },
      }),
      prisma.syncLog.count({
        where: {
          status: "SUCCESS",
          createdAt: { gte: startOfDay, lte: endOfDay },
        },
      }),
      prisma.syncLog.count({
        where: {
          status: { in: ["FAILED", "COOKIE_EXPIRED"] },
          createdAt: { gte: startOfDay, lte: endOfDay },
        },
      }),
      prisma.syncLog.count({
        where: {
          createdAt: { lt: thirtyDaysAgo },
        },
      }),
      prisma.syncLog.count({ where: syncWhere }),
      prisma.syncLog.findMany({
        where: syncWhere,
        orderBy: { createdAt: "desc" },
        skip: (syncPage - 1) * syncPageSize,
        take: syncPageSize,
      }),
      prisma.syncLog.findMany({
        distinct: ["sourceName"],
        select: { sourceName: true },
        orderBy: { sourceName: "asc" },
      }),
      prisma.taskAuditLog.count({ where: auditWhere }),
      prisma.taskAuditLog.findMany({
        where: auditWhere,
        orderBy: { createdAt: "desc" },
        skip: (auditPage - 1) * auditPageSize,
        take: auditPageSize,
        include: {
          actor: {
            select: {
              id: true,
              name: true,
              username: true,
              role: true,
            },
          },
          task: {
            select: {
              id: true,
              title: true,
              taskType: true,
              status: true,
              division: {
                select: { id: true, name: true },
              },
            },
          },
        },
      }),
      prisma.user.findMany({
        where: ctx.isAllDivisions
          ? undefined
          : { divisionId: ctx.allowedDivisionId ?? "__none__" },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          username: true,
          role: true,
        },
      }),
    ]);

    const sourceOptions = Array.from(
      new Set([
        ...DEFAULT_SOURCES,
        ...distinctSources.map((s) => s.sourceName).filter(Boolean),
      ])
    );

    return NextResponse.json({
      summary: {
        autoSyncEnabled: config?.autoSyncEnabled ?? true,
        autoSyncIntervalMinutes: config?.autoSyncIntervalMinutes ?? 30,
        lastAutoSyncAt: lastAutoSyncLog?.createdAt
          ? lastAutoSyncLog.createdAt.toISOString()
          : config?.lastSyncAt
            ? config.lastSyncAt.toISOString()
            : null,
        lastSyncAt: config?.lastSyncAt ? config.lastSyncAt.toISOString() : null,
        nextAutoSyncAt: config?.nextAutoSyncAt
          ? config.nextAutoSyncAt.toISOString()
          : null,
        lastSyncStatus: config?.lastSyncStatus ?? null,
        todaySuccessCount,
        todayFailedCount,
        oldSyncLogsCount,
      },
      syncLogs: {
        items: syncLogs.map((row) => ({
          ...row,
          createdAt: row.createdAt.toISOString(),
        })),
        total: syncLogsTotal,
        page: syncPage,
        pageSize: syncPageSize,
        totalPages: Math.max(1, Math.ceil(syncLogsTotal / syncPageSize)),
        sourceOptions,
      },
      auditLogs: {
        items: auditLogs.map((row) => ({
          id: row.id,
          taskId: row.taskId,
          action: row.action,
          notes: row.notes,
          createdAt: row.createdAt.toISOString(),
          actor: row.actor,
          task: row.task,
        })),
        total: auditLogsTotal,
        page: auditPage,
        pageSize: auditPageSize,
        totalPages: Math.max(1, Math.ceil(auditLogsTotal / auditPageSize)),
        userOptions,
      },
      canCleanOldLogs: ctx.isAllDivisions,
      serverNow: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[GET /api/dcc/logs] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat log sinkronisasi dan aktivitas." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const forbidden = requireAllDivisions(ctx);
    if (forbidden) return forbidden;

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const result = await prisma.syncLog.deleteMany({
      where: {
        createdAt: { lt: thirtyDaysAgo },
      },
    });

    return NextResponse.json({
      success: true,
      deletedCount: result.count,
      message:
        result.count > 0
          ? `${result.count} log sync lama (> 30 hari) berhasil dibersihkan.`
          : "Tidak ada log sync yang berusia lebih dari 30 hari.",
    });
  } catch (error) {
    console.error("[DELETE /api/dcc/logs] Error:", error);
    return NextResponse.json(
      { error: "Gagal membersihkan log sync lama." },
      { status: 500 }
    );
  }
}

