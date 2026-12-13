"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Loader2,
  Pencil,
  Play,
  Plus,
  Repeat,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { handleUnauthorizedResponse } from "@/lib/client-auth";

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
  division: { id: string; name: string };
  _count: { tasks: number };
}

interface GenerateSummary {
  totalTemplatesChecked: number;
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  failedDetails: { templateId: string; title: string; reason: string }[];
}

interface TemplatesClientProps {
  isAllDivisions: boolean;
  allowedDivisionId: string;
}

const PRIORITY_STYLES: Record<TemplateItem["defaultPriority"], string> = {
  HIGH: "bg-red-50 text-red-700 border-red-200",
  MEDIUM: "bg-amber-50 text-amber-800 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
};

const SCHEDULE_LABELS: Record<TemplateItem["scheduleType"], string> = {
  DAILY: "Harian (17:00)",
  SHIFT_1: "Shift 1 (15:00)",
  SHIFT_2: "Shift 2 (23:00)",
  WEEKLY: "Mingguan",
};

export function TemplatesClient({
  isAllDivisions,
  allowedDivisionId,
}: TemplatesClientProps) {
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [divisions, setDivisions] = useState<DivisionOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [generateSummary, setGenerateSummary] =
    useState<GenerateSummary | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  // Filters
  const [search, setSearch] = useState("");
  const [divisionFilter, setDivisionFilter] = useState(
    isAllDivisions ? "" : allowedDivisionId
  );
  const [scheduleFilter, setScheduleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<TemplateItem | null>(
    null
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [divisionId, setDivisionId] = useState(allowedDivisionId);
  const [defaultPriority, setDefaultPriority] = useState<
    "LOW" | "MEDIUM" | "HIGH"
  >("MEDIUM");
  const [scheduleType, setScheduleType] = useState<
    "DAILY" | "SHIFT_1" | "SHIFT_2" | "WEEKLY"
  >("DAILY");
  const [checklistItems, setChecklistItems] = useState<string[]>([]);
  const [newChecklistInput, setNewChecklistInput] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Delete Modal
  const [deletingTemplate, setDeletingTemplate] =
    useState<TemplateItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (divisionFilter) params.set("divisionId", divisionFilter);
      if (scheduleFilter) params.set("scheduleType", scheduleFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);

      const [tplRes, divRes] = await Promise.all([
        fetch(`/api/templates?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/divisions", { cache: "no-store" }),
      ]);
      if (handleUnauthorizedResponse(tplRes) || handleUnauthorizedResponse(divRes)) return;

      const tplData = await tplRes.json().catch(() => null);
      const divData = await divRes.json().catch(() => null);

      if (!tplRes.ok) {
        throw new Error(tplData?.error || "Gagal memuat template tugas rutin.");
      }
      if (!divRes.ok) {
        throw new Error(divData?.error || "Gagal memuat daftar divisi.");
      }

      setTemplates(tplData?.templates ?? []);
      setDivisions(divData?.divisions ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat data template."
      );
    } finally {
      setIsLoading(false);
    }
  }, [divisionFilter, scheduleFilter, statusFilter]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  function openCreateModal() {
    const defaultDiv =
      (!isAllDivisions ? allowedDivisionId : divisions[0]?.id) ||
      allowedDivisionId;
    setEditingTemplate(null);
    setTitle("");
    setDescription("");
    setDivisionId(defaultDiv);
    setDefaultPriority("MEDIUM");
    setScheduleType("DAILY");
    setChecklistItems([]);
    setNewChecklistInput("");
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(item: TemplateItem) {
    setEditingTemplate(item);
    setTitle(item.title);
    setDescription(item.description || "");
    setDivisionId(item.divisionId);
    setDefaultPriority(item.defaultPriority);
    setScheduleType(item.scheduleType);
    setChecklistItems([...item.checklistItems]);
    setNewChecklistInput("");
    setIsActive(item.isActive);
    setFormError(null);
    setModalOpen(true);
  }

  function handleAddChecklist() {
    const trimmed = newChecklistInput.trim();
    if (!trimmed) return;
    setChecklistItems((prev) => [...prev, trimmed]);
    setNewChecklistInput("");
  }

  function handleRemoveChecklist(index: number) {
    setChecklistItems((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setNotice(null);

    if (title.trim().length < 2) {
      setFormError("Judul template minimal 2 karakter.");
      return;
    }

    const mergedChecklist = newChecklistInput.trim()
      ? [...checklistItems, newChecklistInput.trim()]
      : checklistItems;
    const cleanedChecklist = mergedChecklist
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    setIsSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        divisionId,
        defaultPriority,
        scheduleType,
        checklistItems: cleanedChecklist,
        isActive,
      };

      const res = await fetch(
        editingTemplate
          ? `/api/templates/${editingTemplate.id}`
          : "/api/templates",
        {
          method: editingTemplate ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      if (handleUnauthorizedResponse(res)) return;

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || "Gagal menyimpan template.");
        setIsSaving(false);
        return;
      }

      setModalOpen(false);
      setNotice(
        editingTemplate
          ? `Template "${data.template.title}" berhasil diperbarui.`
          : `Template "${data.template.title}" berhasil ditambahkan.`
      );
      await fetchData();
    } catch {
      setFormError("Tidak dapat terhubung ke server.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    if (!deletingTemplate) return;
    setIsDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/templates/${deletingTemplate.id}`, {
        method: "DELETE",
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal menghapus template.");
        setDeletingTemplate(null);
        setIsDeleting(false);
        return;
      }
      const deletedTitle = deletingTemplate.title;
      setDeletingTemplate(null);
      setNotice(`Template "${deletedTitle}" berhasil dihapus.`);
      await fetchData();
    } catch {
      setError("Tidak dapat terhubung ke server saat menghapus template.");
      setDeletingTemplate(null);
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleGenerateToday() {
    setIsGenerating(true);
    setError(null);
    setNotice(null);
    setGenerateSummary(null);

    try {
      const body = divisionFilter ? { divisionId: divisionFilter } : {};
      const res = await fetch("/api/templates/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal meng-generate tugas rutin hari ini.");
        return;
      }

      setGenerateSummary(data);
      await fetchData();
    } catch {
      setError("Tidak dapat terhubung ke server saat generate tugas rutin.");
    } finally {
      setIsGenerating(false);
    }
  }

  const filteredTemplates = templates.filter((item) => {
    const kw = search.trim().toLowerCase();
    if (!kw) return true;
    return (
      item.title.toLowerCase().includes(kw) ||
      (item.description || "").toLowerCase().includes(kw)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Template Tugas Rutin
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Atur template tugas berulang (Harian / Shift / Mingguan) dan
            generate tugas hari ini secara idempoten.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleGenerateToday()}
            disabled={isGenerating}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            <span>
              {isGenerating
                ? "Meng-generate..."
                : "Generate Tugas Rutin Hari Ini"}
            </span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Template</span>
          </button>
        </div>
      </div>

      {generateSummary && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="flex items-center gap-2 font-bold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Hasil Generate Tugas Rutin Hari Ini
              </p>
              <p>
                Diperiksa:{" "}
                <strong>{generateSummary.totalTemplatesChecked}</strong>{" "}
                template aktif • Dibuat:{" "}
                <strong>{generateSummary.createdCount}</strong> tugas baru •
                Dilewati (sudah ada hari ini):{" "}
                <strong>{generateSummary.skippedCount}</strong>
                {generateSummary.failedCount > 0 && (
                  <>
                    {" "}
                    • Gagal: <strong>{generateSummary.failedCount}</strong>
                  </>
                )}
              </p>
              {generateSummary.failedDetails.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-xs text-amber-900">
                  {generateSummary.failedDetails.map((f) => (
                    <li key={f.templateId}>
                      {f.title}: {f.reason}
                    </li>
                  ))}
                </ul>
              )}
              {generateSummary.createdCount > 0 && (
                <div className="pt-1">
                  <Link
                    href="/dashboard/tasks"
                    className="text-xs font-semibold text-emerald-800 underline hover:text-emerald-950"
                  >
                    Lihat tugas yang baru dibuat di menu Tugas →
                  </Link>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setGenerateSummary(null)}
              className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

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
              placeholder="Cari judul template..."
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
            value={scheduleFilter}
            onChange={(e) => setScheduleFilter(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            <option value="">Semua Jadwal</option>
            <option value="DAILY">DAILY (Harian)</option>
            <option value="SHIFT_1">SHIFT_1</option>
            <option value="SHIFT_2">SHIFT_2</option>
            <option value="WEEKLY">WEEKLY (Mingguan)</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            <option value="all">Semua Status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
        </div>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-14 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <p className="text-sm font-medium">
              Memuat template tugas rutin...
            </p>
          </div>
        ) : filteredTemplates.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
              <Repeat className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-800">
              Belum ada template tugas rutin
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Buat template tugas rutin agar tugas harian/shift dapat digenerate
              dengan satu klik.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Template &amp; Checklist</th>
                  <th className="px-4 py-3">Divisi</th>
                  <th className="px-4 py-3">Jadwal</th>
                  <th className="px-4 py-3">Prioritas</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredTemplates.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="max-w-sm px-4 py-3.5">
                      <p className="font-semibold text-slate-900">
                        {item.title}
                      </p>
                      {item.description && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                          {item.description}
                        </p>
                      )}
                      {item.checklistItems.length > 0 && (
                        <p className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          <CheckSquare className="h-3 w-3" />
                          {item.checklistItems.length} item checklist
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-slate-700">
                      {item.division.name}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold text-slate-700">
                      {SCHEDULE_LABELS[item.scheduleType]}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${PRIORITY_STYLES[item.defaultPriority]}`}
                      >
                        {item.defaultPriority}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          item.isActive
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {item.isActive ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingTemplate(item)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Create / Edit Template */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editingTemplate
                  ? "Edit Template Tugas Rutin"
                  : "Tambah Template Tugas Rutin"}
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
                  Judul Template
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={isSaving}
                  placeholder="Contoh: Pengecekan Suhu Cold Storage"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Deskripsi / SOP Singkat (opsional)
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isSaving}
                  placeholder="Instruksi standar yang ikut disalin saat tugas digenerate..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Divisi
                  </label>
                  <select
                    value={divisionId}
                    onChange={(e) => setDivisionId(e.target.value)}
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
                    Tipe Jadwal
                  </label>
                  <select
                    value={scheduleType}
                    onChange={(e) =>
                      setScheduleType(
                        e.target.value as
                          | "DAILY"
                          | "SHIFT_1"
                          | "SHIFT_2"
                          | "WEEKLY"
                      )
                    }
                    disabled={isSaving}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="DAILY">DAILY (Harian)</option>
                    <option value="SHIFT_1">SHIFT_1</option>
                    <option value="SHIFT_2">SHIFT_2</option>
                    <option value="WEEKLY">WEEKLY (Mingguan)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Prioritas Default
                  </label>
                  <select
                    value={defaultPriority}
                    onChange={(e) =>
                      setDefaultPriority(
                        e.target.value as "LOW" | "MEDIUM" | "HIGH"
                      )
                    }
                    disabled={isSaving}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                  </select>
                </div>
              </div>

              {/* Checklist Builder */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <label className="block text-sm font-semibold text-slate-800">
                  Daftar Sub-Checklist Default
                </label>
                <p className="mt-0.5 text-xs text-slate-500">
                  Item checklist akan disalin otomatis menjadi TaskChecklist
                  saat tugas rutin digenerate.
                </p>

                <div className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={newChecklistInput}
                    onChange={(e) => setNewChecklistInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddChecklist();
                      }
                    }}
                    disabled={isSaving}
                    placeholder="Tambah langkah checklist lalu tekan Enter..."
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

                {checklistItems.length > 0 && (
                  <ul className="mt-3 space-y-2">
                    {checklistItems.map((label, idx) => (
                      <li
                        key={idx}
                        className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                      >
                        <input
                          type="text"
                          value={label}
                          onChange={(e) =>
                            setChecklistItems((prev) =>
                              prev.map((c, i) =>
                                i === idx ? e.target.value : c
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

              <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  disabled={isSaving}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>Template Aktif (ikut dalam Generate Tugas Rutin)</span>
              </label>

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
                  <span>
                    {editingTemplate ? "Simpan Perubahan" : "Simpan Template"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Confirm Delete */}
      {deletingTemplate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">
              Hapus Template Rutin?
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Anda yakin ingin menghapus template{" "}
              <span className="font-semibold text-slate-900">
                {deletingTemplate.title}
              </span>
              ? Tugas yang sudah pernah digenerate sebelumnya tetap aman di
              daftar tugas.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingTemplate(null)}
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
    </div>
  );
}

