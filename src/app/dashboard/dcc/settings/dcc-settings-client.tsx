"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cookie,
  Database,
  Eye,
  EyeOff,
  Loader2,
  PackageSearch,
  RefreshCw,
  Save,
  ShieldAlert,
  X,
} from "lucide-react";
import { handleUnauthorizedResponse } from "@/lib/client-auth";

type DatasetKey = "stockOnhand" | "slocMaster" | "msltc" | "rackMaster";

interface SupersetConfigView {
  id: string | null;
  hasCookie: boolean;
  cookieMasked: string;
  hasCsrfToken: boolean;
  stockOnhandUrl: string;
  slocMasterUrl: string;
  msltcUrl: string;
  rackMasterUrl: string;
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
  format?: "csv" | "json";
  durationMs: number;
  message: string;
}

const DATASET_LABELS: Record<
  DatasetKey,
  { title: string; subtitle: string; urlField: keyof SupersetConfigView }
> = {
  stockOnhand: {
    title: "Stock Update Onhand",
    subtitle: "Data stok onhand per SKU, rack, lokasi, dan qty",
    urlField: "stockOnhandUrl",
  },
  slocMaster: {
    title: "SLOC Master",
    subtitle: "Master kode & kategori Storage Location",
    urlField: "slocMasterUrl",
  },
  msltc: {
    title: "MSLTC (Near Expired)",
    subtitle: "Daftar SKU mendekati expired & sisa hari",
    urlField: "msltcUrl",
  },
  rackMaster: {
    title: "Rack Master",
    subtitle: "Master rack, zona, lorong, level, dan SLOC",
    urlField: "rackMasterUrl",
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
  const [cookieInput, setCookieInput] = useState("");
  const [showCookie, setShowCookie] = useState(false);
  const [csrfTokenInput, setCsrfTokenInput] = useState("");
  const [stockOnhandUrl, setStockOnhandUrl] = useState("");
  const [slocMasterUrl, setSlocMasterUrl] = useState("");
  const [msltcUrl, setMsltcUrl] = useState("");
  const [rackMasterUrl, setRackMasterUrl] = useState("");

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
      setStockOnhandUrl(cfg.stockOnhandUrl || "");
      setSlocMasterUrl(cfg.slocMasterUrl || "");
      setMsltcUrl(cfg.msltcUrl || "");
      setRackMasterUrl(cfg.rackMasterUrl || "");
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
        stockOnhandUrl: stockOnhandUrl.trim(),
        slocMasterUrl: slocMasterUrl.trim(),
        msltcUrl: msltcUrl.trim(),
        rackMasterUrl: rackMasterUrl.trim(),
      };

      if (cookieInput.trim()) {
        payload.cookieHeader = cookieInput.trim();
      }
      if (csrfTokenInput.trim()) {
        payload.csrfToken = csrfTokenInput.trim();
      }

      const res = await fetch("/api/dcc/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal menyimpan konfigurasi Superset.");
        return false;
      }

      setConfig(data.config);
      setCounts(data.counts);
      setCookieInput("");
      setCsrfTokenInput("");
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

  async function handleSync(target: "all" | DatasetKey) {
    setError(null);
    setNotice(null);
    setSyncResults(null);

    // Jika admin mengisi cookie atau mengubah URL yang belum disimpan, simpan otomatis dulu
    if (canEditConfig && (cookieInput.trim() || csrfTokenInput.trim())) {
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Pengaturan Superset Astro (DCC)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Atur Cookie sesi Superset Astro dan 4 URL endpoint CSV/JSON untuk
            sinkronisasi data inventaris harian.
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
                : "Test & Sync Semua Data"}
            </span>
          </button>
        </div>
      </div>

      {/* Status Ringkas Sync */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(
          ["stockOnhand", "slocMaster", "msltc", "rackMaster"] as DatasetKey[]
        ).map((key) => {
          const meta = DATASET_LABELS[key];
          const isSyncingThis = syncingTarget === key || syncingTarget === "all";
          const currentUrl =
            key === "stockOnhand"
              ? stockOnhandUrl
              : key === "slocMaster"
                ? slocMasterUrl
                : key === "msltc"
                  ? msltcUrl
                  : rackMasterUrl;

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
                  baris tersimpan di SQLite
                </p>
              </div>

              <button
                type="button"
                disabled={
                  syncingTarget !== null ||
                  isLoading ||
                  !currentUrl.trim() ||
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
                  {DATASET_LABELS[res.dataset].title}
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
            Anda dapat menjalankan sync data, namun perubahan Cookie &amp; URL
            Superset hanya diizinkan untuk akun SPV / Leader dengan akses{" "}
            <strong>ALL</strong>.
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
                  Cookie Header Superset Astro
                </label>
                {config?.hasCookie && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                    {config.cookieMasked}
                  </span>
                )}
              </div>
              <p className="mb-2 text-xs text-slate-500">
                Salin nilai header <code className="font-mono">Cookie</code>{" "}
                dari DevTools browser saat login Superset Astro (contoh:{" "}
                <code className="font-mono">session=.eJx...</code>). Kosongkan
                bila hanya ingin mengubah URL tanpa mengganti cookie tersimpan.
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
                      : "Tempel Cookie header Superset Astro..."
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
              <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                X-CSRFToken Superset (opsional, khusus endpoint POST)
              </label>
              <input
                type={showCookie ? "text" : "password"}
                autoComplete="off"
                disabled={!canEditConfig || isSaving}
                value={csrfTokenInput}
                onChange={(e) => setCsrfTokenInput(e.target.value)}
                placeholder={
                  config?.hasCsrfToken
                    ? "CSRF token tersimpan — isi bila ingin memperbarui"
                    : "Opsional: isi jika endpoint /api/v1/chart/data meminta X-CSRFToken"
                }
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div className="grid gap-4 pt-2">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  1. URL Endpoint Stock Update Onhand (CSV / JSON)
                </label>
                <input
                  type="url"
                  disabled={!canEditConfig || isSaving}
                  value={stockOnhandUrl}
                  onChange={(e) => setStockOnhandUrl(e.target.value)}
                  placeholder="https://superset.astro.../superset/csv/... atau /api/v1/chart/data..."
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  2. URL Endpoint SLOC Master (CSV / JSON)
                </label>
                <input
                  type="url"
                  disabled={!canEditConfig || isSaving}
                  value={slocMasterUrl}
                  onChange={(e) => setSlocMasterUrl(e.target.value)}
                  placeholder="https://superset.astro.../superset/csv/..."
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  3. URL Endpoint MSLTC (CSV / JSON)
                </label>
                <input
                  type="url"
                  disabled={!canEditConfig || isSaving}
                  value={msltcUrl}
                  onChange={(e) => setMsltcUrl(e.target.value)}
                  placeholder="https://superset.astro.../superset/csv/..."
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  4. URL Endpoint Rack Master (CSV / JSON)
                </label>
                <input
                  type="url"
                  disabled={!canEditConfig || isSaving}
                  value={rackMasterUrl}
                  onChange={(e) => setRackMasterUrl(e.target.value)}
                  placeholder="https://superset.astro.../superset/csv/..."
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                />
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

