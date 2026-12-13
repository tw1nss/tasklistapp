"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  History,
  Loader2,
  Percent,
  RefreshCw,
} from "lucide-react";
import { TaskAuditDrawer } from "@/components/task-audit-drawer";
import { handleUnauthorizedResponse } from "@/lib/client-auth";

interface DivisionOption {
  id: string;
  name: string;
}

interface StaffOption {
  id: string;
  name: string;
  username: string;
  role: string;
  divisionId: string;
  isActive: boolean;
}

interface StaffBreakdownItem {
  userId: string;
  name: string;
  username: string;
  divisionName: string;
  totalTasks: number;
  approvedCount: number;
  onTimeCount: number;
  overdueCount: number;
  inProgressOrPendingCount: number;
  completionRate: number;
  onTimeRate: number;
}

interface ReportTaskRow {
  id: string;
  title: string;
  divisionName: string;
  assigneeName: string;
  assigneeUsername: string;
  priority: string;
  status: string;
  dueAt: string;
  completedAt: string | null;
  approvedAt: string | null;
  isOnTime: boolean;
  isOverdue: boolean;
}

interface ReportResponse {
  filters: {
    startDate: string;
    endDate: string;
    divisionId: string;
    staffId: string;
  };
  summary: {
    totalTasks: number;
    approvedCount: number;
    pendingOrActiveCount: number;
    onTimeCount: number;
    overdueCount: number;
    blockedCount: number;
    completionRate: number;
    onTimeRate: number;
  };
  staffBreakdown: StaffBreakdownItem[];
  tasks: ReportTaskRow[];
  divisions: DivisionOption[];
  staffOptions: StaffOption[];
}

interface ReportsClientProps {
  isAllDivisions: boolean;
  allowedDivisionId: string;
  defaultStartDate: string;
  defaultEndDate: string;
}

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
  }).format(date);
}

