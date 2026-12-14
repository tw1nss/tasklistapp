"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

interface DivisionOption {
  id: string;
  name: string;
}

interface UserOption {
  id: string;
  name: string;
  username: string;
  role: "LEADER_SPV" | "STAFF";
  divisionId: string;
  isActive: boolean;
}

interface TaskChecklistItem {
  id?: string;
  label: string;
  isChecked?: boolean;
}

interface TaskItem {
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
  createdBy: string;
  updatedBy: string | null;
  isOverdue: boolean;
  division: { id: string; name: string };
  assignee: {
    id: string;
    name: string;
    username: string;
    role: string;
    isActive: boolean;
  };
  template: {
    id: string;
    title: string;
    scheduleType: string;
  } | null;
  checklists: Array<{ id: string; label: string; isChecked: boolean }>;
}

interface TasksManagerProps {
  hasAllAccess: boolean;
  scopedDivisionId: string | null;
}

const PRIORITY_STYLES: Record<TaskItem["priority"], string> = {
  HIGH: "bg-red-100 text-red-800",
  MEDIUM: "bg-amber-100 text-amber-800",
  LOW: "bg-slate-200 text-slate-700",
};

const STATUS_STYLES: Record<TaskItem["status"], string> = {
  PENDING: "bg-slate-200 text-slate-700",
  IN_PROGRESS: "bg-blue-100 text-blue-800",
  BLOCKED: "bg-red-100 text-red-800",
  WAITING_REVIEW: "bg-amber-100 text-amber-800",
  REVISION: "bg-orange-100 text-orange-800",
  APPROVED: "bg-emerald-100 text-emerald-800",
};

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getDefaultDueInput(): string {
  const d = new Date();
  d.setHours(17, 0, 0, 0);
  if (d.getTime() < Date.now()) {
    d.setDate(d.getDate() + 1);
  }
  return toLocalDateTimeInputValue(d);
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function TasksManager({
  hasAllAccess,
  scopedDivisionId,
}: TasksManagerProps) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [divisions, setDivisions] = useState<DivisionOption[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filters
  const [filterDivision, setFilterDivision] = useState<string>(
    scopedDivisionId || "ALL"
  );
  const [filterStatus, setFilterStatus] = useState<string>("ALL");
  const [filterPriority, setFilterPriority] = useState<string>("ALL");
  const [search, setSearch] = useState("");

  // Modal state
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formDivisionId, setFormDivisionId] = useState("");
  const [formAssignedTo, setFormAssignedTo] = useState("");
  const [formPriority, setFormPriority] = useState<"LOW" | "MEDIUM" | "HIGH">(
    "MEDIUM"
  );
  const [formDueAt, setFormDueAt] = useState("");
  const [formChecklists, setFormChecklists] = useState<TaskChecklistItem[]>([]);
  const [newChecklistLabel, setNewChecklistLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadReferenceData = useCallback(async () => {
    const [divRes, userRes] = await Promise.all([
      fetch("/api/divisions", { cache: "no-store" }),
      fetch("/api/users?isActive=true", { cache: "no-store" }),
    ]);

    const [divData, userData] = await Promise.all([
      divRes.json().catch(() => null),
      userRes.json().catch(() => null),
    ]);

    if (!divRes.ok) {
      throw new Error(divData?.error || "Gagal memuat data divisi.");
    }
    if (!userRes.ok) {
      throw new Error(userData?.error || "Gagal memuat daftar PIC.");
    }

    setDivisions(
      Array.isArray(divData?.divisions)
        ? divData.divisions.map((d: DivisionOption) => ({
            id: d.id,
            name: d.name,
          }))
        : []
    );
    setUsers(Array.isArray(userData?.users) ? userData.users : []);
  }, []);

  const fetchTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (hasAllAccess && filterDivision !== "ALL") {
        params.set("divisionId", filterDivision);
      }
      if (filterStatus !== "ALL") {
        params.set("status", filterStatus);
      }
      if (filterPriority !== "ALL") {
        params.set("priority", filterPriority);
      }
      if (search.trim()) {
        params.set("search", search.trim());
      }

      const res = await fetch(`/api/tasks?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal memuat daftar tugas.");
      }
      setTasks(Array.isArray(data?.tasks) ? data.tasks : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat daftar tugas."
      );
    } finally {
      setLoading(false);
    }
  }, [filterDivision, filterPriority, filterStatus, hasAllAccess, search]);

  useEffect(() => {
    void loadReferenceData().catch((err) => {
      setError(
        err instanceof Error ? err.message : "Gagal memuat data referensi."
      );
    });
  }, [loadReferenceData]);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks]);

  const availableAssignees = useMemo(() => {
    return users.filter((u) => u.isActive && u.divisionId === formDivisionId);
  }, [users, formDivisionId]);

  function openCreateModal() {
    setError(null);
    setSuccess(null);
    setEditingTask(null);
    const defaultDiv = scopedDivisionId || divisions[0]?.id || "";
    const matchingUsers = users.filter(
      (u) => u.isActive && u.divisionId === defaultDiv
    );
    setFormTitle("");
    setFormDescription("");
    setFormDivisionId(defaultDiv);
    setFormAssignedTo(matchingUsers[0]?.id || "");
    setFormPriority("MEDIUM");
    setFormDueAt(getDefaultDueInput());
    setFormChecklists([]);
    setNewChecklistLabel("");
    setModalMode("create");
  }

  function openEditModal(task: TaskItem) {
    setError(null);
    setSuccess(null);
    setEditingTask(task);
    const matchingActive = users.filter(
      (u) => u.isActive && u.divisionId === task.divisionId
    );
    const hasCurrentAssignee = matchingActive.some(
      (u) => u.id === task.assignedTo
    );
    setFormTitle(task.title);
    setFormDescription(task.description || "");
    setFormDivisionId(task.divisionId);
    setFormAssignedTo(
      hasCurrentAssignee ? task.assignedTo : matchingActive[0]?.id || ""
    );
    setFormPriority(task.priority);
    setFormDueAt(toLocalDateTimeInputValue(new Date(task.dueAt)));
    setFormChecklists(
      task.checklists.map((c) => ({
        id: c.id,
        label: c.label,
        isChecked: c.isChecked,
      }))
    );
    setNewChecklistLabel("");
    setModalMode("edit");
  }

  function closeModal() {
    setModalMode(null);
    setEditingTask(null);
  }

  function handleDivisionChange(nextDivId: string) {
    setFormDivisionId(nextDivId);
    const matching = users.filter(
      (u) => u.isActive && u.divisionId === nextDivId
    );
    setFormAssignedTo(matching[0]?.id || "");
  }

  function addChecklistItem() {
    const label = newChecklistLabel.trim();
    if (!label) return;
    setFormChecklists((prev) => [...prev, { label }]);
    setNewChecklistLabel("");
  }

  function removeChecklistItem(index: number) {
    setFormChecklists((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (!formAssignedTo) {
      setError("Pilih PIC terlebih dahulu untuk divisi ini.");
      return;
    }

    const parsedDue = new Date(formDueAt);
    if (!formDueAt || Number.isNaN(parsedDue.getTime())) {
      setError("Deadline tidak valid.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: formTitle.trim(),
        description: formDescription.trim() || null,
        divisionId: formDivisionId,
        assignedTo: formAssignedTo,
        priority: formPriority,
        dueAt: parsedDue.toISOString(),
        checklists: formChecklists.map((item) =>
          item.id ? { id: item.id, label: item.label } : { label: item.label }
        ),
      };

      if (modalMode === "create") {
        const res = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "Gagal membuat tugas baru.");
        }
        setSuccess(`Tugas "${data.task.title}" berhasil dibuat.`);
      } else if (modalMode === "edit" && editingTask) {
        const res = await fetch(`/api/tasks/${editingTask.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "Gagal memperbarui tugas.");
        }
        setSuccess(`Tugas "${data.task.title}" berhasil diperbarui.`);
      }

      closeModal();
      await fetchTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan tugas.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(task: TaskItem) {
    setError(null);
    setSuccess(null);

    const confirmed = window.confirm(
      `Yakin ingin menghapus tugas "${task.title}"? Riwayat checklist dan audit log tugas ini juga akan terhapus.`
    );
    if (!confirmed) return;

    setDeletingId(task.id);
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal menghapus tugas.");
      }
      setSuccess(data?.message || `Tugas "${task.title}" berhasil dihapus.`);
      await fetchTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus tugas.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Manajemen Tugas
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Buat dan kelola tugas Ad-Hoc (penugasan PIC, prioritas, deadline,
            dan sub-checklist) serta pantau tugas rutin yang sudah di-generate.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>Buat Tugas Ad-Hoc</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {/* Filter Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul / deskripsi..."
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {hasAllAccess && (
            <select
              value={filterDivision}
              onChange={(e) => setFilterDivision(e.target.value)}
              className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="ALL">Semua Divisi</option>
              {divisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="ALL">Semua Status</option>
            <option value="PENDING">PENDING</option>
            <option value="IN_PROGRESS">IN_PROGRESS</option>
            <option value="BLOCKED">BLOCKED</option>
            <option value="WAITING_REVIEW">WAITING_REVIEW</option>
            <option value="REVISION">REVISION</option>
            <option value="APPROVED">APPROVED</option>
          </select>

          <select
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="ALL">Semua Prioritas</option>
            <option value="HIGH">HIGH</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="LOW">LOW</option>
          </select>
        </div>
      </section>

      {/* Task List Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Daftar Tugas ({tasks.length})
          </h2>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
            <span>Memuat daftar tugas...</span>
          </div>
        ) : tasks.length === 0 ? (
          <div className="py-12 text-center">
            <ClipboardList className="mx-auto mb-2.5 h-10 w-10 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">
              Belum ada tugas yang sesuai
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Buat tugas Ad-Hoc baru atau generate tugas rutin dari menu{" "}
              <Link
                href="/dashboard/templates"
                className="font-medium text-blue-600 hover:underline"
              >
                Template Rutin
              </Link>
              .
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Tugas &amp; Checklist</th>
                  <th className="px-5 py-3.5">Divisi &amp; PIC</th>
                  <th className="px-5 py-3.5">Prioritas</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Deadline</th>
                  <th className="px-5 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {tasks.map((task) => {
                  const isDeleting = deletingId === task.id;
                  const checkedCount = task.checklists.filter(
                    (c) => c.isChecked
                  ).length;

                  return (
                    <tr key={task.id} className="hover:bg-slate-50/80">
                      <td className="max-w-xs px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-slate-900">
                            {task.title}
                          </span>
                          {task.template && (
                            <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                              <CalendarClock className="h-3 w-3" />
                              {task.template.scheduleType}
                            </span>
                          )}
                        </div>
                        {task.description && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                            {task.description}
                          </p>
                        )}
                        {task.checklists.length > 0 && (
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                            <ListChecks className="h-3.5 w-3.5" />
                            <span>
                              {checkedCount}/{task.checklists.length} checklist
                            </span>
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-800">
                          {task.division.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          PIC: {task.assignee.name} (@{task.assignee.username})
                        </div>
                      </td>

                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            PRIORITY_STYLES[task.priority]
                          }`}
                        >
                          {task.priority}
                        </span>
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              STATUS_STYLES[task.status]
                            }`}
                          >
                            {task.status}
                          </span>
                          {task.isOverdue && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              <Clock className="h-3 w-3" />
                              OVERDUE
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-5 py-3.5 text-xs text-slate-600">
                        {formatDateTime(task.dueAt)}
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(task)}
                            disabled={isDeleting}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(task)}
                            disabled={isDeleting}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-60"
                          >
                            {isDeleting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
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

      {/* Modal Tambah / Edit Tugas */}
      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4">
          <div className="my-8 w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {modalMode === "create"
                  ? "Buat Tugas Ad-Hoc Baru"
                  : "Edit Detail Tugas"}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Judul Tugas *
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Contoh: Stock Opname Rak A1-A5"
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Deskripsi / Instruksi
                </label>
                <textarea
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Detail instruksi pengerjaan atau standar bukti kerja..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Divisi *
                  </label>
                  <select
                    required
                    value={formDivisionId}
                    onChange={(e) => handleDivisionChange(e.target.value)}
                    disabled={!hasAllAccess}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
                  >
                    {divisions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    PIC (Penanggung Jawab) *
                  </label>
                  <select
                    required
                    value={formAssignedTo}
                    onChange={(e) => setFormAssignedTo(e.target.value)}
                    disabled={availableAssignees.length === 0}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
                  >
                    {availableAssignees.length === 0 ? (
                      <option value="">
                        Belum ada user aktif di divisi ini
                      </option>
                    ) : (
                      availableAssignees.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} (@{u.username} - {u.role})
                        </option>
                      ))
                    )}
                  </select>
                  {availableAssignees.length === 0 && (
                    <p className="mt-1 text-xs text-amber-700">
                      Tambahkan akun user aktif pada divisi ini terlebih dahulu
                      di menu User.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Prioritas *
                  </label>
                  <select
                    value={formPriority}
                    onChange={(e) =>
                      setFormPriority(
                        e.target.value as "LOW" | "MEDIUM" | "HIGH"
                      )
                    }
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  >
                    <option value="LOW">LOW (Rendah)</option>
                    <option value="MEDIUM">MEDIUM (Sedang)</option>
                    <option value="HIGH">HIGH (Tinggi)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Deadline *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={formDueAt}
                    onChange={(e) => setFormDueAt(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
              </div>

              {/* Sub-checklist builder */}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Sub-Checklist Wajib Centang ({formChecklists.length})
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newChecklistLabel}
                    onChange={(e) => setNewChecklistLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addChecklistItem();
                      }
                    }}
                    placeholder="Tambah langkah checklist lalu tekan Tambah..."
                    className="min-h-[40px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                  <button
                    type="button"
                    onClick={addChecklistItem}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Tambah</span>
                  </button>
                </div>

                {formChecklists.length > 0 && (
                  <ul className="mt-2.5 space-y-1.5">
                    {formChecklists.map((item, index) => (
                      <li
                        key={item.id || `new-${index}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800"
                      >
                        <span className="truncate">
                          {index + 1}. {item.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeChecklistItem(index)}
                          aria-label="Hapus item checklist"
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={submitting}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting || availableAssignees.length === 0}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{submitting ? "Menyimpan..." : "Simpan Tugas"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
