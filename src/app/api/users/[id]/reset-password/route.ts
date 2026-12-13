import { NextRequest, NextResponse } from "next/server";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
  SAFE_USER_SELECT,
} from "@/lib/api-auth";
import { hashPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { resetPasswordSchema } from "@/lib/validations";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams) {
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

    const divisionForbidden = assertDivisionAccess(ctx, existing.divisionId);
    if (divisionForbidden) return divisionForbidden;

    if (!ctx.isAllDivisions && existing.divisiAkses === "ALL") {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Anda tidak dapat mereset password Leader/SPV dengan akses ALL.",
        },
        { status: 403 }
      );
    }

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = resetPasswordSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message || "Password baru tidak valid.",
        },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.newPassword);

    const user = await prisma.$transaction(async (tx) => {
      return tx.user.update({
        where: { id },
        data: {
          passwordHash,
          updatedBy: ctx.user.id,
        },
        select: SAFE_USER_SELECT,
      });
    });

    return NextResponse.json({ success: true, user });
  } catch (error) {
    console.error("[POST /api/users/[id]/reset-password] Error:", error);
    return NextResponse.json(
      { error: "Gagal mereset password user." },
      { status: 500 }
    );
  }
}

