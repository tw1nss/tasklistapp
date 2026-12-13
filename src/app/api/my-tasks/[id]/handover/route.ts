import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, requireAuthenticatedUser } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { staffHandoverSchema } from "@/lib/validations";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const { user } = auth;
    const { id } = await params;

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = staffHandoverSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message || "Data handover shift tidak valid.",
        },
        { status: 400 }
      );
    }

    const existing = await prisma.task.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        divisionId: true,
        assignedTo: true,
        status: true,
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
            "Akses ditolak. Anda hanya dapat melakukan handover tugas milik Anda.",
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

    const { targetUserId, notes } = parsed.data;

    if (targetUserId === user.id) {
      return NextResponse.json(
        { error: "Tidak dapat melakukan handover ke akun Anda sendiri." },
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

    if (!targetUser) {
      return NextResponse.json(
        { error: "Rekan kerja tujuan handover tidak ditemukan." },
        { status: 404 }
      );
    }

    if (!targetUser.isActive) {
      return NextResponse.json(
        { error: "Rekan kerja tujuan sedang nonaktif." },
        { status: 400 }
      );
    }

    if (targetUser.role !== "STAFF") {
      return NextResponse.json(
        { error: "Handover shift hanya dapat ditujukan ke rekan dengan role STAFF." },
        { status: 400 }
      );
    }

    if (targetUser.divisionId !== existing.divisionId) {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Handover hanya diperbolehkan ke rekan dalam divisi yang sama.",
        },
        { status: 403 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const task = await tx.task.update({
        where: { id: existing.id },
        data: {
          assignedTo: targetUser.id,
          updatedBy: user.id,
        },
        select: {
          id: true,
          title: true,
          assignedTo: true,
          status: true,
          assignee: {
            select: {
              id: true,
              name: true,
              username: true,
            },
          },
        },
      });

      await tx.taskAuditLog.create({
        data: {
          taskId: task.id,
          action: "HANDOVER",
          actorId: user.id,
          oldValue: JSON.stringify({
            assignedTo: user.id,
            assigneeName: user.name,
          }),
          newValue: JSON.stringify({
            assignedTo: targetUser.id,
            assigneeName: targetUser.name,
          }),
          notes,
        },
      });

      return task;
    });

    return NextResponse.json({
      success: true,
      task: updated,
    });
  } catch (error) {
    console.error("[POST /api/my-tasks/[id]/handover] Error:", error);
    return NextResponse.json(
      { error: "Gagal memproses handover shift." },
      { status: 500 }
    );
  }
}

