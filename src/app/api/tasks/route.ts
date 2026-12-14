import { NextRequest, NextResponse } from "next/server";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
  resolveDivisionScope,
} from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import {
  createTaskSchema,
  taskPrioritySchema,
  taskStatusSchema,
} from "@/lib/validations";

const TASK_INCLUDE = {
  division: {
    select: {
      id: true,
      name: true,
    },
  },
  assignee: {
    select: {
      id: true,
      name: true,
      username: true,
      role: true,
      isActive: true,
    },
  },
  template: {
    select: {
      id: true,
      title: true,
      scheduleType: true,
    },
  },
  checklists: {
    orderBy: { id: "asc" as const },
  },
  _count: {
    select: {
      auditLogs: true,
      dccItems: true,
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

    const assignedTo = params.get("assignedTo")?.trim() || undefined;
    const statusParam = params.get("status")?.trim();
    const priorityParam = params.get("priority")?.trim();
    const taskTypeParam = params.get("taskType")?.trim().toUpperCase();
    const q = params.get("q")?.trim();

    const parsedStatus = statusParam
      ? taskStatusSchema.safeParse(statusParam)
      : null;
    if (parsedStatus && !parsedStatus.success) {
      return NextResponse.json(
        { error: "Filter status tugas tidak valid." },
        { status: 400 }
      );
    }

    const parsedPriority = priorityParam
      ? taskPrioritySchema.safeParse(priorityParam)
      : null;
    if (parsedPriority && !parsedPriority.success) {
      return NextResponse.json(
        { error: "Filter prioritas tugas tidak valid." },
        { status: 400 }
      );
    }

    const taskTypeWhere =
      taskTypeParam === "DCC"
        ? { taskType: "DCC" }
        : taskTypeParam === "GENERAL"
          ? { taskType: { not: "DCC" } }
          : {};

    const tasks = await prisma.task.findMany({
      where: {
        ...(scope.divisionId ? { divisionId: scope.divisionId } : {}),
        ...(assignedTo ? { assignedTo } : {}),
        ...(parsedStatus?.success ? { status: parsedStatus.data } : {}),
        ...(parsedPriority?.success ? { priority: parsedPriority.data } : {}),
        ...taskTypeWhere,
        ...(q
          ? {
              OR: [
                { title: { contains: q } },
                { description: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
      include: TASK_INCLUDE,
    });

    const now = new Date();
    const formatted = tasks.map((task) => ({
      ...task,
      isOverdue: task.status !== "APPROVED" && task.dueAt < now,
    }));

    return NextResponse.json({ tasks: formatted });
  } catch (error) {
    console.error("[GET /api/tasks] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat daftar tugas." },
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

    const parsed = createTaskSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Data tugas tidak valid." },
        { status: 400 }
      );
    }

    const data = parsed.data;

    // Pembatasan lintas divisi
    const divForbidden = assertDivisionAccess(ctx, data.divisionId);
    if (divForbidden) return divForbidden;

    const [division, assignee] = await Promise.all([
      prisma.division.findUnique({
        where: { id: data.divisionId },
        select: { id: true, name: true },
      }),
      prisma.user.findUnique({
        where: { id: data.assignedTo },
        select: { id: true, name: true, divisionId: true, isActive: true },
      }),
    ]);

    if (!division) {
      return NextResponse.json(
        { error: "Divisi yang dipilih tidak ditemukan." },
        { status: 404 }
      );
    }

    if (!assignee) {
      return NextResponse.json(
        { error: "PIC (user) yang dipilih tidak ditemukan." },
        { status: 404 }
      );
    }

    if (!assignee.isActive) {
      return NextResponse.json(
        { error: "PIC yang dipilih sedang nonaktif. Pilih user aktif." },
        { status: 400 }
      );
    }

    if (assignee.divisionId !== data.divisionId) {
      return NextResponse.json(
        { error: "PIC harus berasal dari divisi yang sama dengan tugas." },
        { status: 400 }
      );
    }

    const dueAtDate = new Date(data.dueAt);

    const task = await prisma.$transaction(async (tx) => {
      const created = await tx.task.create({
        data: {
          title: data.title,
          description: data.description || null,
          divisionId: data.divisionId,
          assignedTo: data.assignedTo,
          priority: data.priority,
          status: "PENDING",
          dueAt: dueAtDate,
          createdBy: ctx.user.id,
          updatedBy: ctx.user.id,
          checklists: {
            create: data.checklistItems.map((label) => ({
              label,
              isChecked: false,
            })),
          },
        },
        include: TASK_INCLUDE,
      });

      await tx.taskAuditLog.create({
        data: {
          taskId: created.id,
          action: "CREATED",
          actorId: ctx.user.id,
          oldValue: null,
          newValue: JSON.stringify({
            title: created.title,
            divisionId: created.divisionId,
            assignedTo: created.assignedTo,
            priority: created.priority,
            status: created.status,
            dueAt: created.dueAt.toISOString(),
            checklistCount: created.checklists.length,
          }),
          notes: "Tugas ad-hoc dibuat oleh Leader/SPV",
        },
      });

      return created;
    });

    return NextResponse.json(
      {
        task: {
          ...task,
          isOverdue: task.status !== "APPROVED" && task.dueAt < new Date(),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/tasks] Error:", error);
    return NextResponse.json(
      { error: "Gagal membuat tugas baru." },
      { status: 500 }
    );
  }
}

