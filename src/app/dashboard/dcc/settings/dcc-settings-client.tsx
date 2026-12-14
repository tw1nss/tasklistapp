"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Cookie,
  Database,
  Eye,
  EyeOff,
  Globe,
  Hash,
  Loader2,
  PackageSearch,
  RefreshCw,
  Save,
  ShieldAlert,
  Timer,
  X,
} from "lucide-react";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import {
  DEFAULT_SUPERSET_BASE_URL,
  extractChartId,
} from "@/lib/superset-chart";

type DatasetKey = "stockOnhand" | "slocMaster" | "msltc" | "rackMaster";

interface SupersetConfigView {
  id: string | null;
  baseUrl: string;
  hasCookie: boolean;
  cookieMasked: string;
  hasCsrfToken: boolean;
  stockOnhandChart: string;
  slocMasterChart: string;
  msltcChart: string;
  rackMasterChart: string;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  nextAutoSyncAt: string | null;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  updatedAt: string | null;
}

interface DccCounts {
  stockOnhand: number;
  slocMaster: number;
  msltc: number;
  rackMaster: number;
}

interface DatasetSyncResult {
  dataset: DatasetKey;
  status: "success" | "skipped" | "error";
  count: number;
  chartId?: string | null;
  format?: "csv" | "json";
  durationMs: number;
  message: string;
}

const DATASET_META: Record<
  DatasetKey,
  { title: string; subtitle: string; placeholder: string }
> = {
  stockOnhand: {
    title: "Stock Update Onhand",
    subtitle: "Data stok onhand per SKU, rack, kategori L1, lokasi, dan stock",
    placeholder:
      "27917 atau https://dash.astronauts.id/explore/?...&slice_id=27917",
  },
  slocMaster: {
    title: "SLOC Master",
    subtitle: "Master kode & kategori Storage Location",
    placeholder:
      "Contoh: 27918 atau https://dash.astronauts.id/explore/?...&slice_id=27918",
  },
  msltc: {
    title: "MSLTC (Near Expired)",
    subtitle: "Daftar SKU mendekati expired & sisa hari",
    placeholder:
      "Contoh: 27919 atau https://dash.astronauts.id/explore/?...&slice_id=27919",
  },
  rackMaster: {
    title: "Rack Master",
    subtitle: "Master rack, zona, lorong, level, dan SLOC",
    placeholder:
      "Contoh: 27920 atau https://dash.astronauts.id/explore/?...&slice_id=27920",
  },
};

function formatDateTime(iso: string | null): string {
  if (!iso) return "Belum pernah sync";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function ChartIdPreview({ value }: { value: string }) {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const chartId = extractChartId(trimmed);
  if (chartId) {
    return (
      <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
        <Hash className="h-3.5 w-3.5 text-emerald-600" />
        <span>
          Chart ID: <strong className="font-mono">{chartId}</strong>
        </span>
      </p>
    );
  }

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return (
      <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800">
        <span>
          URL langsung terdeteksi (tanpa <code className="font-mono">slice_id</code>) — akan di-fetch langsung.
        </span>
      </p>
    );
  }

  return (
    <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
      <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
      <span>
        Belum terdeteksi Chart ID. Masukkan angka (mis. 27917) atau tempel URL Superset yang mengandung <code className="font-mono">slice_id</code>.
      </span>
    </p>
  );
}

