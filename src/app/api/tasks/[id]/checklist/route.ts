import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser } from "@/lib/session";
import { isValidUuid } from "@/lib/rbac";
import { ToggleChecklistSchema, getZodErrorMessage } from "@/lib/validators";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sesi tidak valid atau akun nonaktif. Silakan login ulang." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json(
      { error: "ID tugas tidak valid." },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format payload tidak valid." },
      { status: 400 }
    );
  }

  const parsed = ToggleChecklistSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: getZodErrorMessage(parsed.error) },
      { status: 400 }
    );
  }

  const { checklistId, isChecked } = parsed.data;

  try {
    const task = await prisma.task.findUnique({
      where: { id },
      select: {
        id: true,
        assignedTo: true,
        status: true,
      },
    });

    if (!task) {
      return NextResponse.json(
        { error: "Tugas tidak ditemukan." },
        { status: 404 }
      );
    }

    if (task.assignedTo !== user.id) {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Anda hanya dapat memperbarui checklist tugas milik Anda sendiri.",
        },
        { status: 403 }
      );
    }

    if (task.status === "APPROVED") {
      return NextResponse.json(
        {
          error:
            "Tugas yang sudah APPROVED terkunci permanen dan tidak dapat diubah.",
        },
        { status: 403 }
      );
    }

    if (task.status === "WAITING_REVIEW") {
      return NextResponse.json(
        {
          error:
            "Tugas sedang menunggu review Leader/SPV sehingga checklist tidak dapat diubah.",
        },
        { status: 400 }
      );
    }

    const existingItem = await prisma.taskChecklist.findFirst({
      where: {
        id: checklistId,
        taskId: task.id,
      },
      select: { id: true },
    });

    if (!existingItem) {
      return NextResponse.json(
        { error: "Item sub-checklist tidak ditemukan pada tugas ini." },
        { status: 404 }
      );
    }

    const updatedItem = await prisma.$transaction(async (tx) => {
      const checklist = await tx.taskChecklist.update({
        where: { id: checklistId },
        data: { isChecked },
        select: {
          id: true,
          label: true,
          isChecked: true,
        },
      });

      await tx.task.update({
        where: { id: task.id },
        data: { updatedBy: user.username },
      });

      return checklist;
    });

    return NextResponse.json({ checklist: updatedItem }, { status: 200 });
  } catch (error) {
    console.error("[PATCH /api/tasks/[id]/checklist] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui status sub-checklist." },
      { status: 500 }
    );
  }
}
