"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Eye,
  History,
  Hourglass,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Timer,
  Users,
  X,
} from "lucide-react";
import {
  DccComparisonTable,
  type DccComparisonItem,
  type DccComparisonSummary,
} from "@/components/dcc-comparison-table";
import { TaskAuditDrawer } from "@/components/task-audit-drawer";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import { formatRoleLabel } from "@/lib/constants";
import { formatDuration, resolveTaskDurationSeconds } from "@/lib/duration";

interface DivisionOption {
  id: string;
  name: string;
}

interface ReviewTaskItem {
  id: string;
  title: string;
  description: string | null;
  taskType?: "GENERAL" | "DCC";
  priority: "LOW" | "MEDIUM" | "HIGH";
  status: string;
  dueAt: string;
  startedAt?: string | null;
  submittedAt?: string | null;
  durationSeconds?: number | null;
  completedAt: string | null;
  isOverdue: boolean;
  proofPhotoPath: string | null;
  proofPaths?: string[];
  proofUrls?: string[];
  proofUrl: string | null;
  staffNotes: string | null;
  revisionNotes: string | null;
  division: { id: string; name: string };
  assignee: { id: string; name: string; username: string; role: string };
  checklists: { id: string; label: string; isChecked: boolean }[];
  dccItems?: DccComparisonItem[];
  dccSummary?: DccComparisonSummary;
}

interface WorkloadItem {
  userId: string;
  name: string;
  username: string;
  divisionName: string;
  activeTotal: number;
  pending: number;
  inProgress: number;
  blocked: number;
  revision: number;
  waitingReview: number;
  overdue: number;
}

interface DashboardOverviewData {
  kpi: {
    totalToday: number;
    totalAll: number;
    pending: number;
    inProgress: number;
    blocked: number;
    waitingReview: number;
    revision: number;
    overdue: number;
    approved: number;
  };
  reviewQueue: ReviewTaskItem[];
  blockedTasks: ReviewTaskItem[];
  workload: WorkloadItem[];
  divisions: DivisionOption[];
  serverNow: string;
}

interface DashboardClientProps {
  userName: string;
  userRole: string;
  divisionName: string;
  isAllDivisions: boolean;
  allowedDivisionId: string;
}

const PRIORITY_STYLES: Record<ReviewTaskItem["priority"], string> = {
  HIGH: "bg-red-50 text-red-700 border-red-200",
  MEDIUM: "bg-amber-50 text-amber-800 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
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
  }).format(date);
}

