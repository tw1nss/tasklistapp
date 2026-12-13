import { NextRequest, NextResponse } from "next/server";
import {
  requireLeaderSpv,
  resolveDivisionScope,
} from "@/lib/api-auth";
import { computeRoutineDueAtWib, getWibDayRange } from "@/lib/date-time";
import { prisma } from "@/lib/prisma";
import {
  generateRoutineTasksSchema,
  parseChecklistJson,
} from "@/lib/validations";

export async function POST(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;

    let rawBody: unknown = {};
    const text = await request.text();
    if (text.trim().length > 0) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        return NextResponse.json(
          { error: "Format JSON request tidak valid." },
          { status: 400 }
        );
      }
    }

    const parsed = generateRoutineTasksSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Parameter generate tugas tidak valid.",
        },
        { status: 400 }
      );
    }

    const scope = resolveDivisionScope(ctx, parsed.data.divisionId);
    if (!scope.ok) return scope.response;

    const { dateStr: todayDateStr, startOfDay, endOfDay } = getWibDayRange();
    const { assignedTo, templateIds } = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      const templates = await tx.taskTemplate.findMany({
        where: {
          isActive: true,
          ...(scope.divisionId ? { divisionId: scope.divisionId } : {}),
          ...(templateIds && templateIds.length > 0
            ? { id: { in: templateIds } }
            : {}),
        },
        orderBy: [{ divisionId: "asc" }, { title: "asc" }],
        include: {
          division: {
            select: { id: true, name: true },
          },
        },
      });

      const createdTasks: {
        id: string;
        title: string;
        divisionName: string;
        assigneeName: string;
        dueAt: string;
      }[] = [];
      const skippedDetails: {
        templateId: string;
        title: string;
        reason: string;
      }[] = [];
      const failedDetails: {
        templateId: string;
        title: string;
        reason: string;
      }[] = [];

      // Cache workload aktif per divisi agar pembagian tugas seimbang
      const divisionCandidatesCache = new Map<
        string,
        { id: string; name: string; role: string; openCount: number }[]
      >();

      async function getDivisionCandidates(divisionId: string) {
        const cached = divisionCandidatesCache.get(divisionId);
        if (cached) return cached;

        const activeUsers = await tx.user.findMany({
          where: {
            divisionId,
            isActive: true,
          },
          select: {
            id: true,
            name: true,
            role: true,
            _count: {
              select: {
                assignedTasks: {
                  where: {
                    status: { not: "APPROVED" },
                  },
                },
              },
            },
          },
          orderBy: { name: "asc" },
        });

        const formatted = activeUsers.map((u) => ({
          id: u.id,
          name: u.name,
          role: u.role,
          openCount: u._count.assignedTasks,
        }));
        divisionCandidatesCache.set(divisionId, formatted);
        return formatted;
      }

      for (const tpl of templates) {
        // Cek idempoten: kombinasi templateId + rentang tanggal hari ini
        const existingToday = await tx.task.findFirst({
          where: {
            templateId: tpl.id,
            createdAt: {
              gte: startOfDay,
              lte: endOfDay,
            },
          },
          select: { id: true },
        });

        if (existingToday) {
          skippedDetails.push({
            templateId: tpl.id,
            title: tpl.title,
            reason: "Sudah digenerate hari ini",
          });
          continue;
        }

        const candidates = await getDivisionCandidates(tpl.divisionId);
        let chosen:
          | { id: string; name: string; role: string; openCount: number }
          | undefined;

        if (assignedTo) {
          chosen = candidates.find((c) => c.id === assignedTo);
        }

        if (!chosen) {
          // Prioritaskan STAFF aktif dengan beban tugas paling sedikit
          const staffPool = candidates.filter((c) => c.role === "STAFF");
          const pool = staffPool.length > 0 ? staffPool : candidates;
          pool.sort((a, b) => a.openCount - b.openCount);
          chosen = pool[0];
        }

        if (!chosen) {
          failedDetails.push({
            templateId: tpl.id,
            title: tpl.title,
            reason: `Tidak ada user aktif di divisi ${tpl.division.name}`,
          });
          continue;
        }

        const checklistLabels = parseChecklistJson(tpl.checklistItems);
        const dueAt = computeRoutineDueAtWib(tpl.scheduleType, todayDateStr);

        const created = await tx.task.create({
          data: {
            templateId: tpl.id,
            title: tpl.title,
            description: tpl.description,
            divisionId: tpl.divisionId,
            assignedTo: chosen.id,
            priority: tpl.defaultPriority,
            status: "PENDING",
            dueAt,
            createdBy: ctx.user.id,
            updatedBy: ctx.user.id,
            checklists: {
              create: checklistLabels.map((label) => ({
                label,
                isChecked: false,
              })),
            },
          },
          select: {
            id: true,
            title: true,
            dueAt: true,
          },
        });

        await tx.taskAuditLog.create({
          data: {
            taskId: created.id,
            action: "CREATED",
            actorId: ctx.user.id,
            oldValue: null,
            newValue: JSON.stringify({
              templateId: tpl.id,
              title: created.title,
              divisionId: tpl.divisionId,
              assignedTo: chosen.id,
              priority: tpl.defaultPriority,
              scheduleType: tpl.scheduleType,
              dueAt: created.dueAt.toISOString(),
              checklistCount: checklistLabels.length,
            }),
            notes: `Tugas rutin digenerate hari ini dari template "${tpl.title}"`,
          },
        });

        chosen.openCount += 1;

        createdTasks.push({
          id: created.id,
          title: created.title,
          divisionName: tpl.division.name,
          assigneeName: chosen.name,
          dueAt: created.dueAt.toISOString(),
        });
      }

      return {
        totalTemplatesChecked: templates.length,
        createdCount: createdTasks.length,
        skippedCount: skippedDetails.length,
        failedCount: failedDetails.length,
        createdTasks,
        skippedDetails,
        failedDetails,
      };
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("[POST /api/templates/generate] Error:", error);
    return NextResponse.json(
      { error: "Gagal meng-generate tugas rutin hari ini." },
      { status: 500 }
    );
  }
}

