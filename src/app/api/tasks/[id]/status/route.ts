import { NextResponse } from "next/server";
import { computeDurationSeconds } from "@/lib/duration";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser } from "@/lib/session";
import { isValidUuid } from "@/lib/rbac";
import {
  StaffStatusUpdateSchema,
  StaffTargetStatusSchema,
  getZodErrorMessage,
} from "@/lib/validators";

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

  const baseParsed = StaffStatusUpdateSchema.safeParse(body);
  if (!baseParsed.success) {
    return NextResponse.json(
      { error: getZodErrorMessage(baseParsed.error) },
      { status: 400 }
    );
  }

  const { status: rawStatus, staffNotes: rawStaffNotes } = baseParsed.data;

  if (rawStatus === "APPROVED" || rawStatus === "REVISION") {
    return NextResponse.json(
      {
        error:
          "Status APPROVED dan REVISION hanya dapat ditetapkan oleh Leader/SPV melalui menu review.",
      },
      { status: 403 }
    );
  }

  const targetParsed = StaffTargetStatusSchema.safeParse(rawStatus);
  if (!targetParsed.success) {
    return NextResponse.json(
      {
        error:
          "Status tujuan tidak valid. Gunakan IN_PROGRESS, BLOCKED, atau WAITING_REVIEW.",
      },
      { status: 400 }
    );
  }

  const nextStatus = targetParsed.data;

  if (nextStatus === "BLOCKED" && rawStaffNotes.length < 3) {
    return NextResponse.json(
      {
        error:
          "Catatan kendala wajib diisi (minimal 3 karakter) saat menandai tugas sebagai BLOCKED.",
      },
      { status: 400 }
    );
  }

  try {
    const existing = await prisma.task.findUnique({
      where: { id },
      include: {
        checklists: {
          select: {
            id: true,
            label: true,
            isChecked: true,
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

    if (existing.assignedTo !== user.id) {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Anda hanya dapat mengubah status tugas yang ditugaskan kepada Anda.",
        },
        { status: 403 }
      );
    }

    if (existing.status === "APPROVED") {
      return NextResponse.json(
        {
          error:
            "Tugas yang sudah APPROVED terkunci permanen dan tidak dapat diubah.",
        },
        { status: 403 }
      );
    }

    if (existing.status === "WAITING_REVIEW") {
      return NextResponse.json(
        {
          error:
            "Tugas sedang menunggu review Leader/SPV dan tidak dapat diubah sebelum direview.",
        },
        { status: 400 }
      );
    }

    if (nextStatus === "IN_PROGRESS") {
      const canStartOrResume =
        existing.status === "PENDING" ||
        existing.status === "BLOCKED" ||
        existing.status === "REVISION";
      if (!canStartOrResume) {
        return NextResponse.json(
          { error: `Tugas dengan status ${existing.status} sudah dikerjakan.` },
          { status: 400 }
        );
      }
    }

    if (nextStatus === "WAITING_REVIEW") {
      const uncheckedItems = existing.checklists.filter((c) => !c.isChecked);
      if (uncheckedItems.length > 0) {
        return NextResponse.json(
          {
            error: `Masih ada ${uncheckedItems.length} item sub-checklist yang belum dicentang. Centang semua sub-checklist terlebih dahulu.`,
          },
          { status: 400 }
        );
      }

      if (!existing.proofPhotoPath) {
        return NextResponse.json(
          {
            error:
              "Foto bukti kerja wajib diunggah sebelum mengirim tugas untuk review.",
          },
          { status: 400 }
        );
      }
    }

    const nextStaffNotes =
      rawStaffNotes.length > 0 ? rawStaffNotes : existing.staffNotes;
    const now = new Date();
    const effectiveStartedAt = existing.startedAt ?? existing.createdAt;
    const nextDurationSeconds =
      nextStatus === "WAITING_REVIEW"
        ? computeDurationSeconds(effectiveStartedAt, now)
        : existing.durationSeconds;

    const updatedTask = await prisma.$transaction(async (tx) => {
      const updated = await tx.task.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          staffNotes: nextStaffNotes,
          startedAt:
            nextStatus === "IN_PROGRESS"
              ? existing.startedAt ?? now
              : nextStatus === "WAITING_REVIEW"
                ? existing.startedAt ?? effectiveStartedAt
                : existing.startedAt,
          submittedAt:
            nextStatus === "WAITING_REVIEW" ? now : existing.submittedAt,
          completedAt:
            nextStatus === "WAITING_REVIEW" ? now : existing.completedAt,
          durationSeconds: nextDurationSeconds,
          updatedBy: user.username,
        },
        include: {
          division: { select: { id: true, name: true } },
          template: { select: { id: true, title: true, scheduleType: true } },
          checklists: {
            select: { id: true, label: true, isChecked: true },
            orderBy: { id: "asc" },
          },
        },
      });

      const auditNote =
        nextStatus === "IN_PROGRESS"
          ? existing.status === "BLOCKED"
            ? "Staff melanjutkan pekerjaan dari status BLOCKED"
            : existing.status === "REVISION"
              ? "Staff mulai mengerjakan revisi"
              : "Staff mulai mengerjakan tugas"
          : nextStatus === "BLOCKED"
            ? `Kendala dilaporkan: ${rawStaffNotes}`
            : rawStaffNotes
              ? `Tugas dikirim untuk review SPV. Catatan: ${rawStaffNotes}`
              : "Tugas dikirim untuk review SPV";

      await tx.taskAuditLog.create({
        data: {
          taskId: existing.id,
          action: "STATUS_CHANGED",
          actorId: user.id,
          oldValue: JSON.stringify({
            status: existing.status,
            staffNotes: existing.staffNotes,
          }),
          newValue: JSON.stringify({
            status: updated.status,
            staffNotes: updated.staffNotes,
            proofPhotoPath: updated.proofPhotoPath,
            completedAt: updated.completedAt?.toISOString() ?? null,
          }),
          notes: auditNote,
        },
      });

      return updated;
    });

    return NextResponse.json(
      {
        task: {
          ...updatedTask,
          isOverdue:
            updatedTask.status !== "APPROVED" &&
            updatedTask.dueAt.getTime() < Date.now(),
          proofUrl: updatedTask.proofPhotoPath
            ? `/api/proofs/${updatedTask.proofPhotoPath}`
            : null,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[POST /api/tasks/[id]/status] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui status tugas." },
      { status: 500 }
    );
  }
}
