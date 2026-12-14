"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  LayoutDashboard,
  Loader2,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Timer,
  X,
} from "lucide-react";
import { LogoutButton } from "@/components/logout-button";
import { ThemeToggle } from "@/components/theme-provider";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import {
  formatRoleLabel,
  isAdminRole,
  type UserRole,
} from "@/lib/constants";
import { formatDuration } from "@/lib/duration";
import {
  buildStaffDccCsv,
  buildWhatsAppDccReportMessage,
  exportStaffDccPdf,
  formatWibDateTime,
  type StaffDccReportItem,
  type StaffDccReportMeta,
  type StaffDccReportSummary,
} from "@/lib/dcc-report-export";

interface StaffDccReportClientProps {
  user: {
    id: string;
    name: string;
    username: string;
    role: UserRole;
    divisionName: string;
  };
  defaultStartDate: string;
  defaultEndDate: string;
}

type StatusMode = "APPROVED" | "WAITING_REVIEW" | "ALL_DONE";

interface StaffDccReportResponse {
  filters: {
    startDate: string;
    endDate: string;
    rack: string;
    status: StatusMode;
  };
  staff: {
    id: string;
    name: string;
    username: string;
    divisionName: string;
  };
  summary: StaffDccReportSummary;
  rackOptions: string[];
  items: StaffDccReportItem[];
}

