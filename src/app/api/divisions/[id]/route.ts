import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import {
  parseJsonBody,
  requireAllDivisions,
  requireLeaderSpv,
} from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { updateDivisionSchema } from "@/lib/validations";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const forbidden = requireAllDivisions(ctx);
    if (forbidden) return forbidden;

    const { id } = await params;
    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = updateDivisionSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Data divisi tidak valid." },
        { status: 400 }
      );
    }

    const existing = await prisma.division.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Divisi tidak ditemukan." },
        { status: 404 }
      );
    }

    const division = await prisma.$transaction(async (tx) => {
      return tx.division.update({
        where: { id },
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

    return NextResponse.json({ division });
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
    console.error("[PATCH /api/divisions/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui divisi." },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const forbidden = requireAllDivisions(ctx);
    if (forbidden) return forbidden;

    const { id } = await params;
    const existing = await prisma.division.findUnique({
      where: { id },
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

    if (!existing) {
      return NextResponse.json(
        { error: "Divisi tidak ditemukan." },
        { status: 404 }
      );
    }

    const totalLinked =
      existing._count.users +
      existing._count.tasks +
      existing._count.taskTemplates;

    if (totalLinked > 0) {
      return NextResponse.json(
        {
          error: `Divisi "${existing.name}" tidak dapat dihapus karena masih memiliki ${existing._count.users} user, ${existing._count.tasks} tugas, dan ${existing._count.taskTemplates} template.`,
        },
        { status: 409 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.division.delete({ where: { id } });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[DELETE /api/divisions/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus divisi." },
      { status: 500 }
    );
  }
}

