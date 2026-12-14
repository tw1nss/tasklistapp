import { NextRequest, NextResponse } from "next/server";
import { assertDivisionAccess, requireLeaderSpv } from "@/lib/api-auth";
import { computeDccSummary } from "@/lib/dcc-filters";
import { prisma } from "@/lib/prisma";
import { buildProofUrls, parseProofPaths } from "@/lib/proof-paths";

interface RouteParams {
  params: Promise<{ id: string }>;
}

function safeParseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const { id } = await params;

    const task = await prisma.task.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        description: true,
        taskType: true,
        divisionId: true,
        priority: true,
        status: true,
        dueAt: true,
        startedAt: true,
        submittedAt: true,
        durationSeconds: true,
        completedAt: true,
        approvedAt: true,
        proofPhotoPath: true,
        staffNotes: true,
        revisionNotes: true,
        division: { select: { id: true, name: true } },
        assignee: {
          select: { id: true, name: true, username: true, role: true },
        },
        approver: { select: { id: true, name: true, username: true } },
        checklists: { orderBy: { id: "asc" } },
        dccItems: {
          orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
        },
      },
    });

    if (!task) {
      return NextResponse.json(
        { error: "Tugas tidak ditemukan." },
        { status: 404 }
      );
    }

    const divForbidden = assertDivisionAccess(ctx, task.divisionId);
    if (divForbidden) return divForbidden;

    const logs = await prisma.taskAuditLog.findMany({
      where: { taskId: task.id },
      orderBy: { createdAt: "desc" },
      include: {
        actor: {
          select: {
            id: true,
            name: true,
            username: true,
            role: true,
          },
        },
      },
    });

    const formattedLogs = logs.map((log) => ({
      id: log.id,
      action: log.action,
      notes: log.notes,
      createdAt: log.createdAt,
      actor: log.actor,
      oldValue: safeParseJson(log.oldValue),
      newValue: safeParseJson(log.newValue),
    }));

    const proofPaths = parseProofPaths(task.proofPhotoPath);
    const proofUrls = buildProofUrls(task.proofPhotoPath);

    return NextResponse.json({
      task: {
        ...task,
        isOverdue: task.status !== "APPROVED" && task.dueAt < new Date(),
        proofPaths,
        proofUrls,
        proofUrl: proofUrls[0] ?? null,
        dccSummary: computeDccSummary(task.dccItems),
      },
      logs: formattedLogs,
    });
  } catch (error) {
    console.error("[GET /api/tasks/[id]/audit-logs] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat riwayat audit log tugas." },
      { status: 500 }
    );
  }
}

