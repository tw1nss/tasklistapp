import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, requireAuthenticatedUser } from "@/lib/api-auth";
import { MAX_PROOF_PHOTOS_PER_TASK } from "@/lib/constants";
import { checkDccItemCompleteness, computeDccSummary } from "@/lib/dcc-filters";
import { prisma } from "@/lib/prisma";
import {
  buildProofUrls,
  parseProofPaths,
  serializeProofPaths,
} from "@/lib/proof-paths";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  buildProofRelativeSegments,
  deleteProofFileIfExists,
  detectImageMimeFromMagicBytes,
  MAX_PROOF_SIZE_BYTES,
  saveProofFile,
} from "@/lib/proof-storage";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const { user } = auth;
    const { id } = await params;

    const existing = await prisma.task.findUnique({
      where: { id },
      select: {
        id: true,
        taskType: true,
        divisionId: true,
        assignedTo: true,
        status: true,
        proofPhotoPath: true,
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Tugas tidak ditemukan." },
        { status: 404 }
      );
    }

    if (existing.assignedTo !== user.id) {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Hanya PIC tugas yang dapat mengunggah foto bukti kerja.",
        },
        { status: 403 }
      );
    }

    if (existing.status === "APPROVED") {
      return NextResponse.json(
        {
          error:
            "Tugas yang sudah APPROVED terkunci permanen dan foto tidak dapat diubah.",
        },
        { status: 403 }
      );
    }

    if (existing.status === "WAITING_REVIEW") {
      return NextResponse.json(
        {
          error:
            "Tugas sedang menunggu review SPV. Foto bukti tidak dapat diubah saat ini.",
        },
        { status: 400 }
      );
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Format unggahan harus berupa multipart/form-data." },
        { status: 400 }
      );
    }

    const dccItemIdRaw = formData.get("dccItemId");
    const evidenceSlotRaw = formData.get("evidenceSlot");
    const dccItemId =
      typeof dccItemIdRaw === "string" ? dccItemIdRaw.trim() : "";
    const evidenceSlot =
      typeof evidenceSlotRaw === "string" ? evidenceSlotRaw.trim() : "";

    const multiEntries = formData.getAll("files");
    const singleEntries = formData.getAll("file");
    const rawFiles = [...multiEntries, ...singleEntries].filter(
      (entry): entry is File => typeof entry !== "string" && entry instanceof Blob
    );

    if (rawFiles.length === 0) {
      return NextResponse.json(
        { error: "Pilih minimal 1 file foto bukti kerja." },
        { status: 400 }
      );
    }

    // Mode khusus Evidence 1 / Evidence 2 untuk item DCC
    if (dccItemId) {
      if (existing.taskType !== "DCC") {
        return NextResponse.json(
          { error: "Upload evidence item hanya berlaku untuk tugas DCC." },
          { status: 400 }
        );
      }
      if (evidenceSlot !== "1" && evidenceSlot !== "2") {
        return NextResponse.json(
          { error: "Slot evidence tidak valid. Gunakan 1 atau 2." },
          { status: 400 }
        );
      }

      const targetItem = await prisma.dccTaskItem.findFirst({
        where: { id: dccItemId, taskId: existing.id },
      });
      if (!targetItem) {
        return NextResponse.json(
          { error: "Item DCC tidak ditemukan pada tugas ini." },
          { status: 404 }
        );
      }

      const fileEntry = rawFiles[0];
      if (fileEntry.size === 0) {
        return NextResponse.json(
          { error: "File foto kosong. Silakan ambil foto ulang." },
          { status: 400 }
        );
      }
      if (fileEntry.size > MAX_PROOF_SIZE_BYTES) {
        return NextResponse.json(
          {
            error:
              "Ukuran foto melebihi batas maksimal 2MB. Pastikan kompresi aktif.",
          },
          { status: 400 }
        );
      }

      const declaredMime = (fileEntry.type || "").toLowerCase().trim();
      if (
        declaredMime &&
        !(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(declaredMime)
      ) {
        return NextResponse.json(
          {
            error:
              "Format file tidak didukung. Gunakan gambar WebP, JPEG, atau PNG.",
          },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await fileEntry.arrayBuffer());
      const detectedMime = detectImageMimeFromMagicBytes(buffer);
      if (!detectedMime) {
        return NextResponse.json(
          {
            error:
              "Isi file tidak valid sebagai gambar (WebP, JPEG, atau PNG).",
          },
          { status: 400 }
        );
      }

      const uniqueTag = `ev${evidenceSlot}_${crypto.randomBytes(3).toString("hex")}`;
      const segments = buildProofRelativeSegments(
        existing.divisionId,
        existing.id,
        new Date(),
        uniqueTag
      );
      if (!segments) {
        return NextResponse.json(
          { error: "Path penyimpanan foto evidence tidak valid." },
          { status: 400 }
        );
      }

      const saved = await saveProofFile(segments, buffer);
      const oldPhotoPath =
        evidenceSlot === "1"
          ? targetItem.evidencePhoto1
          : targetItem.evidencePhoto2;

      try {
        const result = await prisma.$transaction(async (tx) => {
          const nextEv1 =
            evidenceSlot === "1"
              ? saved.relativePath
              : targetItem.evidencePhoto1;
          const nextEv2 =
            evidenceSlot === "2"
              ? saved.relativePath
              : targetItem.evidencePhoto2;

          const completeness = checkDccItemCompleteness({
            slocActualStatus: targetItem.slocActualStatus,
            expiredDate: targetItem.expiredDate,
            fisikGood: targetItem.fisikGood,
            fisikBad: targetItem.fisikBad,
            badReason: targetItem.badReason,
            salesQty: targetItem.salesQty,
            labelBarcodeProduct: targetItem.labelBarcodeProduct,
            labelSloc: targetItem.labelSloc,
            evidencePhoto1: nextEv1,
          });

          const updatedItem = await tx.dccTaskItem.update({
            where: { id: targetItem.id },
            data: {
              evidencePhoto1: nextEv1,
              evidencePhoto2: nextEv2,
              isCounted: completeness.complete,
            },
          });

          await tx.task.update({
            where: { id: existing.id },
            data: { updatedBy: user.id },
          });

          await tx.taskAuditLog.create({
            data: {
              taskId: existing.id,
              action: "EDITED",
              actorId: user.id,
              oldValue: oldPhotoPath
                ? JSON.stringify({
                    skuNumber: targetItem.skuNumber,
                    evidenceSlot,
                    previousPath: oldPhotoPath,
                  })
                : null,
              newValue: JSON.stringify({
                skuNumber: targetItem.skuNumber,
                rackName: targetItem.rackName,
                evidenceSlot,
                path: saved.relativePath,
                sizeBytes: buffer.length,
              }),
              notes: `Staff mengunggah Evidence ${evidenceSlot} untuk SKU ${targetItem.skuNumber} (${targetItem.rackName})`,
            },
          });

          const freshItems = await tx.dccTaskItem.findMany({
            where: { taskId: existing.id },
            orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
          });

          return { updatedItem, freshItems };
        });

        if (oldPhotoPath && oldPhotoPath !== saved.relativePath) {
          await deleteProofFileIfExists(oldPhotoPath);
        }

        return NextResponse.json(
          {
            evidenceSlot,
            path: saved.relativePath,
            url: `/api/proofs/${saved.relativePath}`,
            mimeType: detectedMime,
            sizeBytes: buffer.length,
            dccItem: result.updatedItem,
            dccItems: result.freshItems,
            dccSummary: computeDccSummary(result.freshItems),
          },
          { status: 201 }
        );
      } catch (err) {
        await deleteProofFileIfExists(saved.relativePath);
        throw err;
      }
    }

    // Mode standar multi-foto untuk tugas reguler (GENERAL)
    const existingPaths = parseProofPaths(existing.proofPhotoPath);
    if (existingPaths.length + rawFiles.length > MAX_PROOF_PHOTOS_PER_TASK) {
      return NextResponse.json(
        {
          error: `Maksimal ${MAX_PROOF_PHOTOS_PER_TASK} foto bukti per tugas (saat ini sudah ada ${existingPaths.length} foto).`,
        },
        { status: 400 }
      );
    }

    const preparedFiles: {
      buffer: Buffer;
      mimeType: string;
      segments: string[];
    }[] = [];

    const now = new Date();

    for (let i = 0; i < rawFiles.length; i++) {
      const fileEntry = rawFiles[i];

      if (fileEntry.size === 0) {
        return NextResponse.json(
          { error: `File foto ke-${i + 1} kosong. Silakan ambil foto ulang.` },
          { status: 400 }
        );
      }

      if (fileEntry.size > MAX_PROOF_SIZE_BYTES) {
        return NextResponse.json(
          {
            error: `Ukuran foto ke-${i + 1} melebihi batas maksimal 2MB. Pastikan kompresi aktif.`,
          },
          { status: 400 }
        );
      }

      const declaredMime = (fileEntry.type || "").toLowerCase().trim();
      if (
        declaredMime &&
        !(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(declaredMime)
      ) {
        return NextResponse.json(
          {
            error:
              "Format file tidak didukung. Gunakan gambar WebP, JPEG, atau PNG.",
          },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await fileEntry.arrayBuffer());
      const detectedMime = detectImageMimeFromMagicBytes(buffer);
      if (!detectedMime) {
        return NextResponse.json(
          {
            error:
              "Isi file tidak valid sebagai gambar (WebP, JPEG, atau PNG).",
          },
          { status: 400 }
        );
      }

      const uniqueTag = `${i + 1}_${crypto.randomBytes(3).toString("hex")}`;
      const segments = buildProofRelativeSegments(
        existing.divisionId,
        existing.id,
        now,
        uniqueTag
      );

      if (!segments) {
        return NextResponse.json(
          { error: "Path penyimpanan bukti kerja tidak valid." },
          { status: 400 }
        );
      }

      preparedFiles.push({
        buffer,
        mimeType: detectedMime,
        segments,
      });
    }

    const savedPaths: string[] = [];
    const uploadedSummary: {
      path: string;
      url: string;
      mimeType: string;
      sizeBytes: number;
    }[] = [];

    try {
      for (const item of preparedFiles) {
        const saved = await saveProofFile(item.segments, item.buffer);
        savedPaths.push(saved.relativePath);
        uploadedSummary.push({
          path: saved.relativePath,
          url: `/api/proofs/${saved.relativePath}`,
          mimeType: item.mimeType,
          sizeBytes: item.buffer.length,
        });
      }

      const nextPaths = [...existingPaths, ...savedPaths];
      const serialized = serializeProofPaths(nextPaths);

      await prisma.$transaction(async (tx) => {
        await tx.task.update({
          where: { id: existing.id },
          data: {
            proofPhotoPath: serialized,
            updatedBy: user.id,
          },
        });

        await tx.taskAuditLog.create({
          data: {
            taskId: existing.id,
            action: "EDITED",
            actorId: user.id,
            oldValue: JSON.stringify({ proofCount: existingPaths.length }),
            newValue: JSON.stringify({
              proofCount: nextPaths.length,
              addedFiles: uploadedSummary.map((u) => ({
                path: u.path,
                sizeBytes: u.sizeBytes,
              })),
            }),
            notes: `Mengunggah ${uploadedSummary.length} foto bukti kerja (total ${nextPaths.length} foto)`,
          },
        });
      });

      const proofUrls = buildProofUrls(serialized);

      return NextResponse.json(
        {
          proofPhotoPath: serialized,
          proofPaths: nextPaths,
          proofUrls,
          proofUrl: proofUrls[0] ?? null,
          uploaded: uploadedSummary,
        },
        { status: 201 }
      );
    } catch (err) {
      await Promise.all(savedPaths.map((p) => deleteProofFileIfExists(p)));
      throw err;
    }
  } catch (error) {
    console.error("[POST /api/tasks/[id]/proof] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengunggah foto bukti kerja." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const { user } = auth;
    const { id } = await params;

    const existing = await prisma.task.findUnique({
      where: { id },
      select: {
        id: true,
        taskType: true,
        assignedTo: true,
        status: true,
        proofPhotoPath: true,
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Tugas tidak ditemukan." },
        { status: 404 }
      );
    }

    if (existing.assignedTo !== user.id) {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Hanya PIC tugas yang dapat menghapus foto bukti.",
        },
        { status: 403 }
      );
    }

    if (existing.status === "APPROVED") {
      return NextResponse.json(
        { error: "Tugas yang sudah APPROVED terkunci permanen." },
        { status: 403 }
      );
    }

    if (existing.status === "WAITING_REVIEW") {
      return NextResponse.json(
        { error: "Foto bukti tidak dapat dihapus saat menunggu review SPV." },
        { status: 400 }
      );
    }

    let targetPath = request.nextUrl.searchParams.get("path")?.trim() || "";
    let dccItemId = request.nextUrl.searchParams.get("dccItemId")?.trim() || "";
    let evidenceSlot =
      request.nextUrl.searchParams.get("evidenceSlot")?.trim() || "";

    if (!targetPath && !dccItemId) {
      const bodyResult = await parseJsonBody(request);
      if (
        bodyResult.ok &&
        typeof bodyResult.data === "object" &&
        bodyResult.data !== null
      ) {
        const obj = bodyResult.data as Record<string, unknown>;
        if (typeof obj.path === "string") targetPath = obj.path.trim();
        if (typeof obj.dccItemId === "string") dccItemId = obj.dccItemId.trim();
        if (typeof obj.evidenceSlot === "string") {
          evidenceSlot = obj.evidenceSlot.trim();
        }
      }
    }

    // Hapus foto Evidence 1 / Evidence 2 pada item DCC
    if (dccItemId) {
      if (evidenceSlot !== "1" && evidenceSlot !== "2") {
        return NextResponse.json(
          { error: "Slot evidence tidak valid. Gunakan 1 atau 2." },
          { status: 400 }
        );
      }

      const targetItem = await prisma.dccTaskItem.findFirst({
        where: { id: dccItemId, taskId: existing.id },
      });
      if (!targetItem) {
        return NextResponse.json(
          { error: "Item DCC tidak ditemukan pada tugas ini." },
          { status: 404 }
        );
      }

      const oldPath =
        evidenceSlot === "1"
          ? targetItem.evidencePhoto1
          : targetItem.evidencePhoto2;
      if (!oldPath) {
        return NextResponse.json(
          { error: "Foto evidence tidak ditemukan pada slot ini." },
          { status: 404 }
        );
      }

      const freshItems = await prisma.$transaction(async (tx) => {
        const nextEv1 = evidenceSlot === "1" ? null : targetItem.evidencePhoto1;
        const nextEv2 = evidenceSlot === "2" ? null : targetItem.evidencePhoto2;
        const completeness = checkDccItemCompleteness({
          slocActualStatus: targetItem.slocActualStatus,
          expiredDate: targetItem.expiredDate,
          fisikGood: targetItem.fisikGood,
          fisikBad: targetItem.fisikBad,
          badReason: targetItem.badReason,
          salesQty: targetItem.salesQty,
          labelBarcodeProduct: targetItem.labelBarcodeProduct,
          labelSloc: targetItem.labelSloc,
          evidencePhoto1: nextEv1,
        });

        await tx.dccTaskItem.update({
          where: { id: targetItem.id },
          data: {
            evidencePhoto1: nextEv1,
            evidencePhoto2: nextEv2,
            isCounted: completeness.complete,
          },
        });

        await tx.task.update({
          where: { id: existing.id },
          data: { updatedBy: user.id },
        });

        await tx.taskAuditLog.create({
          data: {
            taskId: existing.id,
            action: "EDITED",
            actorId: user.id,
            oldValue: JSON.stringify({
              skuNumber: targetItem.skuNumber,
              evidenceSlot,
              removedPath: oldPath,
            }),
            newValue: null,
            notes: `Staff menghapus Evidence ${evidenceSlot} untuk SKU ${targetItem.skuNumber}`,
          },
        });

        return tx.dccTaskItem.findMany({
          where: { taskId: existing.id },
          orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
        });
      });

      await deleteProofFileIfExists(oldPath);

      return NextResponse.json({
        dccItems: freshItems,
        dccSummary: computeDccSummary(freshItems),
      });
    }

    // Mode standar: hapus foto bukti tugas reguler
    if (!targetPath) {
      return NextResponse.json(
        { error: "Path foto yang akan dihapus wajib diisi." },
        { status: 400 }
      );
    }

    const existingPaths = parseProofPaths(existing.proofPhotoPath);
    if (!existingPaths.includes(targetPath)) {
      return NextResponse.json(
        { error: "Foto bukti tidak ditemukan pada tugas ini." },
        { status: 404 }
      );
    }

    const remainingPaths = existingPaths.filter((p) => p !== targetPath);
    const serialized = serializeProofPaths(remainingPaths);

    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: existing.id },
        data: {
          proofPhotoPath: serialized,
          updatedBy: user.id,
        },
      });

      await tx.taskAuditLog.create({
        data: {
          taskId: existing.id,
          action: "EDITED",
          actorId: user.id,
          oldValue: JSON.stringify({
            proofCount: existingPaths.length,
            removedPath: targetPath,
          }),
          newValue: JSON.stringify({ proofCount: remainingPaths.length }),
          notes: "Staff menghapus 1 foto bukti kerja sebelum review",
        },
      });
    });

    await deleteProofFileIfExists(targetPath);

    const proofUrls = buildProofUrls(serialized);
    return NextResponse.json({
      proofPhotoPath: serialized,
      proofPaths: remainingPaths,
      proofUrls,
      proofUrl: proofUrls[0] ?? null,
    });
  } catch (error) {
    console.error("[DELETE /api/tasks/[id]/proof] Error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus foto bukti kerja." },
      { status: 500 }
    );
  }
}