export function DashboardClient({
  userName,
  userRole,
  divisionName,
  isAllDivisions,
  allowedDivisionId,
}: DashboardClientProps) {
  const [data, setData] = useState<DashboardOverviewData | null>(null);
  const [divisionFilter, setDivisionFilter] = useState(
    isAllDivisions ? "" : allowedDivisionId
  );
  const [activeTab, setActiveTab] = useState<"review" | "blocked">("review");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Review actions
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [revisionTask, setRevisionTask] = useState<ReviewTaskItem | null>(null);
  const [revisionNotes, setRevisionNotes] = useState("");
  const [revisionError, setRevisionError] = useState<string | null>(null);
  const [isSubmittingRevision, setIsSubmittingRevision] = useState(false);

  // Photo lightbox & Audit drawer
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [auditTaskId, setAuditTaskId] = useState<string | null>(null);

  const fetchOverview = useCallback(
    async (silent = false) => {
      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setError(null);

      try {
        const params = new URLSearchParams();
        if (divisionFilter) params.set("divisionId", divisionFilter);
        const query = params.toString();

        const res = await fetch(
          `/api/dashboard/overview${query ? `?${query}` : ""}`,
          { cache: "no-store" }
        );
        if (handleUnauthorizedResponse(res)) return;
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || "Gagal memuat data dashboard.");
        }
        setData(json);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Gagal memuat data dashboard."
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [divisionFilter]
  );

  useEffect(() => {
    void fetchOverview(false);
  }, [fetchOverview]);

  async function handleApprove(task: ReviewTaskItem) {
    setError(null);
    setNotice(null);
    setApprovingId(task.id);

    try {
      const res = await fetch(`/api/tasks/${task.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "APPROVE" }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error || "Gagal menyetujui tugas.");
        return;
      }

      setNotice(`Tugas "${task.title}" berhasil di-APPROVE.`);
      await fetchOverview(true);
    } catch {
      setError("Tidak dapat terhubung ke server.");
    } finally {
      setApprovingId(null);
    }
  }

  async function handleSubmitRevision(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!revisionTask) return;
    setRevisionError(null);
    setNotice(null);

    if (revisionNotes.trim().length < 3) {
      setRevisionError("Catatan revisi wajib diisi minimal 3 karakter.");
      return;
    }

    setIsSubmittingRevision(true);
    try {
      const res = await fetch(`/api/tasks/${revisionTask.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: "REVISION",
          revisionNotes: revisionNotes.trim(),
        }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setRevisionError(json?.error || "Gagal mengembalikan tugas ke revisi.");
        return;
      }

      const taskTitle = revisionTask.title;
      setRevisionTask(null);
      setRevisionNotes("");
      setNotice(
        `Tugas "${taskTitle}" dikembalikan ke Staff (REVISION) beserta catatan perbaikan.`
      );
      await fetchOverview(true);
    } catch {
      setRevisionError("Tidak dapat terhubung ke server.");
    } finally {
      setIsSubmittingRevision(false);
    }
  }

  const kpi = data?.kpi;
  const maxWorkload = Math.max(
    1,
    ...(data?.workload.map((w) => w.activeTotal) ?? [1])
  );

  const kpiCards = [
    {
      label: "Total Tugas Hari Ini",
      value: kpi?.totalToday ?? 0,
      icon: CalendarClock,
      tone: "border-slate-200 bg-white text-slate-900",
      iconTone: "bg-blue-50 text-blue-700",
    },
    {
      label: "Pending",
      value: kpi?.pending ?? 0,
      icon: Hourglass,
      tone: "border-slate-200 bg-white text-slate-900",
      iconTone: "bg-slate-100 text-slate-700",
    },
    {
      label: "In Progress",
      value: kpi?.inProgress ?? 0,
      icon: Clock,
      tone: "border-slate-200 bg-white text-slate-900",
      iconTone: "bg-sky-50 text-sky-700",
    },
    {
      label: "Blocked",
      value: kpi?.blocked ?? 0,
      icon: AlertTriangle,
      tone:
        (kpi?.blocked ?? 0) > 0
          ? "border-red-300 bg-red-50/60 text-red-900"
          : "border-slate-200 bg-white text-slate-900",
      iconTone: "bg-red-100 text-red-700",
    },
    {
      label: "Waiting Review",
      value: kpi?.waitingReview ?? 0,
      icon: Eye,
      tone:
        (kpi?.waitingReview ?? 0) > 0
          ? "border-purple-300 bg-purple-50/60 text-purple-950"
          : "border-slate-200 bg-white text-slate-900",
      iconTone: "bg-purple-100 text-purple-700",
    },
    {
      label: "Overdue",
      value: kpi?.overdue ?? 0,
      icon: AlertCircle,
      tone:
        (kpi?.overdue ?? 0) > 0
          ? "border-rose-300 bg-rose-50/70 text-rose-950"
          : "border-slate-200 bg-white text-slate-900",
      iconTone: "bg-rose-100 text-rose-700",
    },
    {
      label: "Approved",
      value: kpi?.approved ?? 0,
      icon: ClipboardCheck,
      tone: "border-emerald-200 bg-emerald-50/40 text-emerald-950",
      iconTone: "bg-emerald-100 text-emerald-700",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            {formatRoleLabel(userRole)} •{" "}
            {isAllDivisions
              ? "Akses Semua Divisi (ALL)"
              : `Divisi ${divisionName}`}
          </span>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">
            Dashboard Kontrol — {userName}
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Pantau KPI operasional live, review bukti kerja Staff, dan
            keseimbangan workload tim.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAllDivisions && (
            <select
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              aria-label="Filter divisi dashboard"
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">Semua Divisi</option>
              {(data?.divisions ?? []).map((div) => (
                <option key={div.id} value={div.id}>
                  {div.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => void fetchOverview(true)}
            disabled={isRefreshing}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh Live</span>
          </button>
        </div>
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
          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchOverview(false)}
            className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* 7 KPI Cards (Live) */}
      <section
        aria-label="KPI Live"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7"
      >
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className={`rounded-2xl border p-4 shadow-xs ${card.tone}`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-xl ${card.iconTone}`}
                >
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold">
                {isLoading ? "—" : card.value}
              </p>
              <p className="mt-0.5 text-xs font-semibold opacity-80">
                {card.label}
              </p>
            </div>
          );
        })}
      </section>

      {/* Main Content: Review Queue / Blocked Highlight + Workload Panel */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left: Tab Antrean Review & Blocked */}
        <section className="space-y-4 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setActiveTab("review")}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                  activeTab === "review"
                    ? "bg-purple-600 text-white"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>Antrean Review</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                    activeTab === "review"
                      ? "bg-white/20 text-white"
                      : "bg-purple-100 text-purple-800"
                  }`}
                >
                  {data?.reviewQueue.length ?? 0}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("blocked")}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                  activeTab === "blocked"
                    ? "bg-red-600 text-white"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>Kendala (Blocked)</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                    activeTab === "blocked"
                      ? "bg-white/20 text-white"
                      : "bg-red-100 text-red-800"
                  }`}
                >
                  {data?.blockedTasks.length ?? 0}
                </span>
              </button>
            </div>

            <Link
              href="/dashboard/tasks"
              className="text-xs font-semibold text-blue-700 hover:underline"
            >
              Kelola semua tugas →
            </Link>
          </div>

          {isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-16 text-slate-500 shadow-sm">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <p className="text-sm font-medium">
                Memuat antrean review &amp; kendala...
              </p>
            </div>
          ) : activeTab === "review" ? (
            (data?.reviewQueue.length ?? 0) === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-sm">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-bold text-slate-900">
                  Antrean Review Kosong
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Tidak ada tugas berstatus WAITING_REVIEW yang menunggu
                  pengecekan saat ini.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {data?.reviewQueue.map((task) => {
                  const isApproving = approvingId === task.id;
                  return (
                    <article
                      key={task.id}
                      className="rounded-2xl border border-purple-200 bg-white p-5 shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {task.taskType === "DCC" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-teal-600 px-2.5 py-0.5 text-xs font-bold text-white">
                                <Boxes className="h-3 w-3" />
                                DCC
                              </span>
                            )}
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${PRIORITY_STYLES[task.priority]}`}
                            >
                              {task.priority}
                            </span>
                            <span className="inline-flex rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-bold text-purple-800">
                              WAITING_REVIEW
                            </span>
                            {task.isOverdue && (
                              <span className="inline-flex rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                OVERDUE
                              </span>
                            )}
                          </div>
                          <h3 className="mt-2 text-base font-bold text-slate-900">
                            {task.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-600">
                            Divisi{" "}
                            <span className="font-semibold">
                              {task.division.name}
                            </span>{" "}
                            • PIC:{" "}
                            <span className="font-semibold">
                              {task.assignee.name}
                            </span>{" "}
                            (@{task.assignee.username})
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            Deadline: {formatDateTime(task.dueAt)} • Selesai
                            dikirim: {formatDateTime(task.submittedAt ?? task.completedAt)}
                          </p>
                          {(() => {
                            const dur = resolveTaskDurationSeconds(task);
                            if (dur.seconds === null) return null;
                            return (
                              <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-xs font-semibold text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-200">
                                <Timer className="h-3.5 w-3.5" />
                                <span>
                                  Durasi Pengerjaan:{" "}
                                  {formatDuration(dur.seconds)}
                                </span>
                              </div>
                            );
                          })()}
                        </div>

                        <button
                          type="button"
                          onClick={() => setAuditTaskId(task.id)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <History className="h-3.5 w-3.5" />
                          <span>Riwayat Audit</span>
                        </button>
                      </div>

                      <div className="mt-4 grid gap-4 md:grid-cols-12">
                        {/* Preview Foto Bukti (Multi-Foto / Evidence DCC) */}
                        <div className="md:col-span-5">
                          {(() => {
                            const generalUrls =
                              task.proofUrls && task.proofUrls.length > 0
                                ? task.proofUrls
                                : task.proofUrl
                                  ? [task.proofUrl]
                                  : [];
                            const dccEvidenceUrls =
                              task.taskType === "DCC"
                                ? (task.dccItems ?? []).flatMap((it) => {
                                    const list: string[] = [];
                                    if (it.evidencePhoto1) {
                                      list.push(
                                        `/api/proofs/${it.evidencePhoto1}`
                                      );
                                    }
                                    if (it.evidencePhoto2) {
                                      list.push(
                                        `/api/proofs/${it.evidencePhoto2}`
                                      );
                                    }
                                    return list;
                                  })
                                : [];
                            const urls =
                              generalUrls.length > 0
                                ? generalUrls
                                : dccEvidenceUrls;
                            return (
                              <>
                                <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                                  {task.taskType === "DCC"
                                    ? `Foto Evidence DCC (${urls.length})`
                                    : `Foto Bukti Kerja (${urls.length})`}
                                </p>
                                {urls.length > 0 ? (
                                  <div
                                    className={`grid gap-2 ${
                                      urls.length === 1
                                        ? "grid-cols-1"
                                        : "grid-cols-2"
                                    }`}
                                  >
                                    {urls.slice(0, 6).map((url, idx) => (
                                      <button
                                        key={url}
                                        type="button"
                                        onClick={() => setLightboxUrl(url)}
                                        className="group relative block w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-950/5"
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={url}
                                          alt={`Bukti kerja ${idx + 1} - ${task.title}`}
                                          className={`w-full object-cover transition group-hover:scale-[1.02] ${
                                            urls.length === 1
                                              ? "h-44"
                                              : "h-28"
                                          }`}
                                        />
                                        <span className="absolute bottom-1.5 right-1.5 rounded-md bg-slate-900/75 px-2 py-0.5 text-[10px] font-semibold text-white">
                                          #{idx + 1} Perbesar
                                        </span>
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-xs text-slate-500">
                                    {task.taskType === "DCC"
                                      ? "Tidak ada foto evidence (opsional bila Fisik Bad = 0)"
                                      : "Foto bukti tidak tersedia"}
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </div>

                        {/* Checklist + Catatan Staff */}
                        <div className="space-y-3 md:col-span-7">
                          <div>
                            <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                              Sub-Checklist ({task.checklists.length})
                            </p>
                            {task.checklists.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                Tidak ada sub-checklist pada tugas ini.
                              </p>
                            ) : (
                              <ul className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                                {task.checklists.map((c) => (
                                  <li
                                    key={c.id}
                                    className="flex items-start gap-2 text-xs text-slate-800"
                                  >
                                    <CheckSquare
                                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                        c.isChecked
                                          ? "text-emerald-600"
                                          : "text-slate-400"
                                      }`}
                                    />
                                    <span>{c.label}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          <div>
                            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">
                              Catatan Staff
                            </p>
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                              {task.staffNotes ||
                                "Staff tidak menambahkan catatan tambahan."}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Tabel Perbandingan DCC (System vs Actual vs Variance + Evidence) */}
                      {task.taskType === "DCC" &&
                        task.dccItems &&
                        task.dccItems.length > 0 && (
                          <div className="mt-4">
                            <DccComparisonTable
                              items={task.dccItems}
                              summary={task.dccSummary}
                              onPreviewPhoto={(url) => setLightboxUrl(url)}
                            />
                          </div>
                        )}

                      {/* Tombol Cepat Approve / Revisi */}
                      <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
                        <button
                          type="button"
                          onClick={() => {
                            setRevisionTask(task);
                            setRevisionNotes("");
                            setRevisionError(null);
                          }}
                          disabled={isApproving}
                          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-900 transition hover:bg-amber-100 disabled:opacity-60"
                        >
                          <RotateCcw className="h-4 w-4" />
                          <span>Minta Revisi</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleApprove(task)}
                          disabled={isApproving}
                          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {isApproving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          <span>Approve</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : (data?.blockedTasks.length ?? 0) === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-sm">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <p className="mt-3 text-sm font-bold text-slate-900">
                Tidak Ada Tugas Terkendala
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Semua tugas lapangan berjalan lancar tanpa laporan BLOCKED.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {data?.blockedTasks.map((task) => (
                <article
                  key={task.id}
                  className="rounded-2xl border border-red-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {task.taskType === "DCC" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-teal-600 px-2.5 py-0.5 text-xs font-bold text-white">
                            <Boxes className="h-3 w-3" />
                            DCC
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">
                          <AlertTriangle className="h-3 w-3" />
                          BLOCKED
                        </span>
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${PRIORITY_STYLES[task.priority]}`}
                        >
                          {task.priority}
                        </span>
                      </div>
                      <h3 className="mt-2 text-base font-bold text-slate-900">
                        {task.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {task.division.name} • PIC:{" "}
                        <span className="font-semibold">
                          {task.assignee.name}
                        </span>{" "}
                        • Deadline: {formatDateTime(task.dueAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAuditTaskId(task.id)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <History className="h-3.5 w-3.5" />
                      <span>Riwayat Audit</span>
                    </button>
                  </div>
                  <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                    <p className="text-xs font-bold uppercase text-red-700">
                      Catatan Kendala Staff:
                    </p>
                    <p className="mt-1">
                      {task.staffNotes || "Tidak ada catatan kendala."}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Right: Panel Workload Tim */}
        <aside className="xl:col-span-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                  <Users className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Workload Tim Staff
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tugas aktif (Pending, In Progress, Blocked, Revisi)
                  </p>
                </div>
              </div>
            </div>

            {isLoading ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                <p className="text-xs">Memuat beban kerja tim...</p>
              </div>
            ) : (data?.workload.length ?? 0) === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  Belum ada akun STAFF aktif
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Tambahkan akun STAFF di menu User agar beban kerja tim tampil
                  di sini.
                </p>
              </div>
            ) : (
              <ul className="mt-4 space-y-3.5">
                {data?.workload.map((member) => {
                  const widthPct = Math.round(
                    (member.activeTotal / maxWorkload) * 100
                  );
                  return (
                    <li
                      key={member.userId}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-900">
                            {member.name}
                          </p>
                          <p className="truncate text-xs text-slate-500">
                            {member.divisionName} • @{member.username}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            member.activeTotal === 0
                              ? "bg-emerald-100 text-emerald-800"
                              : member.activeTotal >= 5
                                ? "bg-red-100 text-red-800"
                                : "bg-blue-100 text-blue-800"
                          }`}
                        >
                          {member.activeTotal} aktif
                        </span>
                      </div>

                      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all ${
                            member.blocked > 0
                              ? "bg-red-500"
                              : member.activeTotal >= 5
                                ? "bg-amber-500"
                                : "bg-blue-600"
                          }`}
                          style={{
                            width: `${member.activeTotal === 0 ? 0 : Math.max(8, widthPct)}%`,
                          }}
                        />
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-slate-700">
                          Pending: {member.pending}
                        </span>
                        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-sky-800">
                          Proses: {member.inProgress}
                        </span>
                        {member.blocked > 0 && (
                          <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-800">
                            Blocked: {member.blocked}
                          </span>
                        )}
                        {member.revision > 0 && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">
                            Revisi: {member.revision}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {/* Modal Revisi (wajib isi revisionNotes) */}
      {revisionTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                Kembalikan Tugas untuk Revisi
              </h2>
              <button
                type="button"
                onClick={() => setRevisionTask(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-3 text-sm text-slate-600">
              Tugas:{" "}
              <span className="font-semibold text-slate-900">
                {revisionTask.title}
              </span>{" "}
              (PIC: {revisionTask.assignee.name})
            </p>

            {revisionError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{revisionError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitRevision} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Catatan Revisi untuk Staff (Wajib)
                </label>
                <textarea
                  rows={4}
                  required
                  value={revisionNotes}
                  onChange={(e) => setRevisionNotes(e.target.value)}
                  disabled={isSubmittingRevision}
                  placeholder="Jelaskan bagian yang perlu diperbaiki atau foto bukti yang kurang jelas..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRevisionTask(null)}
                  disabled={isSubmittingRevision}
                  className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingRevision}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  {isSubmittingRevision && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  <span>Kirim Revisi</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lightbox Foto Bukti */}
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
              alt="Preview penuh foto bukti kerja"
              className="max-h-[82vh] w-full rounded-2xl bg-black object-contain"
            />
          </div>
        </div>
      )}

      {/* Drawer Audit Log */}
      <TaskAuditDrawer
        taskId={auditTaskId}
        onClose={() => setAuditTaskId(null)}
      />
    </div>
  );
}

