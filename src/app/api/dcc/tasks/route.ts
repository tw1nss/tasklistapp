import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
  resolveDivisionScope,
} from "@/lib/api-auth";
import { DCC_DB_CHUNK_SIZE } from "@/lib/constants";
import {
  buildMsltcLookup,
  buildRackLookup,
  buildStockOnhandWhere,
  computeDccSummary,
  computeSisaMsltcDays,
  normalizeDateToYmd,
  resolveMsltcMeta,
  resolveRackMeta,
} from "@/lib/dcc-filters";
import { computeDurationSeconds } from "@/lib/duration";
import { prisma } from "@/lib/prisma";
import {
  createDccTasksSchema,
  taskStatusSchema,
} from "@/lib/validations";

function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

function parseWibDayBounds(dateYmd: string): { start: Date; end: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) return null;
  const start = new Date(`${dateYmd}T00:00:00+07:00`);
  const end = new Date(`${dateYmd}T23:59:59.999+07:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return { start, end };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const params = request.nextUrl.searchParams;

    const scope = resolveDivisionScope(ctx, params.get("divisionId"));
    if (!scope.ok) return scope.response;

    const assignedTo = params.get("assignedTo")?.trim() || "";
    const statusRaw = params.get("status")?.trim() || "";
    const rackFilter = params.get("rack")?.trim() || "";
    const zoneFilter = params.get("zone")?.trim() || "";
    const dateFilter = params.get("date")?.trim() || "";
    const q = params.get("q")?.trim() || "";

    const parsedStatus =
      statusRaw && statusRaw !== "ALL"
        ? taskStatusSchema.safeParse(statusRaw)
        : null;
    if (parsedStatus && !parsedStatus.success) {
      return NextResponse.json(
        { error: "Filter status tugas DCC tidak valid." },
        { status: 400 }
      );
    }

    const andConditions: Prisma.TaskWhereInput[] = [{ taskType: "DCC" }];
    if (scope.divisionId) {
      andConditions.push({ divisionId: scope.divisionId });
    }
    if (assignedTo) {
      andConditions.push({ assignedTo });
    }
    if (parsedStatus?.success) {
      andConditions.push({ status: parsedStatus.data });
    }
    if (rackFilter) {
      andConditions.push({
        OR: [
          { title: { contains: rackFilter } },
          { dccItems: { some: { rackName: { contains: rackFilter } } } },
        ],
      });
    }
    if (zoneFilter) {
      const racksInZone = await prisma.rackMaster.findMany({
        where: { zone: zoneFilter },
        select: { rackName: true },
      });
      const rackNames = Array.from(
        new Set(racksInZone.map((r) => r.rackName).filter(Boolean))
      );
      if (rackNames.length === 0) {
        andConditions.push({ id: "__no_match__" });
      } else {
        andConditions.push({
          dccItems: { some: { rackName: { in: rackNames } } },
        });
      }
    }
    if (dateFilter) {
      const bounds = parseWibDayBounds(dateFilter);
      if (bounds) {
        andConditions.push({
          OR: [
            { dueAt: { gte: bounds.start, lte: bounds.end } },
            { createdAt: { gte: bounds.start, lte: bounds.end } },
          ],
        });
      }
    }
    if (q) {
      andConditions.push({
        OR: [
          { title: { contains: q } },
          { description: { contains: q } },
          { assignee: { name: { contains: q } } },
          {
            dccItems: {
              some: {
                OR: [
                  { rackName: { contains: q } },
                  { skuNumber: { contains: q } },
                  { productName: { contains: q } },
                  { slocCode: { contains: q } },
                ],
              },
            },
          },
        ],
      });
    }

    const baseDivisionWhere: Prisma.TaskWhereInput = {
      taskType: "DCC",
      ...(ctx.isAllDivisions
        ? {}
        : { divisionId: ctx.allowedDivisionId ?? "__none__" }),
    };

    const [tasksRaw, allScopeAssigneesRaw, divisions, distinctZones] =
      await Promise.all([
        prisma.task.findMany({
          where: { AND: andConditions },
          orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
          include: {
            division: { select: { id: true, name: true } },
            assignee: {
              select: {
                id: true,
                name: true,
                username: true,
                role: true,
                divisionId: true,
              },
            },
            dccItems: {
              orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
            },
            _count: { select: { auditLogs: true } },
          },
        }),
        prisma.task.findMany({
          where: baseDivisionWhere,
          distinct: ["assignedTo"],
          select: {
            assignee: {
              select: {
                id: true,
                name: true,
                username: true,
                division: { select: { name: true } },
              },
            },
          },
        }),
        prisma.division.findMany({
          where: ctx.isAllDivisions
            ? undefined
            : { id: ctx.allowedDivisionId ?? "__none__" },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        }),
        prisma.rackMaster.findMany({
          where: { zone: { not: null } },
          distinct: ["zone"],
          select: { zone: true },
          orderBy: { zone: "asc" },
        }),
      ]);

    const now = new Date();
    const globalRacks = new Set<string>();
    let totalSku = 0;
    let notStartedCount = 0;
    let inProgressCount = 0;
    let waitingReviewCount = 0;
    let approvedCount = 0;
    let totalVarianceItems = 0;
    let globalDurationSeconds = 0;
    let globalMeasuredTasks = 0;
    let globalMeasuredSkus = 0;

    const staffMap = new Map<
      string,
      {
        userId: string;
        name: string;
        username: string;
        divisionId: string;
        divisionName: string;
        taskCount: number;
        racks: Set<string>;
        skuCount: number;
        countedSkuCount: number;
        completedTaskCount: number;
        pendingCount: number;
        inProgressCount: number;
        blockedCount: number;
        waitingReviewCount: number;
        revisionCount: number;
        approvedCount: number;
        varianceItems: number;
        totalDurationSeconds: number;
        measuredTaskCount: number;
        measuredSkuCount: number;
      }
    >();

    const formattedTasks = tasksRaw.map((task) => {
      const dccSummary = computeDccSummary(task.dccItems);
      const taskRacks = Array.from(
        new Set(task.dccItems.map((i) => i.rackName).filter(Boolean))
      );
      for (const r of taskRacks) globalRacks.add(r);

      totalSku += dccSummary.totalItems;
      totalVarianceItems += dccSummary.varianceItems;

      if (task.status === "PENDING") notStartedCount += 1;
      else if (task.status === "WAITING_REVIEW") waitingReviewCount += 1;
      else if (task.status === "APPROVED") approvedCount += 1;
      else inProgressCount += 1;

      const effectiveDurationSeconds =
        task.durationSeconds !== null && task.durationSeconds !== undefined
          ? task.durationSeconds
          : task.startedAt && (task.submittedAt || task.completedAt)
            ? computeDurationSeconds(
                task.startedAt,
                task.submittedAt ?? task.completedAt
              )
            : null;

      if (
        effectiveDurationSeconds !== null &&
        (task.status === "WAITING_REVIEW" || task.status === "APPROVED")
      ) {
        globalDurationSeconds += effectiveDurationSeconds;
        globalMeasuredTasks += 1;
        globalMeasuredSkus += dccSummary.totalItems;
      }

      const staffEntry = staffMap.get(task.assignee.id) ?? {
        userId: task.assignee.id,
        name: task.assignee.name,
        username: task.assignee.username,
        divisionId: task.division.id,
        divisionName: task.division.name,
        taskCount: 0,
        racks: new Set<string>(),
        skuCount: 0,
        countedSkuCount: 0,
        completedTaskCount: 0,
        pendingCount: 0,
        inProgressCount: 0,
        blockedCount: 0,
        waitingReviewCount: 0,
        revisionCount: 0,
        approvedCount: 0,
        varianceItems: 0,
        totalDurationSeconds: 0,
        measuredTaskCount: 0,
        measuredSkuCount: 0,
      };

      staffEntry.taskCount += 1;
      for (const r of taskRacks) staffEntry.racks.add(r);
      staffEntry.skuCount += dccSummary.totalItems;
      staffEntry.countedSkuCount += dccSummary.countedItems;
      staffEntry.varianceItems += dccSummary.varianceItems;

      if (
        effectiveDurationSeconds !== null &&
        (task.status === "WAITING_REVIEW" || task.status === "APPROVED")
      ) {
        staffEntry.totalDurationSeconds += effectiveDurationSeconds;
        staffEntry.measuredTaskCount += 1;
        staffEntry.measuredSkuCount += dccSummary.totalItems;
      }

      if (task.status === "PENDING") staffEntry.pendingCount += 1;
      else if (task.status === "IN_PROGRESS") staffEntry.inProgressCount += 1;
      else if (task.status === "BLOCKED") staffEntry.blockedCount += 1;
      else if (task.status === "WAITING_REVIEW") {
        staffEntry.waitingReviewCount += 1;
        staffEntry.completedTaskCount += 1;
      } else if (task.status === "REVISION") staffEntry.revisionCount += 1;
      else if (task.status === "APPROVED") {
        staffEntry.approvedCount += 1;
        staffEntry.completedTaskCount += 1;
      }

      staffMap.set(task.assignee.id, staffEntry);

      return {
        ...task,
        durationSeconds: effectiveDurationSeconds,
        isOverdue: task.status !== "APPROVED" && task.dueAt < now,
        uniqueRacks: taskRacks,
        dccSummary,
      };
    });

    const staffGroups = Array.from(staffMap.values())
      .map((entry) => ({
        userId: entry.userId,
        name: entry.name,
        username: entry.username,
        divisionId: entry.divisionId,
        divisionName: entry.divisionName,
        taskCount: entry.taskCount,
        rackCount: entry.racks.size,
        skuCount: entry.skuCount,
        countedSkuCount: entry.countedSkuCount,
        completedTaskCount: entry.completedTaskCount,
        pendingCount: entry.pendingCount,
        inProgressCount: entry.inProgressCount,
        blockedCount: entry.blockedCount,
        waitingReviewCount: entry.waitingReviewCount,
        revisionCount: entry.revisionCount,
        approvedCount: entry.approvedCount,
        varianceItems: entry.varianceItems,
        totalDurationSeconds: entry.totalDurationSeconds,
        measuredTaskCount: entry.measuredTaskCount,
        avgTaskDurationSeconds:
          entry.measuredTaskCount > 0
            ? Math.round(entry.totalDurationSeconds / entry.measuredTaskCount)
            : null,
        avgSkuDurationSeconds:
          entry.measuredSkuCount > 0
            ? Math.round(entry.totalDurationSeconds / entry.measuredSkuCount)
            : null,
        progressPct:
          entry.taskCount > 0
            ? Math.round((entry.completedTaskCount / entry.taskCount) * 100)
            : 0,
      }))
      .sort(
        (a, b) =>
          b.taskCount - a.taskCount || a.name.localeCompare(b.name, "id")
      );

    const staffOptions = allScopeAssigneesRaw
      .map((row) => ({
        id: row.assignee.id,
        name: row.assignee.name,
        username: row.assignee.username,
        divisionName: row.assignee.division.name,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "id"));

    return NextResponse.json({
      summary: {
        totalTasks: formattedTasks.length,
        totalSku,
        totalUniqueRacks: globalRacks.size,
        notStartedCount,
        inProgressCount,
        waitingReviewCount,
        approvedCount,
        totalVarianceItems,
        totalDurationSeconds: globalDurationSeconds,
        measuredTaskCount: globalMeasuredTasks,
        avgTaskDurationSeconds:
          globalMeasuredTasks > 0
            ? Math.round(globalDurationSeconds / globalMeasuredTasks)
            : null,
        avgSkuDurationSeconds:
          globalMeasuredSkus > 0
            ? Math.round(globalDurationSeconds / globalMeasuredSkus)
            : null,
      },
      staffGroups,
      tasks: formattedTasks,
      filterOptions: {
        staffOptions,
        divisions,
        zones: distinctZones
          .map((z) => z.zone)
          .filter((z): z is string => Boolean(z)),
      },
    });
  } catch (error) {
    console.error("[GET /api/dcc/tasks] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat daftar tugas DCC." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = createDccTasksSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Data pembuatan tugas DCC tidak valid.",
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const divForbidden = assertDivisionAccess(ctx, input.divisionId);
    if (divForbidden) return divForbidden;

    const division = await prisma.division.findUnique({
      where: { id: input.divisionId },
      select: { id: true, name: true },
    });

    if (!division) {
      return NextResponse.json(
        { error: "Divisi yang dipilih tidak ditemukan." },
        { status: 404 }
      );
    }

    // Validasi daftar PIC aktif dalam divisi yang sama
    const requestedPicIds =
      input.mode === "SPLIT_BY_RACK" &&
      input.assigneeIds &&
      input.assigneeIds.length > 0
        ? Array.from(new Set(input.assigneeIds))
        : input.assignedTo
          ? [input.assignedTo]
          : input.assigneeIds?.slice(0, 1) ?? [];

    if (requestedPicIds.length === 0) {
      return NextResponse.json(
        { error: "Pilih minimal 1 PIC untuk tugas DCC." },
        { status: 400 }
      );
    }

    const picUsers = await prisma.user.findMany({
      where: {
        id: { in: requestedPicIds },
      },
      select: {
        id: true,
        name: true,
        username: true,
        divisionId: true,
        isActive: true,
      },
    });

    if (picUsers.length !== requestedPicIds.length) {
      return NextResponse.json(
        { error: "Sebagian PIC yang dipilih tidak ditemukan." },
        { status: 404 }
      );
    }

    for (const pic of picUsers) {
      if (!pic.isActive) {
        return NextResponse.json(
          { error: `PIC "${pic.name}" sedang nonaktif. Pilih user aktif.` },
          { status: 400 }
        );
      }
      if (pic.divisionId !== input.divisionId) {
        return NextResponse.json(
          {
            error: `PIC "${pic.name}" bukan berasal dari divisi ${division.name}.`,
          },
          { status: 400 }
        );
      }
    }

    const picById = new Map(picUsers.map((u) => [u.id, u]));
    const orderedPics = requestedPicIds.map((id) => picById.get(id)!);

    // Ambil SELURUH baris StockOnhand sesuai mode sumber (UNLIMITED, chunked IN query agar aman di SQLite)
    let totalMatched = 0;
    let stockRows: Awaited<ReturnType<typeof prisma.stockOnhand.findMany>> = [];

    if (input.source === "selected") {
      const uniqueIds = Array.from(new Set(input.stockOnhandIds ?? []));
      const idChunks = chunkArray(uniqueIds, DCC_DB_CHUNK_SIZE);
      const fetched: typeof stockRows = [];
      for (const idChunk of idChunks) {
        const part = await prisma.stockOnhand.findMany({
          where: { id: { in: idChunk } },
        });
        fetched.push(...part);
      }
      fetched.sort(
        (a, b) =>
          a.rackName.localeCompare(b.rackName) ||
          a.skuNumber.localeCompare(b.skuNumber)
      );
      stockRows = fetched;
      totalMatched = stockRows.length;
    } else {
      const where = await buildStockOnhandWhere(input.filters ?? {});
      stockRows = await prisma.stockOnhand.findMany({
        where,
        orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
      });
      totalMatched = stockRows.length;
    }

    if (stockRows.length === 0) {
      return NextResponse.json(
        {
          error:
            "Tidak ada baris Stock Onhand yang cocok untuk dijadikan tugas DCC.",
        },
        { status: 400 }
      );
    }

    const dueAt = new Date(input.dueAt);
    const baseTitle = input.title?.trim() || "";

    // Ambil metadata RackMaster & MsltcItem secara chunked agar tidak terkena SQLITE_MAX_VARIABLE_NUMBER
    const uniqueRackNames = Array.from(
      new Set(stockRows.map((r) => r.rackName).filter(Boolean))
    );
    const uniqueSkuNumbers = Array.from(
      new Set(stockRows.map((r) => r.skuNumber).filter(Boolean))
    );

    const matchedRacks: {
      rackName: string;
      locationName: string | null;
      slocCode: string | null;
      zone: string | null;
      aisle: string | null;
      level: string | null;
      rackStorageName: string | null;
      rawJson: string;
    }[] = [];

    for (const rackChunk of chunkArray(uniqueRackNames, DCC_DB_CHUNK_SIZE)) {
      const part = await prisma.rackMaster.findMany({
        where: { rackName: { in: rackChunk } },
        select: {
          rackName: true,
          locationName: true,
          slocCode: true,
          zone: true,
          aisle: true,
          level: true,
          rackStorageName: true,
          rawJson: true,
        },
      });
      matchedRacks.push(...part);
    }

    const matchedMsltc: {
      skuNumber: string;
      rackName: string | null;
      expiredDate: string | null;
      remainingDays: number | null;
      statusMsltc: string | null;
    }[] = [];

    for (const skuChunk of chunkArray(uniqueSkuNumbers, DCC_DB_CHUNK_SIZE)) {
      const part = await prisma.msltcItem.findMany({
        where: { skuNumber: { in: skuChunk } },
        select: {
          skuNumber: true,
          rackName: true,
          expiredDate: true,
          remainingDays: true,
          statusMsltc: true,
        },
      });
      matchedMsltc.push(...part);
    }

    const rackLookup = buildRackLookup(matchedRacks);
    const msltcLookup = buildMsltcLookup(matchedMsltc);

    // Susun grup tugas: 1 tugas gabungan atau 1 tugas per rackName unik
    const taskGroups: {
      id: string;
      title: string;
      assignee: (typeof orderedPics)[number];
      items: typeof stockRows;
      rackLabel: string;
    }[] = [];

    if (input.mode === "SINGLE") {
      const uniqueRacks = Array.from(
        new Set(stockRows.map((r) => r.rackName || "(Tanpa Rack)"))
      );
      const rackSummary =
        uniqueRacks.length === 1
          ? uniqueRacks[0]
          : `${uniqueRacks.length} Rack`;
      const computedTitle = baseTitle
        ? `${baseTitle} (${stockRows.length} SKU)`
        : `DCC Cycle Count — ${rackSummary} (${stockRows.length} SKU)`;

      taskGroups.push({
        id: randomUUID(),
        title: computedTitle,
        assignee: orderedPics[0],
        items: stockRows,
        rackLabel: rackSummary,
      });
    } else {
      const byRack = new Map<string, typeof stockRows>();
      for (const row of stockRows) {
        const key = row.rackName.trim() || "(Tanpa Rack)";
        const list = byRack.get(key) ?? [];
        list.push(row);
        byRack.set(key, list);
      }

      let idx = 0;
      for (const [rackKey, items] of byRack.entries()) {
        const assignee = orderedPics[idx % orderedPics.length];
        const computedTitle = baseTitle
          ? `${baseTitle} — ${rackKey} (${items.length} SKU)`
          : `DCC Rack ${rackKey} (${items.length} SKU)`;

        taskGroups.push({
          id: randomUUID(),
          title: computedTitle,
          assignee,
          items,
          rackLabel: rackKey,
        });
        idx += 1;
      }
    }

    // Siapkan payload datar untuk batch createMany per chunk (350 baris) agar sangat cepat & hemat RAM di SQLite WAL
    const tasksToInsert: Prisma.TaskCreateManyInput[] = [];
    const dccItemsToInsert: Prisma.DccTaskItemCreateManyInput[] = [];
    const auditLogsToInsert: Prisma.TaskAuditLogCreateManyInput[] = [];
    const createdSummary: {
      id: string;
      title: string;
      assigneeName: string;
      itemCount: number;
      rackLabel: string;
    }[] = [];

    for (const group of taskGroups) {
      tasksToInsert.push({
        id: group.id,
        title: group.title,
        description:
          input.description ||
          `Tugas Daily Cycle Count (${group.items.length} SKU pada ${group.rackLabel}). Hitung qty fisik tiap item dan unggah foto bukti.`,
        taskType: "DCC",
        divisionId: input.divisionId,
        assignedTo: group.assignee.id,
        priority: input.priority,
        status: "PENDING",
        dueAt,
        createdBy: ctx.user.id,
        updatedBy: ctx.user.id,
      });

      for (const row of group.items) {
        const rackMeta = resolveRackMeta(
          rackLookup,
          row.rackName,
          row.locationName
        );
        const msltcMeta = resolveMsltcMeta(
          msltcLookup,
          row.skuNumber,
          row.rackName
        );
        const prefilledExp = normalizeDateToYmd(msltcMeta?.expiredDate);
        const prefilledSisa =
          msltcMeta?.remainingDays ?? computeSisaMsltcDays(prefilledExp);

        dccItemsToInsert.push({
          id: randomUUID(),
          taskId: group.id,
          locationName: row.locationName,
          productId: row.productId,
          skuNumber: row.skuNumber,
          productName: row.productName,
          rackName: row.rackName,
          rackStorageName: rackMeta?.rackStorageName ?? null,
          slocCode: rackMeta?.slocCode ?? null,
          inventoryStatus: row.inventoryStatus,
          systemQty: row.qty,
          slocActualStatus: null,
          slocActualNote: null,
          expiredDate: prefilledExp,
          sisaMsltcDays: prefilledSisa,
          fisikGood: null,
          fisikBad: 0,
          badReason: null,
          salesQty: 0,
          actualQty: null,
          varianceQty: null,
          labelBarcodeProduct: null,
          labelSloc: null,
          evidencePhoto1: null,
          evidencePhoto2: null,
          itemNotes: null,
          isCounted: false,
        });
      }

      auditLogsToInsert.push({
        id: randomUUID(),
        taskId: group.id,
        action: "CREATED",
        actorId: ctx.user.id,
        oldValue: null,
        newValue: JSON.stringify({
          taskType: "DCC",
          mode: input.mode,
          source: input.source,
          divisionId: input.divisionId,
          assignedTo: group.assignee.id,
          assigneeName: group.assignee.name,
          priority: input.priority,
          dueAt: dueAt.toISOString(),
          dccItemCount: group.items.length,
          rackLabel: group.rackLabel,
        }),
        notes: `Tugas DCC dibuat oleh ${ctx.user.name} (${group.items.length} SKU, ${group.rackLabel})`,
      });

      createdSummary.push({
        id: group.id,
        title: group.title,
        assigneeName: group.assignee.name,
        itemCount: group.items.length,
        rackLabel: group.rackLabel,
      });
    }

    await prisma.$transaction(
      async (tx) => {
        for (const taskChunk of chunkArray(tasksToInsert, DCC_DB_CHUNK_SIZE)) {
          await tx.task.createMany({ data: taskChunk });
        }
        for (const itemChunk of chunkArray(
          dccItemsToInsert,
          DCC_DB_CHUNK_SIZE
        )) {
          await tx.dccTaskItem.createMany({ data: itemChunk });
        }
        for (const logChunk of chunkArray(
          auditLogsToInsert,
          DCC_DB_CHUNK_SIZE
        )) {
          await tx.taskAuditLog.createMany({ data: logChunk });
        }
      },
      { maxWait: 30_000, timeout: 180_000 }
    );

    return NextResponse.json(
      {
        createdCount: createdSummary.length,
        totalItems: stockRows.length,
        totalMatched,
        truncated: false,
        tasks: createdSummary,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/dcc/tasks] Error:", error);
    return NextResponse.json(
      { error: "Gagal membuat tugas DCC." },
      { status: 500 }
    );
  }
}

