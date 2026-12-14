"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Search,
  UserCheck,
  UserX,
  Users as UsersIcon,
  X,
} from "lucide-react";

interface DivisionOption {
  id: string;
  name: string;
}

interface UserItem {
  id: string;
  name: string;
  username: string;
  role: "LEADER_SPV" | "STAFF";
  divisionId: string;
  divisiAkses: string | null;
  isActive: boolean;
  updatedBy: string | null;
  division: {
    id: string;
    name: string;
  };
}

interface UsersManagerProps {
  currentUserId: string;
  hasAllAccess: boolean;
  scopedDivisionId: string | null;
}

export function UsersManager({
  currentUserId,
  hasAllAccess,
  scopedDivisionId,
}: UsersManagerProps) {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [divisions, setDivisions] = useState<DivisionOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filters
  const [filterDivision, setFilterDivision] = useState<string>(
    scopedDivisionId || "ALL"
  );
  const [filterRole, setFilterRole] = useState<string>("ALL");
  const [filterActive, setFilterActive] = useState<string>("ALL");
  const [search, setSearch] = useState("");

  // Create/Edit modal state
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [formName, setFormName] = useState("");
  const [formUsername, setFormUsername] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formRole, setFormRole] = useState<"STAFF" | "LEADER_SPV">("STAFF");
  const [formDivisionId, setFormDivisionId] = useState("");
  const [formDivisiAkses, setFormDivisiAkses] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Reset password modal state
  const [resetTarget, setResetTarget] = useState<UserItem | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetting, setResetting] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);

  const fetchDivisions = useCallback(async () => {
    const res = await fetch("/api/divisions", { cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(data?.error || "Gagal memuat daftar divisi.");
    }
    const list: DivisionOption[] = Array.isArray(data?.divisions)
      ? data.divisions.map((d: DivisionOption) => ({ id: d.id, name: d.name }))
      : [];
    setDivisions(list);
    return list;
  }, []);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (hasAllAccess && filterDivision !== "ALL") {
        params.set("divisionId", filterDivision);
      }
      if (filterRole !== "ALL") {
        params.set("role", filterRole);
      }
      if (filterActive !== "ALL") {
        params.set("isActive", filterActive);
      }
      if (search.trim()) {
        params.set("search", search.trim());
      }

      const res = await fetch(`/api/users?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal memuat daftar user.");
      }
      setUsers(Array.isArray(data?.users) ? data.users : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat daftar user."
      );
    } finally {
      setLoading(false);
    }
  }, [filterActive, filterDivision, filterRole, hasAllAccess, search]);

  useEffect(() => {
    void fetchDivisions().catch((err) => {
      setError(
        err instanceof Error ? err.message : "Gagal memuat daftar divisi."
      );
    });
  }, [fetchDivisions]);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  function openCreateModal() {
    setError(null);
    setSuccess(null);
    setEditingUser(null);
    setFormName("");
    setFormUsername("");
    setFormPassword("");
    setFormRole("STAFF");
    const defaultDiv = scopedDivisionId || divisions[0]?.id || "";
    setFormDivisionId(defaultDiv);
    setFormDivisiAkses(defaultDiv);
    setModalMode("create");
  }

  function openEditModal(u: UserItem) {
    setError(null);
    setSuccess(null);
    setEditingUser(u);
    setFormName(u.name);
    setFormUsername(u.username);
    setFormPassword("");
    setFormRole(u.role);
    setFormDivisionId(u.divisionId);
    setFormDivisiAkses(u.divisiAkses || u.divisionId);
    setModalMode("edit");
  }

  function closeModal() {
    setModalMode(null);
    setEditingUser(null);
  }

  async function handleSaveUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      if (modalMode === "create") {
        const res = await fetch("/api/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: formName.trim(),
            username: formUsername.trim().toLowerCase(),
            password: formPassword,
            role: formRole,
            divisionId: formDivisionId,
            divisiAkses:
              formRole === "LEADER_SPV"
                ? formDivisiAkses || formDivisionId
                : null,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "Gagal menambah user.");
        }
        setSuccess(
          `Akun @${data.user.username} (${data.user.role}) berhasil dibuat.`
        );
      } else if (modalMode === "edit" && editingUser) {
        const res = await fetch(`/api/users/${editingUser.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: formName.trim(),
            role: formRole,
            divisionId: formDivisionId,
            divisiAkses:
              formRole === "LEADER_SPV"
                ? formDivisiAkses || formDivisionId
                : null,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "Gagal memperbarui user.");
        }
        setSuccess(`Data akun @${data.user.username} berhasil diperbarui.`);
      }

      closeModal();
      await fetchUsers();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal menyimpan data user."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(u: UserItem) {
    setError(null);
    setSuccess(null);

    const actionLabel = u.isActive ? "menonaktifkan" : "mengaktifkan kembali";
    const confirmed = window.confirm(
      `Yakin ingin ${actionLabel} akun @${u.username} (${u.name})?`
    );
    if (!confirmed) return;

    setTogglingId(u.id);
    try {
      const res = await fetch(`/api/users/${u.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal mengubah status aktif user.");
      }
      setSuccess(
        `Akun @${u.username} sekarang berstatus ${
          data.user.isActive ? "Aktif" : "Nonaktif"
        }.`
      );
      await fetchUsers();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memperbarui status user."
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleResetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetTarget) return;

    setError(null);
    setSuccess(null);

    if (newPassword.length < 6) {
      setError("Password baru minimal 6 karakter.");
      return;
    }

    setResetting(true);
    try {
      const res = await fetch(`/api/users/${resetTarget.id}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Gagal mereset password.");
      }
      setSuccess(
        data?.message ||
          `Password untuk @${resetTarget.username} berhasil direset.`
      );
      setResetTarget(null);
      setNewPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mereset password.");
    } finally {
      setResetting(false);
    }
  }

  function getAccessLabel(u: UserItem): string {
    if (u.role !== "LEADER_SPV") return "-";
    if (u.divisiAkses === "ALL") return "ALL (Semua Divisi)";
    const matched = divisions.find((d) => d.id === u.divisiAkses);
    return matched ? matched.name : u.division.name;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Manajemen User
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola akun STAFF &amp; LEADER_SPV, penempatan divisi, status aktif,
            serta reset password.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah User</span>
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
              placeholder="Cari nama / username..."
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
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value)}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="ALL">Semua Role</option>
            <option value="LEADER_SPV">LEADER_SPV</option>
            <option value="STAFF">STAFF</option>
          </select>

          <select
            value={filterActive}
            onChange={(e) => setFilterActive(e.target.value)}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="ALL">Semua Status</option>
            <option value="true">Aktif</option>
            <option value="false">Nonaktif</option>
          </select>
        </div>
      </section>

      {/* Users Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Daftar Akun ({users.length})
          </h2>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
            <span>Memuat daftar user...</span>
          </div>
        ) : users.length === 0 ? (
          <div className="py-12 text-center">
            <UsersIcon className="mx-auto mb-2.5 h-10 w-10 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">
              Tidak ada user yang cocok
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Ubah filter pencarian atau tambahkan user baru.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Nama &amp; Username</th>
                  <th className="px-5 py-3.5">Role</th>
                  <th className="px-5 py-3.5">Divisi</th>
                  <th className="px-5 py-3.5">Divisi Akses</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {users.map((u) => {
                  const isSelf = u.id === currentUserId;
                  const isToggling = togglingId === u.id;

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-900">
                          {u.name}{" "}
                          {isSelf && (
                            <span className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                              Anda
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          @{u.username}
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            u.role === "LEADER_SPV"
                              ? "bg-blue-100 text-blue-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-slate-700">
                        {u.division.name}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        {getAccessLabel(u)}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            u.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {u.isActive ? "Aktif" : "Nonaktif"}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(u);
                              setNewPassword("");
                              setError(null);
                              setSuccess(null);
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Reset PW</span>
                          </button>

                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => void handleToggleActive(u)}
                              disabled={isToggling}
                              className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium disabled:opacity-60 ${
                                u.isActive
                                  ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              }`}
                            >
                              {isToggling ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : u.isActive ? (
                                <UserX className="h-3.5 w-3.5" />
                              ) : (
                                <UserCheck className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {u.isActive ? "Nonaktifkan" : "Aktifkan"}
                              </span>
                            </button>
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

      {/* Modal Tambah / Edit User */}
      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {modalMode === "create"
                  ? "Tambah Akun User Baru"
                  : `Edit User @${editingUser?.username}`}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Lengkap *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Nama lengkap user"
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              {modalMode === "create" && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Username *
                    </label>
                    <input
                      type="text"
                      required
                      value={formUsername}
                      onChange={(e) => setFormUsername(e.target.value)}
                      placeholder="contoh: budi.gudang"
                      className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Password Awal * (min. 6 karakter)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Role *
                  </label>
                  <select
                    value={formRole}
                    onChange={(e) =>
                      setFormRole(e.target.value as "STAFF" | "LEADER_SPV")
                    }
                    disabled={editingUser?.id === currentUserId}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
                  >
                    <option value="STAFF">STAFF</option>
                    <option value="LEADER_SPV">LEADER_SPV</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Divisi *
                  </label>
                  <select
                    required
                    value={formDivisionId}
                    onChange={(e) => {
                      const nextDiv = e.target.value;
                      setFormDivisionId(nextDiv);
                      if (formDivisiAkses !== "ALL") {
                        setFormDivisiAkses(nextDiv);
                      }
                    }}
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
              </div>

              {formRole === "LEADER_SPV" && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Cakupan Divisi Akses (khusus LEADER_SPV)
                  </label>
                  <select
                    value={formDivisiAkses}
                    onChange={(e) => setFormDivisiAkses(e.target.value)}
                    disabled={!hasAllAccess}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
                  >
                    {hasAllAccess && (
                      <option value="ALL">ALL (Semua Divisi)</option>
                    )}
                    {divisions.map((d) => (
                      <option key={d.id} value={d.id}>
                        Khusus Divisi: {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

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
                  <span>{submitting ? "Menyimpan..." : "Simpan"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Reset Password */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Reset Password
              </h2>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mb-4 text-sm text-slate-600">
              Masukkan password baru untuk akun{" "}
              <span className="font-semibold text-slate-900">
                {resetTarget.name} (@{resetTarget.username})
              </span>
              .
            </p>

            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Password Baru * (min. 6 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Masukkan password baru"
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  disabled={resetting}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-amber-600 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  {resetting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{resetting ? "Memproses..." : "Reset Password"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
