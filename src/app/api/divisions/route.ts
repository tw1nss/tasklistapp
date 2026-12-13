import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import {
  parseJsonBody,
  requireAllDivisions,
  requireLeaderSpv,
} from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { createDivisionSchema } from "@/lib/validations";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const manageMode = request.nextUrl.searchParams.get("manage") === "1";
    if (manageMode) {
      const forbidden = requireAllDivisions(ctx);
      if (forbidden) return forbidden;
    }

    const q = request.nextUrl.searchParams.get("q")?.trim();

    const divisions = await prisma.division.findMany({
      where: {
        ...(ctx.isAllDivisions
          ? {}
          : { id: ctx.allowedDivisionId ?? "__none__" }),
        ...(q ? { name: { contains: q } } : {}),
      },
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: {
            users: true,
            tasks: true,
            taskTemplates: true,
          },
        },
      },
    });

    return NextResponse.json({ divisions });
  } catch (error) {
    console.error("[GET /api/divisions] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat daftar divisi." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const forbidden = requireAllDivisions(ctx);
    if (forbidden) return forbidden;

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = createDivisionSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Data divisi tidak valid." },
        { status: 400 }
      );
    }

    const division = await prisma.$transaction(async (tx) => {
      return tx.division.create({
        data: {
          name: parsed.data.name,
          updatedBy: ctx.user.id,
        },
        include: {
          _count: {
            select: {
              users: true,
              tasks: true,
              taskTemplates: true,
            },
          },
        },
      });
    });

    return NextResponse.json({ division }, { status: 201 });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Nama divisi sudah digunakan. Gunakan nama lain." },
        { status: 409 }
      );
    }
    console.error("[POST /api/divisions] Error:", error);
    return NextResponse.json(
      { error: "Gagal membuat divisi baru." },
      { status: 500 }
    );
  }
}

