import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, requireAuthenticatedUser } from "@/lib/api-auth";
import { computeDccSummary } from "@/lib/dcc-filters";
import { prisma } from "@/lib/prisma";
import { updateDccItemsSchema } from "@/lib/validations";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const { user } = auth;
    const { id } = await params;

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = updateDccItemsSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Data hitungan fisik DCC tidak valid.",
        },
        { status: 400 }
      );
    }

    const existing = await prisma.task.findUnique({
      where: { id },
      include: {
        dccItems: {
          orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
        },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Tugas tidak ditemukan." },
        { status: 404 }
      );
    }

    if (existing.taskType !== "DCC") {
      return NextResponse.json(
        { error: "Tugas ini bukan bertipe DCC." },
        { status: 400 }
      );
    }

    // Validasi ketat kepemilikan tugas
    if (existing.assignedTo !== user.id) {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Anda hanya dapat mengisi hitungan fisik untuk tugas milik Anda.",
        },
        { status: 403 }
      );
    }

    // Penguncian permanen untuk tugas yang sudah APPROVED
    if (existing.status === "APPROVED") {
      return NextResponse.json(
        {
          error:
            "Tugas yang sudah APPROVED terkunci permanen dan tidak dapat diubah.",
        },
        { status: 403 }
      );
    }

    if (existing.status === "WAITING_REVIEW") {
      return NextResponse.json(
        {
          error:
            "Tugas sedang menunggu review SPV. Hitungan fisik tidak dapat diubah saat ini.",
        },
        { status: 400 }
      );
    }

    const itemById = new Map(existing.dccItems.map((i) => [i.id, i]));
    for (const incoming of parsed.data.items) {
      if (!itemById.has(incoming.id)) {
        return NextResponse.json(
          { error: "Salah satu item DCC tidak ditemukan pada tugas ini." },
          { status: 404 }
        );
      }
    }

    const updatedItems = await prisma.$transaction(async (tx) => {
      for (const incoming of parsed.data.items) {
        const current = itemById.get(incoming.id)!;
        const isCounted = incoming.actualQty !== null;
        const varianceQty =
          incoming.actualQty !== null
            ? Math.round((incoming.actualQty - current.systemQty) * 1000) / 1000
            : null;

        await tx.dccTaskItem.update({
          where: { id: incoming.id },
          data: {
            actualQty: incoming.actualQty,
            varianceQty,
            isCounted,
            ...(incoming.itemNotes !== undefined
              ? { itemNotes: incoming.itemNotes || null }
              : {}),
          },
        });
      }

      const freshItems = await tx.dccTaskItem.findMany({
        where: { taskId: existing.id },
        orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
      });

      const summary = computeDccSummary(freshItems);

      await tx.task.update({
        where: { id: existing.id },
        data: { updatedBy: user.id },
      });

      await tx.taskAuditLog.create({
        data: {
          taskId: existing.id,
          action: "EDITED",
          actorId: user.id,
          oldValue: null,
          newValue: JSON.stringify({
            updatedCount: parsed.data.items.length,
            countedItems: summary.countedItems,
            totalItems: summary.totalItems,
            matchedItems: summary.matchedItems,
            varianceItems: summary.varianceItems,
          }),
          notes: `Progres hitungan fisik DCC disimpan (${summary.countedItems}/${summary.totalItems} SKU dihitung, ${summary.varianceItems} selisih)`,
        },
      });

      return freshItems;
    });

    return NextResponse.json({
      dccItems: updatedItems,
      dccSummary: computeDccSummary(updatedItems),
    });
  } catch (error) {
    console.error("[PATCH /api/tasks/[id]/dcc-items] Error:", error);
    return NextResponse.json(
      { error: "Gagal menyimpan progres hitungan fisik DCC." },
      { status: 500 }
    );
  }
}

