"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ListChecks,
  Loader2,
  Pencil,
  Play,
  Plus,
  Power,
  Search,
  Trash2,
  X,
} from "lucide-react";

interface DivisionOption {
  id: string;
  name: string;
}

interface TemplateItem {
  id: string;
  title: string;
  description: string | null;
  divisionId: string;
  defaultPriority: "LOW" | "MEDIUM" | "HIGH";
  scheduleType: "DAILY" | "SHIFT_1" | "SHIFT_2" | "WEEKLY";
  checklistItems: string[];
  isActive: boolean;
  createdBy: string;
  updatedBy: string | null;
  generatedToday: boolean;
  division: {
    id: string;
    name: string;
  };
  _count: {
    tasks: number;
  };
}

interface GenerateResult {
  dateLabel: string;
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  message: string;
  failedTemplates: Array<{
    templateId: string;
    title: string;
    divisionName: string;
    reason: string;
  }>;
}

interface TemplatesManagerProps {
  hasAllAccess: boolean;
  scopedDivisionId: string | null;
}

const PRIORITY_STYLES: Record<TemplateItem["defaultPriority"], string> = {
  HIGH: "bg-red-100 text-red-800",
  MEDIUM: "bg-amber-100 text-amber-800",
  LOW: "bg-slate-200 text-slate-700",
};

const SCHEDULE_LABELS: Record<TemplateItem["scheduleType"], string> = {
  DAILY: "Harian (DAILY)",
  SHIFT_1: "Shift 1",
  SHIFT_2: "Shift 2",
  WEEKLY: "Mingguan (WEEKLY)",
};