export function ReportsClient({
  isAllDivisions,
  allowedDivisionId,
  defaultStartDate,
  defaultEndDate,
}: ReportsClientProps) {
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [divisionId, setDivisionId] = useState(
    isAllDivisions ? "" : allowedDivisionId
  );
  const [staffId, setStaffId] = useState("");

  const [report, setReport] = useState<ReportResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingDcc, setIsExportingDcc] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [auditTaskId, setAuditTaskId] = useState<string | null>(null);

  const buildQueryString = useCallback(() => {
    const params = new URLSearchParams();
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (divisionId) params.set("divisionId", divisionId);
    if (staffId) params.set("staffId", staffId);
    return params.toString();
  }, [startDate, endDate, divisionId, staffId]);

  const fetchReport = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reports?${buildQueryString()}`, {
        cache: "no-store",
      });
      if (handleUnauthorizedResponse(res)) return;
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Gagal memuat data rekap.");
      }
      setReport(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat data rekap."
      );
    } finally {
      setIsLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

  const filteredStaffOptions = useMemo(() => {
    const allStaff = report?.staffOptions ?? [];
    if (!divisionId) return allStaff;
    return allStaff.filter((s) => s.divisionId === divisionId);
  }, [report?.staffOptions, divisionId]);

  function handleDivisionChange(nextDivId: string) {
    setDivisionId(nextDivId);
    if (staffId) {
      const stillInDivision = (report?.staffOptions ?? []).some(
        (s) => s.id === staffId && (!nextDivId || s.divisionId === nextDivId)
      );
      if (!stillInDivision) {
        setStaffId("");
      }
    }
  }

  async function handleExportCsv() {
    setError(null);
    setIsExporting(true);
    try {
      const res = await fetch(`/api/reports/export?${buildQueryString()}`, {
        cache: "no-store",
      });
      if (handleUnauthorizedResponse(res)) return;
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || "Gagal mengunduh file CSV.");
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `rekap-tugas-${startDate}_sd_${endDate}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal mengekspor CSV."
      );
    } finally {
      setIsExporting(false);
    }
  }

  async function handleExportDccCsv() {
    setError(null);
    setIsExportingDcc(true);
    try {
      const res = await fetch(
        `/api/reports/dcc-export?${buildQueryString()}`,
        {
          cache: "no-store",
        }
      );
      if (handleUnauthorizedResponse(res)) return;
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(
          errJson?.error || "Gagal mengunduh file Detail Hasil DCC (CSV)."
        );
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `detail-hasil-dcc-${startDate}_sd_${endDate}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal mengekspor Detail Hasil DCC."
      );
    } finally {
      setIsExportingDcc(false);
    }
  }

  const summary = report?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Rekap &amp; Export CSV
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Analisis penyelesaian tugas, on-time rate, kinerja per Staff, dan
            unduh laporan CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleExportDccCsv()}
            disabled={isExportingDcc || isExporting || isLoading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-60"
          >
            {isExportingDcc ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Boxes className="h-4 w-4" />
            )}
            <span>
              {isExportingDcc
                ? "Menyiapkan CSV DCC..."
                : "Export Detail Hasil DCC (CSV)"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportCsv()}
            disabled={isExporting || isExportingDcc || isLoading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>{isExporting ? "Menyiapkan CSV..." : "Export CSV"}</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Tanggal Mulai
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Tanggal Selesai
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {isAllDivisions && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Divisi
              </label>
              <select
                value={divisionId}
                onChange={(e) => handleDivisionChange(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">Semua Divisi</option>
                {(report?.divisions ?? []).map((div) => (
                  <option key={div.id} value={div.id}>
                    {div.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Nama Staff / PIC
            </label>
            <select
              value={staffId}
              onChange={(e) => setStaffId(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">Semua Staff</option>
              {filteredStaffOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} (@{s.username})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => void fetchReport()}
              disabled={isLoading}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
              />
              <span>Terapkan</span>
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchReport()}
            className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* 4 Summary Metric Cards */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Total Tugas
            </span>
            <BarChart3 className="h-5 w-5 text-blue-600" />
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {isLoading ? "—" : summary?.totalTasks ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Overdue: {summary?.overdueCount ?? 0} • Blocked:{" "}
            {summary?.blockedCount ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              Selesai (APPROVED)
            </span>
            <ClipboardCheck className="h-5 w-5 text-emerald-600" />
          </div>
          <p className="mt-3 text-3xl font-bold text-emerald-700">
            {isLoading ? "—" : summary?.approvedCount ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Belum selesai: {summary?.pendingOrActiveCount ?? 0} tugas
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Persentase Selesai
            </span>
            <Percent className="h-5 w-5 text-indigo-600" />
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {isLoading ? "—" : `${summary?.completionRate ?? 0}%`}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Rasio tugas APPROVED dari total tugas
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              On-Time Rate
            </span>
            <Clock className="h-5 w-5 text-emerald-600" />
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {isLoading ? "—" : `${summary?.onTimeRate ?? 0}%`}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Tepat waktu: {summary?.onTimeCount ?? 0} dari{" "}
            {summary?.approvedCount ?? 0} tugas selesai
          </p>
        </div>
      </section>

      {/* Tabel Rekap per Staff */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Ringkasan Kinerja per Staff
          </h2>
          <p className="text-xs text-slate-500">
            Menampilkan total penugasan, tingkat penyelesaian, dan on-time rate
            masing-masing PIC pada rentang tanggal terpilih.
          </p>
        </div>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <p className="text-sm font-medium">Menghitung rekap kinerja...</p>
          </div>
        ) : (report?.staffBreakdown.length ?? 0) === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-semibold text-slate-800">
              Tidak ada data tugas pada periode ini
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Ubah rentang tanggal atau filter divisi/staff untuk melihat rekap.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Staff</th>
                  <th className="px-4 py-3">Divisi</th>
                  <th className="px-4 py-3 text-center">Total Tugas</th>
                  <th className="px-4 py-3 text-center">Selesai (APPROVED)</th>
                  <th className="px-4 py-3 text-center">Overdue</th>
                  <th className="px-4 py-3 text-center">% Selesai</th>
                  <th className="px-4 py-3 text-center">On-Time Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {report?.staffBreakdown.map((row) => (
                  <tr key={row.userId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-slate-900">{row.name}</p>
                      <p className="font-mono text-xs text-slate-500">
                        @{row.username}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">
                      {row.divisionName}
                    </td>
                    <td className="px-4 py-3.5 text-center font-semibold text-slate-800">
                      {row.totalTasks}
                    </td>
                    <td className="px-4 py-3.5 text-center font-semibold text-emerald-700">
                      {row.approvedCount}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${
                          row.overdueCount > 0
                            ? "bg-red-100 text-red-800"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {row.overdueCount}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-center font-bold text-slate-900">
                      {row.completionRate}%
                    </td>
                    <td className="px-4 py-3.5 text-center font-bold text-emerald-700">
                      {row.onTimeRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Tabel Detail Tugas pada Periode */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Detail Daftar Tugas ({report?.tasks.length ?? 0})
          </h2>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-10 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          </div>
        ) : (report?.tasks.length ?? 0) === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-500">
            Tidak ada tugas pada rentang filter ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Tugas</th>
                  <th className="px-4 py-3">Divisi &amp; PIC</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Deadline</th>
                  <th className="px-4 py-3">Waktu Selesai</th>
                  <th className="px-4 py-3 text-center">Tepat Waktu</th>
                  <th className="px-4 py-3 text-right">Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {report?.tasks.map((task) => (
                  <tr key={task.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {task.title}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p className="font-semibold text-slate-800">
                        {task.assigneeName}
                      </p>
                      <p>{task.divisionName}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-800">
                        {task.status}
                      </span>
                      {task.isOverdue && (
                        <span className="ml-1.5 inline-flex rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          OVERDUE
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {formatDateTime(task.dueAt)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {formatDateTime(task.completedAt)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {task.status === "APPROVED" ? (
                        task.isOnTime ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Tepat Waktu
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
                            Terlambat
                          </span>
                        )
                      ) : (
                        <span className="text-xs text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setAuditTaskId(task.id)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        <History className="h-3.5 w-3.5" />
                        <span>Riwayat</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <TaskAuditDrawer
        taskId={auditTaskId}
        onClose={() => setAuditTaskId(null)}
      />
    </div>
  );
}

