"use client";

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
  ArrowRightLeft,
  Boxes,
  Camera,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  Clock,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Repeat,
  Save,
  Send,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { LogoutButton } from "@/components/logout-button";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import {
  formatRoleLabel,
  isAdminRole,
  MAX_PROOF_PHOTOS_PER_TASK,
  type UserRole,
} from "@/lib/constants";
import { compressProofImage, formatFileSize } from "@/lib/image-compress";

interface MyTaskChecklist {
  id: string;
  label: string;
  isChecked: boolean;
}

interface MyDccTaskItem {
  id: string;
  locationName: string;
  productId: string;
  skuNumber: string;
  productName: string;
  rackName: string;
  inventoryStatus: string;
  systemQty: number;
  actualQty: number | null;
  varianceQty: number | null;
  itemNotes: string | null;
  isCounted: boolean;
}

interface MyDccSummary {
  totalItems: number;
  countedItems: number;
  matchedItems: number;
  varianceItems: number;
  totalSystemQty: number;
  totalActualQty: number;
  totalVarianceQty: number;
}

interface MyTaskItem {
  id: string;
  title: string;
  description: string | null;
  taskType?: "GENERAL" | "DCC";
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
  isOverdue: boolean;
  proofPhotoPath: string | null;
  proofPaths?: string[];
  proofUrls?: string[];
  proofUrl: string | null;
  staffNotes: string | null;
  revisionNotes: string | null;
  completedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  division: { id: string; name: string };
  approver: { id: string; name: string } | null;
  template: { id: string; title: string; scheduleType: string } | null;
  checklists: MyTaskChecklist[];
  dccItems?: MyDccTaskItem[];
  dccSummary?: MyDccSummary;
}

interface ColleagueOption {
  id: string;
  name: string;
  username: string;
}

interface MyTasksClientProps {
  user: {
    id: string;
    name: string;
    username: string;
    role: UserRole;
    divisionName: string;
  };
}

type QuickFilter = "today" | "in_progress" | "revision" | "done" | "all";

const PRIORITY_STYLES: Record<MyTaskItem["priority"], string> = {
  HIGH: "bg-red-100 text-red-800 border-red-200",
  MEDIUM: "bg-amber-100 text-amber-900 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
};

const STATUS_LABELS: Record<MyTaskItem["status"], string> = {
  PENDING: "Menunggu",
  IN_PROGRESS: "Dikerjakan",
  BLOCKED: "Terkendala",
  WAITING_REVIEW: "Menunggu Review",
  REVISION: "Perlu Revisi",
  APPROVED: "Disetujui",
};

