import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
  resolveDivisionScope,
  SAFE_USER_SELECT,
} from "@/lib/api-auth";
import { isAdminRole } from "@/lib/constants";
import { hashPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { createUserSchema, userRoleSchema } from "@/lib/validations";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const params = request.nextUrl.searchParams;
    const scope = resolveDivisionScope(ctx, params.get("divisionId"));
    if (!scope.ok) return scope.response;

    const roleParam = params.get("role")?.trim();
    const statusParam = params.get("status")?.trim();
    const q = params.get("q")?.trim();

    const parsedRole = roleParam ? userRoleSchema.safeParse(roleParam) : null;
    if (parsedRole && !parsedRole.success) {
      return NextResponse.json(
        { error: "Filter role tidak valid." },
        { status: 400 }
      );
    }

    const users = await prisma.user.findMany({
      where: {
        ...(scope.divisionId ? { divisionId: scope.divisionId } : {}),
        ...(parsedRole?.success
          ? parsedRole.data === "SPV"
            ? { role: { in: ["SPV", "LEADER_SPV"] } }
            : { role: parsedRole.data }
          : {}),
        ...(statusParam === "active"
          ? { isActive: true }
          : statusParam === "inactive"
            ? { isActive: false }
            : {}),
        ...(q
          ? {
              OR: [{ name: { contains: q } }, { username: { contains: q } }],
            }
          : {}),
      },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      select: SAFE_USER_SELECT,
    });

    return NextResponse.json({ users });
  } catch (error) {
    console.error("[GET /api/users] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat daftar user." },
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

    const parsed = createUserSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Data user tidak valid." },
        { status: 400 }
      );
    }

    const data = parsed.data;
    let resolvedDivisionId = data.divisionId?.trim() || "";
    let resolvedDivisiAkses: string | null = null;

    if (isAdminRole(data.role)) {
      const requestedAkses =
        data.divisiAkses?.trim() ||
        resolvedDivisionId ||
        (ctx.isAllDivisions ? "ALL" : ctx.allowedDivisionId || ctx.user.divisionId);

      if (!ctx.isAllDivisions) {
        if (requestedAkses !== ctx.allowedDivisionId) {
          return NextResponse.json(
            {
              error:
                "Akses ditolak. Anda tidak dapat memberikan divisiAkses ALL atau lintas divisi.",
            },
            { status: 403 }
          );
        }
        resolvedDivisiAkses = ctx.allowedDivisionId;
        resolvedDivisionId = ctx.allowedDivisionId || ctx.user.divisionId;
      } else if (requestedAkses === "ALL") {
        resolvedDivisiAkses = "ALL";
        resolvedDivisionId = resolvedDivisionId || ctx.user.divisionId;
      } else {
        const aksesDivision = await prisma.division.findUnique({
          where: { id: requestedAkses },
          select: { id: true },
        });
        if (!aksesDivision) {
          return NextResponse.json(
            { error: "Divisi akses yang dipilih tidak ditemukan." },
            { status: 400 }
          );
        }
        resolvedDivisiAkses = aksesDivision.id;
        resolvedDivisionId = aksesDivision.id;
      }
    } else {
      // Role STAFF wajib memiliki divisionId valid dalam cakupan akses pembuat
      if (!resolvedDivisionId) {
        return NextResponse.json(
          { error: "Divisi wajib dipilih untuk role Staff." },
          { status: 400 }
        );
      }

      const divisionForbidden = assertDivisionAccess(ctx, resolvedDivisionId);
      if (divisionForbidden) return divisionForbidden;

      const targetDivision = await prisma.division.findUnique({
        where: { id: resolvedDivisionId },
        select: { id: true },
      });

      if (!targetDivision) {
        return NextResponse.json(
          { error: "Divisi yang dipilih tidak ditemukan." },
          { status: 404 }
        );
      }
    }

    const passwordHash = await hashPassword(data.password);

    const user = await prisma.$transaction(async (tx) => {
      return tx.user.create({
        data: {
          name: data.name,
          username: data.username,
          passwordHash,
          role: data.role,
          divisionId: resolvedDivisionId,
          divisiAkses: resolvedDivisiAkses,
          isActive: data.isActive,
          updatedBy: ctx.user.id,
        },
        select: SAFE_USER_SELECT,
      });
    });

    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Username sudah digunakan. Pilih username lain." },
        { status: 409 }
      );
    }
    console.error("[POST /api/users] Error:", error);
    return NextResponse.json(
      { error: "Gagal menambahkan user baru." },
      { status: 500 }
    );
  }
}

