import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser } from "@/lib/session";
import { isValidUuid } from "@/lib/rbac";
import { HandoverTaskSchema, getZodErrorMessage } from "@/lib/validators";

export async function POST(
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

  const parsed = HandoverTaskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: getZodErrorMessage(parsed.error) },
      { status: 400 }
    );
  }

  const { targetUserId, handoverNotes } = parsed.data;

  if (targetUserId === user.id) {
    return NextResponse.json(
      { error: "Tidak dapat melakukan handover ke akun Anda sendiri." },
      { status: 400 }
    );
  }

  try {
    const existing = await prisma.task.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        divisionId: true,
        assignedTo: true,
        status: true,
        staffNotes: true,
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Tugas tidak ditemukan." },
        { status: 404 }
      );
    }

    if (existing.assignedTo !== user.id) {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Anda hanya dapat melakukan handover pada tugas milik Anda sendiri.",
        },
        { status: 403 }
      );
    }

    if (existing.status === "APPROVED") {
      return NextResponse.json(
        {
          error:
            "Tugas yang sudah APPROVED terkunci permanen dan tidak dapat di-handover.",
        },
        { status: 403 }
      );
    }

    if (existing.status === "WAITING_REVIEW") {
      return NextResponse.json(
        {
          error:
            "Tugas yang sedang menunggu review SPV tidak dapat di-handover.",
        },
        { status: 400 }
      );
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        name: true,
        username: true,
        role: true,
        divisionId: true,
        isActive: true,
      },
    });

    if (!targetUser || !targetUser.isActive) {
      return NextResponse.json(
        { error: "Rekan tujuan tidak ditemukan atau akun sedang nonaktif." },
        { status: 400 }
      );
    }

    if (targetUser.role !== "STAFF") {
      return NextResponse.json(
        {
          error:
            "Handover shift hanya dapat ditujukan ke rekan dengan role STAFF aktif.",
        },
        { status: 400 }
      );
    }

    if (targetUser.divisionId !== existing.divisionId) {
      return NextResponse.json(
        {
          error:
            "Handover shift hanya dapat dilakukan ke rekan STAFF pada divisi yang sama.",
        },
        { status: 403 }
      );
    }

    const handoverEntry = `[Handover dari ${user.name}]: ${handoverNotes}`;
    const combinedStaffNotes = existing.staffNotes
      ? `${existing.staffNotes}\n${handoverEntry}`
      : handoverEntry;

    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: existing.id },
        data: {
          assignedTo: targetUser.id,
          staffNotes: combinedStaffNotes,
          updatedBy: user.username,
        },
      });

      await tx.taskAuditLog.create({
        data: {
          taskId: existing.id,
          action: "HANDOVER",
          actorId: user.id,
          oldValue: JSON.stringify({
            assignedTo: existing.assignedTo,
            assigneeName: user.name,
            assigneeUsername: user.username,
          }),
          newValue: JSON.stringify({
            assignedTo: targetUser.id,
            assigneeName: targetUser.name,
            assigneeUsername: targetUser.username,
          }),
          notes: handoverNotes,
        },
      });
    });

    return NextResponse.json(
      {
        success: true,
        message: `Tugas "${existing.title}" berhasil di-handover ke ${targetUser.name} (@${targetUser.username}).`,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[POST /api/tasks/[id]/handover] Error:", error);
    return NextResponse.json(
      { error: "Gagal memproses handover shift." },
      { status: 500 }
    );
  }
}
