import { NextRequest, NextResponse } from "next/server";
import {
  assertDivisionAccess,
  parseJsonBody,
  requireLeaderSpv,
} from "@/lib/api-auth";
import { DCC_DB_CHUNK_SIZE } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import {
  deleteProofFileIfExists,
  deleteProofFiles,
} from "@/lib/proof-storage";
import { bulkDeleteTasksSchema } from "@/lib/validations";

export async function POST(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = bulkDeleteTasksSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Daftar ID tugas yang akan dihapus tidak valid.",
        },
        { status: 400 }
      );
    }

    const uniqueTaskIds = Array.from(new Set(parsed.data.taskIds));

    const targetTasks: {
      id: string;
      title: string;
      taskType: string;
      divisionId: string;
      assignedTo: string;
      status: string;
      proofPhotoPath: string | null;
      dccItems: {
        evidencePhoto1: string | null;
        evidencePhoto2: string | null;
      }[];
    }[] = [];

    for (let i = 0; i < uniqueTaskIds.length; i += DCC_DB_CHUNK_SIZE) {
      const idChunk = uniqueTaskIds.slice(i, i + DCC_DB_CHUNK_SIZE);
      const part = await prisma.task.findMany({
        where: { id: { in: idChunk } },
        select: {
          id: true,
          title: true,
          taskType: true,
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
      targetTasks.push(...part);
    }

    if (targetTasks.length === 0) {
      return NextResponse.json(
        { error: "Tugas yang dipilih tidak ditemukan." },
        { status: 404 }
      );
    }

    // Validasi divisiAkses ketat untuk SETIAP tugas yang akan dihapus
    for (const task of targetTasks) {
      const forbidden = assertDivisionAccess(ctx, task.divisionId);
      if (forbidden) return forbidden;
    }

    const targetIds = targetTasks.map((t) => t.id);

    await prisma.$transaction(
      async (tx) => {
        for (let i = 0; i < targetIds.length; i += DCC_DB_CHUNK_SIZE) {
          const idChunk = targetIds.slice(i, i + DCC_DB_CHUNK_SIZE);
          // Cascade otomatis menghapus DccTaskItem, TaskChecklist, dan TaskAuditLog terkait
          await tx.task.deleteMany({
            where: { id: { in: idChunk } },
          });
        }
      },
      { maxWait: 30_000, timeout: 120_000 }
    );

    // Bersihkan semua file bukti kerja & evidence DCC di disk
    const cleanupPromises: Promise<void>[] = [];
    for (const task of targetTasks) {
      if (task.proofPhotoPath) {
        cleanupPromises.push(deleteProofFiles(task.proofPhotoPath));
      }
      for (const item of task.dccItems) {
        if (item.evidencePhoto1) {
          cleanupPromises.push(deleteProofFileIfExists(item.evidencePhoto1));
        }
        if (item.evidencePhoto2) {
          cleanupPromises.push(deleteProofFileIfExists(item.evidencePhoto2));
        }
      }
    }
    if (cleanupPromises.length > 0) {
      await Promise.allSettled(cleanupPromises);
    }

    return NextResponse.json({
      success: true,
      deletedCount: targetIds.length,
      deletedIds: targetIds,
    });
  } catch (error) {
    console.error("[POST /api/tasks/bulk-delete] Error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus tugas terpilih." },
      { status: 500 }
    );
  }
}
