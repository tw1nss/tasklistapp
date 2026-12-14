"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Timer,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { TaskAuditDrawer } from "@/components/task-audit-drawer";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import { formatRoleLabel } from "@/lib/constants";
import { formatProcessDurationMs } from "@/lib/duration";

interface SyncLogRow {
  id: string;
  triggerType: string;
  sourceName: string;
  status: string;
  rowsSynced: number;
  durationMs: number;
  message: string | null;
  triggeredBy: string | null;
  createdAt: string;
}

interface AuditLogRow {
  id: string;
  taskId: string;
  action: string;
  notes: string | null;
  createdAt: string;
  actor: {
    id: string;
    name: string;
    username: string;
    role: string;
  };
  task: {
    id: string;
    title: string;
    taskType: string;
    status: string;
    division: { id: string; name: string };
  };
}

interface LogsApiResponse {
  summary: {
    autoSyncEnabled: boolean;
    autoSyncIntervalMinutes: number;
    lastAutoSyncAt: string | null;
    lastSyncAt: string | null;
    nextAutoSyncAt: string | null;
    lastSyncStatus: string | null;
    todaySuccessCount: number;
    todayFailedCount: number;
    oldSyncLogsCount: number;
  };
  syncLogs: {
    items: SyncLogRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    sourceOptions: string[];
  };
  auditLogs: {
    items: AuditLogRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    userOptions: {
      id: string;
      name: string;
      username: string;
      role: string;
    }[];
  };
  canCleanOldLogs: boolean;
  serverNow: string;
}

interface LogsClientProps {
  canCleanOldLogs: boolean;
}

const AUDIT_ACTION_BADGES: Record<string, string> = {
  CREATED:
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
  EDITED:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  STATUS_CHANGED:
    "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800",
  HANDOVER:
    "bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800",
  APPROVED:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  REVISED:
    "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
  DELETED:
    "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800",
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATED: "Dibuat",
  EDITED: "Diubah",
  STATUS_CHANGED: "Perubahan Status",
  HANDOVER: "Handover Shift",
  APPROVED: "Disetujui SPV",
  REVISED: "Diminta Revisi",
  DELETED: "Dihapus",
};

