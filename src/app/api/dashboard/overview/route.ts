import { NextRequest, NextResponse } from "next/server";
import { requireLeaderSpv, resolveDivisionScope } from "@/lib/api-auth";
import { computeDccSummary } from "@/lib/dcc-filters";
import { getWibDayRange } from "@/lib/date-time";
import { prisma } from "@/lib/prisma";
import { buildProofUrls, parseProofPaths } from "@/lib/proof-paths";

const ACTIVE_WORKLOAD_STATUSES = [
  "PENDING",
  "IN_PROGRESS",
  "BLOCKED",
  "REVISION",
] as const;

export async function GET(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const requestedDivId = request.nextUrl.searchParams.get("divisionId");
    const scope = resolveDivisionScope(ctx, requestedDivId);
    if (!scope.ok) return scope.response;

    const now = new Date();
    const { startOfDay, endOfDay } = getWibDayRange();

    const divisionWhere = scope.divisionId
      ? { divisionId: scope.divisionId }
      : {};

    const [
      divisions,
      allTasksInScope,
      reviewQueueRaw,
      blockedTasksRaw,
      activeStaff,
    ] = await Promise.all([
      prisma.division.findMany({
        where: ctx.isAllDivisions
          ? undefined
          : { id: ctx.allowedDivisionId ?? "__none__" },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      prisma.task.findMany({
        where: divisionWhere,
        select: {
          id: true,
          status: true,
          dueAt: true,
          createdAt: true,
          assignedTo: true,
        },
      }),
      prisma.task.findMany({
        where: {
          ...divisionWhere,
          status: "WAITING_REVIEW",
        },
        orderBy: [{ completedAt: "asc" }, { dueAt: "asc" }],
        include: {
          division: { select: { id: true, name: true } },
          assignee: {
            select: { id: true, name: true, username: true, role: true },
          },
          checklists: { orderBy: { id: "asc" } },
          dccItems: {
            orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
          },
        },
      }),
      prisma.task.findMany({
        where: {
          ...divisionWhere,
          status: "BLOCKED",
        },
        orderBy: [{ updatedAt: "desc" }],
        include: {
          division: { select: { id: true, name: true } },
          assignee: {
            select: { id: true, name: true, username: true, role: true },
          },
          checklists: { orderBy: { id: "asc" } },
          dccItems: {
            orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
          },
        },
      }),
      prisma.user.findMany({
        where: {
          ...divisionWhere,
          role: "STAFF",
          isActive: true,
        },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          username: true,
          division: { select: { id: true, name: true } },
        },
      }),
    ]);

    let totalToday = 0;
    let pending = 0;
    let inProgress = 0;
    let blocked = 0;
    let waitingReview = 0;
    let revision = 0;
    let overdue = 0;
    let approved = 0;

    const workloadMap = new Map<
      string,
      {
        pending: number;
        inProgress: number;
        blocked: number;
        revision: number;
        waitingReview: number;
        overdue: number;
      }
    >();

    for (const task of allTasksInScope) {
      const isDueToday = task.dueAt >= startOfDay && task.dueAt <= endOfDay;
      const isCreatedToday =
        task.createdAt >= startOfDay && task.createdAt <= endOfDay;
      if (isDueToday || isCreatedToday) {
        totalToday += 1;
      }

      const isOverdue = task.status !== "APPROVED" && task.dueAt < now;
      if (isOverdue) {
        overdue += 1;
      }

      switch (task.status) {
        case "PENDING":
          pending += 1;
          break;
        case "IN_PROGRESS":
          inProgress += 1;
          break;
        case "BLOCKED":
          blocked += 1;
          break;
        case "WAITING_REVIEW":
          waitingReview += 1;
          break;
        case "REVISION":
          revision += 1;
          break;
        case "APPROVED":
          approved += 1;
          break;
      }

      const entry = workloadMap.get(task.assignedTo) ?? {
        pending: 0,
        inProgress: 0,
        blocked: 0,
        revision: 0,
        waitingReview: 0,
        overdue: 0,
      };

      if (task.status === "PENDING") entry.pending += 1;
      if (task.status === "IN_PROGRESS") entry.inProgress += 1;
      if (task.status === "BLOCKED") entry.blocked += 1;
      if (task.status === "REVISION") entry.revision += 1;
      if (task.status === "WAITING_REVIEW") entry.waitingReview += 1;
      if (
        isOverdue &&
        (ACTIVE_WORKLOAD_STATUSES as readonly string[]).includes(task.status)
      ) {
        entry.overdue += 1;
      }

      workloadMap.set(task.assignedTo, entry);
    }

    const workload = activeStaff
      .map((staff) => {
        const counts = workloadMap.get(staff.id) ?? {
          pending: 0,
          inProgress: 0,
          blocked: 0,
          revision: 0,
          waitingReview: 0,
          overdue: 0,
        };
        const activeTotal =
          counts.pending +
          counts.inProgress +
          counts.blocked +
          counts.revision;
        return {
          userId: staff.id,
          name: staff.name,
          username: staff.username,
          divisionName: staff.division.name,
          activeTotal,
          ...counts,
        };
      })
      .sort((a, b) => b.activeTotal - a.activeTotal || a.name.localeCompare(b.name));

    const reviewQueue = reviewQueueRaw.map((task) => {
      const proofPaths = parseProofPaths(task.proofPhotoPath);
      const proofUrls = buildProofUrls(task.proofPhotoPath);
      return {
        ...task,
        isOverdue: task.dueAt < now,
        proofPaths,
        proofUrls,
        proofUrl: proofUrls[0] ?? null,
        dccSummary: computeDccSummary(task.dccItems),
      };
    });

    const blockedTasks = blockedTasksRaw.map((task) => {
      const proofPaths = parseProofPaths(task.proofPhotoPath);
      const proofUrls = buildProofUrls(task.proofPhotoPath);
      return {
        ...task,
        isOverdue: task.dueAt < now,
        proofPaths,
        proofUrls,
        proofUrl: proofUrls[0] ?? null,
        dccSummary: computeDccSummary(task.dccItems),
      };
    });

    return NextResponse.json({
      kpi: {
        totalToday,
        totalAll: allTasksInScope.length,
        pending,
        inProgress,
        blocked,
        waitingReview,
        revision,
        overdue,
        approved,
      },
      reviewQueue,
      blockedTasks,
      workload,
      divisions,
      serverNow: now.toISOString(),
    });
  } catch (error) {
    console.error("[GET /api/dashboard/overview] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat data analitik dashboard." },
      { status: 500 }
    );
  }
}

