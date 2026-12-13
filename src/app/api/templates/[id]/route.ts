import { NextRequest, NextResponse } from "next/server";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
} from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { parseChecklistJson, updateTemplateSchema } from "@/lib/validations";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const TEMPLATE_INCLUDE = {
  division: {
    select: {
      id: true,
      name: true,
    },
  },
  _count: {
    select: {
      tasks: true,
    },
  },
};

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const { id } = await params;

    const existing = await prisma.taskTemplate.findUnique({
      where: { id },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Template tugas rutin tidak ditemukan." },
        { status: 404 }
      );
    }

    const existingDivForbidden = assertDivisionAccess(ctx, existing.divisionId);
    if (existingDivForbidden) return existingDivForbidden;

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = updateTemplateSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message || "Data template tidak valid.",
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const nextDivisionId = data.divisionId ?? existing.divisionId;

    const nextDivForbidden = assertDivisionAccess(ctx, nextDivisionId);
    if (nextDivForbidden) return nextDivForbidden;

    if (data.divisionId) {
      const division = await prisma.division.findUnique({
        where: { id: nextDivisionId },
        select: { id: true },
      });
      if (!division) {
        return NextResponse.json(
          { error: "Divisi tujuan tidak ditemukan." },
          { status: 404 }
        );
      }
    }

    const template = await prisma.$transaction(async (tx) => {
      return tx.taskTemplate.update({
        where: { id },
        data: {
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.description !== undefined
            ? { description: data.description || null }
            : {}),
          divisionId: nextDivisionId,
          ...(data.defaultPriority !== undefined
            ? { defaultPriority: data.defaultPriority }
            : {}),
          ...(data.scheduleType !== undefined
            ? { scheduleType: data.scheduleType }
            : {}),
          ...(data.checklistItems !== undefined
            ? { checklistItems: JSON.stringify(data.checklistItems) }
            : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
          updatedBy: ctx.user.id,
        },
        include: TEMPLATE_INCLUDE,
      });
    });

    return NextResponse.json({
      template: {
        ...template,
        checklistItems: parseChecklistJson(template.checklistItems),
      },
    });
  } catch (error) {
    console.error("[PATCH /api/templates/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui template tugas rutin." },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const { id } = await params;

    const existing = await prisma.taskTemplate.findUnique({
      where: { id },
      select: { id: true, divisionId: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Template tugas rutin tidak ditemukan." },
        { status: 404 }
      );
    }

    const divForbidden = assertDivisionAccess(ctx, existing.divisionId);
    if (divForbidden) return divForbidden;

    await prisma.$transaction(async (tx) => {
      await tx.taskTemplate.delete({ where: { id } });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[DELETE /api/templates/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus template tugas rutin." },
      { status: 500 }
    );
  }
}

