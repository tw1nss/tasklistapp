"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";

interface DivisionItem {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  _count: {
    users: number;
    tasks: number;
    taskTemplates: number;
  };
}

export function DivisionsManager() {
  const [divisions, setDivisions] = useState<DivisionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchDivisions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/divisions", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal memuat daftar divisi.");
      }
      setDivisions(Array.isArray(data?.divisions) ? data.divisions : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Terjadi kesalahan saat memuat data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDivisions();
  }, [fetchDivisions]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      setError("Nama divisi minimal 2 karakter.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/divisions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal menambah divisi.");
      }

      setNewName("");
      setSuccess(`Divisi "${data.division.name}" berhasil ditambahkan.`);
      await fetchDivisions();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal menambahkan divisi."
      );
    } finally {
      setSubmitting(false);
    }
  }

  function startEdit(item: DivisionItem) {
    setEditingId(item.id);
    setEditName(item.name);
    setError(null);
    setSuccess(null);
  }

  async function handleUpdate(id: string) {
    setError(null);
    setSuccess(null);

    const trimmed = editName.trim();
    if (trimmed.length < 2) {
      setError("Nama divisi minimal 2 karakter.");
      return;
    }

    setSavingId(id);
    try {
      const res = await fetch(`/api/divisions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal mengubah nama divisi.");
      }

      setEditingId(null);
      setEditName("");
      setSuccess(`Divisi berhasil diperbarui menjadi "${data.division.name}".`);
      await fetchDivisions();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memperbarui divisi."
      );
    } finally {
      setSavingId(null);
    }
  }

  async function handleDelete(item: DivisionItem) {
    setError(null);
    setSuccess(null);

    const confirmed = window.confirm(
      `Yakin ingin menghapus divisi "${item.name}"? Tindakan ini tidak dapat dibatalkan.`
    );
    if (!confirmed) return;

    setDeletingId(item.id);
    try {
      const res = await fetch(`/api/divisions/${item.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal menghapus divisi.");
      }

      setSuccess(data?.message || `Divisi "${item.name}" berhasil dihapus.`);
      await fetchDivisions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus divisi.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Manajemen Divisi
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Tambah, ubah nama, dan kelola divisi operasional (khusus LEADER_SPV
          dengan akses ALL).
        </p>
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

      {/* Form Tambah Divisi */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">
          Tambah Divisi Baru
        </h2>
        <form
          onSubmit={handleCreate}
          className="mt-3 flex flex-col gap-3 sm:flex-row"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Contoh: Gudang, Produksi, QC, Logistik"
            disabled={submitting}
            className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            <span>{submitting ? "Menyimpan..." : "Tambah Divisi"}</span>
          </button>
        </form>
      </section>

      {/* Tabel Divisi */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Daftar Divisi ({divisions.length})
          </h2>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
            <span>Memuat daftar divisi...</span>
          </div>
        ) : divisions.length === 0 ? (
          <div className="py-12 text-center">
            <Building2 className="mx-auto mb-2.5 h-10 w-10 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">
              Belum ada divisi terdaftar
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tambahkan divisi pertama menggunakan formulir di atas.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Nama Divisi</th>
                  <th className="px-5 py-3.5">User</th>
                  <th className="px-5 py-3.5">Template</th>
                  <th className="px-5 py-3.5">Tugas</th>
                  <th className="px-5 py-3.5">Diperbarui Oleh</th>
                  <th className="px-5 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {divisions.map((item) => {
                  const isEditing = editingId === item.id;
                  const isSaving = savingId === item.id;
                  const isDeleting = deletingId === item.id;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5 font-medium text-slate-900">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            disabled={isSaving}
                            className="min-h-[40px] w-full max-w-xs rounded-lg border border-blue-400 bg-white px-3 py-1.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                          />
                        ) : (
                          item.name
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        {item._count.users}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        {item._count.taskTemplates}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        {item._count.tasks}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500">
                        {item.updatedBy || "-"}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleUpdate(item.id)}
                                disabled={isSaving}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                              >
                                {isSaving && (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                )}
                                <span>Simpan</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                disabled={isSaving}
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>Batal</span>
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => startEdit(item)}
                                disabled={isDeleting}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(item)}
                                disabled={isDeleting}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-60"
                              >
                                {isDeleting ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                                <span>Hapus</span>
                              </button>
                            </>
                          )}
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
    </div>
  );
}
