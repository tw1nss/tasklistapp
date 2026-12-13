import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/api-auth";
import { computeDccSummary } from "@/lib/dcc-filters";
import { prisma } from "@/lib/prisma";
import { buildProofUrls, parseProofPaths } from "@/lib/proof-paths";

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

export async function GET() {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const { user } = auth;

    const [tasks, colleagues] = await Promise.all([
      prisma.task.findMany({
        where: {
          assignedTo: user.id,
        },
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        include: MY_TASK_INCLUDE,
      }),
      prisma.user.findMany({
        where: {
          divisionId: user.divisionId,
          role: "STAFF",
          isActive: true,
          id: { not: user.id },
        },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          username: true,
        },
      }),
    ]);

    const now = new Date();
    const formattedTasks = tasks.map((task) => {
      const proofPaths = parseProofPaths(task.proofPhotoPath);
      const proofUrls = buildProofUrls(task.proofPhotoPath);
      return {
        ...task,
        isOverdue: task.status !== "APPROVED" && task.dueAt < now,
        proofPaths,
        proofUrls,
        proofUrl: proofUrls[0] ?? null,
        dccSummary: computeDccSummary(task.dccItems),
      };
    });

    return NextResponse.json({
      tasks: formattedTasks,
      colleagues,
      serverNow: now.toISOString(),
    });
  } catch (error) {
    console.error("[GET /api/my-tasks] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat daftar tugas Anda." },
      { status: 500 }
    );
  }
}

