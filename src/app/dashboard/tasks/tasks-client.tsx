"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  History,
  Loader2,
  Pencil,
  Plus,
  Repeat,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { TaskAuditDrawer } from "@/components/task-audit-drawer";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import { formatRoleLabel, type UserRole } from "@/lib/constants";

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

interface ChecklistItem {
  id?: string;
  label: string;
  isChecked?: boolean;
}

interface TaskItem {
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
  division: { id: string; name: string };
  assignee: {
    id: string;
    name: string;
    username: string;
    role: string;
    isActive: boolean;
  };
  template: { id: string; title: string; scheduleType: string } | null;
  checklists: { id: string; label: string; isChecked: boolean }[];
  _count?: {
    auditLogs: number;
    dccItems?: number;
  };
}

interface TasksClientProps {
  isAllDivisions: boolean;
  allowedDivisionId: string;
}

const PRIORITY_STYLES: Record<TaskItem["priority"], string> = {
  HIGH: "bg-red-50 text-red-700 border-red-200",
  MEDIUM: "bg-amber-50 text-amber-800 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
};

const STATUS_STYLES: Record<TaskItem["status"], string> = {
  PENDING: "bg-slate-100 text-slate-700",
  IN_PROGRESS: "bg-blue-50 text-blue-700",
  BLOCKED: "bg-red-100 text-red-800",
  WAITING_REVIEW: "bg-purple-50 text-purple-700",
  REVISION: "bg-amber-100 text-amber-800",
  APPROVED: "bg-emerald-50 text-emerald-700",
};