export function TemplatesManager({
  hasAllAccess,
  scopedDivisionId,
}: TemplatesManagerProps) {
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [divisions, setDivisions] = useState<DivisionOption[]>([]);
  const [dateLabel, setDateLabel] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [generateReport, setGenerateReport] = useState<GenerateResult | null>(
    null
  );

  // Filters
  const [filterDivision, setFilterDivision] = useState<string>(
    scopedDivisionId || "ALL"
  );
  const [filterSchedule, setFilterSchedule] = useState<string>("ALL");
  const [search, setSearch] = useState("");

  // Modal state
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<TemplateItem | null>(
    null
  );
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formDivisionId, setFormDivisionId] = useState("");
  const [formPriority, setFormPriority] = useState<"LOW" | "MEDIUM" | "HIGH">(
    "MEDIUM"
  );
  const [formScheduleType, setFormScheduleType] = useState<
    "DAILY" | "SHIFT_1" | "SHIFT_2" | "WEEKLY"
  >("DAILY");
  const [formChecklists, setFormChecklists] = useState<string[]>([]);
  const [newChecklistLabel, setNewChecklistLabel] = useState("");
  const [formIsActive, setFormIsActive] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchDivisions = useCallback(async () => {
    const res = await fetch("/api/divisions", { cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(data?.error || "Gagal memuat daftar divisi.");
    }
    setDivisions(
      Array.isArray(data?.divisions)
        ? data.divisions.map((d: DivisionOption) => ({
            id: d.id,
            name: d.name,
          }))
        : []
    );
  }, []);

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (hasAllAccess && filterDivision !== "ALL") {
        params.set("divisionId", filterDivision);
      }
      if (filterSchedule !== "ALL") {
        params.set("scheduleType", filterSchedule);
      }
      if (search.trim()) {
        params.set("search", search.trim());
      }

      const res = await fetch(`/api/templates?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal memuat template tugas rutin.");
      }
      setTemplates(Array.isArray(data?.templates) ? data.templates : []);
      if (typeof data?.dateLabel === "string") {
        setDateLabel(data.dateLabel);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memuat daftar template rutin."
      );
    } finally {
      setLoading(false);
    }
  }, [filterDivision, filterSchedule, hasAllAccess, search]);

  useEffect(() => {
    void fetchDivisions().catch((err) => {
      setError(
        err instanceof Error ? err.message : "Gagal memuat daftar divisi."
      );
    });
  }, [fetchDivisions]);

  useEffect(() => {
    void fetchTemplates();
  }, [fetchTemplates]);

  function openCreateModal() {
    setError(null);
    setSuccess(null);
    setEditingTemplate(null);
    setFormTitle("");
    setFormDescription("");
    setFormDivisionId(scopedDivisionId || divisions[0]?.id || "");
    setFormPriority("MEDIUM");
    setFormScheduleType("DAILY");
    setFormChecklists([]);
    setNewChecklistLabel("");
    setFormIsActive(true);
    setModalMode("create");
  }

  function openEditModal(tpl: TemplateItem) {
    setError(null);
    setSuccess(null);
    setEditingTemplate(tpl);
    setFormTitle(tpl.title);
    setFormDescription(tpl.description || "");
    setFormDivisionId(tpl.divisionId);
    setFormPriority(tpl.defaultPriority);
    setFormScheduleType(tpl.scheduleType);
    setFormChecklists([...tpl.checklistItems]);
    setNewChecklistLabel("");
    setFormIsActive(tpl.isActive);
    setModalMode("edit");
  }

  function closeModal() {
    setModalMode(null);
    setEditingTemplate(null);
  }

  function addChecklistItem() {
    const label = newChecklistLabel.trim();
    if (!label) return;
    setFormChecklists((prev) => [...prev, label]);
    setNewChecklistLabel("");
  }

  function removeChecklistItem(index: number) {
    setFormChecklists((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const payload = {
        title: formTitle.trim(),
        description: formDescription.trim() || null,
        divisionId: formDivisionId,
        defaultPriority: formPriority,
        scheduleType: formScheduleType,
        checklistItems: formChecklists,
        isActive: formIsActive,
      };

      if (modalMode === "create") {
        const res = await fetch("/api/templates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "Gagal membuat template rutin.");
        }
        setSuccess(`Template "${data.template.title}" berhasil dibuat.`);
      } else if (modalMode === "edit" && editingTemplate) {
        const res = await fetch(`/api/templates/${editingTemplate.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "Gagal memperbarui template rutin.");
        }
        setSuccess(`Template "${data.template.title}" berhasil diperbarui.`);
      }

      closeModal();
      await fetchTemplates();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal menyimpan template rutin."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(tpl: TemplateItem) {
    setError(null);
    setSuccess(null);
    setTogglingId(tpl.id);
    try {
      const res = await fetch(`/api/templates/${tpl.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !tpl.isActive }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal mengubah status template.");
      }
      setSuccess(
        `Template "${tpl.title}" sekarang ${
          data.template.isActive ? "Aktif" : "Nonaktif"
        }.`
      );
      await fetchTemplates();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal mengubah status template."
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDelete(tpl: TemplateItem) {
    setError(null);
    setSuccess(null);

    const confirmed = window.confirm(
      `Yakin ingin menghapus template "${tpl.title}"? Tugas yang sudah pernah di-generate sebelumnya tetap tersimpan.`
    );
    if (!confirmed) return;

    setDeletingId(tpl.id);
    try {
      const res = await fetch(`/api/templates/${tpl.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal menghapus template.");
      }
      setSuccess(data?.message || `Template "${tpl.title}" berhasil dihapus.`);
      await fetchTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus template.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleGenerateToday() {
    setError(null);
    setSuccess(null);
    setGenerateReport(null);
    setGenerating(true);

    try {
      const payload: Record<string, string> = {};
      if (hasAllAccess && filterDivision !== "ALL") {
        payload.divisionId = filterDivision;
      }
      if (filterSchedule !== "ALL") {
        payload.scheduleType = filterSchedule;
      }

      const res = await fetch("/api/templates/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal menjalankan generator tugas rutin.");
      }

      setGenerateReport(data as GenerateResult);
      setSuccess(data?.message || "Generator tugas rutin selesai dijalankan.");
      await fetchTemplates();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal menjalankan generator tugas rutin."
      );
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Template Tugas Rutin
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola jadwal tugas berulang (DAILY, SHIFT_1, SHIFT_2, WEEKLY) dan
            generate tugas harian secara idempoten (anti duplikat).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleGenerateToday()}
            disabled={generating}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            <span>
              {generating ? "Meng-generate..." : "Generate Tugas Rutin Hari Ini"}
            </span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Template</span>
          </button>
        </div>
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
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div className="space-y-1.5">
              <p className="font-medium">{success}</p>
              {generateReport && generateReport.createdCount > 0 && (
                <p className="text-xs text-emerald-800">
                  Lihat tugas yang baru dibuat di menu{" "}
                  <Link
                    href="/dashboard/tasks"
                    className="font-semibold underline"
                  >
                    Manajemen Tugas
                  </Link>
                  .
                </p>
              )}
              {generateReport && generateReport.failedTemplates.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-amber-800">
                  {generateReport.failedTemplates.map((item) => (
                    <li key={item.templateId}>
                      <span className="font-semibold">{item.title}</span> (
                      {item.divisionName}): {item.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul template..."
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
            value={filterSchedule}
            onChange={(e) => setFilterSchedule(e.target.value)}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="ALL">Semua Jadwal</option>
            <option value="DAILY">DAILY (Harian)</option>
            <option value="SHIFT_1">SHIFT_1</option>
            <option value="SHIFT_2">SHIFT_2</option>
            <option value="WEEKLY">WEEKLY (Mingguan)</option>
          </select>
        </div>
      </section>

      {/* Templates Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Daftar Template Rutin ({templates.length})
          </h2>
          {dateLabel && (
            <span className="text-xs text-slate-500">
              Tanggal hari ini (WIB):{" "}
              <strong className="text-slate-700">{dateLabel}</strong>
            </span>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
            <span>Memuat template tugas rutin...</span>
          </div>
        ) : templates.length === 0 ? (
          <div className="py-12 text-center">
            <CalendarClock className="mx-auto mb-2.5 h-10 w-10 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">
              Belum ada template tugas rutin
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tambahkan template tugas harian/shift/mingguan agar dapat
              di-generate otomatis setiap hari.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Template &amp; Checklist</th>
                  <th className="px-5 py-3.5">Divisi</th>
                  <th className="px-5 py-3.5">Jadwal &amp; Prioritas</th>
                  <th className="px-5 py-3.5">Status Hari Ini</th>
                  <th className="px-5 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {templates.map((tpl) => {
                  const isToggling = togglingId === tpl.id;
                  const isDeleting = deletingId === tpl.id;

                  return (
                    <tr key={tpl.id} className="hover:bg-slate-50/80">
                      <td className="max-w-xs px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-900">
                            {tpl.title}
                          </span>
                          {!tpl.isActive && (
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                              Nonaktif
                            </span>
                          )}
                        </div>
                        {tpl.description && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                            {tpl.description}
                          </p>
                        )}
                        {tpl.checklistItems.length > 0 && (
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                            <ListChecks className="h-3.5 w-3.5" />
                            <span>
                              {tpl.checklistItems.length} item checklist
                            </span>
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-3.5 text-slate-700">
                        {tpl.division.name}
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                            {SCHEDULE_LABELS[tpl.scheduleType]}
                          </span>
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              PRIORITY_STYLES[tpl.defaultPriority]
                            }`}
                          >
                            {tpl.defaultPriority}
                          </span>
                        </div>
                      </td>

                      <td className="px-5 py-3.5">
                        {!tpl.isActive ? (
                          <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">
                            Template Nonaktif
                          </span>
                        ) : tpl.generatedToday ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Sudah Di-generate
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                            Belum Di-generate
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(tpl)}
                            disabled={isDeleting}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleToggleActive(tpl)}
                            disabled={isToggling || isDeleting}
                            className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium disabled:opacity-60 ${
                              tpl.isActive
                                ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            }`}
                          >
                            {isToggling ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Power className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {tpl.isActive ? "Nonaktifkan" : "Aktifkan"}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleDelete(tpl)}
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

      {/* Modal Tambah / Edit Template */}
      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4">
          <div className="my-8 w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {modalMode === "create"
                  ? "Tambah Template Tugas Rutin"
                  : "Edit Template Tugas Rutin"}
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
                  Judul Template *
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Contoh: Cek Kebersihan & Suhu Gudang Pagi"
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Deskripsi / SOP Singkat
                </label>
                <textarea
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Panduan singkat pengerjaan tugas rutin..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Divisi *
                  </label>
                  <select
                    required
                    value={formDivisionId}
                    onChange={(e) => setFormDivisionId(e.target.value)}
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
                    Jadwal Rutin *
                  </label>
                  <select
                    value={formScheduleType}
                    onChange={(e) =>
                      setFormScheduleType(
                        e.target.value as
                          | "DAILY"
                          | "SHIFT_1"
                          | "SHIFT_2"
                          | "WEEKLY"
                      )
                    }
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  >
                    <option value="DAILY">DAILY (Harian)</option>
                    <option value="SHIFT_1">SHIFT_1 (Deadline 15:00 WIB)</option>
                    <option value="SHIFT_2">SHIFT_2 (Deadline 23:00 WIB)</option>
                    <option value="WEEKLY">WEEKLY (Mingguan)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Prioritas Default *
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
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                  </select>
                </div>
              </div>

              {/* Checklist Builder */}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Checklist Bawaan ({formChecklists.length})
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
                    placeholder="Contoh: Catat suhu ruang pendingin..."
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
                    {formChecklists.map((label, index) => (
                      <li
                        key={`${label}-${index}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800"
                      >
                        <span className="truncate">
                          {index + 1}. {label}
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

              <label className="flex items-center gap-2.5 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={formIsActive}
                  onChange={(e) => setFormIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>
                  Template aktif (diikutkan saat Generate Tugas Rutin Hari Ini)
                </span>
              </label>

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
                  disabled={submitting}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {submitting ? "Menyimpan..." : "Simpan Template"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
