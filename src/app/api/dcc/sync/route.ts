import { NextRequest, NextResponse } from "next/server";
import { requireLeaderSpv } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import {
  SupersetAuthError,
  SupersetFetchError,
  syncSingleSupersetDataset,
  type DatasetSyncResult,
  type DccDatasetKey,
} from "@/lib/superset-sync";
import { dccSyncRequestSchema } from "@/lib/validations";

const ALL_DATASETS: DccDatasetKey[] = [
  "stockOnhand",
  "slocMaster",
  "msltc",
  "rackMaster",
];

export async function POST(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const { ctx } = auth;

    let rawBody: unknown = {};
    const bodyText = await request.text();
    if (bodyText.trim().length > 0) {
      try {
        rawBody = JSON.parse(bodyText);
      } catch {
        return NextResponse.json(
          { error: "Format JSON request sync tidak valid." },
          { status: 400 }
        );
      }
    }

    const parsed = dccSyncRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Target sync tidak valid." },
        { status: 400 }
      );
    }

    const config = await prisma.supersetConfig.findFirst({
      orderBy: { updatedAt: "desc" },
    });

    if (!config || !config.cookieHeader || !config.cookieHeader.trim()) {
      return NextResponse.json(
        {
          error:
            "Cookie Superset belum dikonfigurasi. Simpan Cookie Superset terlebih dahulu di halaman Pengaturan DCC.",
        },
        { status: 400 }
      );
    }

    const targets: DccDatasetKey[] =
      parsed.data.target === "all" ? ALL_DATASETS : [parsed.data.target];

    const chartMap: Record<DccDatasetKey, string | null> = {
      stockOnhand: config.stockOnhandChart,
      slocMaster: config.slocMasterChart,
      msltc: config.msltcChart,
      rackMaster: config.rackMasterChart,
    };

    const hasAnyChart = targets.some((key) => Boolean(chartMap[key]?.trim()));
    if (!hasAnyChart) {
      return NextResponse.json(
        {
          error:
            "Chart ID / URL Superset untuk sumber data yang dipilih masih kosong.",
        },
        { status: 400 }
      );
    }

    const results: DatasetSyncResult[] = [];
    let authExpired = false;
    let firstErrorMessage: string | null = null;

    for (const dataset of targets) {
      const started = Date.now();
      try {
        const res = await syncSingleSupersetDataset(
          dataset,
          config.baseUrl,
          chartMap[dataset],
          config.cookieHeader,
          config.csrfToken
        );
        results.push(res);
      } catch (err) {
        if (err instanceof SupersetAuthError) {
          authExpired = true;
          firstErrorMessage = err.message;
          results.push({
            dataset,
            status: "error",
            count: 0,
            durationMs: Date.now() - started,
            message: err.message,
          });
          // Hentikan loop segera jika cookie sudah expired
          break;
        }

        const msg =
          err instanceof SupersetFetchError || err instanceof Error
            ? err.message
            : "Gagal mengambil data dari Superset.";
        if (!firstErrorMessage) firstErrorMessage = msg;
        results.push({
          dataset,
          status: "error",
          count: 0,
          durationMs: Date.now() - started,
          message: msg,
        });
      }
    }

    const now = new Date();
    const successCount = results.filter((r) => r.status === "success").length;
    const errorCount = results.filter((r) => r.status === "error").length;

    const statusSummary = authExpired
      ? "ERROR: Cookie Superset expired atau tidak valid, silakan perbarui cookie"
      : errorCount > 0 && successCount === 0
        ? `ERROR: ${firstErrorMessage || "Sync gagal"}`
        : errorCount > 0
          ? `PARTIAL: ${successCount} berhasil, ${errorCount} gagal`
          : `SUCCESS: ${results
              .filter((r) => r.status === "success")
              .map((r) => `${r.dataset}=${r.count}`)
              .join(", ")}`;

    await prisma.supersetConfig.update({
      where: { id: config.id },
      data: {
        lastSyncAt: now,
        lastSyncStatus: statusSummary,
        updatedBy: ctx.user.id,
      },
    });

    const [stockOnhand, slocMaster, msltc, rackMaster] = await Promise.all([
      prisma.stockOnhand.count(),
      prisma.slocMaster.count(),
      prisma.msltcItem.count(),
      prisma.rackMaster.count(),
    ]);

    if (authExpired) {
      // Gunakan HTTP 422 (bukan 401) agar sesi login aplikasi internal tidak dianggap expired
      return NextResponse.json(
        {
          error:
            "Cookie Superset expired atau tidak valid, silakan perbarui cookie",
          code: "SUPERSET_COOKIE_EXPIRED",
          results,
          counts: { stockOnhand, slocMaster, msltc, rackMaster },
          lastSyncAt: now.toISOString(),
          lastSyncStatus: statusSummary,
        },
        { status: 422 }
      );
    }

    if (errorCount > 0 && successCount === 0) {
      return NextResponse.json(
        {
          error: firstErrorMessage || "Gagal melakukan sync Superset.",
          results,
          counts: { stockOnhand, slocMaster, msltc, rackMaster },
          lastSyncAt: now.toISOString(),
          lastSyncStatus: statusSummary,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      results,
      counts: { stockOnhand, slocMaster, msltc, rackMaster },
      lastSyncAt: now.toISOString(),
      lastSyncStatus: statusSummary,
    });
  } catch (error) {
    console.error("[POST /api/dcc/sync] Error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan server saat proses sync Superset." },
      { status: 500 }
    );
  }
}