function toDateTimeLocalValue(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultDueAtLocal(): string {
  const d = new Date();
  d.setHours(17, 0, 0, 0);
  if (d.getTime() < Date.now()) {
    d.setDate(d.getDate() + 1);
  }
  return toDateTimeLocalValue(d.toISOString());
}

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

export function TasksClient({
  isAllDivisions,
  allowedDivisionId,
}: TasksClientProps) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [divisions, setDivisions] = useState<DivisionOption[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [divisionFilter, setDivisionFilter] = useState(
    isAllDivisions ? "" : allowedDivisionId
  );
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");

  // Modal Create / Edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [divisionId, setDivisionId] = useState(allowedDivisionId);
  const [assignedTo, setAssignedTo] = useState("");
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH">("MEDIUM");
  const [dueAt, setDueAt] = useState(defaultDueAtLocal());
  const [checklists, setChecklists] = useState<ChecklistItem[]>([]);
  const [newChecklistLabel, setNewChecklistLabel] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Delete Modal & Bulk Delete
  const [deletingTask, setDeletingTask] = useState<TaskItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(
    () => new Set()
  );
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  // Audit Log Drawer
  const [auditTaskId, setAuditTaskId] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("taskType", "GENERAL");
      if (divisionFilter) params.set("divisionId", divisionFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (priorityFilter) params.set("priority", priorityFilter);

      const [tasksRes, divRes, usersRes] = await Promise.all([
        fetch(`/api/tasks?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/divisions", { cache: "no-store" }),
        fetch("/api/users?status=active", { cache: "no-store" }),
      ]);
      if (
        handleUnauthorizedResponse(tasksRes) ||
        handleUnauthorizedResponse(divRes) ||
        handleUnauthorizedResponse(usersRes)
      ) {
        return;
      }

      const tasksData = await tasksRes.json().catch(() => null);
      const divData = await divRes.json().catch(() => null);
      const usersData = await usersRes.json().catch(() => null);

      if (!tasksRes.ok) {
        throw new Error(tasksData?.error || "Gagal memuat daftar tugas.");
      }
      if (!divRes.ok) {
        throw new Error(divData?.error || "Gagal memuat daftar divisi.");
      }
      if (!usersRes.ok) {
        throw new Error(usersData?.error || "Gagal memuat daftar user.");
      }

      const nextTasks: TaskItem[] = tasksData?.tasks ?? [];
      setTasks(nextTasks);
      setDivisions(divData?.divisions ?? []);
      setUsers(usersData?.users ?? []);
      const validIds = new Set(nextTasks.map((t) => t.id));
      setSelectedTaskIds((prev) => {
        const next = new Set<string>();
        for (const id of prev) {
          if (validIds.has(id)) next.add(id);
        }
        return next;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat data tugas."
      );
    } finally {
      setIsLoading(false);
    }
  }, [divisionFilter, statusFilter, priorityFilter]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const eligibleUsers = useMemo(
    () =>
      users.filter((u) => u.isActive && u.divisionId === divisionId),
    [users, divisionId]
  );

  function openCreateModal() {
    const initialDiv =
      (!isAllDivisions ? allowedDivisionId : divisions[0]?.id) ||
      allowedDivisionId;
    const initialCandidates = users.filter(
      (u) => u.isActive && u.divisionId === initialDiv
    );
    const defaultPic =
      initialCandidates.find((u) => u.role === "STAFF")?.id ||
      initialCandidates[0]?.id ||
      "";

    setEditingTask(null);
    setTitle("");
    setDescription("");
    setDivisionId(initialDiv);
    setAssignedTo(defaultPic);
    setPriority("MEDIUM");
    setDueAt(defaultDueAtLocal());
    setChecklists([]);
    setNewChecklistLabel("");
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(task: TaskItem) {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description || "");
    setDivisionId(task.divisionId);
    setAssignedTo(task.assignedTo);
    setPriority(task.priority);
    setDueAt(toDateTimeLocalValue(task.dueAt));
    setChecklists(
      task.checklists.map((c) => ({
        id: c.id,
        label: c.label,
        isChecked: c.isChecked,
      }))
    );
    setNewChecklistLabel("");
    setFormError(null);
    setModalOpen(true);
  }

  function handleDivisionChange(nextDivId: string) {
    setDivisionId(nextDivId);
    const candidates = users.filter(
      (u) => u.isActive && u.divisionId === nextDivId
    );
    const stillValid = candidates.some((u) => u.id === assignedTo);
    if (!stillValid) {
      setAssignedTo(
        candidates.find((u) => u.role === "STAFF")?.id ||
          candidates[0]?.id ||
          ""
      );
    }
  }

  function handleAddChecklist() {
    const trimmed = newChecklistLabel.trim();
    if (!trimmed) return;
    setChecklists((prev) => [...prev, { label: trimmed }]);
    setNewChecklistLabel("");
  }

  function handleRemoveChecklist(index: number) {
    setChecklists((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setNotice(null);

    if (title.trim().length < 2) {
      setFormError("Judul tugas minimal 2 karakter.");
      return;
    }
    if (!assignedTo) {
      setFormError("PIC wajib dipilih (pastikan ada user aktif di divisi ini).");
      return;
    }
    if (!dueAt) {
      setFormError("Deadline wajib diisi.");
      return;
    }

    // Sertakan input checklist yang belum sempat diklik Tambah jika terisi
    const finalChecklist = newChecklistLabel.trim()
      ? [...checklists, { label: newChecklistLabel.trim() }]
      : checklists;

    const cleanedChecklist = finalChecklist
      .map((item) => ({ ...item, label: item.label.trim() }))
      .filter((item) => item.label.length > 0);

    setIsSaving(true);
    try {
      const isoDueAt = new Date(dueAt).toISOString();
      const payload = editingTask
        ? {
            title: title.trim(),
            description: description.trim() || null,
            divisionId,
            assignedTo,
            priority,
            dueAt: isoDueAt,
            checklistItems: cleanedChecklist.map((item) => ({
              ...(item.id ? { id: item.id } : {}),
              label: item.label,
              isChecked: Boolean(item.isChecked),
            })),
          }
        : {
            title: title.trim(),
            description: description.trim() || null,
            divisionId,
            assignedTo,
            priority,
            dueAt: isoDueAt,
            checklistItems: cleanedChecklist.map((item) => item.label),
          };

      const res = await fetch(
        editingTask ? `/api/tasks/${editingTask.id}` : "/api/tasks",
        {
          method: editingTask ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      if (handleUnauthorizedResponse(res)) return;

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || "Gagal menyimpan tugas.");
        setIsSaving(false);
        return;
      }

      setModalOpen(false);
      setNotice(
        editingTask
          ? `Tugas "${data.task.title}" berhasil diperbarui.`
          : `Tugas "${data.task.title}" berhasil dibuat.`
      );
      await fetchData();
    } catch {
      setFormError("Tidak dapat terhubung ke server.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    if (!deletingTask) return;
    setIsDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/tasks/${deletingTask.id}`, {
        method: "DELETE",
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal menghapus tugas.");
        setDeletingTask(null);
        setIsDeleting(false);
        return;
      }
      const deletedTitle = deletingTask.title;
      setDeletingTask(null);
      setNotice(`Tugas "${deletedTitle}" berhasil dihapus.`);
      await fetchData();
    } catch {
      setError("Tidak dapat terhubung ke server saat menghapus tugas.");
      setDeletingTask(null);
    } finally {
      setIsDeleting(false);
    }
  }

  const filteredTasks = tasks.filter((task) => {
    const kw = search.trim().toLowerCase();
    if (!kw) return true;
    return (
      task.title.toLowerCase().includes(kw) ||
      (task.description || "").toLowerCase().includes(kw) ||
      task.assignee.name.toLowerCase().includes(kw)
    );
  });

  const allVisibleSelected =
    filteredTasks.length > 0 &&
    filteredTasks.every((t) => selectedTaskIds.has(t.id));

  function toggleSelectAll() {
    if (allVisibleSelected) {
      setSelectedTaskIds(new Set());
    } else {
      setSelectedTaskIds(new Set(filteredTasks.map((t) => t.id)));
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

  async function handleBulkDelete() {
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
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal menghapus tugas terpilih.");
        setConfirmBulkDelete(false);
        return;
      }
      setConfirmBulkDelete(false);
      setSelectedTaskIds(new Set());
      setNotice(`${data?.deletedCount ?? ids.length} tugas berhasil dihapus.`);
      await fetchData();
    } catch {
      setError("Tidak dapat terhubung ke server saat menghapus tugas massal.");
      setConfirmBulkDelete(false);
    } finally {
      setIsBulkDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Manajemen Tugas Reguler
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola penugasan Ad-Hoc dan tugas rutin non-DCC. Untuk daftar tugas
            cycle count, buka menu{" "}
            <Link
              href="/dashboard/dcc/tasks"
              className="font-semibold text-teal-700 underline hover:text-teal-800"
            >
              Tugas DCC
            </Link>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Buat Tugas Ad-Hoc</span>
          </button>
        </div>
      </div>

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

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="grid gap-3 border-b border-slate-200 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul, deskripsi, PIC..."
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white py-2 pl-10 pr-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {isAllDivisions && (
            <select
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">Semua Divisi</option>
              {divisions.map((div) => (
                <option key={div.id} value={div.id}>
                  {div.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            <option value="">Semua Status</option>
            <option value="PENDING">PENDING</option>
            <option value="IN_PROGRESS">IN_PROGRESS</option>
            <option value="BLOCKED">BLOCKED</option>
            <option value="WAITING_REVIEW">WAITING_REVIEW</option>
            <option value="REVISION">REVISION</option>
            <option value="APPROVED">APPROVED</option>
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            <option value="">Semua Prioritas</option>
            <option value="HIGH">HIGH</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="LOW">LOW</option>
          </select>
        </div>

        {selectedTaskIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-4 py-2.5">
            <span className="text-xs font-extrabold text-red-900">
              {selectedTaskIds.size} tugas dipilih
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedTaskIds(new Set())}
                className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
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
          </div>
        )}

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-14 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <p className="text-sm font-medium">Memuat daftar tugas...</p>
          </div>
        ) : filteredTasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
              <ClipboardList className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-800">
              Belum ada tugas yang ditampilkan
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Buat tugas Ad-Hoc baru atau generate tugas rutin dari halaman
              Template Rutin.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="w-11 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      aria-label="Pilih semua tugas"
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                  </th>
                  <th className="px-4 py-3">Tugas</th>
                  <th className="px-4 py-3">Divisi &amp; PIC</th>
                  <th className="px-4 py-3">Prioritas</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Deadline</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredTasks.map((task) => {
                  const checkedCount = task.checklists.filter(
                    (c) => c.isChecked
                  ).length;
                  const isSelected = selectedTaskIds.has(task.id);

                  return (
                    <tr
                      key={task.id}
                      className={`hover:bg-slate-50/70 ${
                        isSelected ? "bg-red-50/40" : ""
                      }`}
                    >
                      <td className="px-4 py-3.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectTask(task.id)}
                          aria-label={`Pilih tugas ${task.title}`}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                      </td>
                      <td className="max-w-xs px-4 py-3.5">
                        <div className="flex items-start gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900">
                              {task.title}
                            </p>
                            {task.description && (
                              <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                                {task.description}
                              </p>
                            )}
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500">
                              {task.template && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-emerald-700">
                                  <Repeat className="h-3 w-3" />
                                  Rutin ({task.template.scheduleType})
                                </span>
                              )}
                              {task.checklists.length > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                                  <CheckSquare className="h-3 w-3" />
                                  {checkedCount}/{task.checklists.length}{" "}
                                  checklist
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-800">
                          {task.assignee.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {task.division.name} • @{task.assignee.username}
                        </p>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${PRIORITY_STYLES[task.priority]}`}
                        >
                          {task.priority}
                        </span>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[task.status]}`}
                          >
                            {task.status}
                          </span>
                          {task.isOverdue && (
                            <span className="inline-flex rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                              OVERDUE
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                          <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                          <span>{formatDeadline(task.dueAt)}</span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setAuditTaskId(task.id)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            <History className="h-3.5 w-3.5" />
                            <span>Riwayat</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(task)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingTask(task)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Create / Edit Task */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editingTask ? "Edit Tugas" : "Buat Tugas Ad-Hoc Baru"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Judul Tugas
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={isSaving}
                  placeholder="Contoh: Cek stok gudang area B"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Deskripsi / Instruksi (opsional)
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isSaving}
                  placeholder="Detail instruksi pengerjaan tugas..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Divisi
                  </label>
                  <select
                    value={divisionId}
                    onChange={(e) => handleDivisionChange(e.target.value)}
                    disabled={isSaving || !isAllDivisions}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  >
                    {divisions.map((div) => (
                      <option key={div.id} value={div.id}>
                        {div.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    PIC (Ditugaskan ke)
                  </label>
                  <select
                    value={assignedTo}
                    onChange={(e) => setAssignedTo(e.target.value)}
                    disabled={isSaving || eligibleUsers.length === 0}
                    required
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  >
                    {eligibleUsers.length === 0 ? (
                      <option value="">
                        Tidak ada user aktif di divisi ini
                      </option>
                    ) : (
                      eligibleUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({formatRoleLabel(u.role)})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Prioritas
                  </label>
                  <select
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as "LOW" | "MEDIUM" | "HIGH")
                    }
                    disabled={isSaving}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Deadline
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={dueAt}
                    onChange={(e) => setDueAt(e.target.value)}
                    disabled={isSaving}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Sub-Checklist Builder */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <label className="block text-sm font-semibold text-slate-800">
                  Sub-Checklist Pengerjaan (opsional)
                </label>
                <p className="mt-0.5 text-xs text-slate-500">
                  Staff wajib mencentang seluruh item checklist sebelum mengirim
                  bukti selesai.
                </p>

                <div className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={newChecklistLabel}
                    onChange={(e) => setNewChecklistLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddChecklist();
                      }
                    }}
                    disabled={isSaving}
                    placeholder="Tambah item checklist lalu tekan Enter..."
                    className="min-h-[42px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddChecklist}
                    disabled={isSaving}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Tambah</span>
                  </button>
                </div>

                {checklists.length > 0 && (
                  <ul className="mt-3 space-y-2">
                    {checklists.map((item, idx) => (
                      <li
                        key={item.id ?? `new-${idx}`}
                        className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                      >
                        <input
                          type="text"
                          value={item.label}
                          onChange={(e) =>
                            setChecklists((prev) =>
                              prev.map((c, i) =>
                                i === idx ? { ...c, label: e.target.value } : c
                              )
                            )
                          }
                          disabled={isSaving}
                          className="flex-1 text-sm text-slate-800 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveChecklist(idx)}
                          aria-label="Hapus item checklist"
                          className="rounded-lg p-1 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={isSaving}
                  className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{editingTask ? "Simpan Perubahan" : "Buat Tugas"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Confirm Delete */}
      {deletingTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">Hapus Tugas?</h2>
            <p className="mt-2 text-sm text-slate-600">
              Anda yakin ingin menghapus tugas{" "}
              <span className="font-semibold text-slate-900">
                {deletingTask.title}
              </span>
              ? Seluruh checklist terkait juga akan terhapus.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingTask(null)}
                disabled={isDeleting}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={isDeleting}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {isDeleting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Ya, Hapus</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal Confirm Bulk Delete */}
      {confirmBulkDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">
              Hapus {selectedTaskIds.size} Tugas Terpilih?
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Seluruh checklist dan foto bukti kerja dari tugas yang dicentang
              akan ikut terhapus secara permanen.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(false)}
                disabled={isBulkDeleting}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleBulkDelete()}
                disabled={isBulkDeleting}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {isBulkDeleting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Ya, Hapus ({selectedTaskIds.size})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <TaskAuditDrawer
        taskId={auditTaskId}
        onClose={() => setAuditTaskId(null)}
      />
    </div>
  );
}

