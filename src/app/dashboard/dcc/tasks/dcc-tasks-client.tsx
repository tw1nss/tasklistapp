"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Boxes,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  Filter,
  History,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Timer,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { CreateDccTaskModal } from "@/components/create-dcc-task-modal";
import {
  DccComparisonTable,
  type DccComparisonItem,
  type DccComparisonSummary,
} from "@/components/dcc-comparison-table";
import { TaskAuditDrawer } from "@/components/task-audit-drawer";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import type { UserRole } from "@/lib/constants";
import {
  formatDuration,
  formatDurationCompact,
  resolveTaskDurationSeconds,
} from "@/lib/duration";

interface DivisionOption {
  id: string;
  name: string;
}

interface UserOption {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  divisionId: string;
  isActive: boolean;
}

interface StaffGroupSummary {
  userId: string;
  name: string;
  username: string;
  divisionId: string;
  divisionName: string;
  taskCount: number;
  rackCount: number;
  skuCount: number;
  countedSkuCount: number;
  completedTaskCount: number;
  pendingCount: number;
  inProgressCount: number;
  blockedCount: number;
  waitingReviewCount: number;
  revisionCount: number;
  approvedCount: number;
  varianceItems: number;
  totalDurationSeconds: number;
  measuredTaskCount: number;
  avgTaskDurationSeconds: number | null;
  avgSkuDurationSeconds: number | null;
  progressPct: number;
}

interface DccTaskRow {
  id: string;
  title: string;
  description: string | null;
  divisionId: string;
  assignedTo: string;
  priority: "LOW" | "MEDIUM" | "HIGH";
  status:
    | "PENDING"
    | "IN_PROGRESS"
    | "BLOCKED"
    | "WAITING_REVIEW"
    | "REVISION"
    | "APPROVED";
  dueAt: string;
  startedAt: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  durationSeconds: number | null;
  createdAt: string;
  isOverdue: boolean;
  division: { id: string; name: string };
  assignee: { id: string; name: string; username: string; role: string };
  uniqueRacks: string[];
  dccItems: DccComparisonItem[];
  dccSummary: DccComparisonSummary;
  _count?: { auditLogs: number };
}

interface DccTasksApiResponse {
  summary: {
    totalTasks: number;
    totalSku: number;
    totalUniqueRacks: number;
    notStartedCount: number;
    inProgressCount: number;
    waitingReviewCount: number;
    approvedCount: number;
    totalVarianceItems: number;
    totalDurationSeconds: number;
    measuredTaskCount: number;
    avgTaskDurationSeconds: number | null;
    avgSkuDurationSeconds: number | null;
  };
  staffGroups: StaffGroupSummary[];
  tasks: DccTaskRow[];
  filterOptions: {
    staffOptions: {
      id: string;
      name: string;
      username: string;
      divisionName: string;
    }[];
    divisions: DivisionOption[];
    zones: string[];
  };
}

interface DccTasksClientProps {
  isAllDivisions: boolean;
  allowedDivisionId: string;
}

const STATUS_STYLES: Record<DccTaskRow["status"], string> = {
  PENDING: "bg-slate-100 text-slate-700",
  IN_PROGRESS: "bg-blue-50 text-blue-700",
  BLOCKED: "bg-red-100 text-red-800",
  WAITING_REVIEW: "bg-purple-100 text-purple-800",
  REVISION: "bg-amber-100 text-amber-900",
  APPROVED: "bg-emerald-100 text-emerald-800",
};

const PRIORITY_STYLES: Record<DccTaskRow["priority"], string> = {
  HIGH: "bg-red-50 text-red-700 border-red-200",
  MEDIUM: "bg-amber-50 text-amber-800 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
};

