import { NextRequest, NextResponse } from "next/server";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
} from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { deleteProofFileIfExists, deleteProofFiles } from "@/lib/proof-storage";
import { updateTaskSchema } from "@/lib/validations";

interface RouteParams {
  params: Promise<{ id: string }>;
}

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
    },
  },
};

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const { id } = await params;

    const existing = await prisma.task.findUnique({
      where: { id },
      include: {
        checklists: {
          orderBy: { id: "asc" },
        },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Tugas tidak ditemukan." },
        { status: 404 }
      );
    }

    // Tolak mutasi tugas lintas divisi
    const existingDivForbidden = assertDivisionAccess(ctx, existing.divisionId);
    if (existingDivForbidden) return existingDivForbidden;

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = updateTaskSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Data tugas tidak valid." },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const nextDivisionId = data.divisionId ?? existing.divisionId;
    const nextAssignedTo = data.assignedTo ?? existing.assignedTo;

    const nextDivForbidden = assertDivisionAccess(ctx, nextDivisionId);
    if (nextDivForbidden) return nextDivForbidden;

    const [division, assignee] = await Promise.all([
      prisma.division.findUnique({
        where: { id: nextDivisionId },
        select: { id: true },
      }),
      prisma.user.findUnique({
        where: { id: nextAssignedTo },
        select: { id: true, divisionId: true, isActive: true },
      }),
    ]);

    if (!division) {
      return NextResponse.json(
        { error: "Divisi tujuan tidak ditemukan." },
        { status: 404 }
      );
    }

    if (!assignee) {
      return NextResponse.json(
        { error: "PIC yang dipilih tidak ditemukan." },
        { status: 404 }
      );
    }

    if (!assignee.isActive) {
      return NextResponse.json(
        { error: "PIC yang dipilih sedang nonaktif. Pilih user aktif." },
        { status: 400 }
      );
    }

    if (assignee.divisionId !== nextDivisionId) {
      return NextResponse.json(
        { error: "PIC harus berasal dari divisi yang sama dengan tugas." },
        { status: 400 }
      );
    }

    const updatedTask = await prisma.$transaction(async (tx) => {
      if (data.checklistItems !== undefined) {
        const existingIds = new Set(existing.checklists.map((c) => c.id));
        const incomingWithId = data.checklistItems.filter(
          (item) => item.id && existingIds.has(item.id)
        );
        const keepIds = new Set(incomingWithId.map((item) => item.id!));
        const removeIds = existing.checklists
          .filter((c) => !keepIds.has(c.id))
          .map((c) => c.id);

        if (removeIds.length > 0) {
          await tx.taskChecklist.deleteMany({
            where: { id: { in: removeIds }, taskId: existing.id },
          });
        }

        for (const item of incomingWithId) {
          await tx.taskChecklist.update({
            where: { id: item.id! },
            data: { label: item.label },
          });
        }

        const newItems = data.checklistItems.filter(
          (item) => !item.id || !existingIds.has(item.id)
        );

        if (newItems.length > 0) {
          await tx.taskChecklist.createMany({
            data: newItems.map((item) => ({
              taskId: existing.id,
              label: item.label,
              isChecked: false,
            })),
          });
        }
      }

      const updated = await tx.task.update({
        where: { id: existing.id },
        data: {
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.description !== undefined
            ? { description: data.description || null }
            : {}),
          divisionId: nextDivisionId,
          assignedTo: nextAssignedTo,
          ...(data.priority !== undefined ? { priority: data.priority } : {}),
          ...(data.dueAt !== undefined ? { dueAt: new Date(data.dueAt) } : {}),
          updatedBy: ctx.user.id,
        },
        include: TASK_INCLUDE,
      });

      await tx.taskAuditLog.create({
        data: {
          taskId: updated.id,
          action: "EDITED",
          actorId: ctx.user.id,
          oldValue: JSON.stringify({
            title: existing.title,
            description: existing.description,
            divisionId: existing.divisionId,
            assignedTo: existing.assignedTo,
            priority: existing.priority,
            dueAt: existing.dueAt.toISOString(),
            checklists: existing.checklists.map((c) => c.label),
          }),
          newValue: JSON.stringify({
            title: updated.title,
            description: updated.description,
            divisionId: updated.divisionId,
            assignedTo: updated.assignedTo,
            priority: updated.priority,
            dueAt: updated.dueAt.toISOString(),
            checklists: updated.checklists.map((c) => c.label),
          }),
          notes: "Detail tugas diperbarui oleh Leader/SPV",
        },
      });

      return updated;
    });

    return NextResponse.json({
      task: {
        ...updatedTask,
        isOverdue:
          updatedTask.status !== "APPROVED" && updatedTask.dueAt < new Date(),
      },
    });
  } catch (error) {
    console.error("[PATCH /api/tasks/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui tugas." },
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

    const existing = await prisma.task.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        divisionId: true,
        assignedTo: true,
        status: true,
        proofPhotoPath: true,
        dccItems: {
          select: {
            evidencePhoto1: true,
            evidencePhoto2: true,
          },
        },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Tugas tidak ditemukan." },
        { status: 404 }
      );
    }

    const divForbidden = assertDivisionAccess(ctx, existing.divisionId);
    if (divForbidden) return divForbidden;

    await prisma.$transaction(async (tx) => {
      await tx.taskAuditLog.create({
        data: {
          taskId: existing.id,
          action: "DELETED",
          actorId: ctx.user.id,
          oldValue: JSON.stringify(existing),
          newValue: null,
          notes: "Tugas dihapus oleh Leader/SPV",
        },
      });

      await tx.task.delete({ where: { id: existing.id } });
    });

    await deleteProofFiles(existing.proofPhotoPath);
    const dccEvidencePaths = existing.dccItems
      .flatMap((i) => [i.evidencePhoto1, i.evidencePhoto2])
      .filter((p): p is string => Boolean(p));
    if (dccEvidencePaths.length > 0) {
      await Promise.all(dccEvidencePaths.map((p) => deleteProofFileIfExists(p)));
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[DELETE /api/tasks/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus tugas." },
      { status: 500 }
    );
  }
}

