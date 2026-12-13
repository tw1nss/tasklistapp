import { NextResponse } from "next/server";
import type { LeaderContext } from "@/lib/api-auth";
import { resolveDivisionScope } from "@/lib/api-auth";
import {
  addDaysToWibDate,
  formatWibDate,
  getWibDayRange,
} from "@/lib/date-time";
import { prisma } from "@/lib/prisma";

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface ReportDateRange {
  startDateStr: string;
  endDateStr: string;
  startDate: Date;
  endDate: Date;
}

export function formatLocalDateInput(date: Date): string {
  return formatWibDate(date);
}

export function parseReportDateRange(
  startParam?: string | null,
  endParam?: string | null
):
  | { ok: true; range: ReportDateRange }
  | { ok: false; response: NextResponse } {
  const defaultEndStr = formatWibDate();
  const defaultStartStr = addDaysToWibDate(defaultEndStr, -29);

  const startDateStr = startParam?.trim() || defaultStartStr;
  const endDateStr = endParam?.trim() || defaultEndStr;

  if (
    !DATE_ONLY_REGEX.test(startDateStr) ||
    !DATE_ONLY_REGEX.test(endDateStr)
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Format tanggal tidak valid. Gunakan format YYYY-MM-DD." },
        { status: 400 }
      ),
    };
  }

  const { startOfDay: startDate } = getWibDayRange(startDateStr);
  const { endOfDay: endDate } = getWibDayRange(endDateStr);

  if (
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDate.getTime()) ||
    startDate > endDate
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Rentang tanggal tidak valid (tanggal mulai melebihi akhir)." },
        { status: 400 }
      ),
    };
  }

  return {
    ok: true,
    range: {
      startDateStr,
      endDateStr,
      startDate,
      endDate,
    },
  };
}

