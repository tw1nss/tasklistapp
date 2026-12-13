import { NextRequest, NextResponse } from "next/server";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
  SAFE_USER_SELECT,
} from "@/lib/api-auth";
import { isAdminRole } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { updateUserSchema } from "@/lib/validations";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const { id } = await params;

    const existing = await prisma.user.findUnique({
      where: { id },
      select: SAFE_USER_SELECT,
    });

    if (!existing) {
      return NextResponse.json(
        { error: "User tidak ditemukan." },
        { status: 404 }
      );
    }

    // Tolak mutasi lintas divisi
    const existingDivForbidden = assertDivisionAccess(ctx, existing.divisionId);
    if (existingDivForbidden) return existingDivForbidden;

    // Leader non-ALL tidak boleh memodifikasi akun Leader dengan divisiAkses ALL
    if (!ctx.isAllDivisions && existing.divisiAkses === "ALL") {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Anda tidak dapat mengubah akun Leader/SPV dengan akses ALL.",
        },
        { status: 403 }
      );
    }

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = updateUserSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Data user tidak valid." },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const nextRole = input.role ?? existing.role;
    let nextDivisionId = input.divisionId ?? existing.divisionId;
    const nextIsActive = input.isActive ?? existing.isActive;

    // Proteksi agar tidak menonaktifkan / menurunkan role diri sendiri
    if (existing.id === ctx.user.id) {
      if (nextIsActive === false) {
        return NextResponse.json(
          { error: "Anda tidak dapat menonaktifkan akun Anda sendiri." },
          { status: 400 }
        );
      }
      if (!isAdminRole(nextRole)) {
        return NextResponse.json(
          { error: "Anda tidak dapat mengubah role akun Anda sendiri menjadi STAFF." },
          { status: 400 }
        );
      }
    }

    let resolvedDivisiAkses: string | null = null;
    if (isAdminRole(nextRole)) {
      const candidateAkses =
        input.divisiAkses !== undefined
          ? input.divisiAkses?.trim() || nextDivisionId
          : existing.divisiAkses || nextDivisionId;

      if (!ctx.isAllDivisions) {
        if (candidateAkses !== ctx.allowedDivisionId) {
          return NextResponse.json(
            {
              error:
                "Akses ditolak. Anda tidak dapat menetapkan divisiAkses ALL atau lintas divisi.",
            },
            { status: 403 }
          );
        }
        resolvedDivisiAkses = ctx.allowedDivisionId;
        nextDivisionId = ctx.allowedDivisionId || nextDivisionId;
      } else if (candidateAkses === "ALL") {
        resolvedDivisiAkses = "ALL";
      } else {
        const aksesDivision = await prisma.division.findUnique({
          where: { id: candidateAkses },
          select: { id: true },
        });
        if (!aksesDivision) {
          return NextResponse.json(
            { error: "Divisi akses yang dipilih tidak ditemukan." },
            { status: 400 }
          );
        }
        resolvedDivisiAkses = aksesDivision.id;
        // Untuk SPV/Leader dengan akses 1 divisi tertentu, sinkronkan divisionId otomatis
        nextDivisionId = aksesDivision.id;
      }
    } else {
      const nextDivForbidden = assertDivisionAccess(ctx, nextDivisionId);
      if (nextDivForbidden) return nextDivForbidden;

      if (input.divisionId) {
        const targetDivision = await prisma.division.findUnique({
          where: { id: nextDivisionId },
          select: { id: true },
        });
        if (!targetDivision) {
          return NextResponse.json(
            { error: "Divisi tujuan tidak ditemukan." },
            { status: 404 }
          );
        }
      }
    }

    const user = await prisma.$transaction(async (tx) => {
      return tx.user.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          role: nextRole,
          divisionId: nextDivisionId,
          divisiAkses: resolvedDivisiAkses,
          isActive: nextIsActive,
          updatedBy: ctx.user.id,
        },
        select: SAFE_USER_SELECT,
      });
    });

    return NextResponse.json({ user });
  } catch (error) {
    console.error("[PATCH /api/users/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui data user." },
      { status: 500 }
    );
  }
}

