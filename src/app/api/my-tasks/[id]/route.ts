import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, requireAuthenticatedUser } from "@/lib/api-auth";
import { checkDccItemCompleteness, computeDccSummary } from "@/lib/dcc-filters";
import { computeDurationSeconds } from "@/lib/duration";
import { prisma } from "@/lib/prisma";
import { buildProofUrls, parseProofPaths } from "@/lib/proof-paths";
import { staffTaskActionSchema } from "@/lib/validations";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const MY_TASK_INCLUDE = {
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
    },
  },
  approver: {
    select: {
      id: true,
      name: true,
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
  dccItems: {
    orderBy: [{ rackName: "asc" as const }, { skuNumber: "asc" as const }],
  },
};

function formatTaskProofFields(proofPhotoPath: string | null) {
  const proofPaths = parseProofPaths(proofPhotoPath);
  const proofUrls = buildProofUrls(proofPhotoPath);
  return {
    proofPaths,
    proofUrls,
    proofUrl: proofUrls[0] ?? null,
  };
}

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const { user } = auth;
    const { id } = await params;

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = staffTaskActionSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message || "Aksi pembaruan tugas tidak valid.",
        },
        { status: 400 }
      );
    }

    const existing = await prisma.task.findUnique({
      where: { id },
      include: {
        checklists: {
          orderBy: { id: "asc" },
        },
        dccItems: {
          orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
        },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Tugas tidak ditemukan." },
        { status: 404 }
      );
    }

    // Validasi ketat kepemilikan tugas
    if (existing.assignedTo !== user.id) {
      return NextResponse.json(
        {
          error:
            "Akses ditolak. Anda hanya dapat mengubah tugas yang ditugaskan kepada Anda.",
        },
        { status: 403 }
      );
    }

    // Penguncian permanen untuk tugas yang sudah APPROVED
    if (existing.status === "APPROVED") {
      return NextResponse.json(
        {
          error:
            "Tugas yang sudah APPROVED terkunci permanen dan tidak dapat diubah.",
        },
        { status: 403 }
      );
    }

    const payload = parsed.data;

    if (payload.action === "START") {
      if (
        existing.status !== "PENDING" &&
        existing.status !== "BLOCKED" &&
        existing.status !== "REVISION"
      ) {
        return NextResponse.json(
          {
            error: `Tugas dengan status ${existing.status} tidak dapat dimulai ulang.`,
          },
          { status: 400 }
        );
      }

      const now = new Date();
      const updated = await prisma.$transaction(async (tx) => {
        const task = await tx.task.update({
          where: { id: existing.id },
          data: {
            status: "IN_PROGRESS",
            startedAt: existing.startedAt ?? now,
            updatedBy: user.id,
          },
          include: MY_TASK_INCLUDE,
        });

        await tx.taskAuditLog.create({
          data: {
            taskId: task.id,
            action: "STATUS_CHANGED",
            actorId: user.id,
            oldValue: JSON.stringify({ status: existing.status }),
            newValue: JSON.stringify({ status: "IN_PROGRESS" }),
            notes:
              existing.status === "PENDING"
                ? "Staff mulai mengerjakan tugas"
                : `Staff melanjutkan pengerjaan tugas dari status ${existing.status}`,
          },
        });

        return task;
      });

      return NextResponse.json({
        task: {
          ...updated,
          isOverdue: updated.status !== "APPROVED" && updated.dueAt < new Date(),
          ...formatTaskProofFields(updated.proofPhotoPath),
          dccSummary: computeDccSummary(updated.dccItems),
        },
      });
    }

    if (payload.action === "BLOCK") {
      if (existing.status === "WAITING_REVIEW") {
        return NextResponse.json(
          {
            error:
              "Tugas sedang menunggu review SPV dan tidak dapat ditandai BLOCKED.",
          },
          { status: 400 }
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const task = await tx.task.update({
          where: { id: existing.id },
          data: {
            status: "BLOCKED",
            staffNotes: payload.staffNotes,
            updatedBy: user.id,
          },
          include: MY_TASK_INCLUDE,
        });

        await tx.taskAuditLog.create({
          data: {
            taskId: task.id,
            action: "STATUS_CHANGED",
            actorId: user.id,
            oldValue: JSON.stringify({
              status: existing.status,
              staffNotes: existing.staffNotes,
            }),
            newValue: JSON.stringify({
              status: "BLOCKED",
              staffNotes: payload.staffNotes,
            }),
            notes: `Kendala dilaporkan: ${payload.staffNotes}`,
          },
        });

        return task;
      });

      return NextResponse.json({
        task: {
          ...updated,
          isOverdue: updated.status !== "APPROVED" && updated.dueAt < new Date(),
          ...formatTaskProofFields(updated.proofPhotoPath),
          dccSummary: computeDccSummary(updated.dccItems),
        },
      });
    }

    if (payload.action === "TOGGLE_CHECKLIST") {
      if (existing.status === "WAITING_REVIEW") {
        return NextResponse.json(
          {
            error:
              "Checklist tidak dapat diubah saat tugas sedang menunggu review SPV.",
          },
          { status: 400 }
        );
      }

      const targetItem = existing.checklists.find(
        (item) => item.id === payload.checklistId
      );
      if (!targetItem) {
        return NextResponse.json(
          { error: "Item sub-checklist tidak ditemukan pada tugas ini." },
          { status: 404 }
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        await tx.taskChecklist.update({
          where: { id: targetItem.id },
          data: { isChecked: payload.isChecked },
        });

        return tx.task.update({
          where: { id: existing.id },
          data: { updatedBy: user.id },
          include: MY_TASK_INCLUDE,
        });
      });

      return NextResponse.json({
        task: {
          ...updated,
          isOverdue: updated.status !== "APPROVED" && updated.dueAt < new Date(),
          ...formatTaskProofFields(updated.proofPhotoPath),
          dccSummary: computeDccSummary(updated.dccItems),
        },
      });
    }

    // Action: SUBMIT_REVIEW (WAITING_REVIEW)
    if (existing.status !== "IN_PROGRESS" && existing.status !== "REVISION") {
      return NextResponse.json(
        {
          error:
            existing.status === "WAITING_REVIEW"
              ? "Tugas sudah dikirim untuk review SPV."
              : "Mulai kerjakan tugas terlebih dahulu sebelum mengirim untuk review.",
        },
        { status: 400 }
      );
    }

    // Validasi ketat TRD: wajib semua TaskChecklist tercentang
    const uncheckedItems = existing.checklists.filter((c) => !c.isChecked);
    if (uncheckedItems.length > 0) {
      return NextResponse.json(
        {
          error: `Masih ada ${uncheckedItems.length} item sub-checklist yang belum dicentang.`,
        },
        { status: 400 }
      );
    }

    if (existing.taskType === "DCC") {
      // Validasi ketat Input DCC: setiap SKU wajib lengkap (SLOC Actual, Expired Date, Fisik Good/Bad/Sales, Label Barcode & SLOC, minimal Evidence 1)
      if (existing.dccItems.length === 0) {
        return NextResponse.json(
          { error: "Tugas DCC tidak memiliki item SKU untuk dikirim." },
          { status: 400 }
        );
      }

      const incompleteDetails: string[] = [];
      for (const item of existing.dccItems) {
        const check = checkDccItemCompleteness(item);
        if (!check.complete) {
          incompleteDetails.push(
            `${item.skuNumber} (${item.rackName}): belum isi ${check.missingFields.join(", ")}`
          );
        }
      }

      if (incompleteDetails.length > 0) {
        const preview = incompleteDetails.slice(0, 2).join(" • ");
        const extra =
          incompleteDetails.length > 2
            ? ` (+${incompleteDetails.length - 2} SKU lainnya)`
            : "";
        return NextResponse.json(
          {
            error: `Masih ada ${incompleteDetails.length} item DCC yang belum lengkap. ${preview}${extra}`,
          },
          { status: 400 }
        );
      }
    } else {
      // Validasi ketat tugas reguler: wajib sudah ada minimal 1 foto bukti kerja
      const existingProofPaths = parseProofPaths(existing.proofPhotoPath);
      if (existingProofPaths.length === 0) {
        return NextResponse.json(
          {
            error:
              "Foto bukti kerja wajib diunggah sebelum menyelesaikan tugas.",
          },
          { status: 400 }
        );
      }
    }

    const nextStaffNotes =
      payload.staffNotes !== undefined
        ? payload.staffNotes || null
        : existing.staffNotes;

    const now = new Date();
    const effectiveStartedAt = existing.startedAt ?? existing.createdAt;
    const computedDurationSeconds = computeDurationSeconds(
      effectiveStartedAt,
      now
    );

    const updated = await prisma.$transaction(async (tx) => {
      const task = await tx.task.update({
        where: { id: existing.id },
        data: {
          status: "WAITING_REVIEW",
          startedAt: existing.startedAt ?? effectiveStartedAt,
          submittedAt: now,
          completedAt: now,
          durationSeconds: computedDurationSeconds,
          staffNotes: nextStaffNotes,
          updatedBy: user.id,
        },
        include: MY_TASK_INCLUDE,
      });

      await tx.taskAuditLog.create({
        data: {
          taskId: task.id,
          action: "STATUS_CHANGED",
          actorId: user.id,
          oldValue: JSON.stringify({ status: existing.status }),
          newValue: JSON.stringify({
            status: "WAITING_REVIEW",
            proofPhotoPath: task.proofPhotoPath,
            staffNotes: task.staffNotes,
            submittedAt: now.toISOString(),
            durationSeconds: computedDurationSeconds,
          }),
          notes:
            task.staffNotes ||
            "Tugas diselesaikan dan dikirim untuk review Leader/SPV",
        },
      });

      return task;
    });

    return NextResponse.json({
      task: {
        ...updated,
        isOverdue: updated.status !== "APPROVED" && updated.dueAt < new Date(),
        ...formatTaskProofFields(updated.proofPhotoPath),
        dccSummary: computeDccSummary(updated.dccItems),
      },
    });
  } catch (error) {
    console.error("[PATCH /api/my-tasks/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui progres tugas." },
      { status: 500 }
    );
  }
}

