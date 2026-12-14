import { NextRequest, NextResponse } from "next/server";
import {
  parseJsonBody,
  requireAllDivisions,
  requireLeaderSpv,
} from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_SUPERSET_BASE_URL,
  extractChartId,
  normalizeSupersetCookie,
} from "@/lib/superset-chart";
import { updateSupersetConfigSchema } from "@/lib/validations";

function maskSecret(secret: string | null | undefined): string {
  if (!secret || !secret.trim()) return "";
  const len = secret.trim().length;
  return `Tersimpan (${len} karakter) • ••••••••••••••••`;
}

async function getDccCounts() {
  const [stockOnhand, slocMaster, msltc, rackMaster] = await Promise.all([
    prisma.stockOnhand.count(),
    prisma.slocMaster.count(),
    prisma.msltcItem.count(),
    prisma.rackMaster.count(),
  ]);
  return { stockOnhand, slocMaster, msltc, rackMaster };
}

function serializeConfigResponse(config: {
  id: string;
  baseUrl: string;
  cookieHeader: string;
  csrfToken: string | null;
  stockOnhandChart: string | null;
  slocMasterChart: string | null;
  msltcChart: string | null;
  rackMasterChart: string | null;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  nextAutoSyncAt: Date | null;
  lastSyncAt: Date | null;
  lastSyncStatus: string | null;
  updatedAt: Date;
} | null) {
  return {
    id: config?.id ?? null,
    baseUrl: config?.baseUrl || DEFAULT_SUPERSET_BASE_URL,
    hasCookie: Boolean(config?.cookieHeader && config.cookieHeader.trim()),
    cookieMasked: maskSecret(config?.cookieHeader),
    hasCsrfToken: Boolean(config?.csrfToken && config.csrfToken.trim()),
    stockOnhandChart: config?.stockOnhandChart ?? "",
    slocMasterChart: config?.slocMasterChart ?? "",
    msltcChart: config?.msltcChart ?? "",
    rackMasterChart: config?.rackMasterChart ?? "",
    extractedIds: {
      stockOnhand: extractChartId(config?.stockOnhandChart),
      slocMaster: extractChartId(config?.slocMasterChart),
      msltc: extractChartId(config?.msltcChart),
      rackMaster: extractChartId(config?.rackMasterChart),
    },
    autoSyncEnabled: config?.autoSyncEnabled ?? true,
    autoSyncIntervalMinutes: config?.autoSyncIntervalMinutes ?? 30,
    nextAutoSyncAt: config?.nextAutoSyncAt
      ? config.nextAutoSyncAt.toISOString()
      : null,
    lastSyncAt: config?.lastSyncAt ? config.lastSyncAt.toISOString() : null,
    lastSyncStatus: config?.lastSyncStatus ?? null,
    updatedAt: config?.updatedAt ? config.updatedAt.toISOString() : null,
  };
}

export async function GET() {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const [config, counts] = await Promise.all([
      prisma.supersetConfig.findFirst({
        orderBy: { updatedAt: "desc" },
      }),
      getDccCounts(),
    ]);

    return NextResponse.json({
      config: serializeConfigResponse(config),
      counts,
      canEditConfig: ctx.isAllDivisions,
    });
  } catch (error) {
    console.error("[GET /api/dcc/config] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat konfigurasi Superset DCC." },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;
    const forbidden = requireAllDivisions(ctx);
    if (forbidden) return forbidden;

    const bodyResult = await parseJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = updateSupersetConfigSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Konfigurasi Superset tidak valid.",
        },
        { status: 400 }
      );
    }

    const input = parsed.data;

    const saved = await prisma.$transaction(async (tx) => {
      const existing = await tx.supersetConfig.findFirst({
        orderBy: { updatedAt: "desc" },
      });

      const nextBaseUrl =
        input.baseUrl !== undefined && input.baseUrl.trim().length > 0
          ? input.baseUrl.trim().replace(/\/+$/, "")
          : existing?.baseUrl || DEFAULT_SUPERSET_BASE_URL;

      const nextCookie =
        input.cookieHeader !== undefined && input.cookieHeader.length > 0
          ? normalizeSupersetCookie(input.cookieHeader)
          : existing?.cookieHeader ?? "";

      const nextCsrf =
        input.csrfToken !== undefined
          ? input.csrfToken || null
          : existing?.csrfToken ?? null;

      const nextAutoSyncEnabled =
        input.autoSyncEnabled !== undefined
          ? input.autoSyncEnabled
          : existing?.autoSyncEnabled ?? true;

      const nextIntervalMinutes =
        input.autoSyncIntervalMinutes !== undefined
          ? input.autoSyncIntervalMinutes
          : existing?.autoSyncIntervalMinutes ?? 30;

      const baseScheduleTime = existing?.lastSyncAt
        ? Math.max(Date.now(), existing.lastSyncAt.getTime() + nextIntervalMinutes * 60_000)
        : Date.now() + nextIntervalMinutes * 60_000;

      const nextAutoSyncAt = nextAutoSyncEnabled
        ? input.autoSyncEnabled !== undefined ||
          input.autoSyncIntervalMinutes !== undefined ||
          !existing?.nextAutoSyncAt
          ? new Date(baseScheduleTime)
          : existing.nextAutoSyncAt
        : null;

      const payload = {
        baseUrl: nextBaseUrl,
        cookieHeader: nextCookie,
        csrfToken: nextCsrf,
        stockOnhandChart:
          input.stockOnhandChart !== undefined
            ? input.stockOnhandChart || null
            : existing?.stockOnhandChart ?? null,
        slocMasterChart:
          input.slocMasterChart !== undefined
            ? input.slocMasterChart || null
            : existing?.slocMasterChart ?? null,
        msltcChart:
          input.msltcChart !== undefined
            ? input.msltcChart || null
            : existing?.msltcChart ?? null,
        rackMasterChart:
          input.rackMasterChart !== undefined
            ? input.rackMasterChart || null
            : existing?.rackMasterChart ?? null,
        autoSyncEnabled: nextAutoSyncEnabled,
        autoSyncIntervalMinutes: nextIntervalMinutes,
        nextAutoSyncAt,
        updatedBy: ctx.user.id,
      };

      if (existing) {
        return tx.supersetConfig.update({
          where: { id: existing.id },
          data: payload,
        });
      }

      return tx.supersetConfig.create({
        data: payload,
      });
    });

    const counts = await getDccCounts();

    return NextResponse.json({
      success: true,
      config: serializeConfigResponse(saved),
      counts,
      canEditConfig: ctx.isAllDivisions,
    });
  } catch (error) {
    console.error("[PUT /api/dcc/config] Error:", error);
    return NextResponse.json(
      { error: "Gagal menyimpan konfigurasi Superset DCC." },
      { status: 500 }
    );
  }
}
