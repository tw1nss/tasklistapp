"use client";

/* eslint-disable @next/next/no-img-element */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  CalendarClock,
  Camera,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  Clock,
  Eye,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Send,
  Shield,
  Square,
  X,
} from "lucide-react";
import { LogoutButton } from "@/components/logout-button";
import { ThemeToggle } from "@/components/theme-provider";
import { compressProofImage, formatBytes } from "@/lib/imageCompression";
import type { SafeUser } from "@/lib/session";

type TaskStatus =
  | "PENDING"
  | "IN_PROGRESS"
  | "BLOCKED"
  | "WAITING_REVIEW"
  | "REVISION"
  | "APPROVED";

type QuickFilter = "today" | "in_progress" | "revision" | "done" | "all";

interface TaskChecklistItem {
  id: string;
  label: string;
  isChecked: boolean;
}

interface StaffTask {
  id: string;
  title: string;
  description: string | null;
  divisionId: string;
  assignedTo: string;
  priority: "LOW" | "MEDIUM" | "HIGH";
  status: TaskStatus;
  dueAt: string;
  proofPhotoPath: string | null;
  proofUrl: string | null;
  staffNotes: string | null;
  revisionNotes: string | null;
  completedAt: string | null;
  approvedAt: string | null;
  isOverdue: boolean;
  isToday: boolean;
  division: { id: string; name: string };
  template: { id: string; title: string; scheduleType: string } | null;
  checklists: TaskChecklistItem[];
}

interface ColleagueOption {
  id: string;
  name: string;
  username: string;
}

interface FilterCounts {
  today: number;
  in_progress: number;
  revision: number;
  done: number;
  all: number;
}

interface ToastState {
  type: "success" | "error";
  message: string;
}

interface MyTasksClientProps {
  user: SafeUser & { divisionName?: string };
}

const PRIORITY_BADGE: Record<StaffTask["priority"], string> = {
  HIGH: "bg-red-100 text-red-800 border-red-200",
  MEDIUM: "bg-amber-100 text-amber-800 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
};

const STATUS_BADGE: Record<TaskStatus, { label: string; className: string }> = {
  PENDING: {
    label: "Pending",
    className: "bg-slate-200 text-slate-800",
  },
  IN_PROGRESS: {
    label: "Dikerjakan",
    className: "bg-blue-100 text-blue-800",
  },
  BLOCKED: {
    label: "Terkendala",
    className: "bg-red-100 text-red-800",
  },
  WAITING_REVIEW: {
    label: "Menunggu Review",
    className: "bg-amber-100 text-amber-800",
  },
  REVISION: {
    label: "Perlu Revisi",
    className: "bg-orange-100 text-orange-800",
  },
  APPROVED: {
    label: "Disetujui",
    className: "bg-emerald-100 text-emerald-800",
  },
};

