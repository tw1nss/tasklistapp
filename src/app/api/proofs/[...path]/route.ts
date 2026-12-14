import fs from "node:fs/promises";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/api-auth";
import { isAdminRole } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { parseProofPaths } from "@/lib/proof-paths";
import {
  detectImageMimeFromMagicBytes,
  resolveSafeProofPath,
} from "@/lib/proof-storage";

interface RouteParams {
  params: Promise<{ path: string[] }>;
}

export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const { user } = auth;
    const { path: rawSegments } = await params;

    const resolved = resolveSafeProofPath(rawSegments || []);
    if (!resolved) {
      return NextResponse.json(
        { error: "Path bukti kerja tidak valid." },
        { status: 400 }
      );
    }

    // Kompatibel untuk format lama (1 path string) maupun baru (JSON array multi-foto)
    const candidates = await prisma.task.findMany({
      where: {
        proofPhotoPath: {
          contains: resolved.relativePath,
        },
      },
      select: {
        id: true,
        assignedTo: true,
        divisionId: true,
        proofPhotoPath: true,
      },
    });

    const matchedTask = candidates.find((candidate) =>
      parseProofPaths(candidate.proofPhotoPath).includes(resolved.relativePath)
    );

    let ownerTask: {
      id: string;
      assignedTo: string;
      divisionId: string;
    } | null = matchedTask ?? null;

    // Cek juga foto Evidence 1 / Evidence 2 pada DccTaskItem
    if (!ownerTask) {
      const dccEvidenceOwner = await prisma.dccTaskItem.findFirst({
        where: {
          OR: [
            { evidencePhoto1: resolved.relativePath },
            { evidencePhoto2: resolved.relativePath },
          ],
        },
        select: {
          task: {
            select: {
              id: true,
              assignedTo: true,
              divisionId: true,
            },
          },
        },
      });
      ownerTask = dccEvidenceOwner?.task ?? null;
    }

    if (!ownerTask) {
      return NextResponse.json(
        { error: "Foto bukti kerja tidak ditemukan." },
        { status: 404 }
      );
    }

    const task = ownerTask;

    // Verifikasi hak akses pemilik / divisi (TRD Bagian 5)
    if (user.role === "STAFF") {
      const canAccess =
        task.assignedTo === user.id || task.divisionId === user.divisionId;
      if (!canAccess) {
        return NextResponse.json(
          {
            error:
              "Akses ditolak. Anda tidak memiliki izin melihat foto bukti ini.",
          },
          { status: 403 }
        );
      }
    } else if (isAdminRole(user.role)) {
      const isAll = user.divisiAkses === "ALL";
      const allowedDiv = user.divisiAkses || user.divisionId;
      if (!isAll && task.divisionId !== allowedDiv) {
        return NextResponse.json(
          {
            error:
              "Akses ditolak. Foto bukti berada di luar cakupan divisi Anda.",
          },
          { status: 403 }
        );
      }
    }

    let fileBuffer: Buffer;
    try {
      fileBuffer = await fs.readFile(resolved.absolutePath);
    } catch {
      return NextResponse.json(
        { error: "File foto bukti tidak ditemukan di server." },
        { status: 404 }
      );
    }

    const contentType =
      detectImageMimeFromMagicBytes(fileBuffer) ?? "image/webp";

    return new NextResponse(new Uint8Array(fileBuffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(fileBuffer.length),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[GET /api/proofs/[...path]] Error:", error);
    return NextResponse.json(
      { error: "Gagal mengambil foto bukti kerja." },
      { status: 500 }
    );
  }
}
