import { NextRequest, NextResponse } from "next/server";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
} from "@/lib/api-auth";
import { MAX_DCC_ITEMS_PER_BATCH } from "@/lib/constants";
import { buildStockOnhandWhere } from "@/lib/dcc-filters";
import { prisma } from "@/lib/prisma";
import { createDccTasksSchema } from "@/lib/validations";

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

    // Ambil baris StockOnhand sesuai mode sumber (selected vs filtered, maks 200 item)
    let totalMatched = 0;
    let stockRows;

    if (input.source === "selected") {
      const uniqueIds = Array.from(new Set(input.stockOnhandIds ?? [])).slice(
        0,
        MAX_DCC_ITEMS_PER_BATCH
      );
      stockRows = await prisma.stockOnhand.findMany({
        where: { id: { in: uniqueIds } },
        orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
        take: MAX_DCC_ITEMS_PER_BATCH,
      });
      totalMatched = stockRows.length;
    } else {
      const where = await buildStockOnhandWhere(input.filters ?? {});
      totalMatched = await prisma.stockOnhand.count({ where });
      stockRows = await prisma.stockOnhand.findMany({
        where,
        orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
        take: MAX_DCC_ITEMS_PER_BATCH,
      });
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

    // Susun grup tugas: 1 tugas gabungan atau 1 tugas per rackName unik
    const taskGroups: {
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
          title: computedTitle,
          assignee,
          items,
          rackLabel: rackKey,
        });
        idx += 1;
      }
    }

    const createdTasks = await prisma.$transaction(
      async (tx) => {
        const out: {
          id: string;
          title: string;
          assigneeName: string;
          itemCount: number;
          rackLabel: string;
        }[] = [];

        for (const group of taskGroups) {
          const created = await tx.task.create({
            data: {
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
              dccItems: {
                create: group.items.map((row) => ({
                  locationName: row.locationName,
                  productId: row.productId,
                  skuNumber: row.skuNumber,
                  productName: row.productName,
                  rackName: row.rackName,
                  inventoryStatus: row.inventoryStatus,
                  systemQty: row.qty,
                  actualQty: null,
                  varianceQty: null,
                  itemNotes: null,
                  isCounted: false,
                })),
              },
            },
            select: {
              id: true,
              title: true,
            },
          });

          await tx.taskAuditLog.create({
            data: {
              taskId: created.id,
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
            },
          });

          out.push({
            id: created.id,
            title: created.title,
            assigneeName: group.assignee.name,
            itemCount: group.items.length,
            rackLabel: group.rackLabel,
          });
        }

        return out;
      },
      { maxWait: 15_000, timeout: 60_000 }
    );

    return NextResponse.json(
      {
        createdCount: createdTasks.length,
        totalItems: stockRows.length,
        totalMatched,
        truncated: totalMatched > MAX_DCC_ITEMS_PER_BATCH,
        tasks: createdTasks,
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