function formatDeadline(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function getCountdownInfo(
  dueAtIso: string,
  status: TaskStatus,
  nowMs: number
): { label: string; isOverdue: boolean; isUrgent: boolean } {
  const dueMs = new Date(dueAtIso).getTime();
  if (Number.isNaN(dueMs)) {
    return { label: "-", isOverdue: false, isUrgent: false };
  }

  if (status === "APPROVED") {
    return {
      label: `Deadline: ${formatDeadline(dueAtIso)}`,
      isOverdue: false,
      isUrgent: false,
    };
  }

  const diffMs = dueMs - nowMs;
  const absMinutes = Math.floor(Math.abs(diffMs) / 60000);
  const days = Math.floor(absMinutes / (60 * 24));
  const hours = Math.floor((absMinutes % (60 * 24)) / 60);
  const minutes = absMinutes % 60;

  let durationText = "";
  if (days > 0) {
    durationText = `${days} hari ${hours} jam`;
  } else if (hours > 0) {
    durationText = `${hours} jam ${minutes} mnt`;
  } else {
    durationText = `${Math.max(1, minutes)} mnt`;
  }

  if (diffMs < 0) {
    return {
      label: `Lewat ${durationText}`,
      isOverdue: true,
      isUrgent: true,
    };
  }

  return {
    label: `Sisa ${durationText}`,
    isOverdue: false,
    isUrgent: diffMs <= 2 * 60 * 60 * 1000,
  };
}

export function MyTasksClient({ user }: MyTasksClientProps) {
  const [tasks, setTasks] = useState<StaffTask[]>([]);
  const [colleagues, setColleagues] = useState<ColleagueOption[]>([]);
  const [counts, setCounts] = useState<FilterCounts>({
    today: 0,
    in_progress: 0,
    revision: 0,
    done: 0,
    all: 0,
  });
  const [activeFilter, setActiveFilter] = useState<QuickFilter>("today");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [startingTaskId, setStartingTaskId] = useState<string | null>(null);

  // Modal: Complete / Submit WAITING_REVIEW
  const [completeTaskId, setCompleteTaskId] = useState<string | null>(null);
  const [completeNotes, setCompleteNotes] = useState("");
  const [togglingChecklistId, setTogglingChecklistId] = useState<string | null>(
    null
  );
  const [uploadingProof, setUploadingProof] = useState(false);
  const [compressionInfo, setCompressionInfo] = useState<string | null>(null);
  const [submittingReview, setSubmittingReview] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Modal: Report Blocker (BLOCKED)
  const [blockTask, setBlockTask] = useState<StaffTask | null>(null);
  const [blockNotes, setBlockNotes] = useState("");
  const [submittingBlock, setSubmittingBlock] = useState(false);

  // Modal: Handover Shift
  const [handoverTask, setHandoverTask] = useState<StaffTask | null>(null);
  const [handoverTargetId, setHandoverTargetId] = useState("");
  const [handoverNotes, setHandoverNotes] = useState("");
  const [submittingHandover, setSubmittingHandover] = useState(false);

  // Lightbox preview foto
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);

  const isLeader = user.role === "LEADER_SPV";
  const divisionName = user.divisionName ?? user.division.name;

  const showToast = useCallback((type: "success" | "error", message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const interval = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(interval);
  }, []);

  const fetchMyTasks = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setFetchError(null);

    try {
      const res = await fetch("/api/my-tasks", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal memuat daftar tugas Anda.");
      }

      setTasks(Array.isArray(data?.tasks) ? data.tasks : []);
      setColleagues(Array.isArray(data?.colleagues) ? data.colleagues : []);
      if (data?.counts) {
        setCounts(data.counts as FilterCounts);
      }
      setNowMs(Date.now());
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Tidak dapat terhubung ke server.";
      setFetchError(message);
      setToast({ type: "error", message });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchMyTasks(false);
  }, [fetchMyTasks]);

  const filteredTasks = useMemo(() => {
    switch (activeFilter) {
      case "today":
        return tasks.filter((t) => t.isToday);
      case "in_progress":
        return tasks.filter(
          (t) => t.status === "IN_PROGRESS" || t.status === "BLOCKED"
        );
      case "revision":
        return tasks.filter((t) => t.status === "REVISION");
      case "done":
        return tasks.filter(
          (t) => t.status === "WAITING_REVIEW" || t.status === "APPROVED"
        );
      case "all":
      default:
        return tasks;
    }
  }, [activeFilter, tasks]);

  const activeCompleteTask = useMemo(() => {
    if (!completeTaskId) return null;
    return tasks.find((t) => t.id === completeTaskId) ?? null;
  }, [completeTaskId, tasks]);

  async function handleStartOrResume(task: StaffTask) {
    setStartingTaskId(task.id);
    try {
      const res = await fetch(`/api/tasks/${task.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "IN_PROGRESS" }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal memulai pengerjaan tugas.");
      }

      showToast(
        "success",
        task.status === "BLOCKED"
          ? `Tugas "${task.title}" dilanjutkan kembali (IN_PROGRESS).`
          : `Tugas "${task.title}" mulai dikerjakan (IN_PROGRESS).`
      );
      await fetchMyTasks(true);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Gagal memperbarui status tugas."
      );
    } finally {
      setStartingTaskId(null);
    }
  }

  function openCompleteModal(task: StaffTask) {
    setCompleteTaskId(task.id);
    setCompleteNotes(task.staffNotes || "");
    setCompressionInfo(null);
  }

  function closeCompleteModal() {
    if (uploadingProof || submittingReview) return;
    setCompleteTaskId(null);
    setCompressionInfo(null);
  }

  async function handleToggleChecklist(
    taskId: string,
    item: TaskChecklistItem
  ) {
    setTogglingChecklistId(item.id);
    try {
      const res = await fetch(`/api/tasks/${taskId}/checklist`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checklistId: item.id,
          isChecked: !item.isChecked,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal mengubah status sub-checklist.");
      }

      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                checklists: t.checklists.map((c) =>
                  c.id === item.id
                    ? { ...c, isChecked: data.checklist.isChecked }
                    : c
                ),
              }
            : t
        )
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Gagal memperbarui checklist."
      );
    } finally {
      setTogglingChecklistId(null);
    }
  }

  async function handlePhotoSelected(event: ChangeEvent<HTMLInputElement>) {
    const selectedFile = event.target.files?.[0];
    event.target.value = "";

    if (!selectedFile || !activeCompleteTask) return;

    setUploadingProof(true);
    setCompressionInfo(null);

    try {
      const compressed = await compressProofImage(selectedFile);
      setCompressionInfo(
        `Kompresi: ${formatBytes(compressed.originalSize)} → ${formatBytes(
          compressed.compressedSize
        )} (${compressed.width}×${compressed.height})`
      );

      const formData = new FormData();
      formData.append("file", compressed.file);

      const res = await fetch(`/api/tasks/${activeCompleteTask.id}/proof`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal mengunggah foto bukti kerja.");
      }

      const cacheBustedUrl = `${data.proofUrl}?t=${Date.now()}`;
      setTasks((prev) =>
        prev.map((t) =>
          t.id === activeCompleteTask.id
            ? {
                ...t,
                proofPhotoPath: data.proofPhotoPath,
                proofUrl: cacheBustedUrl,
              }
            : t
        )
      );

      showToast("success", "Foto bukti kerja berhasil dikompresi dan diunggah.");
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Gagal memproses foto bukti kerja."
      );
    } finally {
      setUploadingProof(false);
    }
  }

  async function handleSubmitWaitingReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeCompleteTask) return;

    const unchecked = activeCompleteTask.checklists.filter((c) => !c.isChecked);
    if (unchecked.length > 0) {
      showToast(
        "error",
        `Masih ada ${unchecked.length} item sub-checklist yang belum dicentang.`
      );
      return;
    }

    if (!activeCompleteTask.proofPhotoPath) {
      showToast("error", "Foto bukti kerja wajib diunggah terlebih dahulu.");
      return;
    }

    setSubmittingReview(true);
    try {
      const res = await fetch(`/api/tasks/${activeCompleteTask.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "WAITING_REVIEW",
          staffNotes: completeNotes.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.error || "Gagal mengirim tugas untuk review SPV."
        );
      }

      showToast(
        "success",
        `Tugas "${activeCompleteTask.title}" berhasil dikirim untuk review SPV.`
      );
      setCompleteTaskId(null);
      setCompressionInfo(null);
      await fetchMyTasks(true);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Gagal menyelesaikan tugas."
      );
    } finally {
      setSubmittingReview(false);
    }
  }

  function openBlockModal(task: StaffTask) {
    setBlockTask(task);
    setBlockNotes(task.status === "BLOCKED" ? task.staffNotes || "" : "");
  }

  async function handleSubmitBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!blockTask) return;

    const trimmed = blockNotes.trim();
    if (trimmed.length < 3) {
      showToast("error", "Catatan kendala wajib diisi minimal 3 karakter.");
      return;
    }

    setSubmittingBlock(true);
    try {
      const res = await fetch(`/api/tasks/${blockTask.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "BLOCKED",
          staffNotes: trimmed,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal melaporkan kendala tugas.");
      }

      showToast(
        "success",
        `Kendala untuk "${blockTask.title}" telah dilaporkan (BLOCKED).`
      );
      setBlockTask(null);
      setBlockNotes("");
      await fetchMyTasks(true);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Gagal mengubah status ke BLOCKED."
      );
    } finally {
      setSubmittingBlock(false);
    }
  }

  function openHandoverModal(task: StaffTask) {
    setHandoverTask(task);
    setHandoverTargetId(colleagues[0]?.id || "");
    setHandoverNotes("");
  }

  async function handleSubmitHandover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!handoverTask) return;

    if (!handoverTargetId) {
      showToast("error", "Pilih rekan STAFF penerima handover terlebih dahulu.");
      return;
    }
    if (handoverNotes.trim().length < 3) {
      showToast(
        "error",
        "Catatan serah terima wajib diisi minimal 3 karakter."
      );
      return;
    }

    setSubmittingHandover(true);
    try {
      const res = await fetch(`/api/tasks/${handoverTask.id}/handover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUserId: handoverTargetId,
          handoverNotes: handoverNotes.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal memproses handover shift.");
      }

      showToast(
        "success",
        data?.message || `Tugas "${handoverTask.title}" berhasil di-handover.`
      );
      setHandoverTask(null);
      setHandoverNotes("");
      await fetchMyTasks(true);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Gagal melakukan handover shift."
      );
    } finally {
      setSubmittingHandover(false);
    }
  }

  const filterTabs: Array<{
    key: QuickFilter;
    label: string;
    count: number;
    alert?: boolean;
  }> = [
    { key: "today", label: "Hari Ini", count: counts.today },
    { key: "in_progress", label: "Sedang Dikerjakan", count: counts.in_progress },
    {
      key: "revision",
      label: "Perlu Revisi",
      count: counts.revision,
      alert: counts.revision > 0,
    },
    { key: "done", label: "Selesai", count: counts.done },
    { key: "all", label: "Semua", count: counts.all },
  ];

  const allChecklistChecked =
    activeCompleteTask !== null &&
    activeCompleteTask.checklists.every((c) => c.isChecked);
  const hasProofPhoto = Boolean(activeCompleteTask?.proofPhotoPath);
  const canSubmitReview = allChecklistChecked && hasProofPhoto;

  return (
    <div className="min-h-dvh w-full overflow-x-hidden bg-slate-50 pb-12 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Floating Toast Notification */}
      {toast && (
        <div
          role={toast.type === "error" ? "alert" : "status"}
          className="fixed inset-x-4 top-4 z-[60] mx-auto max-w-lg"
        >
          <div
            className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-sm shadow-lg ${
              toast.type === "error"
                ? "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100"
                : "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100"
            }`}
          >
            {toast.type === "error" ? (
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            )}
            <p className="flex-1 font-medium leading-snug">{toast.message}</p>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Tutup notifikasi"
              className="rounded-lg p-1 text-current opacity-70 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Sticky Mobile-First Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 shadow-xs backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <ClipboardList className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-bold leading-tight text-slate-900 dark:text-slate-100 sm:text-base">
                {user.name}
              </h1>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">
                {divisionName} &bull; {user.role}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <ThemeToggle compact />
            <button
              type="button"
              onClick={() => void fetchMyTasks(true)}
              disabled={refreshing}
              aria-label="Muat ulang daftar tugas"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>

            {isLeader && (
              <Link
                href="/dashboard"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <LayoutDashboard className="h-4 w-4" />
                <span className="hidden sm:inline">Dashboard</span>
              </Link>
            )}

            <LogoutButton label="Keluar" compact />
          </div>
        </div>

        {/* Filter Cepat */}
        <div className="mx-auto max-w-2xl border-t border-slate-100 px-4 py-2.5 dark:border-slate-800">
          <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {filterTabs.map((tab) => {
              const isSelected = activeFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveFilter(tab.key)}
                  className={`inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                    isSelected
                      ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      isSelected
                        ? "bg-white/20 text-white"
                        : tab.alert
                          ? "bg-amber-200 text-amber-950 dark:bg-amber-800/80 dark:text-amber-100"
                          : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 px-4 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Building2 className="h-3.5 w-3.5 text-slate-400" />
            <span>
              Divisi:{" "}
              <strong className="text-slate-900 dark:text-slate-100">
                {divisionName}
              </strong>
            </span>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
              isLeader
                ? "bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300"
                : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
            }`}
          >
            <Shield className="h-3 w-3" />
            {user.role} (@{user.username})
          </span>
        </div>

        {/* Loading State */}
        {loading ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 text-center text-slate-900 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
            <Loader2 className="mb-3 h-8 w-8 animate-spin text-emerald-600 dark:text-emerald-400" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Memuat daftar tugas Anda...
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Mohon tunggu sebentar.
            </p>
          </div>
        ) : fetchError && tasks.length === 0 ? (
          /* Error Fallback Card */
          <div className="rounded-2xl border border-red-200 bg-white p-6 text-center text-slate-900 shadow-sm dark:border-red-900/70 dark:bg-slate-900 dark:text-slate-100">
            <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-red-600 dark:text-red-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Gagal Memuat Daftar Tugas
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {fetchError}
            </p>
            <button
              type="button"
              onClick={() => void fetchMyTasks(false)}
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Coba Muat Ulang</span>
            </button>
          </div>
        ) : filteredTasks.length === 0 ? (
          /* Empty State */
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center text-slate-900 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              <ClipboardList className="h-6 w-6" />
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Tidak ada tugas di kategori ini
            </h2>
            <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
              {activeFilter === "today"
                ? "Semua tugas hari ini sudah selesai atau belum ada penugasan baru untuk Anda."
                : activeFilter === "in_progress"
                  ? "Belum ada tugas yang sedang dikerjakan atau terkendala."
                  : activeFilter === "revision"
                    ? "Mantap! Tidak ada tugas yang perlu revisi dari SPV."
                    : activeFilter === "done"
                      ? "Belum ada tugas yang selesai atau menunggu review."
                      : "Belum ada tugas yang di-assign kepada Anda."}
            </p>
            {activeFilter !== "all" && counts.all > 0 && (
              <button
                type="button"
                onClick={() => setActiveFilter("all")}
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                Lihat Semua Tugas ({counts.all})
              </button>
            )}
          </div>
        ) : (
          /* Task Cards */
          <div className="space-y-4">
            {filteredTasks.map((task) => {
              const statusMeta = STATUS_BADGE[task.status];
              const countdown = getCountdownInfo(
                task.dueAt,
                task.status,
                nowMs
              );
              const checkedCount = task.checklists.filter(
                (c) => c.isChecked
              ).length;
              const isApproved = task.status === "APPROVED";
              const isWaitingReview = task.status === "WAITING_REVIEW";
              const isBusyStarting = startingTaskId === task.id;

              return (
                <article
                  key={task.id}
                  className={`overflow-hidden rounded-2xl border bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100 ${
                    task.status === "REVISION"
                      ? "border-orange-300 dark:border-orange-600/60"
                      : task.status === "BLOCKED"
                        ? "border-red-300 dark:border-red-600/60"
                        : countdown.isOverdue
                          ? "border-red-300 dark:border-red-600/50"
                          : "border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                            PRIORITY_BADGE[task.priority]
                          }`}
                        >
                          {task.priority}
                        </span>
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusMeta.className}`}
                        >
                          {statusMeta.label}
                        </span>
                        {task.template && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                            <CalendarClock className="h-3 w-3" />
                            {task.template.scheduleType}
                          </span>
                        )}
                      </div>

                      {countdown.isOverdue ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                          <Clock className="h-3 w-3" />
                          OVERDUE &bull; {countdown.label}
                        </span>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            countdown.isUrgent
                              ? "bg-amber-100 text-amber-900"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          <Clock className="h-3 w-3" />
                          {countdown.label}
                        </span>
                      )}
                    </div>

                    <div>
                      <h2 className="text-base font-bold leading-snug text-slate-900">
                        {task.title}
                      </h2>
                      {task.description && (
                        <p className="mt-1 whitespace-pre-line text-sm text-slate-600">
                          {task.description}
                        </p>
                      )}
                      <p className="mt-1.5 text-xs text-slate-500">
                        Deadline:{" "}
                        <strong className="text-slate-700">
                          {formatDeadline(task.dueAt)}
                        </strong>
                      </p>
                    </div>

                    {task.status === "REVISION" && (
                      <div className="rounded-xl border border-orange-300 bg-orange-50 p-3 text-sm text-orange-950">
                        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-orange-800">
                          <AlertTriangle className="h-4 w-4" />
                          Catatan Revisi SPV
                        </p>
                        <p className="mt-1 whitespace-pre-line text-sm">
                          {task.revisionNotes ||
                            "Silakan periksa kembali hasil kerja dan unggah ulang bukti yang sesuai."}
                        </p>
                      </div>
                    )}

                    {task.status === "BLOCKED" && task.staffNotes && (
                      <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                        <p className="text-xs font-bold uppercase tracking-wide text-red-700">
                          Catatan Kendala (Blocked)
                        </p>
                        <p className="mt-1 whitespace-pre-line text-sm">
                          {task.staffNotes}
                        </p>
                      </div>
                    )}

                    {task.status !== "BLOCKED" && task.staffNotes && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                        <p className="font-semibold text-slate-600">
                          Catatan Terakhir:
                        </p>
                        <p className="mt-0.5 whitespace-pre-line">
                          {task.staffNotes}
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                        <ListChecks className="h-4 w-4 text-slate-500" />
                        {task.checklists.length > 0
                          ? `Checklist: ${checkedCount}/${task.checklists.length} selesai`
                          : "Tanpa sub-checklist"}
                      </span>

                      {task.proofUrl ? (
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoUrl(task.proofUrl)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-2 font-semibold text-emerald-800 hover:bg-emerald-200"
                        >
                          <Eye className="h-4 w-4" />
                          <span>Lihat Bukti Foto</span>
                        </button>
                      ) : (
                        <span className="font-medium text-slate-500">
                          Belum ada foto bukti
                        </span>
                      )}
                    </div>

                    {isApproved ? (
                      <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-semibold text-emerald-800">
                        <Lock className="h-4 w-4 shrink-0" />
                        <span>
                          Tugas telah disetujui SPV (APPROVED) dan terkunci
                          permanen.
                        </span>
                      </div>
                    ) : isWaitingReview ? (
                      <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs font-semibold text-amber-900">
                        <Clock className="h-4 w-4 shrink-0" />
                        <span>
                          Bukti kerja sudah dikirim. Menunggu pengecekan dari
                          Leader/SPV.
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-2.5 pt-1">
                        {task.status === "PENDING" ? (
                          <button
                            type="button"
                            onClick={() => void handleStartOrResume(task)}
                            disabled={isBusyStarting}
                            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
                          >
                            {isBusyStarting ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Play className="h-4 w-4" />
                            )}
                            <span>
                              {isBusyStarting
                                ? "Memulai..."
                                : "Mulai Kerjakan"}
                            </span>
                          </button>
                        ) : task.status === "BLOCKED" ? (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <button
                              type="button"
                              onClick={() => void handleStartOrResume(task)}
                              disabled={isBusyStarting}
                              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
                            >
                              {isBusyStarting ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Play className="h-4 w-4" />
                              )}
                              <span>Lanjutkan Kerja</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openCompleteModal(task)}
                              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700"
                            >
                              <Camera className="h-4 w-4" />
                              <span>Selesaikan &amp; Bukti</span>
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openCompleteModal(task)}
                            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700"
                          >
                            <Camera className="h-4 w-4" />
                            <span>
                              {task.status === "REVISION"
                                ? "Perbaiki & Kirim Ulang Bukti"
                                : "Checklist, Foto Bukti & Selesaikan"}
                            </span>
                          </button>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => openBlockModal(task)}
                            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-700 transition hover:bg-red-100"
                          >
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span>
                              {task.status === "BLOCKED"
                                ? "Update Kendala"
                                : "Laporkan Kendala"}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openHandoverModal(task)}
                            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                          >
                            <ArrowLeftRight className="h-4 w-4 shrink-0" />
                            <span>Handover Shift</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Modal / Bottom-Sheet: Penyelesaian Tugas */}
      {activeCompleteTask && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Penyelesaian Tugas
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {activeCompleteTask.title}
                </p>
              </div>
              <button
                type="button"
                onClick={closeCompleteModal}
                disabled={uploadingProof || submittingReview}
                aria-label="Tutup form penyelesaian"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {activeCompleteTask.status === "REVISION" &&
              activeCompleteTask.revisionNotes && (
                <div className="mb-4 rounded-xl border border-orange-300 bg-orange-50 p-3 text-xs text-orange-950">
                  <p className="font-bold text-orange-800">
                    Catatan Revisi SPV:
                  </p>
                  <p className="mt-0.5 whitespace-pre-line">
                    {activeCompleteTask.revisionNotes}
                  </p>
                </div>
              )}

            <form onSubmit={handleSubmitWaitingReview} className="space-y-5">
              {activeCompleteTask.checklists.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                      1. Sub-Checklist Wajib Centang
                    </h3>
                    <span
                      className={`text-xs font-bold ${
                        allChecklistChecked
                          ? "text-emerald-700"
                          : "text-amber-700"
                      }`}
                    >
                      {
                        activeCompleteTask.checklists.filter((c) => c.isChecked)
                          .length
                      }
                      /{activeCompleteTask.checklists.length}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {activeCompleteTask.checklists.map((item) => {
                      const isToggling = togglingChecklistId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            void handleToggleChecklist(
                              activeCompleteTask.id,
                              item
                            )
                          }
                          disabled={isToggling}
                          className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm transition ${
                            item.isChecked
                              ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                              : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                          }`}
                        >
                          {isToggling ? (
                            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-blue-600" />
                          ) : item.isChecked ? (
                            <CheckSquare className="h-5 w-5 shrink-0 text-emerald-600" />
                          ) : (
                            <Square className="h-5 w-5 shrink-0 text-slate-400" />
                          )}
                          <span
                            className={`flex-1 font-medium ${
                              item.isChecked ? "line-through opacity-80" : ""
                            }`}
                          >
                            {item.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    {activeCompleteTask.checklists.length > 0 ? "2." : "1."}{" "}
                    Foto Bukti Kerja (Wajib)
                  </h3>
                  {hasProofPhoto ? (
                    <span className="text-xs font-bold text-emerald-700">
                      Tersimpan
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-red-600">
                      Belum ada foto
                    </span>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void handlePhotoSelected(e)}
                  disabled={uploadingProof}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingProof}
                  className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-xl border-2 border-dashed border-blue-400 bg-blue-50 px-4 py-3 text-sm font-bold text-blue-800 transition hover:bg-blue-100 disabled:opacity-60"
                >
                  {uploadingProof ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      <span>Mengompresi &amp; Mengunggah Foto...</span>
                    </>
                  ) : (
                    <>
                      <Camera className="h-5 w-5" />
                      <span>
                        {hasProofPhoto
                          ? "Ambil Ulang / Ganti Foto Bukti"
                          : "Buka Kamera & Ambil Foto Bukti"}
                      </span>
                    </>
                  )}
                </button>

                <p className="mt-1.5 text-[11px] text-slate-500">
                  Foto otomatis dikompresi di browser (maks 1280px, WebP/JPEG
                  kualitas 0.7, target &lt; 250KB) sebelum dikirim.
                </p>

                {compressionInfo && (
                  <p className="mt-1 text-xs font-medium text-emerald-700">
                    {compressionInfo}
                  </p>
                )}

                {activeCompleteTask.proofUrl && (
                  <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                    <img
                      src={activeCompleteTask.proofUrl}
                      alt="Preview bukti kerja"
                      className="max-h-56 w-full bg-slate-900/5 object-contain"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-700">
                  Catatan Pengerjaan (Opsional)
                </label>
                <textarea
                  rows={3}
                  value={completeNotes}
                  onChange={(e) => setCompleteNotes(e.target.value)}
                  placeholder="Contoh: Semua rak sudah dibersihkan dan suhu tercatat 4°C."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              {!canSubmitReview && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <p className="font-bold">Syarat sebelum kirim review:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {!allChecklistChecked && (
                      <li>Centang semua item sub-checklist di atas.</li>
                    )}
                    {!hasProofPhoto && (
                      <li>Unggah minimal 1 foto bukti kerja.</li>
                    )}
                  </ul>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeCompleteModal}
                  disabled={uploadingProof || submittingReview}
                  className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={
                    !canSubmitReview || uploadingProof || submittingReview
                  }
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submittingReview ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span>
                    {submittingReview
                      ? "Mengirim..."
                      : "Kirim untuk Review SPV"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal / Bottom-Sheet: Laporkan Kendala (BLOCKED) */}
      {blockTask && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4">
          <div className="w-full max-w-lg rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Laporkan Kendala (BLOCKED)
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {blockTask.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBlockTask(null)}
                disabled={submittingBlock}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitBlock} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-700">
                  Detail Kendala Lapangan * (Wajib)
                </label>
                <textarea
                  rows={4}
                  required
                  value={blockNotes}
                  onChange={(e) => setBlockNotes(e.target.value)}
                  placeholder="Jelaskan kendala yang menghambat pengerjaan tugas ini..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20"
                />
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setBlockTask(null)}
                  disabled={submittingBlock}
                  className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingBlock}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {submittingBlock ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <AlertTriangle className="h-4 w-4" />
                  )}
                  <span>
                    {submittingBlock ? "Mengirim..." : "Tandai BLOCKED"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal / Bottom-Sheet: Handover Shift */}
      {handoverTask && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4">
          <div className="w-full max-w-lg rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Handover Shift
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Oper tugas &ldquo;{handoverTask.title}&rdquo; ke rekan STAFF
                  satu divisi ({handoverTask.division.name}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHandoverTask(null)}
                disabled={submittingHandover}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {colleagues.length === 0 ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  Belum ada rekan STAFF aktif lain pada divisi{" "}
                  <strong>{divisionName}</strong> yang dapat menerima
                  handover. Hubungi Leader/SPV jika perlu pengalihan tugas.
                </div>
                <button
                  type="button"
                  onClick={() => setHandoverTask(null)}
                  className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tutup
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitHandover} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-700">
                    Pilih Rekan STAFF Penerima *
                  </label>
                  <select
                    required
                    value={handoverTargetId}
                    onChange={(e) => setHandoverTargetId(e.target.value)}
                    className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  >
                    {colleagues.map((col) => (
                      <option key={col.id} value={col.id}>
                        {col.name} (@{col.username})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-700">
                    Catatan Serah Terima * (Wajib)
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={handoverNotes}
                    onChange={(e) => setHandoverNotes(e.target.value)}
                    placeholder="Contoh: Progres sudah 50% (rak A1-A3 selesai), mohon lanjutkan rak A4-A5 di shift berikutnya."
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setHandoverTask(null)}
                    disabled={submittingHandover}
                    className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submittingHandover}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    {submittingHandover ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowLeftRight className="h-4 w-4" />
                    )}
                    <span>
                      {submittingHandover
                        ? "Memproses..."
                        : "Konfirmasi Handover"}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Lightbox Preview Foto Bukti */}
      {previewPhotoUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setPreviewPhotoUrl(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-2xl overflow-hidden rounded-2xl bg-slate-900 p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewPhotoUrl(null)}
              aria-label="Tutup preview foto"
              className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={previewPhotoUrl}
              alt="Foto bukti kerja"
              className="max-h-[82vh] w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
