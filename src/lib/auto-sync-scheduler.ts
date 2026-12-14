import { prisma } from "@/lib/prisma";
import {
  SupersetAuthError,
  SupersetFetchError,
  syncSingleSupersetDataset,
  type DatasetSyncResult,
  type DccDatasetKey,
} from "@/lib/superset-sync";

export const ALL_DCC_DATASETS: DccDatasetKey[] = [
  "stockOnhand",
  "slocMaster",
  "msltc",
  "rackMaster",
];

export const DATASET_DISPLAY_NAMES: Record<DccDatasetKey, string> = {
  stockOnhand: "Stock Update Onhand",
  slocMaster: "SLOC Master",
  msltc: "MSLTC",
  rackMaster: "Rack Master",
};

export type SyncTriggerType = "AUTO_30M" | "MANUAL";

export interface RunSupersetSyncOptions {
  target: "all" | DccDatasetKey;
  triggerType: SyncTriggerType;
  triggeredBy: string;
  updatedByUserId?: string;
}

export interface RunSupersetSyncOutcome {
  ok: boolean;
  code?: "NO_COOKIE" | "NO_CHART" | "SUPERSET_COOKIE_EXPIRED" | "SYNC_FAILED";
  error?: string;
  authExpired: boolean;
  results: DatasetSyncResult[];
  counts: {
    stockOnhand: number;
    slocMaster: number;
    msltc: number;
    rackMaster: number;
  };
  lastSyncAt: string | null;
  nextAutoSyncAt: string | null;
  lastSyncStatus: string | null;
}

const globalForAutoSync = globalThis as unknown as {
  __dccAutoSyncTimer?: ReturnType<typeof setInterval>;
  __dccAutoSyncInitTimeout?: ReturnType<typeof setTimeout>;
  __dccAutoSyncRunning?: boolean;
};

async function getCurrentCounts() {
  const [stockOnhand, slocMaster, msltc, rackMaster] = await Promise.all([
    prisma.stockOnhand.count(),
    prisma.slocMaster.count(),
    prisma.msltcItem.count(),
    prisma.rackMaster.count(),
  ]);
  return { stockOnhand, slocMaster, msltc, rackMaster };
}

/**
 * Menjalankan sinkronisasi Superset (baik MANUAL maupun AUTO_30M),
 * memperbarui SupersetConfig (lastSyncAt, lastSyncStatus, nextAutoSyncAt),
 * dan mencatat setiap hasil ke tabel SyncLog.
 */
export async function runSupersetSyncWithLogging(
  options: RunSupersetSyncOptions
): Promise<RunSupersetSyncOutcome> {
  const config = await prisma.supersetConfig.findFirst({
    orderBy: { updatedAt: "desc" },
  });

  if (!config || !config.cookieHeader || !config.cookieHeader.trim()) {
    const counts = await getCurrentCounts();
    return {
      ok: false,
      code: "NO_COOKIE",
      error:
        "Cookie Superset belum dikonfigurasi. Simpan Cookie Superset terlebih dahulu di halaman Pengaturan DCC.",
      authExpired: false,
      results: [],
      counts,
      lastSyncAt: config?.lastSyncAt ? config.lastSyncAt.toISOString() : null,
      nextAutoSyncAt: config?.nextAutoSyncAt
        ? config.nextAutoSyncAt.toISOString()
        : null,
      lastSyncStatus: config?.lastSyncStatus ?? null,
    };
  }

  const targets: DccDatasetKey[] =
    options.target === "all" ? ALL_DCC_DATASETS : [options.target];

  const chartMap: Record<DccDatasetKey, string | null> = {
    stockOnhand: config.stockOnhandChart,
    slocMaster: config.slocMasterChart,
    msltc: config.msltcChart,
    rackMaster: config.rackMasterChart,
  };

  const hasAnyChart = targets.some((key) => Boolean(chartMap[key]?.trim()));
  if (!hasAnyChart) {
    const counts = await getCurrentCounts();
    return {
      ok: false,
      code: "NO_CHART",
      error:
        "Chart ID / URL Superset untuk sumber data yang dipilih masih kosong.",
      authExpired: false,
      results: [],
      counts,
      lastSyncAt: config.lastSyncAt ? config.lastSyncAt.toISOString() : null,
      nextAutoSyncAt: config.nextAutoSyncAt
        ? config.nextAutoSyncAt.toISOString()
        : null,
      lastSyncStatus: config.lastSyncStatus ?? null,
    };
  }

  const results: DatasetSyncResult[] = [];
  const syncLogsToCreate: {
    triggerType: string;
    sourceName: string;
    status: string;
    rowsSynced: number;
    durationMs: number;
    message: string;
    triggeredBy: string;
  }[] = [];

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

      if (res.status === "success") {
        syncLogsToCreate.push({
          triggerType: options.triggerType,
          sourceName: DATASET_DISPLAY_NAMES[dataset],
          status: "SUCCESS",
          rowsSynced: res.count,
          durationMs: res.durationMs,
          message: res.message,
          triggeredBy: options.triggeredBy,
        });
      }
    } catch (err) {
      const elapsedMs = Date.now() - started;

      if (err instanceof SupersetAuthError) {
        authExpired = true;
        firstErrorMessage = err.message;
        results.push({
          dataset,
          status: "error",
          count: 0,
          durationMs: elapsedMs,
          message: err.message,
        });
        syncLogsToCreate.push({
          triggerType: options.triggerType,
          sourceName: DATASET_DISPLAY_NAMES[dataset],
          status: "COOKIE_EXPIRED",
          rowsSynced: 0,
          durationMs: elapsedMs,
          message: err.message,
          triggeredBy: options.triggeredBy,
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
        durationMs: elapsedMs,
        message: msg,
      });
      syncLogsToCreate.push({
        triggerType: options.triggerType,
        sourceName: DATASET_DISPLAY_NAMES[dataset],
        status: "FAILED",
        rowsSynced: 0,
        durationMs: elapsedMs,
        message: msg,
        triggeredBy: options.triggeredBy,
      });
    }
  }

  const now = new Date();
  const intervalMinutes = Math.max(5, config.autoSyncIntervalMinutes || 30);
  const nextAutoSyncAt = config.autoSyncEnabled
    ? new Date(now.getTime() + intervalMinutes * 60_000)
    : null;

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

  await prisma.$transaction(async (tx) => {
    await tx.supersetConfig.update({
      where: { id: config.id },
      data: {
        lastSyncAt: now,
        lastSyncStatus: statusSummary,
        nextAutoSyncAt,
        ...(options.updatedByUserId
          ? { updatedBy: options.updatedByUserId }
          : {}),
      },
    });

    if (syncLogsToCreate.length > 0) {
      await tx.syncLog.createMany({
        data: syncLogsToCreate,
      });
    }
  });

  const counts = await getCurrentCounts();

  if (authExpired) {
    return {
      ok: false,
      code: "SUPERSET_COOKIE_EXPIRED",
      error:
        "Cookie Superset expired atau tidak valid, silakan perbarui cookie",
      authExpired: true,
      results,
      counts,
      lastSyncAt: now.toISOString(),
      nextAutoSyncAt: nextAutoSyncAt ? nextAutoSyncAt.toISOString() : null,
      lastSyncStatus: statusSummary,
    };
  }

  if (errorCount > 0 && successCount === 0) {
    return {
      ok: false,
      code: "SYNC_FAILED",
      error: firstErrorMessage || "Gagal melakukan sync Superset.",
      authExpired: false,
      results,
      counts,
      lastSyncAt: now.toISOString(),
      nextAutoSyncAt: nextAutoSyncAt ? nextAutoSyncAt.toISOString() : null,
      lastSyncStatus: statusSummary,
    };
  }

  return {
    ok: true,
    authExpired: false,
    results,
    counts,
    lastSyncAt: now.toISOString(),
    nextAutoSyncAt: nextAutoSyncAt ? nextAutoSyncAt.toISOString() : null,
    lastSyncStatus: statusSummary,
  };
}

