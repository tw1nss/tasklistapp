import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, requireAuthenticatedUser } from "@/lib/api-auth";
import {
  checkDccItemCompleteness,
  computeDccSummary,
  computeSisaMsltcDays,
  normalizeDateToYmd,
} from "@/lib/dcc-filters";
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
            "Data input DCC tidak valid.",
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
            "Akses ditolak. Anda hanya dapat mengisi input DCC untuk tugas milik Anda.",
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
            "Tugas sedang menunggu review SPV. Data DCC tidak dapat diubah saat ini.",
        },
        { status: 400 }
      );
    }

    const itemById = new Map(existing.dccItems.map((i) => [i.id, i]));
    for (const incoming of parsed.data.items) {
      const current = itemById.get(incoming.id);
      if (!current) {
        return NextResponse.json(
          { error: "Salah satu item DCC tidak ditemukan pada tugas ini." },
          { status: 404 }
        );
      }

      // Expired Date opsional, namun jika diisi harus valid
      if (
        incoming.expiredDate !== undefined &&
        incoming.expiredDate !== null &&
        incoming.expiredDate.trim() !== "" &&
        !normalizeDateToYmd(incoming.expiredDate)
      ) {
        return NextResponse.json(
          { error: "Format Expired Date tidak valid. Gunakan YYYY-MM-DD." },
          { status: 400 }
        );
      }

      // Validasi kondisi Fisik Bad > 0: wajib isi alasan manual & minimal 1 foto Evidence 1
      const candidateBad =
        incoming.fisikBad !== undefined
          ? (incoming.fisikBad ?? 0)
          : (current.fisikBad ?? 0);
      const candidateReason =
        incoming.badReason !== undefined
          ? incoming.badReason?.trim() || null
          : current.badReason;

      if (candidateBad > 0) {
        if (!candidateReason) {
          return NextResponse.json(
            {
              error: `SKU ${current.skuNumber}: Alasan / Keterangan Barang Bad wajib diisi karena Fisik Bad > 0.`,
            },
            { status: 400 }
          );
        }
        if (!current.evidencePhoto1 || !current.evidencePhoto1.trim()) {
          return NextResponse.json(
            {
              error: `SKU ${current.skuNumber}: Minimal 1 foto bukti (Evidence 1) wajib diunggah lewat kamera karena Fisik Bad > 0.`,
            },
            { status: 400 }
          );
        }
      }
    }

    const now = new Date();
    const updatedItems = await prisma.$transaction(async (tx) => {
      for (const incoming of parsed.data.items) {
        const current = itemById.get(incoming.id)!;

        const nextSlocStatus =
          incoming.slocActualStatus !== undefined
            ? incoming.slocActualStatus
            : current.slocActualStatus;
        const nextSlocNote =
          nextSlocStatus === "MATCH"
            ? null
            : incoming.slocActualNote !== undefined
              ? incoming.slocActualNote?.trim() || null
              : current.slocActualNote;

        const nextExpiredDate =
          incoming.expiredDate !== undefined
            ? incoming.expiredDate && incoming.expiredDate.trim() !== ""
              ? normalizeDateToYmd(incoming.expiredDate)
              : null
            : current.expiredDate;
        const nextSisaMsltcDays =
          nextExpiredDate !== null
            ? computeSisaMsltcDays(nextExpiredDate)
            : incoming.expiredDate !== undefined
              ? null
              : current.sisaMsltcDays;

        const nextFisikGood =
          incoming.fisikGood !== undefined
            ? incoming.fisikGood
            : current.fisikGood;
        const nextFisikBad =
          incoming.fisikBad !== undefined
            ? (incoming.fisikBad ?? 0)
            : (current.fisikBad ?? 0);
        const nextSalesQty =
          incoming.salesQty !== undefined
            ? (incoming.salesQty ?? 0)
            : (current.salesQty ?? 0);
        const nextBadReason =
          nextFisikBad > 0
            ? incoming.badReason !== undefined
              ? incoming.badReason?.trim() || null
              : current.badReason
            : null;

        const hasFisikGood =
          nextFisikGood !== null &&
          nextFisikGood !== undefined &&
          Number.isFinite(nextFisikGood);

        const nextActualQty = hasFisikGood
          ? Math.round((nextFisikGood + nextFisikBad + nextSalesQty) * 1000) /
            1000
          : incoming.actualQty !== undefined
            ? incoming.actualQty
            : current.actualQty;

        const nextVarianceQty =
          nextActualQty !== null && nextActualQty !== undefined
            ? Math.round((nextActualQty - current.systemQty) * 1000) / 1000
            : null;

        const nextLabelBarcode =
          incoming.labelBarcodeProduct !== undefined
            ? incoming.labelBarcodeProduct
            : current.labelBarcodeProduct;
        const nextLabelSloc =
          incoming.labelSloc !== undefined
            ? incoming.labelSloc
            : current.labelSloc;

        const completeness = checkDccItemCompleteness({
          slocActualStatus: nextSlocStatus,
          expiredDate: nextExpiredDate,
          fisikGood: nextFisikGood,
          fisikBad: nextFisikBad,
          badReason: nextBadReason,
          salesQty: nextSalesQty,
          labelBarcodeProduct: nextLabelBarcode,
          labelSloc: nextLabelSloc,
          evidencePhoto1: current.evidencePhoto1,
        });

        await tx.dccTaskItem.update({
          where: { id: incoming.id },
          data: {
            slocActualStatus: nextSlocStatus,
            slocActualNote: nextSlocNote,
            expiredDate: nextExpiredDate,
            sisaMsltcDays: nextSisaMsltcDays,
            fisikGood: nextFisikGood,
            fisikBad: nextFisikBad,
            badReason: nextBadReason,
            salesQty: nextSalesQty,
            actualQty: nextActualQty,
            varianceQty: nextVarianceQty,
            labelBarcodeProduct: nextLabelBarcode,
            labelSloc: nextLabelSloc,
            isCounted: completeness.complete,
            countedAt: completeness.complete ? current.countedAt ?? now : null,
            ...(incoming.itemNotes !== undefined
              ? { itemNotes: incoming.itemNotes?.trim() || null }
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
        data: {
          updatedBy: user.id,
          ...(existing.startedAt ? {} : { startedAt: now }),
        },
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
          notes: `Progres Input DCC disimpan (${summary.countedItems}/${summary.totalItems} SKU lengkap, ${summary.varianceItems} selisih)`,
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
      { error: "Gagal menyimpan progres Input DCC." },
      { status: 500 }
    );
  }
}
