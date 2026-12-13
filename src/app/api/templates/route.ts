import { NextRequest, NextResponse } from "next/server";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
  resolveDivisionScope,
} from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import {
  createTemplateSchema,
  parseChecklistJson,
  scheduleTypeSchema,
} from "@/lib/validations";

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

export async function GET(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const params = request.nextUrl.searchParams;
    const scope = resolveDivisionScope(ctx, params.get("divisionId"));
    if (!scope.ok) return scope.response;

    const scheduleParam = params.get("scheduleType")?.trim();
    const statusParam = params.get("status")?.trim();
    const q = params.get("q")?.trim();

    const parsedSchedule = scheduleParam
      ? scheduleTypeSchema.safeParse(scheduleParam)
      : null;
    if (parsedSchedule && !parsedSchedule.success) {
      return NextResponse.json(
        { error: "Filter tipe jadwal tidak valid." },
        { status: 400 }
      );
    }

    const templates = await prisma.taskTemplate.findMany({
      where: {
        ...(scope.divisionId ? { divisionId: scope.divisionId } : {}),
        ...(parsedSchedule?.success
          ? { scheduleType: parsedSchedule.data }
          : {}),
        ...(statusParam === "active"
          ? { isActive: true }
          : statusParam === "inactive"
            ? { isActive: false }
            : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q } },
                { description: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: [{ isActive: "desc" }, { title: "asc" }],
      include: TEMPLATE_INCLUDE,
    });

    const formatted = templates.map((tpl) => ({
      ...tpl,
      checklistItems: parseChecklistJson(tpl.checklistItems),
    }));

    return NextResponse.json({ templates: formatted });
  } catch (error) {
    console.error("[GET /api/templates] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat template tugas rutin." },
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

    const parsed = createTemplateSchema.safeParse(bodyResult.data);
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
    const divForbidden = assertDivisionAccess(ctx, data.divisionId);
    if (divForbidden) return divForbidden;

    const division = await prisma.division.findUnique({
      where: { id: data.divisionId },
      select: { id: true },
    });

    if (!division) {
      return NextResponse.json(
        { error: "Divisi yang dipilih tidak ditemukan." },
        { status: 404 }
      );
    }

    const template = await prisma.$transaction(async (tx) => {
      return tx.taskTemplate.create({
        data: {
          title: data.title,
          description: data.description || null,
          divisionId: data.divisionId,
          defaultPriority: data.defaultPriority,
          scheduleType: data.scheduleType,
          checklistItems: JSON.stringify(data.checklistItems),
          isActive: data.isActive,
          createdBy: ctx.user.id,
          updatedBy: ctx.user.id,
        },
        include: TEMPLATE_INCLUDE,
      });
    });

    return NextResponse.json(
      {
        template: {
          ...template,
          checklistItems: parseChecklistJson(template.checklistItems),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/templates] Error:", error);
    return NextResponse.json(
      { error: "Gagal membuat template tugas rutin." },
      { status: 500 }
    );
  }
}