/**
 * Pemeriksaan periodik (setiap 1 menit) apakah sudah melewati interval auto-sync (default 30 menit).
 */
export async function checkAndRunAutoSync(): Promise<void> {
  if (globalForAutoSync.__dccAutoSyncRunning) return;

  try {
    const config = await prisma.supersetConfig.findFirst({
      orderBy: { updatedAt: "desc" },
    });

    if (!config || !config.autoSyncEnabled) {
      return;
    }

    if (!config.cookieHeader || !config.cookieHeader.trim()) {
      return;
    }

    const hasAnyChart = Boolean(
      config.stockOnhandChart?.trim() ||
        config.slocMasterChart?.trim() ||
        config.msltcChart?.trim() ||
        config.rackMasterChart?.trim()
    );
    if (!hasAnyChart) {
      return;
    }

    const intervalMinutes = Math.max(5, config.autoSyncIntervalMinutes || 30);
    const intervalMs = intervalMinutes * 60_000;
    const nowMs = Date.now();

    const dueByLastSync =
      !config.lastSyncAt || nowMs - config.lastSyncAt.getTime() >= intervalMs;
    const dueByNextSchedule =
      config.nextAutoSyncAt !== null &&
      nowMs >= config.nextAutoSyncAt.getTime();

    if (!dueByLastSync && !dueByNextSchedule) {
      // Pastikan nextAutoSyncAt terisi agar tampil di UI Pengaturan & Log
      if (!config.nextAutoSyncAt && config.lastSyncAt) {
        await prisma.supersetConfig.update({
          where: { id: config.id },
          data: {
            nextAutoSyncAt: new Date(config.lastSyncAt.getTime() + intervalMs),
          },
        });
      }
      return;
    }

    globalForAutoSync.__dccAutoSyncRunning = true;
    try {
      const outcome = await runSupersetSyncWithLogging({
        target: "all",
        triggerType: "AUTO_30M",
        triggeredBy: `System Scheduler (${intervalMinutes}m)`,
      });
      if (!outcome.ok) {
        console.warn(
          `[Auto-Sync Scheduler] Selesai dengan peringatan (${outcome.code}): ${outcome.error}`
        );
      } else {
        console.info(
          `[Auto-Sync Scheduler] Sinkronisasi otomatis berhasil: ${outcome.lastSyncStatus}`
        );
      }
    } finally {
      globalForAutoSync.__dccAutoSyncRunning = false;
    }
  } catch (err) {
    globalForAutoSync.__dccAutoSyncRunning = false;
    console.error("[Auto-Sync Scheduler] Error pemeriksaan jadwal:", err);
  }
}

/**
 * Memulai singleton background scheduler setiap 1 menit di runtime Node.js.
 */
export function startAutoSyncScheduler(): void {
  if (globalForAutoSync.__dccAutoSyncTimer) {
    return;
  }

  // Pengecekan awal 15 detik setelah server boot agar tidak menghambat startup
  globalForAutoSync.__dccAutoSyncInitTimeout = setTimeout(() => {
    void checkAndRunAutoSync();
  }, 15_000);
  globalForAutoSync.__dccAutoSyncInitTimeout.unref?.();

  // Pengecekan rutin setiap 1 menit
  globalForAutoSync.__dccAutoSyncTimer = setInterval(() => {
    void checkAndRunAutoSync();
  }, 60_000);
  globalForAutoSync.__dccAutoSyncTimer.unref?.();
}

