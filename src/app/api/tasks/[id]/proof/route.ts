import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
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

    const fileEntry = formData.get("file");
    if (!fileEntry || !(fileEntry instanceof Blob)) {
      return NextResponse.json(
        { error: "File foto bukti kerja wajib dipilih." },
        { status: 400 }
      );
    }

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
            "Ukuran foto melebihi batas maksimal 2MB. Pastikan kompresi aktif atau ambil ulang foto.",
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

    const segments = buildProofRelativeSegments(
      existing.divisionId,
      existing.id
    );
    if (!segments) {
      return NextResponse.json(
        { error: "Path penyimpanan bukti kerja tidak valid." },
        { status: 400 }
      );
    }

    const saved = await saveProofFile(segments, buffer);
    const oldProofPath = existing.proofPhotoPath;

    try {
      await prisma.$transaction(async (tx) => {
        await tx.task.update({
          where: { id: existing.id },
          data: {
            proofPhotoPath: saved.relativePath,
            updatedBy: user.id,
          },
        });

        await tx.taskAuditLog.create({
          data: {
            taskId: existing.id,
            action: "EDITED",
            actorId: user.id,
            oldValue: JSON.stringify({ proofPhotoPath: oldProofPath }),
            newValue: JSON.stringify({
              proofPhotoPath: saved.relativePath,
              mimeType: detectedMime,
              sizeBytes: buffer.length,
            }),
            notes: oldProofPath
              ? "Foto bukti kerja diperbarui oleh Staff"
              : "Foto bukti kerja diunggah oleh Staff",
          },
        });
      });
    } catch (dbErr) {
      await deleteProofFileIfExists(saved.relativePath);
      throw dbErr;
    }

    if (oldProofPath && oldProofPath !== saved.relativePath) {
      await deleteProofFileIfExists(oldProofPath);
    }

    return NextResponse.json(
      {
        proofPhotoPath: saved.relativePath,
        proofUrl: `/api/proofs/${saved.relativePath}`,
        mimeType: detectedMime,
        sizeBytes: buffer.length,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/tasks/[id]/proof] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengunggah foto bukti kerja." },
      { status: 500 }
    );
  }
}