function formatDateTime(iso: string | null): string {
  if (!iso) return "-";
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

export function LogsClient({ canCleanOldLogs }: LogsClientProps) {
  const [activeTab, setActiveTab] = useState<"sync" | "audit">("sync");
  const [data, setData] = useState<LogsApiResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Tab 1 Filters (SyncLog)
  const [triggerTypeFilter, setTriggerTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [syncPage, setSyncPage] = useState(1);

  // Tab 2 Filters (TaskAuditLog)
  const [userFilter, setUserFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [auditPage, setAuditPage] = useState(1);

  // Modals / Drawers
  const [confirmCleanupOpen, setConfirmCleanupOpen] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [auditTaskId, setAuditTaskId] = useState<string | null>(null);

  const fetchLogs = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setIsLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams();
        if (triggerTypeFilter) params.set("triggerType", triggerTypeFilter);
        if (statusFilter) params.set("status", statusFilter);
        if (sourceFilter) params.set("sourceName", sourceFilter);
        params.set("syncPage", String(syncPage));
        params.set("syncPageSize", "50");

        if (userFilter) params.set("userId", userFilter);
        if (appliedSearch) params.set("q", appliedSearch);
        params.set("auditPage", String(auditPage));
        params.set("auditPageSize", "50");

        const res = await fetch(`/api/dcc/logs?${params.toString()}`, {
          cache: "no-store",
        });
        if (handleUnauthorizedResponse(res)) return;
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || "Gagal memuat data log.");
        }
        setData(json);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Gagal memuat data log."
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [
      triggerTypeFilter,
      statusFilter,
      sourceFilter,
      syncPage,
      userFilter,
      appliedSearch,
      auditPage,
    ]
  );

  useEffect(() => {
    void fetchLogs(false);
  }, [fetchLogs]);

  // Auto-Refresh tampilan setiap 30 detik jika diaktifkan
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      void fetchLogs(true);
    }, 30_000);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchLogs]);

  async function handleCleanOldLogs() {
    setIsCleaning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/dcc/logs", { method: "DELETE" });
      if (handleUnauthorizedResponse(res)) return;
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error || "Gagal membersihkan log lama.");
        setConfirmCleanupOpen(false);
        return;
      }
      setConfirmCleanupOpen(false);
      setNotice(
        json?.message || "Log sync lama (> 30 hari) berhasil dibersihkan."
      );
      setSyncPage(1);
      await fetchLogs(true);
    } catch {
      setError("Koneksi terputus saat membersihkan log lama.");
      setConfirmCleanupOpen(false);
    } finally {
      setIsCleaning(false);
    }
  }

  function handleResetSyncFilters() {
    setTriggerTypeFilter("");
    setStatusFilter("");
    setSourceFilter("");
    setSyncPage(1);
  }

  function handleResetAuditFilters() {
    setUserFilter("");
    setSearchInput("");
    setAppliedSearch("");
    setAuditPage(1);
  }

  const summary = data?.summary;
  const syncItems = data?.syncLogs.items ?? [];
  const auditItems = data?.auditLogs.items ?? [];

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            <Activity className="h-6 w-6 text-blue-600 dark:text-blue-400" />
            <span>Log Sistem &amp; Aktivitas Data</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Pantau riwayat Auto-Sync Superset (setiap 30 menit), sync manual,
            serta jejak audit perubahan tugas operasional.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Toggle Auto-Refresh 30 detik */}
          <button
            type="button"
            role="switch"
            aria-checked={autoRefresh}
            onClick={() => setAutoRefresh((prev) => !prev)}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              autoRefresh
                ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                autoRefresh
                  ? "animate-pulse bg-emerald-500"
                  : "bg-slate-400 dark:bg-slate-500"
              }`}
            />
            <span>Auto-Refresh 30d: {autoRefresh ? "ON" : "OFF"}</span>
          </button>

          <button
            type="button"
            onClick={() => void fetchLogs(true)}
            disabled={isRefreshing}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh Log</span>
          </button>

          {canCleanOldLogs && (
            <button
              type="button"
              onClick={() => setConfirmCleanupOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-900/50"
            >
              <Trash2 className="h-4 w-4" />
              <span>Bersihkan Log Lama (&gt; 30 hari)</span>
            </button>
          )}
        </div>
      </div>

      {/* Notices & Errors */}
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchLogs(false)}
            className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-bold text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* 5 Kartu Ringkasan Atas */}
      <section className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Auto-Sync {summary?.autoSyncIntervalMinutes ?? 30} Menit
            </span>
            <Timer className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-extrabold ${
                summary?.autoSyncEnabled
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200"
                  : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  summary?.autoSyncEnabled
                    ? "animate-pulse bg-emerald-600 dark:bg-emerald-400"
                    : "bg-slate-500"
                }`}
              />
              {isLoading
                ? "—"
                : summary?.autoSyncEnabled
                  ? "AKTIF"
                  : "NONAKTIF"}
            </span>
          </div>
          <Link
            href="/dashboard/dcc/settings"
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
          >
            <Settings2 className="h-3 w-3" />
            <span>Atur di Pengaturan Superset</span>
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Auto-Sync Terakhir
            </span>
            <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          </div>
          <p className="mt-2 text-sm font-bold text-slate-900 dark:text-slate-100">
            {isLoading
              ? "—"
              : summary?.lastAutoSyncAt
                ? formatDateTime(summary.lastAutoSyncAt)
                : "Belum ada"}
          </p>
          <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
            Sinkronisasi otomatis terakhir
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Jadwal Berikutnya
            </span>
            <RefreshCw className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <p className="mt-2 text-sm font-bold text-slate-900 dark:text-slate-100">
            {isLoading
              ? "—"
              : summary?.autoSyncEnabled
                ? summary.nextAutoSyncAt
                  ? formatDateTime(summary.nextAutoSyncAt)
                  : "Menunggu jadwal"
                : "Nonaktif"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Interval setiap {summary?.autoSyncIntervalMinutes ?? 30} menit
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs dark:border-emerald-900/60 dark:bg-emerald-950/30">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
              Sync Berhasil Hari Ini
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-emerald-800 dark:text-emerald-200">
            {isLoading ? "—" : (summary?.todaySuccessCount ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
            Status SUCCESS (WIB)
          </p>
        </div>

        <div className="rounded-2xl border border-red-200 bg-red-50/50 p-4 shadow-xs dark:border-red-900/60 dark:bg-red-950/30">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-red-700 dark:text-red-300">
              Sync Gagal Hari Ini
            </span>
            <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-red-700 dark:text-red-300">
            {isLoading ? "—" : (summary?.todayFailedCount ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">
            FAILED / COOKIE_EXPIRED
          </p>
        </div>
      </section>

      {/* Tabs Switcher */}
      <div className="inline-flex flex-wrap rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setActiveTab("sync")}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
            activeTab === "sync"
              ? "bg-teal-600 text-white shadow-xs"
              : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          <Database className="h-4 w-4" />
          <span>Log Sync Data (Auto 30 Menit &amp; Manual)</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
              activeTab === "sync"
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            {data?.syncLogs.total ?? 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("audit")}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
            activeTab === "audit"
              ? "bg-blue-600 text-white shadow-xs"
              : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          <History className="h-4 w-4" />
          <span>Log Aktivitas Tugas</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
              activeTab === "audit"
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            {data?.auditLogs.total ?? 0}
          </span>
        </button>
      </div>

      {/* TAB 1: LOG SYNC DATA */}
      {activeTab === "sync" ? (
        <section className="space-y-4">
          {/* Filter Panel SyncLog */}
          <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <select
              value={triggerTypeFilter}
              onChange={(e) => {
                setTriggerTypeFilter(e.target.value);
                setSyncPage(1);
              }}
              aria-label="Filter tipe sync"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Semua Tipe</option>
              <option value="AUTO_30M">Auto 30 Menit</option>
              <option value="MANUAL">Manual</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setSyncPage(1);
              }}
              aria-label="Filter status sync"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Semua Status</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="FAILED">FAILED</option>
              <option value="COOKIE_EXPIRED">COOKIE_EXPIRED</option>
            </select>

            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value);
                setSyncPage(1);
              }}
              aria-label="Filter sumber data"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Semua Sumber Data</option>
              {(data?.syncLogs.sourceOptions ?? []).map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleResetSyncFilters}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>

          {/* Tabel SyncLog */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-slate-500 dark:text-slate-400">
                <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
                <p className="text-sm font-medium">Memuat log sync data...</p>
              </div>
            ) : syncItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                  <Database className="h-6 w-6" />
                </div>
                <p className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                  Belum ada riwayat log sync
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Setiap proses sync otomatis (setiap 30 menit) maupun sync
                  manual dari Pengaturan Superset akan otomatis tercatat di sini.
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                      <tr>
                        <th className="px-4 py-3">Waktu</th>
                        <th className="px-3 py-3">Sumber Data</th>
                        <th className="px-3 py-3">Tipe</th>
                        <th className="px-3 py-3">Status</th>
                        <th className="px-3 py-3 text-right">Jumlah Data</th>
                        <th className="px-3 py-3 text-right">Durasi Proses</th>
                        <th className="px-4 py-3">Pesan / Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {syncItems.map((log) => {
                        const isSuccess = log.status === "SUCCESS";
                        const isExpired = log.status === "COOKIE_EXPIRED";
                        return (
                          <tr
                            key={log.id}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                          >
                            <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                              {formatDateTime(log.createdAt)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-900 dark:text-slate-100">
                              {log.sourceName}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                                  log.triggerType === "AUTO_30M"
                                    ? "bg-teal-100 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200"
                                    : "bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200"
                                }`}
                              >
                                {log.triggerType === "AUTO_30M"
                                  ? "AUTO 30 MENIT"
                                  : "MANUAL"}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                                  isSuccess
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200"
                                    : isExpired
                                      ? "bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200"
                                      : "bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-200"
                                }`}
                              >
                                {isSuccess ? (
                                  <CheckCircle2 className="h-3 w-3" />
                                ) : isExpired ? (
                                  <AlertTriangle className="h-3 w-3" />
                                ) : (
                                  <XCircle className="h-3 w-3" />
                                )}
                                <span>{log.status}</span>
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                              {log.rowsSynced.toLocaleString("id-ID")} baris
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-slate-600 dark:text-slate-300">
                              {formatProcessDurationMs(log.durationMs)}
                            </td>
                            <td className="max-w-md px-4 py-3">
                              <p className="text-slate-700 dark:text-slate-200">
                                {log.message || "-"}
                              </p>
                              {log.triggeredBy && (
                                <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                  Oleh: {log.triggeredBy}
                                </p>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination SyncLog */}
                {data && data.syncLogs.totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                    <span>
                      Halaman {data.syncLogs.page} dari{" "}
                      {data.syncLogs.totalPages} ({data.syncLogs.total} log)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={syncPage <= 1}
                        onClick={() => setSyncPage((p) => Math.max(1, p - 1))}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        <span>Prev</span>
                      </button>
                      <button
                        type="button"
                        disabled={syncPage >= data.syncLogs.totalPages}
                        onClick={() =>
                          setSyncPage((p) =>
                            Math.min(data.syncLogs.totalPages, p + 1)
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <span>Next</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      ) : (
        /* TAB 2: LOG AKTIVITAS TUGAS */
        <section className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedSearch(searchInput.trim());
              setAuditPage(1);
            }}
            className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <select
              value={userFilter}
              onChange={(e) => {
                setUserFilter(e.target.value);
                setAuditPage(1);
              }}
              aria-label="Filter user aktivitas tugas"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Semua User</option>
              {(data?.auditLogs.userOptions ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} (@{u.username}) — {formatRoleLabel(u.role)}
                </option>
              ))}
            </select>

            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari judul tugas, catatan, aksi, atau nama user..."
                className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Cari</span>
            </button>

            <button
              type="button"
              onClick={handleResetAuditFilters}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </form>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-slate-500 dark:text-slate-400">
                <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                <p className="text-sm font-medium">
                  Memuat log aktivitas tugas...
                </p>
              </div>
            ) : auditItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                  <History className="h-6 w-6" />
                </div>
                <p className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                  Tidak ada log aktivitas tugas yang cocok
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Ubah filter user atau kata kunci pencarian untuk melihat
                  riwayat aktivitas tugas lainnya.
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[960px] text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                      <tr>
                        <th className="px-4 py-3">Waktu</th>
                        <th className="px-3 py-3">Aksi</th>
                        <th className="px-3 py-3">Tugas</th>
                        <th className="px-3 py-3">User / Aktor</th>
                        <th className="px-3 py-3">Catatan</th>
                        <th className="px-4 py-3 text-right">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {auditItems.map((entry) => (
                        <tr
                          key={entry.id}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                        >
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600 dark:text-slate-300">
                            {formatDateTime(entry.createdAt)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${
                                AUDIT_ACTION_BADGES[entry.action] ||
                                "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                              }`}
                            >
                              {AUDIT_ACTION_LABELS[entry.action] ||
                                entry.action}
                            </span>
                          </td>
                          <td className="max-w-xs px-3 py-3">
                            <div className="flex items-center gap-1.5">
                              {entry.task.taskType === "DCC" && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-teal-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                  <Boxes className="h-2.5 w-2.5" />
                                  DCC
                                </span>
                              )}
                              <p className="truncate font-bold text-slate-900 dark:text-slate-100">
                                {entry.task.title}
                              </p>
                            </div>
                            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                              {entry.task.division.name} • Status:{" "}
                              {entry.task.status}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {entry.actor.name}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              @{entry.actor.username} •{" "}
                              {formatRoleLabel(entry.actor.role)}
                            </p>
                          </td>
                          <td className="max-w-sm px-3 py-3 text-slate-700 dark:text-slate-300">
                            <span className="line-clamp-2">
                              {entry.notes || "-"}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setAuditTaskId(entry.taskId)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <History className="h-3 w-3" />
                              <span>Riwayat</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {data && data.auditLogs.totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                    <span>
                      Halaman {data.auditLogs.page} dari{" "}
                      {data.auditLogs.totalPages} ({data.auditLogs.total}{" "}
                      aktivitas)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={auditPage <= 1}
                        onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        <span>Prev</span>
                      </button>
                      <button
                        type="button"
                        disabled={auditPage >= data.auditLogs.totalPages}
                        onClick={() =>
                          setAuditPage((p) =>
                            Math.min(data.auditLogs.totalPages, p + 1)
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <span>Next</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {/* Modal Konfirmasi Bersihkan Log Lama (> 30 hari) */}
      {confirmCleanupOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Bersihkan Log Sync Lama (&gt; 30 Hari)?
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Seluruh catatan <code className="font-mono">SyncLog</code> yang
              berusia lebih dari 30 hari ({summary?.oldSyncLogsCount ?? 0}{" "}
              record ditemukan) akan dihapus permanen agar ukuran database SQLite
              tetap ringan.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isCleaning}
                onClick={() => setConfirmCleanupOpen(false)}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isCleaning}
                onClick={() => void handleCleanOldLogs()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {isCleaning && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Ya, Bersihkan</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drawer Audit Log Tugas */}
      <TaskAuditDrawer
        taskId={auditTaskId}
        onClose={() => setAuditTaskId(null)}
      />
    </div>
  );
}