function formatDeadline(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function DccTasksClient({
  isAllDivisions,
  allowedDivisionId,
}: DccTasksClientProps) {
  const [data, setData] = useState<DccTasksApiResponse | null>(null);
  const [divisions, setDivisions] = useState<DivisionOption[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Tampilan: Ringkasan Per Staff terlebih dahulu, atau Detail Tugas DCC
  const [viewMode, setViewMode] = useState<"staff" | "detail">("staff");
  const [expandedTaskIds, setExpandedTaskIds] = useState<Set<string>>(
    () => new Set()
  );

  // Filters
  const [staffFilter, setStaffFilter] = useState("");
  const [divisionFilter, setDivisionFilter] = useState(
    isAllDivisions ? "" : allowedDivisionId
  );
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [zoneFilter, setZoneFilter] = useState("");
  const [rackFilter, setRackFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  // Checkbox Bulk Selection & Bulk Delete
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(
    () => new Set()
  );
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  // Modals / Drawers
  const [dccModalOpen, setDccModalOpen] = useState(false);
  const [auditTaskId, setAuditTaskId] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (staffFilter) params.set("assignedTo", staffFilter);
      if (divisionFilter) params.set("divisionId", divisionFilter);
      if (statusFilter && statusFilter !== "ALL") {
        params.set("status", statusFilter);
      }
      if (zoneFilter) params.set("zone", zoneFilter);
      if (rackFilter.trim()) params.set("rack", rackFilter.trim());
      if (dateFilter) params.set("date", dateFilter);
      if (appliedSearch) params.set("q", appliedSearch);

      const [dccRes, divRes, usersRes] = await Promise.all([
        fetch(`/api/dcc/tasks?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/divisions", { cache: "no-store" }),
        fetch("/api/users?status=active", { cache: "no-store" }),
      ]);

      if (
        handleUnauthorizedResponse(dccRes) ||
        handleUnauthorizedResponse(divRes) ||
        handleUnauthorizedResponse(usersRes)
      ) {
        return;
      }

      const dccJson = await dccRes.json().catch(() => null);
      const divJson = await divRes.json().catch(() => null);
      const usersJson = await usersRes.json().catch(() => null);

      if (!dccRes.ok) {
        throw new Error(dccJson?.error || "Gagal memuat data Tugas DCC.");
      }

      setData(dccJson);
      setDivisions(divJson?.divisions ?? dccJson?.filterOptions?.divisions ?? []);
      setUsers(usersJson?.users ?? []);

      // Bersihkan seleksi ID yang tidak lagi ada di hasil filter terbaru
      const validIds = new Set<string>(
        (dccJson?.tasks ?? []).map((t: DccTaskRow) => t.id)
      );
      setSelectedTaskIds((prev) => {
        const next = new Set<string>();
        for (const id of prev) {
          if (validIds.has(id)) next.add(id);
        }
        return next;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat data Tugas DCC."
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    staffFilter,
    divisionFilter,
    statusFilter,
    zoneFilter,
    rackFilter,
    dateFilter,
    appliedSearch,
  ]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const tasks = useMemo(() => data?.tasks ?? [], [data]);
  const staffGroups = useMemo(() => data?.staffGroups ?? [], [data]);
  const summary = data?.summary;
  const filterOptions = data?.filterOptions;

  const hasLiveRunningTask = useMemo(
    () =>
      tasks.some(
        (t) =>
          Boolean(t.startedAt) &&
          (t.status === "IN_PROGRESS" ||
            t.status === "BLOCKED" ||
            t.status === "REVISION")
      ),
    [tasks]
  );

  useEffect(() => {
    if (viewMode !== "detail" || !hasLiveRunningTask) return;
    setNowMs(Date.now());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [viewMode, hasLiveRunningTask]);

  const allVisibleSelected =
    tasks.length > 0 && tasks.every((t) => selectedTaskIds.has(t.id));

  function toggleSelectAll() {
    if (allVisibleSelected) {
      setSelectedTaskIds(new Set());
    } else {
      setSelectedTaskIds(new Set(tasks.map((t) => t.id)));
    }
  }

  function toggleSelectTask(taskId: string) {
    setSelectedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }

  function toggleExpandTask(taskId: string) {
    setExpandedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }

  function handleInspectStaff(userId: string) {
    setStaffFilter(userId);
    setViewMode("detail");
  }

  function handleBackToStaffSummary() {
    setStaffFilter("");
    setSelectedTaskIds(new Set());
    setViewMode("staff");
  }

  function handleResetFilters() {
    setStaffFilter("");
    setDivisionFilter(isAllDivisions ? "" : allowedDivisionId);
    setStatusFilter("ALL");
    setZoneFilter("");
    setRackFilter("");
    setDateFilter("");
    setSearchInput("");
    setAppliedSearch("");
    setSelectedTaskIds(new Set());
  }

  async function handleBulkDeleteConfirmed() {
    const ids = Array.from(selectedTaskIds);
    if (ids.length === 0) return;
    setIsBulkDeleting(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/tasks/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskIds: ids }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error || "Gagal menghapus tugas DCC terpilih.");
        setConfirmBulkDelete(false);
        return;
      }

      setConfirmBulkDelete(false);
      setSelectedTaskIds(new Set());
      setNotice(
        `${json?.deletedCount ?? ids.length} tugas DCC terpilih berhasil dihapus.`
      );
      await fetchData();
    } catch {
      setError("Koneksi terputus saat menghapus tugas terpilih.");
      setConfirmBulkDelete(false);
    } finally {
      setIsBulkDeleting(false);
    }
  }

  const activeStaffName = useMemo(() => {
    if (!staffFilter) return null;
    const found =
      filterOptions?.staffOptions.find((s) => s.id === staffFilter) ??
      staffGroups.find((s) => s.userId === staffFilter);
    return found ? found.name : null;
  }, [staffFilter, filterOptions, staffGroups]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Tugas DCC (Daily Cycle Count)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau progres hitung fisik per Staff (PIC), filter rak/zona/status,
            dan kelola penghapusan tugas DCC secara massal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void fetchData()}
            disabled={isLoading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => setDccModalOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" />
            <span>Buat Tugas DCC</span>
          </button>
        </div>
      </div>

      {/* Notices & Errors */}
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
          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchData()}
            className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* Kartu Statistik Atas (7 KPI Cards termasuk Average Waktu Pengerjaan) */}
      <section className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Total Tugas DCC
            </span>
            <Boxes className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            {isLoading ? "—" : (summary?.totalTasks ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {staffGroups.length} Staff aktif
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Total SKU / Rak
            </span>
            <Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            {isLoading ? "—" : (summary?.totalSku ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {summary?.totalUniqueRacks ?? 0} rak unik
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Belum Dikerjakan
            </span>
            <Clock className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-800 dark:text-slate-100">
            {isLoading ? "—" : (summary?.notStartedCount ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Status PENDING</p>
        </div>

        <div className="rounded-2xl border border-purple-200 bg-purple-50/40 p-4 shadow-xs dark:border-purple-900/60 dark:bg-purple-950/30">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-purple-700 dark:text-purple-300">
              Waiting Review
            </span>
            <Eye className="h-4 w-4 text-purple-600 dark:text-purple-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-purple-800 dark:text-purple-200">
            {isLoading ? "—" : (summary?.waitingReviewCount ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-purple-600 dark:text-purple-400">
            Menunggu cek SPV
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-xs dark:border-emerald-900/60 dark:bg-emerald-950/30">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
              Approved
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-emerald-800 dark:text-emerald-200">
            {isLoading ? "—" : (summary?.approvedCount ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
            Selesai disetujui
          </p>
        </div>

        <div className="rounded-2xl border border-red-200 bg-red-50/40 p-4 shadow-xs dark:border-red-900/60 dark:bg-red-950/30">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-red-700 dark:text-red-300">
              Total Item Selisih
            </span>
            <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-red-700 dark:text-red-300">
            {isLoading ? "—" : (summary?.totalVarianceItems ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">
            SKU variance ≠ 0
          </p>
        </div>

        <div className="rounded-2xl border border-cyan-200 bg-cyan-50/40 p-4 shadow-xs dark:border-cyan-900/60 dark:bg-cyan-950/30 sm:col-span-2 lg:col-span-2 xl:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-cyan-800 dark:text-cyan-300">
              Avg Waktu Kerja
            </span>
            <Timer className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
          </div>
          <p
            className="mt-2 text-base font-extrabold leading-tight text-cyan-900 dark:text-cyan-100"
            title={formatDuration(summary?.avgTaskDurationSeconds)}
          >
            {isLoading
              ? "—"
              : summary?.avgTaskDurationSeconds !== null &&
                  summary?.avgTaskDurationSeconds !== undefined
                ? formatDuration(summary.avgTaskDurationSeconds)
                : "-"}
          </p>
          <p className="mt-1 text-[11px] text-cyan-700 dark:text-cyan-400">
            Avg/SKU:{" "}
            {summary?.avgSkuDurationSeconds !== null &&
            summary?.avgSkuDurationSeconds !== undefined
              ? formatDuration(summary.avgSkuDurationSeconds)
              : "-"}
          </p>
        </div>
      </section>

      {/* Filter Lengkap */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-teal-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Filter Tugas DCC
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switch Mode Ringkasan Per Staff vs Detail Tugas */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("staff")}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition ${
                  viewMode === "staff"
                    ? "bg-teal-600 text-white shadow-xs"
                    : "text-slate-700 hover:bg-white"
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>Ringkasan Per Staff ({staffGroups.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("detail")}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition ${
                  viewMode === "detail"
                    ? "bg-teal-600 text-white shadow-xs"
                    : "text-slate-700 hover:bg-white"
                }`}
              >
                <Boxes className="h-3.5 w-3.5" />
                <span>Detail Tugas DCC ({tasks.length})</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedSearch(searchInput.trim());
          }}
          className="space-y-2.5"
        >
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {/* Filter Staff (PIC) */}
            <select
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              aria-label="Filter Staff PIC"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            >
              <option value="">Semua Staff (PIC)</option>
              {(filterOptions?.staffOptions ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} (@{s.username})
                </option>
              ))}
            </select>

            {/* Filter Divisi */}
            {isAllDivisions && (
              <select
                value={divisionFilter}
                onChange={(e) => setDivisionFilter(e.target.value)}
                aria-label="Filter Divisi"
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="">Semua Divisi</option>
                {(filterOptions?.divisions ?? divisions).map((div) => (
                  <option key={div.id} value={div.id}>
                    {div.name}
                  </option>
                ))}
              </select>
            )}

            {/* Filter Status */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter Status"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            >
              <option value="ALL">Semua Status</option>
              <option value="PENDING">PENDING</option>
              <option value="IN_PROGRESS">IN_PROGRESS</option>
              <option value="BLOCKED">BLOCKED</option>
              <option value="WAITING_REVIEW">WAITING_REVIEW</option>
              <option value="REVISION">REVISION</option>
              <option value="APPROVED">APPROVED</option>
            </select>

            {/* Filter Zona RackMaster */}
            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
              aria-label="Filter Zona"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            >
              <option value="">Semua Zona (RackMaster)</option>
              {(filterOptions?.zones ?? []).map((z) => (
                <option key={z} value={z}>
                  Zona: {z}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {/* Filter Kode Rack */}
            <input
              type="text"
              value={rackFilter}
              onChange={(e) => setRackFilter(e.target.value)}
              placeholder="Filter Kode Rack (mis. L1-AMD)"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />

            {/* Filter Tanggal / Deadline */}
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter Tanggal atau Deadline"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />

            {/* Pencarian Teks (Kode Rack, SKU, Nama Produk) */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari Rack, SKU, Nama Produk..."
                className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              <Search className="h-4 w-4" />
              <span>Terapkan Pencarian</span>
            </button>
          </div>
        </form>
      </section>

      {/* Konten Utama: Ringkasan Per Staff vs Detail Tugas DCC */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-16 text-slate-500 shadow-sm">
          <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
          <p className="text-sm font-medium">Memuat data Tugas DCC...</p>
        </div>
      ) : viewMode === "staff" ? (
        /* ============================================================== */
        /* TAMPILAN 1: RINGKASAN PER STAFF (PIC)                          */
        /* ============================================================== */
        staffGroups.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center shadow-sm">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
              <Boxes className="h-6 w-6" />
            </div>
            <p className="mt-3 text-base font-bold text-slate-900">
              Belum ada tugas DCC yang cocok
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Klik tombol &ldquo;Buat Tugas DCC&rdquo; untuk membuat &amp;
              assign tugas hitung fisik ke Staff berdasarkan Stock Onhand.
            </p>
          </div>
        ) : (
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {staffGroups.map((staff) => (
              <article
                key={staff.userId}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-300 hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-bold text-slate-900">
                        {staff.name}
                      </h3>
                      <p className="truncate text-xs text-slate-500">
                        @{staff.username} • {staff.divisionName}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-1 text-xs font-extrabold text-teal-800">
                      {staff.taskCount} Tugas
                    </span>
                  </div>

                  {/* Ringkasan Rak & SKU */}
                  <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-center">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-slate-500">
                        Rak
                      </p>
                      <p className="font-mono text-sm font-extrabold text-slate-900">
                        {staff.rackCount}
                      </p>
                    </div>
                    <div className="border-x border-slate-200">
                      <p className="text-[10px] font-bold uppercase text-slate-500">
                        Total SKU
                      </p>
                      <p className="font-mono text-sm font-extrabold text-slate-900">
                        {staff.skuCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-slate-500">
                        Selisih
                      </p>
                      <p
                        className={`font-mono text-sm font-extrabold ${
                          staff.varianceItems > 0
                            ? "text-red-600"
                            : "text-emerald-700"
                        }`}
                      >
                        {staff.varianceItems}
                      </p>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-3.5">
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-600">
                        Progres Selesai ({staff.completedTaskCount}/
                        {staff.taskCount})
                      </span>
                      <span className="font-bold text-teal-700">
                        {staff.progressPct}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all ${
                          staff.progressPct === 100
                            ? "bg-emerald-500"
                            : "bg-teal-600"
                        }`}
                        style={{ width: `${staff.progressPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Average Waktu Pengerjaan per Tugas & per SKU */}
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-cyan-100 bg-cyan-50/60 px-3 py-2 text-xs dark:border-cyan-900/50 dark:bg-cyan-950/30">
                    <div>
                      <p className="flex items-center gap-1 text-[10px] font-bold uppercase text-cyan-800 dark:text-cyan-300">
                        <Timer className="h-3 w-3" />
                        Avg / Tugas
                      </p>
                      <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                        {formatDuration(staff.avgTaskDurationSeconds)}
                      </p>
                    </div>
                    <div className="border-l border-cyan-200/80 pl-2.5 dark:border-cyan-900/60">
                      <p className="text-[10px] font-bold uppercase text-cyan-800 dark:text-cyan-300">
                        Rata-rata / SKU
                      </p>
                      <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                        {formatDuration(staff.avgSkuDurationSeconds)}
                      </p>
                    </div>
                  </div>

                  {/* Status Badges */}
                  <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-bold">
                    {staff.pendingCount > 0 && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                        Pending: {staff.pendingCount}
                      </span>
                    )}
                    {staff.inProgressCount > 0 && (
                      <span className="rounded-md bg-blue-50 px-2 py-0.5 text-blue-700">
                        Proses: {staff.inProgressCount}
                      </span>
                    )}
                    {staff.waitingReviewCount > 0 && (
                      <span className="rounded-md bg-purple-100 px-2 py-0.5 text-purple-800">
                        Review: {staff.waitingReviewCount}
                      </span>
                    )}
                    {staff.revisionCount > 0 && (
                      <span className="rounded-md bg-amber-100 px-2 py-0.5 text-amber-900">
                        Revisi: {staff.revisionCount}
                      </span>
                    )}
                    {staff.blockedCount > 0 && (
                      <span className="rounded-md bg-red-100 px-2 py-0.5 text-red-800">
                        Blocked: {staff.blockedCount}
                      </span>
                    )}
                    {staff.approvedCount > 0 && (
                      <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-emerald-800">
                        Approved: {staff.approvedCount}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleInspectStaff(staff.userId)}
                  className="mt-4 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white transition hover:bg-teal-700"
                >
                  <Eye className="h-4 w-4" />
                  <span>Lihat Detail</span>
                </button>
              </article>
            ))}
          </section>
        )
      ) : (
        /* ============================================================== */
        /* TAMPILAN 2: DETAIL TUGAS DCC + CHECKBOX BULK DELETE            */
        /* ============================================================== */
        <section className="space-y-3">
          {/* Sub-header bila sedang melihat detail 1 Staff tertentu */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBackToStaffSummary}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Kembali ke Ringkasan Staff</span>
              </button>
              {activeStaffName && (
                <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">
                  PIC: {activeStaffName}
                </span>
              )}
            </div>

            {/* Bulk Delete Action Bar */}
            {selectedTaskIds.size > 0 && (
              <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2">
                <span className="text-xs font-extrabold text-red-900">
                  {selectedTaskIds.size} tugas dipilih
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedTaskIds(new Set())}
                  className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  Batal Pilih
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(true)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-red-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Hapus Tugas Terpilih</span>
                </button>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            {tasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                  <Boxes className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-bold text-slate-900">
                  Tidak ada tugas DCC yang cocok dengan filter
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1120px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="w-11 px-4 py-3">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAll}
                          aria-label="Pilih semua tugas DCC"
                          className="h-4 w-4 rounded border-slate-300 text-teal-600"
                        />
                      </th>
                      <th className="px-3 py-3">Tugas DCC &amp; Rack</th>
                      <th className="px-3 py-3">PIC &amp; Divisi</th>
                      <th className="px-3 py-3">Progres SKU</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3">Durasi Pengerjaan</th>
                      <th className="px-3 py-3">Deadline</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {tasks.map((task) => {
                      const isChecked = selectedTaskIds.has(task.id);
                      const isExpanded = expandedTaskIds.has(task.id);

                      return (
                        <FragmentRow
                          key={task.id}
                          task={task}
                          nowMs={nowMs}
                          isChecked={isChecked}
                          isExpanded={isExpanded}
                          onToggleSelect={() => toggleSelectTask(task.id)}
                          onToggleExpand={() => toggleExpandTask(task.id)}
                          onOpenAudit={() => setAuditTaskId(task.id)}
                          onPreviewPhoto={(url) => setLightboxUrl(url)}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Modal Konfirmasi Hapus Massal */}
      {confirmBulkDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">
              Hapus {selectedTaskIds.size} Tugas DCC Terpilih?
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Seluruh item SKU DCC, foto evidence terkait, dan riwayat tugas
              yang dicentang akan dihapus permanen. Tindakan ini tidak dapat
              dibatalkan.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isBulkDeleting}
                onClick={() => setConfirmBulkDelete(false)}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isBulkDeleting}
                onClick={() => void handleBulkDeleteConfirmed()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {isBulkDeleting && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                <span>Ya, Hapus ({selectedTaskIds.size})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Buat Tugas DCC */}
      <CreateDccTaskModal
        open={dccModalOpen}
        onClose={() => setDccModalOpen(false)}
        divisions={divisions}
        users={users}
        isAllDivisions={isAllDivisions}
        allowedDivisionId={allowedDivisionId}
        onCreated={(msg) => {
          setNotice(msg);
          void fetchData();
        }}
      />

      {/* Drawer Audit Log */}
      <TaskAuditDrawer
        taskId={auditTaskId}
        onClose={() => setAuditTaskId(null)}
      />

      {/* Lightbox Foto Evidence */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              aria-label="Tutup preview foto"
              className="absolute -top-12 right-0 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
            >
              <X className="h-6 w-6" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxUrl}
              alt="Preview foto evidence DCC"
              className="max-h-[82vh] w-full rounded-2xl bg-black object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}

interface FragmentRowProps {
  task: DccTaskRow;
  nowMs: number;
  isChecked: boolean;
  isExpanded: boolean;
  onToggleSelect: () => void;
  onToggleExpand: () => void;
  onOpenAudit: () => void;
  onPreviewPhoto: (url: string) => void;
}

function FragmentRow({
  task,
  nowMs,
  isChecked,
  isExpanded,
  onToggleSelect,
  onToggleExpand,
  onOpenAudit,
  onPreviewPhoto,
}: FragmentRowProps) {
  const durationInfo = resolveTaskDurationSeconds(task, nowMs);
  return (
    <>
      <tr
        className={`transition hover:bg-slate-50/80 ${
          isChecked ? "bg-red-50/40" : ""
        }`}
      >
        <td className="px-4 py-3.5 align-top">
          <input
            type="checkbox"
            checked={isChecked}
            onChange={onToggleSelect}
            aria-label={`Pilih ${task.title}`}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600"
          />
        </td>

        <td className="max-w-sm px-3 py-3.5 align-top">
          <div className="flex items-start gap-2">
            <button
              type="button"
              onClick={onToggleExpand}
              aria-label={isExpanded ? "Tutup rincian SKU" : "Buka rincian SKU"}
              className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${PRIORITY_STYLES[task.priority]}`}
                >
                  {task.priority}
                </span>
                <p className="font-semibold text-slate-900">{task.title}</p>
              </div>
              {task.uniqueRacks.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {task.uniqueRacks.slice(0, 4).map((r) => (
                    <span
                      key={r}
                      className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700"
                    >
                      {r}
                    </span>
                  ))}
                  {task.uniqueRacks.length > 4 && (
                    <span className="text-[10px] font-semibold text-slate-500">
                      +{task.uniqueRacks.length - 4} rack
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </td>

        <td className="px-3 py-3.5 align-top">
          <p className="font-semibold text-slate-800">{task.assignee.name}</p>
          <p className="text-xs text-slate-500">
            {task.division.name} • @{task.assignee.username}
          </p>
        </td>

        <td className="px-3 py-3.5 align-top text-xs">
          <p className="font-bold text-slate-900">
            {task.dccSummary.countedItems}/{task.dccSummary.totalItems} SKU
          </p>
          <div className="mt-1 flex flex-wrap gap-1 text-[10px] font-bold">
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
              Match: {task.dccSummary.matchedItems}
            </span>
            {task.dccSummary.varianceItems > 0 && (
              <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-700">
                Selisih: {task.dccSummary.varianceItems}
              </span>
            )}
          </div>
        </td>

        <td className="px-3 py-3.5 align-top">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLES[task.status]}`}
            >
              {task.status}
            </span>
            {task.isOverdue && (
              <span className="inline-flex rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                OVERDUE
              </span>
            )}
          </div>
        </td>

        <td className="whitespace-nowrap px-3 py-3.5 align-top text-xs">
          {durationInfo.seconds !== null ? (
            <div>
              <span
                title={formatDuration(durationInfo.seconds)}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                  durationInfo.isLive
                    ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                    : "bg-cyan-50 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300"
                }`}
              >
                {durationInfo.isLive && (
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-600 dark:bg-blue-400" />
                )}
                <Timer className="h-3 w-3 shrink-0" />
                <span>{formatDurationCompact(durationInfo.seconds)}</span>
              </span>
              <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                {formatDuration(durationInfo.seconds)}
              </p>
            </div>
          ) : (
            <span className="text-slate-400">Belum mulai</span>
          )}
        </td>

        <td className="whitespace-nowrap px-3 py-3.5 align-top text-xs text-slate-600">
          <div className="flex items-center gap-1">
            <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
            <span>{formatDeadline(task.dueAt)}</span>
          </div>
        </td>

        <td className="px-4 py-3.5 text-right align-top">
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={onToggleExpand}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{isExpanded ? "Tutup SKU" : "Detail SKU"}</span>
            </button>
            <button
              type="button"
              onClick={onOpenAudit}
              title="Riwayat Audit Log"
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <History className="h-3.5 w-3.5" />
              <span>Audit</span>
            </button>
          </div>
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-slate-50/70">
          <td colSpan={8} className="px-4 py-3">
            <DccComparisonTable
              items={task.dccItems}
              summary={task.dccSummary}
              onPreviewPhoto={onPreviewPhoto}
              compact
            />
          </td>
        </tr>
      )}
    </>
  );
}
