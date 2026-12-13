import { NextRequest, NextResponse } from "next/server";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
} from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { reviewTaskSchema } from "@/lib/validations";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const { id } = await params;

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = reviewTaskSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Payload review tugas tidak valid.",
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
        status: true,
        revisionNotes: true,
        proofPhotoPath: true,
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

    if (existing.status !== "WAITING_REVIEW") {
      return NextResponse.json(
        {
          error: `Tugas berstatus ${existing.status} tidak berada di antrean review (WAITING_REVIEW).`,
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;

    if (payload.decision === "APPROVE") {
      const approvedAt = new Date();

      const updated = await prisma.$transaction(async (tx) => {
        const task = await tx.task.update({
          where: { id: existing.id },
          data: {
            status: "APPROVED",
            approvedAt,
            approvedBy: ctx.user.id,
            updatedBy: ctx.user.id,
          },
          include: {
            division: { select: { id: true, name: true } },
            assignee: {
              select: { id: true, name: true, username: true, role: true },
            },
            approver: { select: { id: true, name: true } },
          },
        });

        await tx.taskAuditLog.create({
          data: {
            taskId: task.id,
            action: "APPROVED",
            actorId: ctx.user.id,
            oldValue: JSON.stringify({ status: existing.status }),
            newValue: JSON.stringify({
              status: "APPROVED",
              approvedBy: ctx.user.id,
              approvedAt: approvedAt.toISOString(),
            }),
            notes: payload.notes || "Tugas disetujui oleh Leader/SPV",
          },
        });

        return task;
      });

      return NextResponse.json({ task: updated });
    }

    // Decision: REVISION
    const updated = await prisma.$transaction(async (tx) => {
      const task = await tx.task.update({
        where: { id: existing.id },
        data: {
          status: "REVISION",
          revisionNotes: payload.revisionNotes,
          updatedBy: ctx.user.id,
        },
        include: {
          division: { select: { id: true, name: true } },
          assignee: {
            select: { id: true, name: true, username: true, role: true },
          },
        },
      });

      await tx.taskAuditLog.create({
        data: {
          taskId: task.id,
          action: "REVISED",
          actorId: ctx.user.id,
          oldValue: JSON.stringify({
            status: existing.status,
            revisionNotes: existing.revisionNotes,
          }),
          newValue: JSON.stringify({
            status: "REVISION",
            revisionNotes: payload.revisionNotes,
          }),
          notes: payload.revisionNotes,
        },
      });

      return task;
    });

    return NextResponse.json({ task: updated });
  } catch (error) {
    console.error("[POST /api/tasks/[id]/review] Error:", error);
    return NextResponse.json(
      { error: "Gagal memproses review tugas." },
      { status: 500 }
    );
  }
}