export function StaffDccReportClient({
  user,
  defaultStartDate,
  defaultEndDate,
}: StaffDccReportClientProps) {
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [rackInput, setRackInput] = useState("");
  const [appliedRack, setAppliedRack] = useState("");
  const [statusMode, setStatusMode] = useState<StatusMode>("APPROVED");

  const [report, setReport] = useState<StaffDccReportResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showWaPreview, setShowWaPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const showToast = useCallback((type: "success" | "error", message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const fetchReport = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setIsLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams();
        if (!startDate && !endDate) {
          params.set("allDates", "1");
        } else {
          if (startDate) params.set("startDate", startDate);
          if (endDate) params.set("endDate", endDate);
        }
        if (appliedRack) params.set("rack", appliedRack);
        params.set("status", statusMode);

        const res = await fetch(
          `/api/my-tasks/dcc-report?${params.toString()}`,
          { cache: "no-store" }
        );
        if (handleUnauthorizedResponse(res)) return;

        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || "Gagal memuat laporan DCC Anda.");
        }

        setReport(json);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Gagal memuat laporan DCC.";
        setError(msg);
        if (silent) showToast("error", msg);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [startDate, endDate, appliedRack, statusMode, showToast]
  );

  useEffect(() => {
    void fetchReport(false);
  }, [fetchReport]);

  const reportMeta: StaffDccReportMeta = useMemo(
    () => ({
      staffName: report?.staff.name ?? user.name,
      staffUsername: report?.staff.username ?? user.username,
      divisionName: report?.staff.divisionName ?? user.divisionName,
      startDate: report?.filters.startDate ?? startDate,
      endDate: report?.filters.endDate ?? endDate,
      rack: report?.filters.rack ?? appliedRack,
      status: report?.filters.status ?? statusMode,
    }),
    [report, user, startDate, endDate, appliedRack, statusMode]
  );

  const summary = useMemo<StaffDccReportSummary>(
    () =>
      report?.summary ?? {
        totalTasks: 0,
        totalRacks: 0,
        totalSku: 0,
        matchedSku: 0,
        varianceSku: 0,
        totalSystemQty: 0,
        totalFisikGood: 0,
        totalFisikBad: 0,
        totalSales: 0,
        totalActualQty: 0,
        totalVarianceQty: 0,
        totalDurationSeconds: null,
        measuredTaskCount: 0,
        avgTaskDurationSeconds: null,
        avgSkuDurationSeconds: null,
      },
    [report]
  );

  const items = useMemo(() => report?.items ?? [], [report]);

  const waMessage = useMemo(
    () => buildWhatsAppDccReportMessage(reportMeta, summary, items),
    [reportMeta, summary, items]
  );

  function handleResetFilters() {
    setStartDate(defaultStartDate);
    setEndDate(defaultEndDate);
    setRackInput("");
    setAppliedRack("");
    setStatusMode("APPROVED");
  }

  function handleShareWhatsApp() {
    if (items.length === 0) {
      showToast("error", "Belum ada data DCC untuk dibagikan.");
      return;
    }
    const waUrl = `https://wa.me/?text=${encodeURIComponent(waMessage)}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
  }

  async function handleCopyWaText() {
    if (items.length === 0) {
      showToast("error", "Belum ada data DCC untuk disalin.");
      return;
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(waMessage);
      } else {
        const ta = document.createElement("textarea");
        ta.value = waMessage;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      showToast("success", "Laporan berhasil disalin");
    } catch {
      showToast(
        "error",
        "Gagal menyalin otomatis. Buka Preview WA untuk menyalin manual."
      );
      setShowWaPreview(true);
    }
  }

  function handleExportCsv() {
    if (items.length === 0) {
      showToast("error", "Tidak ada data DCC untuk diekspor ke CSV.");
      return;
    }
    const csvContent = buildStaffDccCsv(items);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const datePart =
      reportMeta.startDate && reportMeta.endDate
        ? `${reportMeta.startDate}_sd_${reportMeta.endDate}`
        : "semua";
    a.href = url;
    a.download = `report-dcc-${reportMeta.staffUsername}-${datePart}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("success", "File CSV Report DCC berhasil diunduh.");
  }

  async function handleExportPdf() {
    if (items.length === 0) {
      showToast("error", "Tidak ada data DCC untuk diekspor ke PDF.");
      return;
    }
    setIsExportingPdf(true);
    try {
      await exportStaffDccPdf(reportMeta, summary, items);
      showToast("success", "File PDF Report DCC (A4 Landscape) berhasil diunduh.");
    } catch (err) {
      console.error("[Export PDF DCC] Error:", err);
      showToast("error", "Gagal membuat file PDF Report DCC.");
    } finally {
      setIsExportingPdf(false);
    }
  }

  return (
    <div className="min-h-dvh w-full overflow-x-hidden bg-slate-50 pb-12 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Sticky Header (Konsisten dengan /my-tasks & Light/Dark Mode) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
              <FileSpreadsheet className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-bold leading-tight text-slate-900 dark:text-slate-100 sm:text-base">
                {user.name}
              </h1>
              <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:text-xs">
                {user.divisionName} • {formatRoleLabel(user.role)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <ThemeToggle compact />
            <button
              type="button"
              onClick={() => void fetchReport(true)}
              disabled={isRefreshing}
              aria-label="Muat ulang laporan DCC"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
              />
            </button>
            <LogoutButton label="Keluar" compact />
          </div>
        </div>
      </header>

      {/* Floating Toast */}
      {toast && (
        <div className="fixed inset-x-0 top-20 z-50 mx-auto max-w-xl px-4">
          <div
            role={toast.type === "error" ? "alert" : "status"}
            className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3.5 text-sm font-medium shadow-lg ${
              toast.type === "error"
                ? "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100"
                : "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100"
            }`}
          >
            <div className="flex items-start gap-2.5">
              {toast.type === "error" ? (
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              )}
              <span>{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Tutup notifikasi"
              className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-6xl space-y-5 px-4 pt-4">
        {isAdminRole(user.role) && (
          <Link
            href="/dashboard"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 sm:w-auto sm:inline-flex"
          >
            <LayoutDashboard className="h-4 w-4" />
            <span>Kembali ke Dashboard SPV / Leader</span>
          </Link>
        )}

        {/* Navigasi Utama Staff: Tugas Saya | Report DCC */}
        <nav
          aria-label="Navigasi menu Staff"
          className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:max-w-md"
        >
          <Link
            href="/my-tasks"
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm font-bold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <ClipboardList className="h-4 w-4" />
            <span>Tugas Saya</span>
          </Link>
          <Link
            href="/my-tasks/report"
            aria-current="page"
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-3.5 py-2 text-sm font-bold text-white shadow-sm"
          >
            <Boxes className="h-4 w-4" />
            <span>Report DCC</span>
          </Link>
        </nav>

        {/* Header & Tombol Aksi Share WA, Copy, CSV, PDF */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                Report DCC Saya
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Rekap hasil hitung fisik Daily Cycle Count milik Anda untuk
                dibagikan ke grup WhatsApp atau diunduh ke Excel (CSV) &amp; PDF.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isLoading || items.length === 0}
                onClick={handleShareWhatsApp}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Share WhatsApp</span>
              </button>

              <button
                type="button"
                disabled={isLoading || items.length === 0}
                onClick={() => void handleCopyWaText()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/60"
              >
                <Copy className="h-4 w-4" />
                <span>Salin Teks WA</span>
              </button>

              <button
                type="button"
                disabled={isLoading || items.length === 0}
                onClick={handleExportCsv}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-blue-300 bg-blue-50 px-3.5 py-2 text-sm font-bold text-blue-800 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-200 dark:hover:bg-blue-900/60"
              >
                <Download className="h-4 w-4" />
                <span>Export CSV</span>
              </button>

              <button
                type="button"
                disabled={isLoading || isExportingPdf || items.length === 0}
                onClick={() => void handleExportPdf()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isExportingPdf ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="h-4 w-4" />
                )}
                <span>{isExportingPdf ? "Membuat PDF..." : "Export PDF"}</span>
              </button>
            </div>
          </div>

          {/* Filter Panel */}
          <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                <Filter className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                Filter Laporan DCC
              </span>
              <div className="flex items-center gap-2">
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowWaPreview((p) => !p)}
                    className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    {showWaPreview ? "Tutup Preview WA" : "Lihat Preview WA"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Tanggal Mulai
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Tanggal Selesai
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Kode Rack / SLOC
                </label>
                <input
                  type="text"
                  list="staff-report-rack-options"
                  value={rackInput}
                  onChange={(e) => setRackInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      setAppliedRack(rackInput.trim());
                    }
                  }}
                  placeholder="Contoh: CF1-K1 atau L2-AMD"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <datalist id="staff-report-rack-options">
                  {(report?.rackOptions ?? []).map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Status Tugas
                </label>
                <select
                  value={statusMode}
                  onChange={(e) => setStatusMode(e.target.value as StatusMode)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="APPROVED">APPROVED (Sudah ACC)</option>
                  <option value="WAITING_REVIEW">
                    WAITING_REVIEW (Menunggu ACC)
                  </option>
                  <option value="ALL_DONE">Semua Selesai</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => setAppliedRack(rackInput.trim())}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-700"
                >
                  <Filter className="h-4 w-4" />
                  <span>Terapkan</span>
                </button>
              </div>
            </div>
          </div>

          {/* Preview Pesan WhatsApp */}
          {showWaPreview && items.length > 0 && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 dark:border-emerald-800 dark:bg-emerald-950/40">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Preview Pesan WhatsApp
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyWaText()}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin</span>
                </button>
              </div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-emerald-200/80 bg-white p-3 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                {waMessage}
              </pre>
            </div>
          )}
        </section>

        {/* Kartu Ringkasan Atas (Light & Dark Mode) */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Total Rack
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              {isLoading ? "—" : summary.totalRacks.toLocaleString("id-ID")}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {summary.totalTasks} tugas DCC
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Total SKU Dihitung
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              {isLoading ? "—" : summary.totalSku.toLocaleString("id-ID")}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Sys Qty: {summary.totalSystemQty.toLocaleString("id-ID")}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs dark:border-emerald-900/60 dark:bg-emerald-950/30">
            <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              Match vs Selisih
            </p>
            <p className="mt-1.5 text-xl font-extrabold text-emerald-700 dark:text-emerald-300">
              {isLoading
                ? "—"
                : `${summary.matchedSku.toLocaleString("id-ID")} / `}
              {!isLoading && (
                <span
                  className={
                    summary.varianceSku > 0
                      ? "text-red-600 dark:text-red-400"
                      : "text-slate-500 dark:text-slate-400"
                  }
                >
                  {summary.varianceSku.toLocaleString("id-ID")}
                </span>
              )}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
              Match / Variance
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Total Fisik Good
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-teal-700 dark:text-teal-400">
              {isLoading
                ? "—"
                : summary.totalFisikGood.toLocaleString("id-ID")}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Kondisi baik
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Total Fisik Bad
            </p>
            <p
              className={`mt-1.5 text-2xl font-extrabold ${
                summary.totalFisikBad > 0
                  ? "text-red-600 dark:text-red-400"
                  : "text-slate-900 dark:text-slate-100"
              }`}
            >
              {isLoading ? "—" : summary.totalFisikBad.toLocaleString("id-ID")}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Rusak / Expired
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Total Sales
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-blue-700 dark:text-blue-400">
              {isLoading ? "—" : summary.totalSales.toLocaleString("id-ID")}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Tot Fisik: {summary.totalActualQty.toLocaleString("id-ID")}
            </p>
          </div>
        </section>

        {/* Kartu Ringkasan Durasi Pengerjaan (Total & Average) */}
        <section className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-cyan-200 bg-cyan-50/60 px-4 py-3.5 shadow-xs dark:border-cyan-900/60 dark:bg-cyan-950/30">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-800 dark:text-cyan-300">
                Total Durasi Pengerjaan
              </p>
              <p className="mt-1 text-lg font-extrabold text-cyan-950 dark:text-cyan-100">
                {isLoading ? "—" : formatDuration(summary.totalDurationSeconds)}
              </p>
              <p className="text-[11px] text-cyan-700 dark:text-cyan-400">
                Akumulasi dari {summary.measuredTaskCount ?? 0} tugas DCC terukur
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-100 text-cyan-700 dark:bg-cyan-900/50 dark:text-cyan-300">
              <Timer className="h-5 w-5" />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 px-4 py-3.5 shadow-xs dark:border-indigo-900/60 dark:bg-indigo-950/30">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-800 dark:text-indigo-300">
                Average Waktu Pengerjaan
              </p>
              <p className="mt-1 text-lg font-extrabold text-indigo-950 dark:text-indigo-100">
                {isLoading
                  ? "—"
                  : formatDuration(summary.avgTaskDurationSeconds)}
              </p>
              <p className="text-[11px] text-indigo-700 dark:text-indigo-400">
                Rata-rata / SKU:{" "}
                {isLoading ? "—" : formatDuration(summary.avgSkuDurationSeconds)}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
              <Timer className="h-5 w-5" />
            </div>
          </div>
        </section>

        {/* Error Banner */}
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void fetchReport(false)}
              className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 dark:border-red-700 dark:bg-red-900/50 dark:text-red-100"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {/* Tabel Rincian Item DCC */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Rincian Item Hasil Hitungan DCC ({items.length.toLocaleString("id-ID")} SKU)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Menampilkan data tugas DCC milik Anda sendiri sesuai filter aktif.
              </p>
            </div>
          </div>

          {isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-slate-500 dark:text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
              <p className="text-sm font-medium">Memuat laporan DCC...</p>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                <Boxes className="h-6 w-6" />
              </div>
              <p className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                Belum ada data Report DCC pada filter ini
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                Pastikan tugas DCC Anda sudah diselesaikan dan di-ACC SPV, atau
                ubah rentang tanggal / pilihan status filter di atas.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1220px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                  <tr>
                    <th className="px-3.5 py-3">Rack / SLOC</th>
                    <th className="px-3 py-3">SKU &amp; Nama Produk</th>
                    <th className="px-2.5 py-3 text-right">Sys</th>
                    <th className="px-2.5 py-3 text-right">Good</th>
                    <th className="px-2.5 py-3 text-right">Bad</th>
                    <th className="px-2.5 py-3 text-right">Sales</th>
                    <th className="px-2.5 py-3 text-right">Total Fisik</th>
                    <th className="px-2.5 py-3 text-right">Selisih</th>
                    <th className="px-3 py-3">SLOC Actual</th>
                    <th className="px-3 py-3">Exp Date</th>
                    <th className="px-3 py-3">Alasan Bad</th>
                    <th className="px-3.5 py-3">Approved by SPV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {items.map((item) => {
                    const isMatch =
                      item.varianceQty !== null &&
                      Math.abs(item.varianceQty) < 0.0001;
                    const hasVariance =
                      item.varianceQty !== null && !isMatch;

                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td className="whitespace-nowrap px-3.5 py-3">
                          <p className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {item.rackName || "-"}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.slocCode ? `SLOC: ${item.slocCode}` : "-"}
                          </p>
                        </td>

                        <td className="max-w-xs px-3 py-3">
                          <p className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {item.skuNumber}
                          </p>
                          <p className="line-clamp-2 text-slate-700 dark:text-slate-300">
                            {item.productName}
                          </p>
                        </td>

                        <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {item.systemQty.toLocaleString("id-ID")}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono font-semibold text-teal-700 dark:text-teal-400">
                          {item.fisikGood !== null
                            ? item.fisikGood.toLocaleString("id-ID")
                            : "-"}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono font-semibold text-red-600 dark:text-red-400">
                          {item.fisikBad !== null
                            ? item.fisikBad.toLocaleString("id-ID")
                            : "0"}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono font-semibold text-blue-700 dark:text-blue-400">
                          {item.salesQty !== null
                            ? item.salesQty.toLocaleString("id-ID")
                            : "0"}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                          {item.actualQty !== null
                            ? item.actualQty.toLocaleString("id-ID")
                            : "-"}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-3 text-right font-mono">
                          {item.varianceQty === null ? (
                            <span className="text-slate-400">-</span>
                          ) : isMatch ? (
                            <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                              0 (Match)
                            </span>
                          ) : (
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                hasVariance && item.varianceQty > 0
                                  ? "bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200"
                                  : "bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-200"
                              }`}
                            >
                              {item.varianceQty > 0
                                ? `+${item.varianceQty.toLocaleString("id-ID")}`
                                : item.varianceQty.toLocaleString("id-ID")}
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-3">
                          {item.slocActualStatus === "UNMATCH" ? (
                            <div>
                              <span className="inline-flex rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                                UNMATCH
                              </span>
                              {item.slocActualNote && (
                                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                                  {item.slocActualNote}
                                </p>
                              )}
                            </div>
                          ) : item.slocActualStatus === "MATCH" ? (
                            <span className="inline-flex rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                              MATCH
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                          <p>{item.expiredDate || "-"}</p>
                          {item.sisaMsltcDays !== null && (
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              Sisa {item.sisaMsltcDays} hari
                            </p>
                          )}
                        </td>

                        <td className="max-w-[160px] px-3 py-3 text-[11px] text-slate-700 dark:text-slate-300">
                          <span className="line-clamp-2">
                            {item.badReason || "-"}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-3.5 py-3">
                          {item.taskStatus === "APPROVED" ? (
                            <div>
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                                <ShieldCheck className="h-3 w-3" />
                                APPROVED
                              </span>
                              <p className="mt-0.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                                {item.approverName || "Leader/SPV"}
                              </p>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                {formatWibDateTime(item.taskApprovedAt)}
                              </p>
                              {item.taskDurationSeconds !== null &&
                                item.taskDurationSeconds !== undefined && (
                                  <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-700 dark:text-cyan-400">
                                    <Timer className="h-3 w-3" />
                                    {formatDuration(item.taskDurationSeconds)}
                                  </p>
                                )}
                            </div>
                          ) : (
                            <div>
                              <span className="inline-flex rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800 dark:bg-purple-900/60 dark:text-purple-200">
                                {item.taskStatus}
                              </span>
                              <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                Selesai: {formatWibDateTime(item.taskCompletedAt)}
                              </p>
                              {item.taskDurationSeconds !== null &&
                                item.taskDurationSeconds !== undefined && (
                                  <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-700 dark:text-cyan-400">
                                    <Timer className="h-3 w-3" />
                                    {formatDuration(item.taskDurationSeconds)}
                                  </p>
                                )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

