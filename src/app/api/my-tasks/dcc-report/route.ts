import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireAuthenticatedUser } from "@/lib/api-auth";
import { addDaysToWibDate, formatWibDate } from "@/lib/date-time";
import { computeDurationSeconds } from "@/lib/duration";
import { prisma } from "@/lib/prisma";

const ALLOWED_STATUS_MODES = ["APPROVED", "WAITING_REVIEW", "ALL_DONE"] as const;
type ReportStatusMode = (typeof ALLOWED_STATUS_MODES)[number];

function isValidYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00+07:00`);
  return !Number.isNaN(parsed.getTime());
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const { user } = auth;
    const params = request.nextUrl.searchParams;

    const todayWib = formatWibDate(new Date());
    const defaultStartWib = addDaysToWibDate(todayWib, -6);

    const rawStart = params.get("startDate")?.trim() ?? "";
    const rawEnd = params.get("endDate")?.trim() ?? "";
    const allDates = params.get("allDates") === "1";
    const rackFilter = params.get("rack")?.trim() || "";
    const rawStatus = (params.get("status")?.trim() || "APPROVED") as string;

    const statusMode: ReportStatusMode = (
      ALLOWED_STATUS_MODES as readonly string[]
    ).includes(rawStatus)
      ? (rawStatus as ReportStatusMode)
      : "APPROVED";

    let startDateStr = allDates ? "" : rawStart || defaultStartWib;
    let endDateStr = allDates ? "" : rawEnd || todayWib;

    if (startDateStr && !isValidYmd(startDateStr)) {
      return NextResponse.json(
        { error: "Format tanggal mulai tidak valid (gunakan YYYY-MM-DD)." },
        { status: 400 }
      );
    }
    if (endDateStr && !isValidYmd(endDateStr)) {
      return NextResponse.json(
        { error: "Format tanggal selesai tidak valid (gunakan YYYY-MM-DD)." },
        { status: 400 }
      );
    }
    if (startDateStr && endDateStr && startDateStr > endDateStr) {
      const tmp = startDateStr;
      startDateStr = endDateStr;
      endDateStr = tmp;
    }

    // KEAMANAN KETAT: Staff HANYA dapat melihat data DCC milik session.userId sendiri
    const andConditions: Prisma.TaskWhereInput[] = [
      { taskType: "DCC" },
      { assignedTo: user.id },
    ];

    if (statusMode === "APPROVED") {
      andConditions.push({ status: "APPROVED" });
    } else if (statusMode === "WAITING_REVIEW") {
      andConditions.push({ status: "WAITING_REVIEW" });
    } else {
      andConditions.push({ status: { in: ["APPROVED", "WAITING_REVIEW"] } });
    }

    if (startDateStr || endDateStr) {
      const startBound = startDateStr
        ? new Date(`${startDateStr}T00:00:00+07:00`)
        : undefined;
      const endBound = endDateStr
        ? new Date(`${endDateStr}T23:59:59.999+07:00`)
        : undefined;

      const dateCond = {
        ...(startBound ? { gte: startBound } : {}),
        ...(endBound ? { lte: endBound } : {}),
      };

      andConditions.push({
        OR: [
          { approvedAt: dateCond },
          { completedAt: dateCond },
          { dueAt: dateCond },
        ],
      });
    }

    if (rackFilter) {
      andConditions.push({
        dccItems: {
          some: {
            OR: [
              { rackName: { contains: rackFilter } },
              { slocCode: { contains: rackFilter } },
            ],
          },
        },
      });
    }

    const [tasks, allUserRackRows] = await Promise.all([
      prisma.task.findMany({
        where: { AND: andConditions },
        orderBy: [
          { approvedAt: "desc" },
          { completedAt: "desc" },
          { dueAt: "desc" },
        ],
        include: {
          division: { select: { id: true, name: true } },
          assignee: { select: { id: true, name: true, username: true } },
          approver: { select: { id: true, name: true, username: true } },
          dccItems: {
            orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
          },
        },
      }),
      prisma.dccTaskItem.findMany({
        where: {
          task: {
            taskType: "DCC",
            assignedTo: user.id,
            status: { in: ["APPROVED", "WAITING_REVIEW"] },
          },
        },
        distinct: ["rackName"],
        select: { rackName: true },
        orderBy: { rackName: "asc" },
      }),
    ]);

    const rackFilterLower = rackFilter.toLowerCase();
    const uniqueRacks = new Set<string>();
    const uniqueTaskIds = new Set<string>();
    const measuredTaskDurations = new Map<
      string,
      { durationSeconds: number; skuCount: number }
    >();

    let totalSku = 0;
    let matchedSku = 0;
    let varianceSku = 0;
    let totalSystemQty = 0;
    let totalFisikGood = 0;
    let totalFisikBad = 0;
    let totalSales = 0;
    let totalActualQty = 0;
    let totalVarianceQty = 0;

    const flattenedItems = [];

    for (const task of tasks) {
      const taskEffectiveDuration =
        task.durationSeconds !== null && task.durationSeconds !== undefined
          ? task.durationSeconds
          : task.startedAt && (task.submittedAt || task.completedAt)
            ? computeDurationSeconds(
                task.startedAt,
                task.submittedAt ?? task.completedAt
              )
            : null;

      let matchedCountInTask = 0;

      for (const item of task.dccItems) {
        if (rackFilterLower) {
          const matchRack = item.rackName
            .toLowerCase()
            .includes(rackFilterLower);
          const matchSloc = (item.slocCode ?? "")
            .toLowerCase()
            .includes(rackFilterLower);
          if (!matchRack && !matchSloc) continue;
        }

        matchedCountInTask += 1;
        uniqueTaskIds.add(task.id);
        if (item.rackName.trim()) {
          uniqueRacks.add(item.rackName.trim());
        }

        const fisikGood = item.fisikGood ?? 0;
        const fisikBad = item.fisikBad ?? 0;
        const salesQty = item.salesQty ?? 0;
        const actualQty =
          item.actualQty !== null
            ? item.actualQty
            : item.fisikGood !== null
              ? round3(fisikGood + fisikBad + salesQty)
              : null;
        const varianceQty =
          item.varianceQty !== null
            ? item.varianceQty
            : actualQty !== null
              ? round3(actualQty - item.systemQty)
              : null;

        totalSku += 1;
        totalSystemQty += item.systemQty;
        totalFisikGood += fisikGood;
        totalFisikBad += fisikBad;
        totalSales += salesQty;

        if (actualQty !== null) {
          totalActualQty += actualQty;
        }
        if (varianceQty !== null) {
          totalVarianceQty += varianceQty;
          if (Math.abs(varianceQty) < 0.0001) {
            matchedSku += 1;
          } else {
            varianceSku += 1;
          }
        }

        flattenedItems.push({
          id: item.id,
          taskId: task.id,
          taskTitle: task.title,
          taskStatus: task.status,
          taskCreatedAt: task.createdAt.toISOString(),
          taskDueAt: task.dueAt.toISOString(),
          taskStartedAt: task.startedAt ? task.startedAt.toISOString() : null,
          taskSubmittedAt: task.submittedAt
            ? task.submittedAt.toISOString()
            : null,
          taskDurationSeconds: taskEffectiveDuration,
          taskCompletedAt: task.completedAt
            ? task.completedAt.toISOString()
            : null,
          taskApprovedAt: task.approvedAt
            ? task.approvedAt.toISOString()
            : null,
          approverName: task.approver?.name ?? null,
          divisionName: task.division.name,
          staffName: task.assignee.name,
          staffUsername: task.assignee.username,
          locationName: item.locationName,
          productId: item.productId,
          skuNumber: item.skuNumber,
          productName: item.productName,
          rackName: item.rackName,
          rackStorageName: item.rackStorageName,
          slocCode: item.slocCode,
          inventoryStatus: item.inventoryStatus,
          systemQty: item.systemQty,
          slocActualStatus: item.slocActualStatus,
          slocActualNote: item.slocActualNote,
          expiredDate: item.expiredDate,
          sisaMsltcDays: item.sisaMsltcDays,
          fisikGood: item.fisikGood,
          fisikBad: item.fisikBad,
          badReason: item.badReason,
          salesQty: item.salesQty,
          actualQty,
          varianceQty,
          labelBarcodeProduct: item.labelBarcodeProduct,
          labelSloc: item.labelSloc,
          itemNotes: item.itemNotes,
          isCounted: item.isCounted,
          countedAt: item.countedAt ? item.countedAt.toISOString() : null,
          updatedAt: item.updatedAt.toISOString(),
        });
      }

      if (matchedCountInTask > 0 && taskEffectiveDuration !== null) {
        measuredTaskDurations.set(task.id, {
          durationSeconds: taskEffectiveDuration,
          skuCount: matchedCountInTask,
        });
      }
    }

    let totalDurationSeconds = 0;
    let measuredTaskCount = 0;
    let measuredSkuCount = 0;
    for (const entry of measuredTaskDurations.values()) {
      totalDurationSeconds += entry.durationSeconds;
      measuredTaskCount += 1;
      measuredSkuCount += entry.skuCount;
    }

    return NextResponse.json({
      filters: {
        startDate: startDateStr,
        endDate: endDateStr,
        rack: rackFilter,
        status: statusMode,
      },
      staff: {
        id: user.id,
        name: user.name,
        username: user.username,
        divisionName: user.division.name,
      },
      summary: {
        totalTasks: uniqueTaskIds.size,
        totalRacks: uniqueRacks.size,
        totalSku,
        matchedSku,
        varianceSku,
        totalSystemQty: round3(totalSystemQty),
        totalFisikGood: round3(totalFisikGood),
        totalFisikBad: round3(totalFisikBad),
        totalSales: round3(totalSales),
        totalActualQty: round3(totalActualQty),
        totalVarianceQty: round3(totalVarianceQty),
        totalDurationSeconds: measuredTaskCount > 0 ? totalDurationSeconds : null,
        measuredTaskCount,
        avgTaskDurationSeconds:
          measuredTaskCount > 0
            ? Math.round(totalDurationSeconds / measuredTaskCount)
            : null,
        avgSkuDurationSeconds:
          measuredSkuCount > 0
            ? Math.round(totalDurationSeconds / measuredSkuCount)
            : null,
      },
      rackOptions: allUserRackRows.map((r) => r.rackName).filter(Boolean),
      items: flattenedItems,
    });
  } catch (error) {
    console.error("[GET /api/my-tasks/dcc-report] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat laporan DCC Anda." },
      { status: 500 }
    );
  }
}

