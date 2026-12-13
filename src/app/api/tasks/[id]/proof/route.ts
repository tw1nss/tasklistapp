import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, requireAuthenticatedUser } from "@/lib/api-auth";
import { MAX_PROOF_PHOTOS_PER_TASK } from "@/lib/constants";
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
        { error: "Akses ditolak. Hanya PIC tugas yang dapat menghapus foto bukti." },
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
    if (!targetPath) {
      const bodyResult = await parseJsonBody(request);
      if (
        bodyResult.ok &&
        typeof bodyResult.data === "object" &&
        bodyResult.data !== null &&
        "path" in bodyResult.data &&
        typeof (bodyResult.data as { path?: unknown }).path === "string"
      ) {
        targetPath = ((bodyResult.data as { path: string }).path || "").trim();
      }
    }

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