export async function queryReportData(
  ctx: LeaderContext,
  params: {
    startDate?: string | null;
    endDate?: string | null;
    divisionId?: string | null;
    staffId?: string | null;
  }
) {
  const scope = resolveDivisionScope(ctx, params.divisionId);
  if (!scope.ok) return scope;

  const rangeResult = parseReportDateRange(params.startDate, params.endDate);
  if (!rangeResult.ok) return rangeResult;

  const { range } = rangeResult;
  const staffId = params.staffId?.trim() || undefined;

  // Jika leader non-ALL memfilter staffId spesifik, pastikan staff berada dalam divisinya
  if (staffId && !ctx.isAllDivisions) {
    const targetStaff = await prisma.user.findUnique({
      where: { id: staffId },
      select: { id: true, divisionId: true },
    });
    if (targetStaff && targetStaff.divisionId !== ctx.allowedDivisionId) {
      return {
        ok: false as const,
        response: NextResponse.json(
          {
            error:
              "Akses ditolak. Anda tidak dapat melihat rekap Staff lintas divisi.",
          },
          { status: 403 }
        ),
      };
    }
  }

  const divisionWhere = scope.divisionId
    ? { divisionId: scope.divisionId }
    : {};

  const [divisions, staffList, tasks] = await Promise.all([
    prisma.division.findMany({
      where: ctx.isAllDivisions
        ? undefined
        : { id: ctx.allowedDivisionId ?? "__none__" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.user.findMany({
      where: {
        ...divisionWhere,
      },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        username: true,
        role: true,
        divisionId: true,
        isActive: true,
        division: { select: { id: true, name: true } },
      },
    }),
    prisma.task.findMany({
      where: {
        ...divisionWhere,
        ...(staffId ? { assignedTo: staffId } : {}),
        OR: [
          {
            dueAt: {
              gte: range.startDate,
              lte: range.endDate,
            },
          },
          {
            createdAt: {
              gte: range.startDate,
              lte: range.endDate,
            },
          },
          {
            completedAt: {
              gte: range.startDate,
              lte: range.endDate,
            },
          },
          {
            approvedAt: {
              gte: range.startDate,
              lte: range.endDate,
            },
          },
        ],
      },
      orderBy: [{ approvedAt: "desc" }, { dueAt: "desc" }, { createdAt: "desc" }],
      include: {
        division: { select: { id: true, name: true } },
        assignee: {
          select: {
            id: true,
            name: true,
            username: true,
            role: true,
          },
        },
        approver: {
          select: { id: true, name: true },
        },
      },
    }),
  ]);

  const now = new Date();
  let approvedCount = 0;
  let onTimeCount = 0;
  let overdueCount = 0;
  let blockedCount = 0;

  const perStaffMap = new Map<
    string,
    {
      userId: string;
      name: string;
      username: string;
      divisionName: string;
      totalTasks: number;
      approvedCount: number;
      onTimeCount: number;
      overdueCount: number;
      inProgressOrPendingCount: number;
    }
  >();

  const detailedTasks = tasks.map((task) => {
    const isApproved = task.status === "APPROVED";
    const completionRef = task.completedAt ?? task.approvedAt;
    const isOnTime =
      isApproved &&
      completionRef !== null &&
      completionRef.getTime() <= task.dueAt.getTime();
    const isOverdue = !isApproved && task.dueAt.getTime() < now.getTime();

    if (isApproved) approvedCount += 1;
    if (isOnTime) onTimeCount += 1;
    if (isOverdue) overdueCount += 1;
    if (task.status === "BLOCKED") blockedCount += 1;

    const staffEntry = perStaffMap.get(task.assignedTo) ?? {
      userId: task.assignee.id,
      name: task.assignee.name,
      username: task.assignee.username,
      divisionName: task.division.name,
      totalTasks: 0,
      approvedCount: 0,
      onTimeCount: 0,
      overdueCount: 0,
      inProgressOrPendingCount: 0,
    };

    staffEntry.totalTasks += 1;
    if (isApproved) {
      staffEntry.approvedCount += 1;
    } else {
      staffEntry.inProgressOrPendingCount += 1;
    }
    if (isOnTime) staffEntry.onTimeCount += 1;
    if (isOverdue) staffEntry.overdueCount += 1;

    perStaffMap.set(task.assignedTo, staffEntry);

    return {
      id: task.id,
      title: task.title,
      divisionName: task.division.name,
      assigneeId: task.assignee.id,
      assigneeName: task.assignee.name,
      assigneeUsername: task.assignee.username,
      priority: task.priority,
      status: task.status,
      dueAt: task.dueAt.toISOString(),
      completedAt: task.completedAt ? task.completedAt.toISOString() : null,
      approvedAt: task.approvedAt ? task.approvedAt.toISOString() : null,
      approverName: task.approver?.name ?? null,
      staffNotes: task.staffNotes,
      revisionNotes: task.revisionNotes,
      isOnTime,
      isOverdue,
    };
  });

  const totalTasks = tasks.length;
  const completionRate =
    totalTasks > 0 ? Math.round((approvedCount / totalTasks) * 1000) / 10 : 0;
  const onTimeRate =
    approvedCount > 0
      ? Math.round((onTimeCount / approvedCount) * 1000) / 10
      : 0;

  const staffBreakdown = Array.from(perStaffMap.values())
    .map((item) => ({
      ...item,
      completionRate:
        item.totalTasks > 0
          ? Math.round((item.approvedCount / item.totalTasks) * 1000) / 10
          : 0,
      onTimeRate:
        item.approvedCount > 0
          ? Math.round((item.onTimeCount / item.approvedCount) * 1000) / 10
          : 0,
    }))
    .sort(
      (a, b) =>
        b.totalTasks - a.totalTasks || a.name.localeCompare(b.name)
    );

  return {
    ok: true as const,
    data: {
      filters: {
        startDate: range.startDateStr,
        endDate: range.endDateStr,
        divisionId: scope.divisionId ?? "",
        staffId: staffId ?? "",
      },
      summary: {
        totalTasks,
        approvedCount,
        pendingOrActiveCount: totalTasks - approvedCount,
        onTimeCount,
        overdueCount,
        blockedCount,
        completionRate,
        onTimeRate,
      },
      staffBreakdown,
      tasks: detailedTasks,
      divisions,
      staffOptions: staffList,
    },
  };
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  // Mitigasi CSV formula injection di Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