const STATUS_STYLES: Record<MyTaskItem["status"], string> = {
  PENDING: "bg-slate-100 text-slate-800",
  IN_PROGRESS: "bg-blue-100 text-blue-800",
  BLOCKED: "bg-red-100 text-red-800",
  WAITING_REVIEW: "bg-purple-100 text-purple-800",
  REVISION: "bg-amber-100 text-amber-900",
  APPROVED: "bg-emerald-100 text-emerald-800",
};

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatDeadlineCountdown(
  dueAtIso: string,
  status: MyTaskItem["status"],
  nowMs: number
): { label: string; isOverdue: boolean } {
  const dueDate = new Date(dueAtIso);
  const diffMs = dueDate.getTime() - nowMs;

  if (status === "APPROVED") {
    return {
      label: `Deadline: ${new Intl.DateTimeFormat("id-ID", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(dueDate)}`,
      isOverdue: false,
    };
  }

  const absMinutes = Math.max(1, Math.floor(Math.abs(diffMs) / 60000));
  const days = Math.floor(absMinutes / (60 * 24));
  const hours = Math.floor((absMinutes % (60 * 24)) / 60);
  const mins = absMinutes % 60;

  let durationText = "";
  if (days > 0) {
    durationText = `${days} hari ${hours} jam`;
  } else if (hours > 0) {
    durationText = `${hours} jam ${mins} mnt`;
  } else {
    durationText = `${mins} menit`;
  }

  if (diffMs < 0) {
    return {
      label: `OVERDUE • Lewat ${durationText}`,
      isOverdue: true,
    };
  }

  return {
    label: `Sisa ${durationText}`,
    isOverdue: false,
  };
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function MyTasksClient({ user }: MyTasksClientProps) {
  const [tasks, setTasks] = useState<MyTaskItem[]>([]);
  const [colleagues, setColleagues] = useState<ColleagueOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<QuickFilter>("today");
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Toast / Alert feedback
  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Per-task busy action
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  // Completion Modal (Checklist + Camera Proof + Submit Review)
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [completionNotes, setCompletionNotes] = useState("");
  const [togglingChecklistId, setTogglingChecklistId] = useState<string | null>(
    null
  );
  const [isUploadingProof, setIsUploadingProof] = useState(false);
  const [deletingProofPath, setDeletingProofPath] = useState<string | null>(
    null
  );
  const [uploadMetaText, setUploadMetaText] = useState<string | null>(null);
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  // DCC Physical Count Drafts inside Completion Modal
  const [dccDrafts, setDccDrafts] = useState<
    Record<string, { actualQty: string; itemNotes: string }>
  >({});
  const [dccDirty, setDccDirty] = useState(false);
  const [isSavingDcc, setIsSavingDcc] = useState(false);
  const [dccSavedMsg, setDccSavedMsg] = useState<string | null>(null);

  // Blocker Modal
  const [blockingTask, setBlockingTask] = useState<MyTaskItem | null>(null);
  const [blockerNotes, setBlockerNotes] = useState("");
  const [blockerError, setBlockerError] = useState<string | null>(null);
  const [isSubmittingBlocker, setIsSubmittingBlocker] = useState(false);

  // Handover Modal
  const [handoverTask, setHandoverTask] = useState<MyTaskItem | null>(null);
  const [handoverTargetId, setHandoverTargetId] = useState("");
  const [handoverNotes, setHandoverNotes] = useState("");
  const [handoverError, setHandoverError] = useState<string | null>(null);
  const [isSubmittingHandover, setIsSubmittingHandover] = useState(false);

  // Photo Lightbox Preview
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
  const hasAutoSelectedTab = useRef(false);

  const showToast = useCallback((type: "success" | "error", message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Perbarui countdown deadline setiap 30 detik
  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  const fetchTasks = useCallback(async (silent = false) => {
    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setFetchError(null);

    try {
      const res = await fetch("/api/my-tasks", { cache: "no-store" });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal memuat daftar tugas Anda.");
      }

      const loadedTasks: MyTaskItem[] = data?.tasks ?? [];
      const fetchedNow = Date.now();
      setTasks(loadedTasks);
      setColleagues(data?.colleagues ?? []);
      setNowMs(fetchedNow);

      // Saat pertama kali buka /my-tasks, jika tab "Hari Ini" kosong namun ada tugas lain,
      // otomatis arahkan ke tab yang berisi tugas agar Staff tidak melihat layar kosong.
      if (!hasAutoSelectedTab.current && loadedTasks.length > 0) {
        hasAutoSelectedTab.current = true;
        const todayDate = new Date(fetchedNow);
        const hasTodayTask = loadedTasks.some((t) => {
          const due = new Date(t.dueAt);
          const created = new Date(t.createdAt);
          const overdue = t.status !== "APPROVED" && due.getTime() < fetchedNow;
          return (
            (isSameLocalDay(due, todayDate) ||
              isSameLocalDay(created, todayDate) ||
              overdue) &&
            t.status !== "APPROVED" &&
            t.status !== "WAITING_REVIEW"
          );
        });
        if (!hasTodayTask) {
          const hasRevision = loadedTasks.some((t) => t.status === "REVISION");
          const hasInProgress = loadedTasks.some(
            (t) => t.status === "IN_PROGRESS" || t.status === "BLOCKED"
          );
          if (hasRevision) {
            setActiveFilter("revision");
          } else if (hasInProgress) {
            setActiveFilter("in_progress");
          } else {
            setActiveFilter("all");
          }
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal memuat daftar tugas.";
      setFetchError(msg);
      if (silent) {
        showToast("error", msg);
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [showToast]);

  useEffect(() => {
    void fetchTasks(false);
  }, [fetchTasks]);

  const completingTask = useMemo(
    () => tasks.find((t) => t.id === completingTaskId) ?? null,
    [tasks, completingTaskId]
  );

  // Hitung filter cepat
  const filterBuckets = useMemo(() => {
    const todayDate = new Date(nowMs);
    const today: MyTaskItem[] = [];
    const inProgress: MyTaskItem[] = [];
    const revision: MyTaskItem[] = [];
    const done: MyTaskItem[] = [];

    for (const task of tasks) {
      const dueDate = new Date(task.dueAt);
      const createdDate = new Date(task.createdAt);
      const overdue = task.status !== "APPROVED" && dueDate.getTime() < nowMs;
      const isDueToday = isSameLocalDay(dueDate, todayDate);
      const isCreatedToday = isSameLocalDay(createdDate, todayDate);

      if (
        (isDueToday || isCreatedToday || overdue) &&
        task.status !== "APPROVED" &&
        task.status !== "WAITING_REVIEW"
      ) {
        today.push(task);
      }
      if (task.status === "IN_PROGRESS" || task.status === "BLOCKED") {
        inProgress.push(task);
      }
      if (task.status === "REVISION") {
        revision.push(task);
      }
      if (task.status === "WAITING_REVIEW" || task.status === "APPROVED") {
        done.push(task);
      }
    }

    return {
      today,
      in_progress: inProgress,
      revision,
      done,
      all: tasks,
    };
  }, [tasks, nowMs]);

  const displayedTasks = filterBuckets[activeFilter];

  async function handleStartTask(task: MyTaskItem) {
    setBusyTaskId(task.id);
    try {
      const res = await fetch(`/api/my-tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "START" }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast("error", data?.error || "Gagal memulai tugas.");
        return;
      }

      setTasks((prev) =>
        prev.map((item) => (item.id === task.id ? data.task : item))
      );
      showToast(
        "success",
        task.status === "PENDING"
          ? `Tugas "${task.title}" dimulai (IN_PROGRESS).`
          : `Pengerjaan "${task.title}" dilanjutkan.`
      );
    } catch {
      showToast("error", "Tidak dapat terhubung ke server.");
    } finally {
      setBusyTaskId(null);
    }
  }

  function openCompletionModal(task: MyTaskItem) {
    setCompletingTaskId(task.id);
    setCompletionNotes(task.staffNotes || "");
    setUploadMetaText(null);
    setModalError(null);
    setDccSavedMsg(null);
    setDccDirty(false);
    if (task.taskType === "DCC" && task.dccItems) {
      const nextDrafts: Record<
        string,
        { actualQty: string; itemNotes: string }
      > = {};
      for (const item of task.dccItems) {
        nextDrafts[item.id] = {
          actualQty:
            item.actualQty !== null && item.actualQty !== undefined
              ? String(item.actualQty)
              : "",
          itemNotes: item.itemNotes || "",
        };
      }
      setDccDrafts(nextDrafts);
    } else {
      setDccDrafts({});
    }
  }

  function updateDccDraft(
    itemId: string,
    field: "actualQty" | "itemNotes",
    value: string
  ) {
    setDccDrafts((prev) => ({
      ...prev,
      [itemId]: {
        actualQty: prev[itemId]?.actualQty ?? "",
        itemNotes: prev[itemId]?.itemNotes ?? "",
        [field]: value,
      },
    }));
    setDccDirty(true);
    setDccSavedMsg(null);
  }

  function buildDccItemsPayload(task: MyTaskItem): {
    ok: true;
    items: { id: string; actualQty: number | null; itemNotes: string | null }[];
    uncountedCount: number;
  } | { ok: false; error: string } {
    const dccItems = task.dccItems ?? [];
    const payloadItems: {
      id: string;
      actualQty: number | null;
      itemNotes: string | null;
    }[] = [];
    let uncountedCount = 0;

    for (const item of dccItems) {
      const draft = dccDrafts[item.id];
      const rawQty = (draft?.actualQty ?? "").trim();
      const rawNotes = (draft?.itemNotes ?? "").trim();

      if (rawQty === "") {
        uncountedCount += 1;
        payloadItems.push({
          id: item.id,
          actualQty: null,
          itemNotes: rawNotes || null,
        });
      } else {
        const parsedNum = Number(rawQty);
        if (!Number.isFinite(parsedNum) || parsedNum < 0) {
          return {
            ok: false,
            error: `Qty Fisik untuk SKU ${item.skuNumber} (${item.rackName}) harus berupa angka >= 0.`,
          };
        }
        payloadItems.push({
          id: item.id,
          actualQty: parsedNum,
          itemNotes: rawNotes || null,
        });
      }
    }

    return { ok: true, items: payloadItems, uncountedCount };
  }

  async function saveDccProgress(
    task: MyTaskItem,
    silentToast = false
  ): Promise<boolean> {
    if (task.taskType !== "DCC" || !task.dccItems || task.dccItems.length === 0) {
      return true;
    }

    const built = buildDccItemsPayload(task);
    if (!built.ok) {
      setModalError(built.error);
      return false;
    }

    setModalError(null);
    setIsSavingDcc(true);
    try {
      const res = await fetch(`/api/tasks/${task.id}/dcc-items`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: built.items }),
      });
      if (handleUnauthorizedResponse(res)) return false;

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setModalError(data?.error || "Gagal menyimpan progres hitungan DCC.");
        return false;
      }

      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id
            ? {
                ...t,
                dccItems: data.dccItems,
                dccSummary: data.dccSummary,
              }
            : t
        )
      );
      setDccDirty(false);
      const summary: MyDccSummary | undefined = data.dccSummary;
      const msg = summary
        ? `Progres DCC tersimpan (${summary.countedItems}/${summary.totalItems} SKU dihitung, ${summary.varianceItems} selisih).`
        : "Progres hitungan fisik DCC tersimpan.";
      setDccSavedMsg(msg);
      if (!silentToast) {
        showToast("success", msg);
      }
      return true;
    } catch {
      setModalError("Koneksi terputus saat menyimpan hitungan DCC.");
      return false;
    } finally {
      setIsSavingDcc(false);
    }
  }

  // Ringkasan real-time draft DCC untuk modal yang sedang terbuka
  const completingDccStats = useMemo(() => {
    if (
      !completingTask ||
      completingTask.taskType !== "DCC" ||
      !completingTask.dccItems
    ) {
      return null;
    }

    const groupedMap = new Map<string, MyDccTaskItem[]>();
    let counted = 0;
    let matched = 0;
    let variance = 0;
    let invalid = 0;

    for (const item of completingTask.dccItems) {
      const rackKey = item.rackName?.trim() || "(Tanpa Rack)";
      const list = groupedMap.get(rackKey) ?? [];
      list.push(item);
      groupedMap.set(rackKey, list);

      const raw = (dccDrafts[item.id]?.actualQty ?? "").trim();
      if (raw !== "") {
        const num = Number(raw);
        if (!Number.isFinite(num) || num < 0) {
          invalid += 1;
        } else {
          counted += 1;
          const diff = Math.round((num - item.systemQty) * 1000) / 1000;
          if (Math.abs(diff) < 0.0001) {
            matched += 1;
          } else {
            variance += 1;
          }
        }
      }
    }

    return {
      total: completingTask.dccItems.length,
      counted,
      uncounted: completingTask.dccItems.length - counted,
      matched,
      variance,
      invalid,
      groups: Array.from(groupedMap.entries()),
    };
  }, [completingTask, dccDrafts]);

  async function handleToggleChecklist(
    taskId: string,
    item: MyTaskChecklist
  ) {
    setModalError(null);
    setTogglingChecklistId(item.id);
    try {
      const res = await fetch(`/api/my-tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "TOGGLE_CHECKLIST",
          checklistId: item.id,
          isChecked: !item.isChecked,
        }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setModalError(data?.error || "Gagal memperbarui checklist.");
        return;
      }
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? data.task : t))
      );
    } catch {
      setModalError("Koneksi terputus saat memperbarui checklist.");
    } finally {
      setTogglingChecklistId(null);
    }
  }

  function getTaskProofList(task: MyTaskItem): { path: string; url: string }[] {
    const paths = task.proofPaths ?? [];
    const urls = task.proofUrls ?? [];
    if (paths.length > 0 && urls.length === paths.length) {
      return paths.map((p, idx) => ({ path: p, url: urls[idx] }));
    }
    if (task.proofUrl && task.proofPhotoPath) {
      return [{ path: task.proofPhotoPath, url: task.proofUrl }];
    }
    return [];
  }

  async function handlePhotoSelected(event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files ?? []);
    // Reset input value agar user bisa memilih ulang foto yang sama bila perlu
    event.target.value = "";
    if (selectedFiles.length === 0 || !completingTask) return;

    const currentPhotos = getTaskProofList(completingTask);
    const remainingSlots = MAX_PROOF_PHOTOS_PER_TASK - currentPhotos.length;

    if (remainingSlots <= 0) {
      setModalError(
        `Maksimal ${MAX_PROOF_PHOTOS_PER_TASK} foto bukti per tugas sudah tercapai.`
      );
      return;
    }

    if (selectedFiles.length > remainingSlots) {
      setModalError(
        `Sisa slot foto tinggal ${remainingSlots} lagi (maksimal ${MAX_PROOF_PHOTOS_PER_TASK} foto per tugas).`
      );
      return;
    }

    setModalError(null);
    setUploadMetaText(null);
    setIsUploadingProof(true);

    try {
      let totalOriginal = 0;
      let totalCompressed = 0;
      const formData = new FormData();

      // Auto-kompresi seluruh foto di browser menggunakan Canvas API sebelum diunggah
      for (const rawFile of selectedFiles) {
        const compressed = await compressProofImage(rawFile);
        totalOriginal += compressed.originalBytes;
        totalCompressed += compressed.compressedBytes;
        formData.append("files", compressed.file);
      }

      const res = await fetch(`/api/tasks/${completingTask.id}/proof`, {
        method: "POST",
        body: formData,
      });
      if (handleUnauthorizedResponse(res)) return;

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal mengunggah foto bukti kerja.");
      }

      const versionTag = Date.now();
      const nextPaths: string[] = data.proofPaths ?? [];
      const nextUrls: string[] = (data.proofUrls ?? []).map(
        (u: string) => `${u}?v=${versionTag}`
      );

      setTasks((prev) =>
        prev.map((t) =>
          t.id === completingTask.id
            ? {
                ...t,
                proofPhotoPath: data.proofPhotoPath,
                proofPaths: nextPaths,
                proofUrls: nextUrls,
                proofUrl: nextUrls[0] ?? null,
              }
            : t
        )
      );

      const savedPct =
        totalOriginal > 0
          ? Math.max(
              0,
              Math.round(((totalOriginal - totalCompressed) / totalOriginal) * 100)
            )
          : 0;

      setUploadMetaText(
        `${selectedFiles.length} foto dikompresi: ${formatFileSize(
          totalOriginal
        )} → ${formatFileSize(totalCompressed)} (hemat ${savedPct}%)`
      );
      showToast(
        "success",
        `${selectedFiles.length} foto bukti berhasil diunggah (total ${nextPaths.length}/${MAX_PROOF_PHOTOS_PER_TASK}).`
      );
    } catch (err) {
      setModalError(
        err instanceof Error
          ? err.message
          : "Gagal memproses atau mengunggah foto bukti."
      );
    } finally {
      setIsUploadingProof(false);
    }
  }

  async function handleRemoveProofPhoto(taskId: string, photoPath: string) {
    setModalError(null);
    setDeletingProofPath(photoPath);
    try {
      const res = await fetch(
        `/api/tasks/${taskId}/proof?path=${encodeURIComponent(photoPath)}`,
        {
          method: "DELETE",
        }
      );
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setModalError(data?.error || "Gagal menghapus foto bukti.");
        return;
      }

      const nextPaths: string[] = data.proofPaths ?? [];
      const nextUrls: string[] = data.proofUrls ?? [];

      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                proofPhotoPath: data.proofPhotoPath ?? null,
                proofPaths: nextPaths,
                proofUrls: nextUrls,
                proofUrl: nextUrls[0] ?? null,
              }
            : t
        )
      );
      showToast("success", "Foto bukti berhasil dihapus.");
    } catch {
      setModalError("Koneksi terputus saat menghapus foto.");
    } finally {
      setDeletingProofPath(null);
    }
  }

  async function handleSubmitReview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!completingTask) return;
    setModalError(null);

    if (
      completingTask.taskType === "DCC" &&
      completingTask.dccItems &&
      completingTask.dccItems.length > 0
    ) {
      const built = buildDccItemsPayload(completingTask);
      if (!built.ok) {
        setModalError(built.error);
        return;
      }
      if (built.uncountedCount > 0) {
        setModalError(
          `Masih ada ${built.uncountedCount} SKU DCC yang belum diisi Qty Fisiknya.`
        );
        return;
      }
    }

    const uncheckedCount = completingTask.checklists.filter(
      (c) => !c.isChecked
    ).length;
    if (uncheckedCount > 0) {
      setModalError(
        `Centang semua sub-checklist terlebih dahulu (${uncheckedCount} item belum dicentang).`
      );
      return;
    }

    if (getTaskProofList(completingTask).length === 0) {
      setModalError(
        "Wajib mengunggah minimal 1 foto bukti kerja sebelum mengirim review."
      );
      return;
    }

    setIsSubmittingReview(true);
    try {
      // Pastikan seluruh hitungan fisik DCC tersimpan ke server sebelum SUBMIT_REVIEW
      const needsDccSave =
        completingTask.taskType === "DCC" &&
        completingTask.dccItems &&
        completingTask.dccItems.length > 0 &&
        (dccDirty ||
          completingTask.dccItems.some(
            (item) => !item.isCounted || item.actualQty === null
          ));

      if (needsDccSave) {
        const savedOk = await saveDccProgress(completingTask, true);
        if (!savedOk) {
          setIsSubmittingReview(false);
          return;
        }
      }

      const res = await fetch(`/api/my-tasks/${completingTask.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SUBMIT_REVIEW",
          staffNotes: completionNotes.trim() || null,
        }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setModalError(data?.error || "Gagal mengirim tugas untuk review.");
        return;
      }

      const taskTitle = completingTask.title;
      setTasks((prev) =>
        prev.map((t) => (t.id === completingTask.id ? data.task : t))
      );
      setCompletingTaskId(null);
      showToast(
        "success",
        `Tugas "${taskTitle}" berhasil dikirim untuk review Leader/SPV.`
      );
    } catch {
      setModalError("Tidak dapat terhubung ke server.");
    } finally {
      setIsSubmittingReview(false);
    }
  }

  function openBlockerModal(task: MyTaskItem) {
    setBlockingTask(task);
    setBlockerNotes(task.status === "BLOCKED" ? task.staffNotes || "" : "");
    setBlockerError(null);
  }

  async function handleSubmitBlocker(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!blockingTask) return;
    setBlockerError(null);

    if (blockerNotes.trim().length < 3) {
      setBlockerError("Catatan kendala wajib diisi minimal 3 karakter.");
      return;
    }

    setIsSubmittingBlocker(true);
    try {
      const res = await fetch(`/api/my-tasks/${blockingTask.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "BLOCK",
          staffNotes: blockerNotes.trim(),
        }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setBlockerError(data?.error || "Gagal melaporkan kendala.");
        return;
      }

      const taskTitle = blockingTask.title;
      setTasks((prev) =>
        prev.map((t) => (t.id === blockingTask.id ? data.task : t))
      );
      setBlockingTask(null);
      showToast("success", `Kendala pada "${taskTitle}" berhasil dilaporkan.`);
    } catch {
      setBlockerError("Tidak dapat terhubung ke server.");
    } finally {
      setIsSubmittingBlocker(false);
    }
  }

  function openHandoverModal(task: MyTaskItem) {
    setHandoverTask(task);
    setHandoverTargetId(colleagues[0]?.id || "");
    setHandoverNotes("");
    setHandoverError(null);
  }

  async function handleSubmitHandover(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!handoverTask) return;
    setHandoverError(null);

    if (!handoverTargetId) {
      setHandoverError("Pilih rekan STAFF tujuan handover terlebih dahulu.");
      return;
    }
    if (handoverNotes.trim().length < 3) {
      setHandoverError("Catatan serah terima wajib diisi minimal 3 karakter.");
      return;
    }

    setIsSubmittingHandover(true);
    try {
      const res = await fetch(`/api/my-tasks/${handoverTask.id}/handover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUserId: handoverTargetId,
          notes: handoverNotes.trim(),
        }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setHandoverError(data?.error || "Gagal melakukan handover shift.");
        return;
      }

      const taskTitle = handoverTask.title;
      const recipientName = data?.task?.assignee?.name || "rekan kerja";
      setTasks((prev) => prev.filter((t) => t.id !== handoverTask.id));
      setHandoverTask(null);
      showToast(
        "success",
        `Tugas "${taskTitle}" berhasil di-handover ke ${recipientName}.`
      );
    } catch {
      setHandoverError("Tidak dapat terhubung ke server.");
    } finally {
      setIsSubmittingHandover(false);
    }
  }

  const filterTabs: {
    key: QuickFilter;
    label: string;
    count: number;
    urgent?: boolean;
  }[] = [
    { key: "today", label: "Hari Ini", count: filterBuckets.today.length },
    {
      key: "in_progress",
      label: "Sedang Dikerjakan",
      count: filterBuckets.in_progress.length,
    },
    {
      key: "revision",
      label: "Perlu Revisi",
      count: filterBuckets.revision.length,
      urgent: filterBuckets.revision.length > 0,
    },
    { key: "done", label: "Selesai", count: filterBuckets.done.length },
    { key: "all", label: "Semua", count: filterBuckets.all.length },
  ];

  return (
    <div className="min-h-screen bg-slate-100 pb-12">
      {/* Sticky Mobile Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold text-slate-900">
                {user.name}
              </h1>
              <p className="truncate text-xs font-medium text-slate-500">
                {user.divisionName} • {formatRoleLabel(user.role)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchTasks(true)}
              disabled={isRefreshing}
              aria-label="Muat ulang daftar tugas"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
              />
            </button>
            <LogoutButton label="Keluar" className="px-3" />
          </div>
        </div>
      </header>

      {/* Floating Toast Alert */}
      {toast && (
        <div className="fixed inset-x-0 top-20 z-50 mx-auto max-w-xl px-4">
          <div
            role={toast.type === "error" ? "alert" : "status"}
            className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3.5 text-sm font-medium shadow-lg ${
              toast.type === "error"
                ? "border-red-300 bg-red-50 text-red-900"
                : "border-emerald-300 bg-emerald-50 text-emerald-900"
            }`}
          >
            <div className="flex items-start gap-2.5">
              {toast.type === "error" ? (
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              )}
              <span>{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Tutup notifikasi"
              className="rounded-lg p-1 hover:bg-black/5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-xl space-y-4 px-4 pt-4">
        {isAdminRole(user.role) && (
          <Link
            href="/dashboard"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
          >
            <LayoutDashboard className="h-4 w-4" />
            <span>Kembali ke Dashboard SPV / Leader</span>
          </Link>
        )}

        {/* Filter Cepat (Touch-Friendly >= 44px) */}
        <section
          aria-label="Filter cepat tugas"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
        >
          {filterTabs.map((tab) => {
            const active = activeFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveFilter(tab.key)}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition ${
                  active
                    ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                    : tab.urgent
                      ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                    active
                      ? "bg-white/20 text-white"
                      : tab.urgent
                        ? "bg-amber-200 text-amber-950"
                        : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </section>

        {/* Error Fetch State */}
        {fetchError && (
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-white p-5 text-center shadow-sm"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-red-100 text-red-600">
              <AlertCircle className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-bold text-slate-900">
              Gagal Memuat Tugas
            </p>
            <p className="mt-1 text-xs text-slate-600">{fetchError}</p>
            <button
              type="button"
              onClick={() => void fetchTasks(false)}
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Coba Lagi</span>
            </button>
          </div>
        )}

        {/* Loading State */}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white py-16 text-slate-500 shadow-sm">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
            <p className="text-sm font-semibold">Memuat daftar tugas Anda...</p>
          </div>
        ) : !fetchError && displayedTasks.length === 0 ? (
          /* Empty State */
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center shadow-sm">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <ClipboardList className="h-6 w-6" />
            </div>
            <p className="mt-3 text-base font-bold text-slate-900">
              Tidak ada tugas di kategori ini
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {activeFilter === "today"
                ? "Semua tugas hari ini sudah beres atau belum ada penugasan baru."
                : activeFilter === "revision"
                  ? "Bagus! Tidak ada tugas yang perlu revisi dari SPV."
                  : activeFilter === "in_progress"
                    ? "Belum ada tugas yang sedang dikerjakan saat ini."
                    : activeFilter === "done"
                      ? "Belum ada tugas yang selesai atau menunggu review."
                      : "Belum ada tugas yang ditugaskan kepada Anda."}
            </p>
            {activeFilter !== "all" && filterBuckets.all.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveFilter("all")}
                className="mt-4 inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Lihat Semua Tugas ({filterBuckets.all.length})
              </button>
            )}
          </div>
        ) : (
          /* Daftar Kartu Tugas Mobile-First */
          <div className="space-y-3.5">
            {displayedTasks.map((task) => {
              const countdown = formatDeadlineCountdown(
                task.dueAt,
                task.status,
                nowMs
              );
              const checkedCount = task.checklists.filter(
                (c) => c.isChecked
              ).length;
              const isBusy = busyTaskId === task.id;
              const isLocked =
                task.status === "APPROVED" || task.status === "WAITING_REVIEW";

              return (
                <article
                  key={task.id}
                  className={`rounded-2xl border bg-white p-4 shadow-sm ${
                    task.status === "REVISION"
                      ? "border-amber-300 ring-1 ring-amber-200"
                      : task.status === "BLOCKED"
                        ? "border-red-300 ring-1 ring-red-200"
                        : countdown.isOverdue
                          ? "border-red-200"
                          : "border-slate-200"
                  }`}
                >
                  {/* Badges Bar */}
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
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLES[task.status]}`}
                    >
                      {STATUS_LABELS[task.status]}
                    </span>
                    {countdown.isOverdue && (
                      <span className="inline-flex rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-bold text-white">
                        OVERDUE
                      </span>
                    )}
                    {task.template && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <Repeat className="h-3 w-3" />
                        Rutin
                      </span>
                    )}
                  </div>

                  {/* Title & Description */}
                  <h2 className="mt-2.5 text-base font-bold leading-snug text-slate-900">
                    {task.title}
                  </h2>
                  {task.description && (
                    <p className="mt-1 text-sm leading-relaxed text-slate-600">
                      {task.description}
                    </p>
                  )}

                  {/* Deadline Countdown & Metadata */}
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        countdown.isOverdue ? "text-red-700" : "text-slate-700"
                      }`}
                    >
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      <span>{countdown.label}</span>
                    </span>
                    <span className="text-slate-500">
                      ({formatDateTime(task.dueAt)})
                    </span>
                  </div>

                  {/* Checklist, DCC & Proof Indicator */}
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    {task.taskType === "DCC" && task.dccSummary && (
                      <>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold ${
                            task.dccSummary.totalItems > 0 &&
                            task.dccSummary.countedItems ===
                              task.dccSummary.totalItems
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-teal-50 text-teal-800"
                          }`}
                        >
                          <Boxes className="h-3.5 w-3.5" />
                          Hitung Fisik: {task.dccSummary.countedItems}/
                          {task.dccSummary.totalItems} SKU
                        </span>
                        {task.dccSummary.countedItems > 0 && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                              task.dccSummary.varianceItems > 0
                                ? "bg-amber-50 text-amber-800"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            Match: {task.dccSummary.matchedItems} • Selisih:{" "}
                            {task.dccSummary.varianceItems}
                          </span>
                        )}
                      </>
                    )}
                    {task.checklists.length > 0 && (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold ${
                          checkedCount === task.checklists.length
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        <CheckSquare className="h-3.5 w-3.5" />
                        Checklist: {checkedCount}/{task.checklists.length}
                      </span>
                    )}
                    {(() => {
                      const proofList = getTaskProofList(task);
                      return (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold ${
                            proofList.length > 0
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          <ImageIcon className="h-3.5 w-3.5" />
                          {proofList.length > 0
                            ? `${proofList.length} foto bukti siap`
                            : "Belum ada foto"}
                        </span>
                      );
                    })()}
                  </div>

                  {/* Catatan Revisi SPV bila REVISION */}
                  {task.status === "REVISION" && (
                    <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-800">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        Catatan Revisi dari Leader/SPV
                      </p>
                      <p className="mt-1 text-sm">
                        {task.revisionNotes ||
                          "Silakan periksa kembali hasil kerja dan unggah bukti yang sesuai."}
                      </p>
                    </div>
                  )}

                  {/* Catatan Kendala bila BLOCKED */}
                  {task.status === "BLOCKED" && task.staffNotes && (
                    <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                      <p className="text-xs font-bold uppercase tracking-wide text-red-700">
                        Kendala Dilaporkan
                      </p>
                      <p className="mt-1">{task.staffNotes}</p>
                    </div>
                  )}

                  {/* Proof Thumbnail Gallery (Multi-Foto) */}
                  {(() => {
                    const proofList = getTaskProofList(task);
                    if (proofList.length === 0) return null;
                    return (
                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                        <p className="mb-2 text-xs font-bold text-slate-700">
                          Foto Bukti Kerja ({proofList.length}) — ketuk untuk
                          perbesar
                        </p>
                        <div className="flex gap-2 overflow-x-auto pb-0.5">
                          {proofList.map((photo, idx) => (
                            <button
                              key={photo.path}
                              type="button"
                              onClick={() => setPreviewPhotoUrl(photo.url)}
                              className="relative shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={photo.url}
                                alt={`Bukti kerja ${idx + 1} - ${task.title}`}
                                className="h-16 w-16 object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Action Buttons (min-h-[44px]) */}
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    {task.status === "APPROVED" ? (
                      <div className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
                        <Lock className="h-4 w-4 shrink-0" />
                        <span>
                          Disetujui SPV{" "}
                          {task.approver ? `(${task.approver.name})` : ""} •
                          Terkunci
                        </span>
                      </div>
                    ) : task.status === "WAITING_REVIEW" ? (
                      <div className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-purple-50 px-3 py-2 text-xs font-bold text-purple-800">
                        <Clock className="h-4 w-4 shrink-0" />
                        <span>Menunggu Pengecekan Leader/SPV</span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {task.status === "PENDING" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleStartTask(task)}
                            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Play className="h-4 w-4" />
                            )}
                            <span>Mulai Kerjakan</span>
                          </button>
                        )}

                        {task.status === "BLOCKED" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleStartTask(task)}
                            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Play className="h-4 w-4" />
                            )}
                            <span>Kendala Teratasi — Lanjutkan Kerja</span>
                          </button>
                        )}

                        {(task.status === "IN_PROGRESS" ||
                          task.status === "REVISION") && (
                          <button
                            type="button"
                            onClick={() => openCompletionModal(task)}
                            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700"
                          >
                            <Camera className="h-4 w-4" />
                            <span>
                              {task.taskType === "DCC"
                                ? task.status === "REVISION"
                                  ? "Perbaiki Hitungan DCC & Kirim Ulang"
                                  : "Hitung Fisik DCC, Foto & Selesaikan"
                                : task.status === "REVISION"
                                  ? "Perbaiki & Kirim Ulang Bukti"
                                  : "Checklist, Foto & Selesaikan"}
                            </span>
                          </button>
                        )}

                        {!isLocked && (
                          <div className="grid grid-cols-2 gap-2">
                            {task.status !== "BLOCKED" && (
                              <button
                                type="button"
                                onClick={() => openBlockerModal(task)}
                                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100"
                              >
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                <span>Kendala</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openHandoverModal(task)}
                              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 ${
                                task.status === "BLOCKED" ? "col-span-2" : ""
                              }`}
                            >
                              <ArrowRightLeft className="h-4 w-4 shrink-0" />
                              <span>Oper Shift</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Modal Form Penyelesaian Tugas (Checklist + Foto Kamera + Submit Review) */}
      {completingTask && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3.5">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                  Penyelesaian Tugas
                </p>
                <h2 className="mt-0.5 text-lg font-bold text-slate-900">
                  {completingTask.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCompletingTaskId(null)}
                aria-label="Tutup form penyelesaian"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {completingTask.status === "REVISION" &&
              completingTask.revisionNotes && (
                <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                  <p className="text-xs font-bold text-amber-800">
                    Catatan Revisi SPV:
                  </p>
                  <p className="mt-0.5">{completingTask.revisionNotes}</p>
                </div>
              )}

            {modalError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitReview} className="mt-4 space-y-5">
              {/* 0. Daftar Hitung Fisik DCC (dikelompokkan per Rack) */}
              {completingTask.taskType === "DCC" && completingDccStats && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5">
                    <div>
                      <h3 className="flex items-center gap-1.5 text-sm font-bold text-teal-950">
                        <Boxes className="h-4 w-4 text-teal-700" />
                        <span>Hitung Fisik DCC (Wajib Semua SKU)</span>
                      </h3>
                      <p className="mt-0.5 text-xs font-medium text-teal-800">
                        Terhitung:{" "}
                        <strong>
                          {completingDccStats.counted}/{completingDccStats.total}
                        </strong>{" "}
                        • Match:{" "}
                        <strong className="text-emerald-700">
                          {completingDccStats.matched}
                        </strong>{" "}
                        • Selisih:{" "}
                        <strong className="text-red-700">
                          {completingDccStats.variance}
                        </strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isSavingDcc || isSubmittingReview}
                      onClick={() => void saveDccProgress(completingTask, false)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-teal-800 disabled:opacity-60"
                    >
                      {isSavingDcc ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      <span>Simpan Progres</span>
                    </button>
                  </div>

                  {dccSavedMsg && (
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{dccSavedMsg}</span>
                    </p>
                  )}

                  <div className="space-y-3.5">
                    {completingDccStats.groups.map(([rackName, rackItems]) => {
                      const rackCounted = rackItems.filter((item) => {
                        const raw = (dccDrafts[item.id]?.actualQty ?? "").trim();
                        const num = Number(raw);
                        return raw !== "" && Number.isFinite(num) && num >= 0;
                      }).length;

                      return (
                        <div
                          key={rackName}
                          className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50"
                        >
                          <div className="flex items-center justify-between gap-2 bg-slate-900 px-3.5 py-2.5 text-white">
                            <span className="font-mono text-sm font-bold tracking-wide">
                              RACK: {rackName}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                rackCounted === rackItems.length
                                  ? "bg-emerald-500 text-white"
                                  : "bg-white/20 text-white"
                              }`}
                            >
                              {rackCounted}/{rackItems.length} SKU
                            </span>
                          </div>

                          <div className="divide-y divide-slate-200 bg-white">
                            {rackItems.map((item) => {
                              const draft = dccDrafts[item.id] ?? {
                                actualQty: "",
                                itemNotes: "",
                              };
                              const rawQty = draft.actualQty.trim();
                              const parsedQty =
                                rawQty === "" ? null : Number(rawQty);
                              const isValidQty =
                                parsedQty !== null &&
                                Number.isFinite(parsedQty) &&
                                parsedQty >= 0;
                              const varianceVal = isValidQty
                                ? Math.round(
                                    (parsedQty - item.systemQty) * 1000
                                  ) / 1000
                                : null;
                              const isMatch =
                                varianceVal !== null &&
                                Math.abs(varianceVal) < 0.0001;

                              return (
                                <div key={item.id} className="space-y-2.5 p-3.5">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-mono text-xs font-bold text-slate-900">
                                          {item.skuNumber}
                                        </span>
                                        <span
                                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                            item.inventoryStatus.toLowerCase() ===
                                            "available"
                                              ? "bg-emerald-50 text-emerald-700"
                                              : "bg-amber-50 text-amber-800"
                                          }`}
                                        >
                                          {item.inventoryStatus}
                                        </span>
                                      </div>
                                      <p className="mt-0.5 text-sm font-semibold leading-snug text-slate-800">
                                        {item.productName || "-"}
                                      </p>
                                    </div>

                                    <div className="shrink-0 rounded-xl bg-slate-100 px-3 py-1.5 text-right">
                                      <p className="text-[10px] font-bold uppercase text-slate-500">
                                        System Qty
                                      </p>
                                      <p className="font-mono text-base font-extrabold text-slate-900">
                                        {item.systemQty.toLocaleString("id-ID")}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    <div>
                                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-600">
                                        Qty Fisik (Actual) *
                                      </label>
                                      <input
                                        type="number"
                                        inputMode="decimal"
                                        step="any"
                                        min="0"
                                        value={draft.actualQty}
                                        onChange={(e) =>
                                          updateDccDraft(
                                            item.id,
                                            "actualQty",
                                            e.target.value
                                          )
                                        }
                                        disabled={
                                          isSavingDcc || isSubmittingReview
                                        }
                                        placeholder="Masukkan qty fisik..."
                                        className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-base font-bold text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                                      />
                                    </div>

                                    <div className="flex flex-col justify-end">
                                      <div
                                        className={`flex min-h-[46px] items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-bold ${
                                          varianceVal === null
                                            ? "border-slate-200 bg-slate-50 text-slate-500"
                                            : isMatch
                                              ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                              : varianceVal > 0
                                                ? "border-amber-300 bg-amber-50 text-amber-900"
                                                : "border-red-300 bg-red-50 text-red-800"
                                        }`}
                                      >
                                        <span>Selisih:</span>
                                        <span className="font-mono text-sm">
                                          {varianceVal === null
                                            ? rawQty !== ""
                                              ? "Angka tidak valid"
                                              : "Belum diisi"
                                            : isMatch
                                              ? "Match (0)"
                                              : varianceVal > 0
                                                ? `+${varianceVal.toLocaleString("id-ID")}`
                                                : varianceVal.toLocaleString(
                                                    "id-ID"
                                                  )}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  <input
                                    type="text"
                                    value={draft.itemNotes}
                                    onChange={(e) =>
                                      updateDccDraft(
                                        item.id,
                                        "itemNotes",
                                        e.target.value
                                      )
                                    }
                                    disabled={isSavingDcc || isSubmittingReview}
                                    placeholder="Catatan singkat item (opsional: rusak / expired / selisih)"
                                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 1. Sub-Checklist */}
              {completingTask.checklists.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      1. Sub-Checklist Wajib
                    </h3>
                    <span className="text-xs font-semibold text-slate-600">
                      {
                        completingTask.checklists.filter((c) => c.isChecked)
                          .length
                      }
                      /{completingTask.checklists.length} selesai
                    </span>
                  </div>
                  <div className="space-y-2">
                    {completingTask.checklists.map((item) => {
                      const isToggling = togglingChecklistId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={isToggling}
                          onClick={() =>
                            void handleToggleChecklist(completingTask.id, item)
                          }
                          className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition ${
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
                            className={
                              item.isChecked ? "line-through opacity-80" : ""
                            }
                          >
                            {item.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. Upload Multi-Foto Bukti Kerja (Kamera Belakang + Galeri + Auto-Compress) */}
              {(() => {
                const uploadedPhotos = getTaskProofList(completingTask);
                const canAddMore =
                  uploadedPhotos.length < MAX_PROOF_PHOTOS_PER_TASK;

                return (
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        {completingTask.checklists.length > 0 ? "2. " : "1. "}
                        Foto Bukti Kerja (Min. 1, Maks.{" "}
                        {MAX_PROOF_PHOTOS_PER_TASK})
                      </h3>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                        {uploadedPhotos.length}/{MAX_PROOF_PHOTOS_PER_TASK} foto
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Bisa unggah lebih dari 1 foto. Setiap foto otomatis
                      dikompresi di HP (maks 1280px, WebP, target &lt; 180KB)
                      agar hemat storage server.
                    </p>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handlePhotoSelected}
                      disabled={isUploadingProof || !canAddMore}
                      className="sr-only"
                    />
                    <input
                      ref={galleryInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handlePhotoSelected}
                      disabled={isUploadingProof || !canAddMore}
                      className="sr-only"
                    />

                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={isUploadingProof || !canAddMore}
                        onClick={() => fileInputRef.current?.click()}
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-dashed border-blue-400 bg-blue-50 px-3.5 py-2.5 text-sm font-bold text-blue-800 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isUploadingProof ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Camera className="h-4 w-4 shrink-0" />
                        )}
                        <span>
                          {isUploadingProof
                            ? "Mengompresi..."
                            : "Ambil dari Kamera"}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isUploadingProof || !canAddMore}
                        onClick={() => galleryInputRef.current?.click()}
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <ImageIcon className="h-4 w-4 shrink-0 text-blue-600" />
                        <span>Pilih Galeri (Banyak)</span>
                      </button>
                    </div>

                    {uploadMetaText && (
                      <p className="mt-2 text-xs font-semibold text-emerald-700">
                        {uploadMetaText}
                      </p>
                    )}

                    {uploadedPhotos.length > 0 && (
                      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        {uploadedPhotos.map((photo, idx) => {
                          const isDeletingThis =
                            deletingProofPath === photo.path;
                          return (
                            <div
                              key={photo.path}
                              className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                            >
                              <button
                                type="button"
                                onClick={() => setPreviewPhotoUrl(photo.url)}
                                className="block w-full"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={photo.url}
                                  alt={`Foto bukti ${idx + 1}`}
                                  className="h-28 w-full object-cover"
                                />
                              </button>
                              <span className="absolute bottom-1.5 left-1.5 rounded bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                #{idx + 1}
                              </span>
                              <button
                                type="button"
                                disabled={isDeletingThis || isUploadingProof}
                                onClick={() =>
                                  void handleRemoveProofPhoto(
                                    completingTask.id,
                                    photo.path
                                  )
                                }
                                aria-label={`Hapus foto bukti ${idx + 1}`}
                                className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-lg bg-red-600/90 text-white shadow hover:bg-red-700 disabled:opacity-60"
                              >
                                {isDeletingThis ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 3. Catatan Hasil Kerja */}
              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-900">
                  Catatan Pengerjaan (opsional)
                </label>
                <textarea
                  rows={3}
                  value={completionNotes}
                  onChange={(e) => setCompletionNotes(e.target.value)}
                  disabled={isSubmittingReview}
                  placeholder="Tulis keterangan tambahan hasil pekerjaan..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              {/* Submit Button */}
              {(() => {
                const missingProof =
                  getTaskProofList(completingTask).length === 0;
                const missingChecklist = completingTask.checklists.some(
                  (c) => !c.isChecked
                );
                const missingDcc =
                  completingTask.taskType === "DCC" &&
                  completingDccStats !== null &&
                  (completingDccStats.uncounted > 0 ||
                    completingDccStats.invalid > 0);

                return (
                  <div className="space-y-2 pt-1">
                    {(missingDcc || missingChecklist || missingProof) && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                        Syarat sebelum kirim review:{" "}
                        {[
                          missingDcc && completingDccStats
                            ? `sisa ${completingDccStats.uncounted} SKU DCC belum diisi`
                            : null,
                          missingChecklist
                            ? "semua sub-checklist harus dicentang"
                            : null,
                          missingProof
                            ? "wajib unggah minimal 1 foto bukti"
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" • ")}
                      </div>
                    )}
                    <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                      <button
                        type="button"
                        onClick={() => setCompletingTaskId(null)}
                        disabled={
                          isSubmittingReview || isUploadingProof || isSavingDcc
                        }
                        className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Tutup
                      </button>
                      <button
                        type="submit"
                        disabled={
                          isSubmittingReview ||
                          isUploadingProof ||
                          isSavingDcc ||
                          missingProof ||
                          missingChecklist ||
                          missingDcc
                        }
                        className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isSubmittingReview ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Send className="h-4 w-4" />
                        )}
                        <span>Kirim untuk Review SPV</span>
                      </button>
                    </div>
                  </div>
                );
              })()}
            </form>
          </div>
        </div>
      )}

      {/* Modal Laporkan Kendala (BLOCKED) */}
      {blockingTask && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                Laporkan Kendala (BLOCKED)
              </h2>
              <button
                type="button"
                onClick={() => setBlockingTask(null)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-3 text-sm text-slate-600">
              Tugas:{" "}
              <span className="font-semibold text-slate-900">
                {blockingTask.title}
              </span>
            </p>

            {blockerError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{blockerError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitBlocker} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-800">
                  Catatan Kendala Lapangan (Wajib)
                </label>
                <textarea
                  rows={4}
                  required
                  value={blockerNotes}
                  onChange={(e) => setBlockerNotes(e.target.value)}
                  disabled={isSubmittingBlocker}
                  placeholder="Jelaskan kendala yang menghambat pengerjaan tugas..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setBlockingTask(null)}
                  disabled={isSubmittingBlocker}
                  className="min-h-[46px] flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingBlocker}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {isSubmittingBlocker && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  <span>Tandai BLOCKED</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Handover Shift */}
      {handoverTask && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                Handover / Oper Shift
              </h2>
              <button
                type="button"
                onClick={() => setHandoverTask(null)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-3 text-sm text-slate-600">
              Oper tugas{" "}
              <span className="font-semibold text-slate-900">
                {handoverTask.title}
              </span>{" "}
              ke rekan STAFF aktif di divisi{" "}
              <span className="font-semibold text-slate-900">
                {user.divisionName}
              </span>
              .
            </p>

            {handoverError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{handoverError}</span>
              </div>
            )}

            {colleagues.length === 0 ? (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                Belum ada rekan STAFF aktif lain pada divisi{" "}
                <strong>{user.divisionName}</strong> untuk menerima handover.
                Hubungi Leader/SPV jika perlu pengalihan tugas.
              </div>
            ) : (
              <form onSubmit={handleSubmitHandover} className="mt-4 space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-bold text-slate-800">
                    Pilih Rekan STAFF Penerima
                  </label>
                  <select
                    required
                    value={handoverTargetId}
                    onChange={(e) => setHandoverTargetId(e.target.value)}
                    disabled={isSubmittingHandover}
                    className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {colleagues.map((colleague) => (
                      <option key={colleague.id} value={colleague.id}>
                        {colleague.name} (@{colleague.username})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-bold text-slate-800">
                    Catatan Serah Terima (Wajib)
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={handoverNotes}
                    onChange={(e) => setHandoverNotes(e.target.value)}
                    disabled={isSubmittingHandover}
                    placeholder="Contoh: Shift 1 selesai, progres sudah 50%, lanjutkan cek area rak C."
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setHandoverTask(null)}
                    disabled={isSubmittingHandover}
                    className="min-h-[46px] flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingHandover}
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    {isSubmittingHandover && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    <span>Kirim Handover</span>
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
            className="relative max-h-[90vh] w-full max-w-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewPhotoUrl(null)}
              aria-label="Tutup preview foto"
              className="absolute -top-12 right-0 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
            >
              <X className="h-6 w-6" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewPhotoUrl}
              alt="Preview penuh bukti kerja"
              className="max-h-[82vh] w-full rounded-2xl bg-black object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}