export function DccSettingsClient() {
  const [config, setConfig] = useState<SupersetConfigView | null>(null);
  const [counts, setCounts] = useState<DccCounts>({
    stockOnhand: 0,
    slocMaster: 0,
    msltc: 0,
    rackMaster: 0,
  });
  const [canEditConfig, setCanEditConfig] = useState(true);
  const [isLoading, setIsLoading] = useState(true);

  // Form state
  const [baseUrl, setBaseUrl] = useState(DEFAULT_SUPERSET_BASE_URL);
  const [cookieInput, setCookieInput] = useState("");
  const [showCookie, setShowCookie] = useState(false);
  const [stockOnhandChart, setStockOnhandChart] = useState("");
  const [slocMasterChart, setSlocMasterChart] = useState("");
  const [msltcChart, setMsltcChart] = useState("");
  const [rackMasterChart, setRackMasterChart] = useState("");
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [isTogglingAutoSync, setIsTogglingAutoSync] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [syncingTarget, setSyncingTarget] = useState<
    "all" | DatasetKey | null
  >(null);
  const [syncResults, setSyncResults] = useState<DatasetSyncResult[] | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/dcc/config", { cache: "no-store" });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal memuat konfigurasi DCC.");
      }

      const cfg: SupersetConfigView = data.config;
      setConfig(cfg);
      setCounts(data.counts ?? counts);
      setCanEditConfig(Boolean(data.canEditConfig));
      setBaseUrl(cfg.baseUrl || DEFAULT_SUPERSET_BASE_URL);
      setStockOnhandChart(cfg.stockOnhandChart || "");
      setSlocMasterChart(cfg.slocMasterChart || "");
      setMsltcChart(cfg.msltcChart || "");
      setRackMasterChart(cfg.rackMasterChart || "");
      setAutoSyncEnabled(cfg.autoSyncEnabled ?? true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat konfigurasi DCC."
      );
    } finally {
      setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  async function handleSaveConfig(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    setError(null);
    setNotice(null);
    setIsSaving(true);

    try {
      const payload: Record<string, string | null> = {
        baseUrl: baseUrl.trim() || DEFAULT_SUPERSET_BASE_URL,
        stockOnhandChart: stockOnhandChart.trim(),
        slocMasterChart: slocMasterChart.trim(),
        msltcChart: msltcChart.trim(),
        rackMasterChart: rackMasterChart.trim(),
      };

      if (cookieInput.trim()) {
        payload.cookieHeader = cookieInput.trim();
      }

      const res = await fetch("/api/dcc/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (handleUnauthorizedResponse(res)) return false;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal menyimpan konfigurasi Superset.");
        return false;
      }

      setConfig(data.config);
      setCounts(data.counts);
      setBaseUrl(data.config.baseUrl || DEFAULT_SUPERSET_BASE_URL);
      setCookieInput("");
      setShowCookie(false);
      setNotice("Konfigurasi Superset Astro berhasil disimpan.");
      return true;
    } catch {
      setError("Tidak dapat terhubung ke server.");
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  function hasUnsavedChanges(): boolean {
    if (!config) return Boolean(cookieInput.trim());
    return (
      Boolean(cookieInput.trim()) ||
      (baseUrl.trim() || DEFAULT_SUPERSET_BASE_URL) !==
        (config.baseUrl || DEFAULT_SUPERSET_BASE_URL) ||
      stockOnhandChart.trim() !== (config.stockOnhandChart || "") ||
      slocMasterChart.trim() !== (config.slocMasterChart || "") ||
      msltcChart.trim() !== (config.msltcChart || "") ||
      rackMasterChart.trim() !== (config.rackMasterChart || "")
    );
  }

  async function handleSync(target: "all" | DatasetKey) {
    setError(null);
    setNotice(null);
    setSyncResults(null);

    if (canEditConfig && hasUnsavedChanges()) {
      const savedOk = await handleSaveConfig();
      if (!savedOk) return;
    }

    setSyncingTarget(target);
    try {
      const res = await fetch("/api/dcc/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);

      if (data?.counts) setCounts(data.counts);
      if (data?.results) setSyncResults(data.results);
      if (data?.lastSyncAt) {
        setConfig((prev) =>
          prev
            ? {
                ...prev,
                lastSyncAt: data.lastSyncAt,
                nextAutoSyncAt:
                  data.nextAutoSyncAt !== undefined
                    ? data.nextAutoSyncAt
                    : prev.nextAutoSyncAt,
                lastSyncStatus: data.lastSyncStatus ?? prev.lastSyncStatus,
              }
            : prev
        );
      }

      if (!res.ok) {
        setError(data?.error || "Gagal melakukan sync data Superset.");
        return;
      }

      const succeeded = (data?.results ?? []).filter(
        (r: DatasetSyncResult) => r.status === "success"
      );
      const totalInserted = succeeded.reduce(
        (acc: number, item: DatasetSyncResult) => acc + item.count,
        0
      );
      setNotice(
        `Sync berhasil! Total ${totalInserted.toLocaleString("id-ID")} baris diperbarui.`
      );
    } catch {
      setError("Koneksi ke server terputus saat menjalankan sync.");
    } finally {
      setSyncingTarget(null);
    }
  }

  async function handleToggleAutoSync() {
    if (!canEditConfig || isTogglingAutoSync) return;
    const nextValue = !autoSyncEnabled;
    setIsTogglingAutoSync(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/dcc/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          autoSyncEnabled: nextValue,
          autoSyncIntervalMinutes: config?.autoSyncIntervalMinutes ?? 30,
        }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal mengubah status Auto-Sync.");
        return;
      }

      setConfig(data.config);
      setAutoSyncEnabled(Boolean(data.config?.autoSyncEnabled));
      setNotice(
        nextValue
          ? `Auto-Sync Realtime (setiap ${data.config?.autoSyncIntervalMinutes ?? 30} menit) diaktifkan.`
          : "Auto-Sync Realtime dinonaktifkan."
      );
    } catch {
      setError("Koneksi terputus saat mengubah pengaturan Auto-Sync.");
    } finally {
      setIsTogglingAutoSync(false);
    }
  }

  const chartValueMap: Record<DatasetKey, string> = {
    stockOnhand: stockOnhandChart,
    slocMaster: slocMasterChart,
    msltc: msltcChart,
    rackMaster: rackMasterChart,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Pengaturan Superset Astro (DCC)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tempel Cookie sesi Superset Astro dan cukup masukkan{" "}
            <strong>Chart ID</strong> atau{" "}
            <strong>URL atas browser Superset</strong> untuk sinkronisasi
            otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/dashboard/dcc/stock-onhand"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            <PackageSearch className="h-4 w-4" />
            <span>Lihat Stock Onhand</span>
          </Link>
          <button
            type="button"
            disabled={syncingTarget !== null || isLoading || isSaving}
            onClick={() => void handleSync("all")}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {syncingTarget === "all" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            <span>
              {syncingTarget === "all"
                ? "Menyinkronkan Semua..."
                : "Sync Semua Data"}
            </span>
          </button>
        </div>
      </div>

      {/* Kartu Status Auto-Sync Realtime (Setiap 30 Menit) */}
      <section className="rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50/80 via-white to-emerald-50/60 p-5 shadow-xs dark:border-teal-900/60 dark:from-teal-950/40 dark:via-slate-900 dark:to-emerald-950/30">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                autoSyncEnabled
                  ? "bg-teal-600 text-white shadow-xs"
                  : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
              }`}
            >
              <Timer className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Auto-Sync Realtime (Setiap{" "}
                  {config?.autoSyncIntervalMinutes ?? 30} Menit)
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    autoSyncEnabled
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200"
                      : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      autoSyncEnabled
                        ? "animate-pulse bg-emerald-600 dark:bg-emerald-400"
                        : "bg-slate-500"
                    }`}
                  />
                  {autoSyncEnabled ? "AKTIF" : "NONAKTIF"}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Server otomatis menarik pembaruan Stock Update Onhand &amp;
                master aktif di background setiap{" "}
                {config?.autoSyncIntervalMinutes ?? 30} menit dan mencatat
                riwayatnya ke menu Log.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  Sync Terakhir:{" "}
                  <strong>{formatDateTime(config?.lastSyncAt ?? null)}</strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Timer className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  Jadwal Berikutnya:{" "}
                  <strong>
                    {autoSyncEnabled
                      ? config?.nextAutoSyncAt
                        ? formatDateTime(config.nextAutoSyncAt)
                        : "Menunggu jadwal aktif"
                      : "Nonaktif"}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Switch ON/OFF Auto-Sync */}
            <button
              type="button"
              role="switch"
              aria-checked={autoSyncEnabled}
              disabled={!canEditConfig || isTogglingAutoSync || isLoading}
              onClick={() => void handleToggleAutoSync()}
              className={`inline-flex min-h-[42px] items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                autoSyncEnabled
                  ? "border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                  autoSyncEnabled
                    ? "bg-teal-600"
                    : "bg-slate-300 dark:bg-slate-600"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition ${
                    autoSyncEnabled ? "translate-x-4" : "translate-x-1"
                  }`}
                />
              </span>
              <span>
                {isTogglingAutoSync
                  ? "Menyimpan..."
                  : autoSyncEnabled
                    ? "Auto-Sync ON"
                    : "Auto-Sync OFF"}
              </span>
            </button>

            <button
              type="button"
              disabled={syncingTarget !== null || isLoading || isSaving}
              onClick={() => void handleSync("all")}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-60"
            >
              {syncingTarget === "all" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              <span>Jalankan Sync Sekarang</span>
            </button>

            <Link
              href="/dashboard/logs"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Activity className="h-3.5 w-3.5" />
              <span>Lihat Log Sync</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Kartu Status Jumlah Record & Sync Per Sumber */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(
          ["stockOnhand", "slocMaster", "msltc", "rackMaster"] as DatasetKey[]
        ).map((key) => {
          const meta = DATASET_META[key];
          const isSyncingThis = syncingTarget === key || syncingTarget === "all";
          const currentChart = chartValueMap[key];
          const extracted = extractChartId(currentChart);

          return (
            <div
              key={key}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    {meta.title}
                  </span>
                  <Database className="h-4 w-4 text-emerald-600" />
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {isLoading ? "—" : counts[key].toLocaleString("id-ID")}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {extracted
                    ? `Chart ID: ${extracted}`
                    : "baris tersimpan di SQLite"}
                </p>
              </div>

              <button
                type="button"
                disabled={
                  syncingTarget !== null ||
                  isLoading ||
                  !currentChart.trim() ||
                  (!config?.hasCookie && !cookieInput.trim())
                }
                onClick={() => void handleSync(key)}
                className="mt-3 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSyncingThis ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>Sync {meta.title}</span>
              </button>
            </div>
          );
        })}
      </section>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="rounded-lg p-1 text-red-700 hover:bg-red-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {syncResults && syncResults.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <h2 className="text-sm font-bold text-slate-900">
            Detail Hasil Sync Terakhir
          </h2>
          <ul className="mt-3 space-y-2 text-xs">
            {syncResults.map((res) => (
              <li
                key={res.dataset}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                  res.status === "success"
                    ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                    : res.status === "skipped"
                      ? "border-slate-200 bg-slate-50 text-slate-600"
                      : "border-red-200 bg-red-50 text-red-800"
                }`}
              >
                <span className="font-bold">
                  {DATASET_META[res.dataset].title}
                </span>
                <span>
                  {res.message} ({(res.durationMs / 1000).toFixed(2)}s)
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Info Last Sync */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Clock className="h-4 w-4 text-slate-400" />
          Sync terakhir:{" "}
          <strong className="text-slate-900">
            {formatDateTime(config?.lastSyncAt ?? null)}
          </strong>
        </span>
        {config?.lastSyncStatus && (
          <span className="truncate font-mono text-[11px] text-slate-700">
            {config.lastSyncStatus}
          </span>
        )}
      </div>

      {!canEditConfig && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Anda dapat menjalankan sync data, namun perubahan Cookie &amp;
            Chart ID Superset hanya diizinkan untuk akun SPV / Leader dengan
            akses <strong>ALL</strong>.
          </span>
        </div>
      )}

      {/* Form Konfigurasi */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <p className="text-sm font-medium">Memuat konfigurasi...</p>
          </div>
        ) : (
          <form onSubmit={handleSaveConfig} className="space-y-5">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Cookie className="h-4 w-4 text-blue-600" />
                  Cookie Superset Astro
                </label>
                {config?.hasCookie && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                    {config.cookieMasked}
                  </span>
                )}
              </div>
              <p className="mb-2 text-xs text-slate-500">
                Tempel full header <code className="font-mono">Cookie</code>{" "}
                (<code className="font-mono">session=.eJx...</code>) ATAU
                cukup nilai token <code className="font-mono">session</code>{" "}
                saja — sistem otomatis menambahkan awalan{" "}
                <code className="font-mono">session=</code>. Kosongkan bila
                tidak ingin mengganti cookie yang sudah tersimpan.
              </p>
              <div className="relative">
                <input
                  type={showCookie ? "text" : "password"}
                  autoComplete="off"
                  disabled={!canEditConfig || isSaving}
                  value={cookieInput}
                  onChange={(e) => setCookieInput(e.target.value)}
                  placeholder={
                    config?.hasCookie
                      ? "Isi di sini hanya jika ingin mengganti cookie yang tersimpan..."
                      : "Tempel Cookie Superset atau nilai session token (.eJx...)..."
                  }
                  className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-3.5 pr-12 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowCookie((prev) => !prev)}
                  aria-label={
                    showCookie ? "Sembunyikan cookie" : "Tampilkan cookie"
                  }
                  className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  {showCookie ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Globe className="h-4 w-4 text-slate-500" />
                <span>Base URL Superset Astro</span>
              </label>
              <input
                type="url"
                disabled={!canEditConfig || isSaving}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={DEFAULT_SUPERSET_BASE_URL}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div className="space-y-4 border-t border-slate-100 pt-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Chart ID atau URL Atas Browser Superset
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Anda bisa langsung mengetik angka{" "}
                  <code className="font-mono">slice_id</code> (mis.{" "}
                  <code className="font-mono">27917</code>) atau copy-paste URL
                  lengkap dari address bar Superset.
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  1. Stock Update Onhand — Chart ID atau URL Atas Browser
                  Superset
                </label>
                <input
                  type="text"
                  disabled={!canEditConfig || isSaving}
                  value={stockOnhandChart}
                  onChange={(e) => setStockOnhandChart(e.target.value)}
                  placeholder={DATASET_META.stockOnhand.placeholder}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                />
                <ChartIdPreview value={stockOnhandChart} />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  2. SLOC Master — Chart ID atau URL Atas Browser Superset
                </label>
                <input
                  type="text"
                  disabled={!canEditConfig || isSaving}
                  value={slocMasterChart}
                  onChange={(e) => setSlocMasterChart(e.target.value)}
                  placeholder={DATASET_META.slocMaster.placeholder}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                />
                <ChartIdPreview value={slocMasterChart} />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  3. MSLTC — Chart ID atau URL Atas Browser Superset
                </label>
                <input
                  type="text"
                  disabled={!canEditConfig || isSaving}
                  value={msltcChart}
                  onChange={(e) => setMsltcChart(e.target.value)}
                  placeholder={DATASET_META.msltc.placeholder}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                />
                <ChartIdPreview value={msltcChart} />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  4. Rack Master — Chart ID atau URL Atas Browser Superset
                </label>
                <input
                  type="text"
                  disabled={!canEditConfig || isSaving}
                  value={rackMasterChart}
                  onChange={(e) => setRackMasterChart(e.target.value)}
                  placeholder={DATASET_META.rackMaster.placeholder}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                />
                <ChartIdPreview value={rackMasterChart} />
              </div>
            </div>

            {canEditConfig && (
              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="submit"
                  disabled={isSaving || syncingTarget !== null}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
                >
                  {isSaving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  <span>Simpan Konfigurasi</span>
                </button>
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
