"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { handleUnauthorizedResponse } from "@/lib/client-auth";

interface DivisionItem {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  _count: {
    users: number;
    tasks: number;
    taskTemplates: number;
  };
}

export function DivisionsClient() {
  const [divisions, setDivisions] = useState<DivisionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DivisionItem | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [deletingItem, setDeletingItem] = useState<DivisionItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchDivisions = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/divisions?manage=1", { cache: "no-store" });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal memuat daftar divisi.");
      }
      setDivisions(data?.divisions ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat daftar divisi."
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDivisions();
  }, [fetchDivisions]);

  function openCreateModal() {
    setEditing(null);
    setNameInput("");
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(item: DivisionItem) {
    setEditing(item);
    setNameInput(item.name);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setNotice(null);

    const trimmed = nameInput.trim();
    if (trimmed.length < 2) {
      setFormError("Nama divisi minimal 2 karakter.");
      return;
    }

    setIsSaving(true);
    try {
      const url = editing ? `/api/divisions/${editing.id}` : "/api/divisions";
      const method = editing ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      if (handleUnauthorizedResponse(res)) return;

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || "Gagal menyimpan divisi.");
        setIsSaving(false);
        return;
      }

      setModalOpen(false);
      setNotice(
        editing
          ? `Divisi "${trimmed}" berhasil diperbarui.`
          : `Divisi "${trimmed}" berhasil ditambahkan.`
      );
      await fetchDivisions();
    } catch {
      setFormError("Tidak dapat terhubung ke server.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    if (!deletingItem) return;
    setIsDeleting(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(`/api/divisions/${deletingItem.id}`, {
        method: "DELETE",
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal menghapus divisi.");
        setDeletingItem(null);
        setIsDeleting(false);
        return;
      }

      const deletedName = deletingItem.name;
      setDeletingItem(null);
      setNotice(`Divisi "${deletedName}" berhasil dihapus.`);
      await fetchDivisions();
    } catch {
      setError("Tidak dapat terhubung ke server saat menghapus divisi.");
      setDeletingItem(null);
    } finally {
      setIsDeleting(false);
    }
  }

  const filteredDivisions = divisions.filter((item) =>
    item.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Manajemen Divisi
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola daftar divisi operasional (khusus Leader/SPV dengan akses
            ALL).
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Divisi</span>
        </button>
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
            onClick={() => void fetchDivisions()}
            className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Muat Ulang
          </button>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama divisi..."
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white py-2 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
        </div>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-14 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <p className="text-sm font-medium">Memuat daftar divisi...</p>
          </div>
        ) : filteredDivisions.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
              <Building2 className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-800">
              {search.trim()
                ? "Divisi tidak ditemukan"
                : "Belum ada data divisi"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {search.trim()
                ? "Coba ubah kata kunci pencarian Anda."
                : 'Klik tombol "Tambah Divisi" untuk membuat divisi baru.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Nama Divisi</th>
                  <th className="px-4 py-3 text-center">Jumlah User</th>
                  <th className="px-4 py-3 text-center">Jumlah Tugas</th>
                  <th className="px-4 py-3 text-center">Template Rutin</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredDivisions.map((item) => {
                  const hasLinks =
                    item._count.users +
                      item._count.tasks +
                      item._count.taskTemplates >
                    0;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                            <Building2 className="h-4 w-4" />
                          </span>
                          <span className="font-semibold text-slate-900">
                            {item.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-center font-medium text-slate-700">
                        {item._count.users}
                      </td>
                      <td className="px-4 py-3.5 text-center font-medium text-slate-700">
                        {item._count.tasks}
                      </td>
                      <td className="px-4 py-3.5 text-center font-medium text-slate-700">
                        {item._count.taskTemplates}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingItem(item)}
                            disabled={hasLinks}
                            title={
                              hasLinks
                                ? "Tidak dapat dihapus karena masih memiliki data terkait"
                                : "Hapus divisi"
                            }
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-45"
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

      {/* Modal Create / Edit */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? "Edit Divisi" : "Tambah Divisi Baru"}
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
                <label
                  htmlFor="division-name"
                  className="mb-1.5 block text-sm font-semibold text-slate-800"
                >
                  Nama Divisi
                </label>
                <input
                  id="division-name"
                  type="text"
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  disabled={isSaving}
                  placeholder="Contoh: Gudang, Logistik, Maintenance"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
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
                  <span>{editing ? "Simpan Perubahan" : "Tambah Divisi"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Confirm Delete */}
      {deletingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">Hapus Divisi?</h2>
            <p className="mt-2 text-sm text-slate-600">
              Anda yakin ingin menghapus divisi{" "}
              <span className="font-semibold text-slate-900">
                {deletingItem.name}
              </span>
              ? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingItem(null)}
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

