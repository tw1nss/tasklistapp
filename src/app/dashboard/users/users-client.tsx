"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import {
  formatRoleLabel,
  isAdminRole,
  type UserRole,
} from "@/lib/constants";

interface DivisionOption {
  id: string;
  name: string;
}

interface UserItem {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  divisionId: string;
  divisiAkses: string | null;
  isActive: boolean;
  division: {
    id: string;
    name: string;
  };
}

interface UsersClientProps {
  currentUserId: string;
  isAllDivisions: boolean;
  allowedDivisionId: string;
}

export function UsersClient({
  currentUserId,
  isAllDivisions,
  allowedDivisionId,
}: UsersClientProps) {
  const router = useRouter();
  const [users, setUsers] = useState<UserItem[]>([]);
  const [divisions, setDivisions] = useState<DivisionOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [divisionFilter, setDivisionFilter] = useState(
    isAllDivisions ? "" : allowedDivisionId
  );
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"STAFF" | "LEADER" | "SPV">("STAFF");
  const [divisionId, setDivisionId] = useState(allowedDivisionId);
  const [divisiAkses, setDivisiAkses] = useState<string>(allowedDivisionId);
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<UserItem | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  // Toggle status busy state
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (divisionFilter) params.set("divisionId", divisionFilter);
      if (roleFilter) params.set("role", roleFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);

      const [usersRes, divRes] = await Promise.all([
        fetch(`/api/users?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/divisions", { cache: "no-store" }),
      ]);
      if (handleUnauthorizedResponse(usersRes) || handleUnauthorizedResponse(divRes)) return;

      const usersData = await usersRes.json().catch(() => null);
      const divData = await divRes.json().catch(() => null);

      if (!usersRes.ok) {
        throw new Error(usersData?.error || "Gagal memuat daftar user.");
      }
      if (!divRes.ok) {
        throw new Error(divData?.error || "Gagal memuat daftar divisi.");
      }

      setUsers(usersData?.users ?? []);
      setDivisions(divData?.divisions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat data user.");
    } finally {
      setIsLoading(false);
    }
  }, [divisionFilter, roleFilter, statusFilter]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  function openCreateModal() {
    const defaultDiv =
      (!isAllDivisions ? allowedDivisionId : divisions[0]?.id) ||
      allowedDivisionId;
    setEditingUser(null);
    setName("");
    setUsername("");
    setPassword("");
    setRole("STAFF");
    setDivisionId(defaultDiv);
    setDivisiAkses(isAllDivisions ? "ALL" : defaultDiv);
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(item: UserItem) {
    const normalizedRole: "STAFF" | "LEADER" | "SPV" =
      item.role === "LEADER"
        ? "LEADER"
        : isAdminRole(item.role)
          ? "SPV"
          : "STAFF";
    setEditingUser(item);
    setName(item.name);
    setUsername(item.username);
    setPassword("");
    setRole(normalizedRole);
    setDivisionId(item.divisionId);
    setDivisiAkses(
      isAdminRole(item.role)
        ? item.divisiAkses || item.divisionId
        : item.divisionId
    );
    setIsActive(item.isActive);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSaveUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setNotice(null);

    if (name.trim().length < 2) {
      setFormError("Nama lengkap minimal 2 karakter.");
      return;
    }

    if (!editingUser) {
      if (username.trim().length < 3) {
        setFormError("Username minimal 3 karakter.");
        return;
      }
      if (password.length < 8) {
        setFormError("Password minimal 8 karakter.");
        return;
      }
    }

    setIsSaving(true);
    try {
      const adminAkses = isAllDivisions ? divisiAkses : allowedDivisionId;
      const payload = editingUser
        ? {
            name: name.trim(),
            role,
            ...(isAdminRole(role)
              ? { divisiAkses: adminAkses }
              : { divisionId, divisiAkses: null }),
            isActive,
          }
        : {
            name: name.trim(),
            username: username.trim(),
            password,
            role,
            ...(isAdminRole(role)
              ? { divisiAkses: adminAkses }
              : { divisionId, divisiAkses: null }),
            isActive,
          };

      const res = await fetch(
        editingUser ? `/api/users/${editingUser.id}` : "/api/users",
        {
          method: editingUser ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      if (handleUnauthorizedResponse(res)) return;

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || "Gagal menyimpan data user.");
        setIsSaving(false);
        return;
      }

      setModalOpen(false);
      setNotice(
        editingUser
          ? `Akun "${data.user.name}" berhasil diperbarui.`
          : `Akun "${data.user.name}" berhasil dibuat.`
      );
      await fetchData();
      router.refresh();
    } catch {
      setFormError("Tidak dapat terhubung ke server.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleToggleActive(item: UserItem) {
    setError(null);
    setNotice(null);
    setTogglingId(item.id);
    try {
      const res = await fetch(`/api/users/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal mengubah status user.");
        return;
      }
      setNotice(
        `Akun "${item.name}" berhasil ${
          !item.isActive ? "diaktifkan" : "dinonaktifkan"
        }.`
      );
      await fetchData();
    } catch {
      setError("Tidak dapat terhubung ke server.");
    } finally {
      setTogglingId(null);
    }
  }

  async function handleResetPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    setNotice(null);

    if (newPassword.length < 8) {
      setResetError("Password baru minimal 8 karakter.");
      return;
    }

    setIsResetting(true);
    try {
      const res = await fetch(`/api/users/${resetTarget.id}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setResetError(data?.error || "Gagal mereset password.");
        setIsResetting(false);
        return;
      }

      const targetName = resetTarget.name;
      setResetTarget(null);
      setNewPassword("");
      setNotice(`Password untuk "${targetName}" berhasil direset.`);
    } catch {
      setResetError("Tidak dapat terhubung ke server.");
    } finally {
      setIsResetting(false);
    }
  }

  function resolveDivisionName(idOrAll: string | null): string {
    if (!idOrAll) return "-";
    if (idOrAll === "ALL") return "ALL (Semua Divisi)";
    return divisions.find((d) => d.id === idOrAll)?.name || idOrAll;
  }

  const filteredUsers = users.filter((item) => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return true;
    return (
      item.name.toLowerCase().includes(keyword) ||
      item.username.toLowerCase().includes(keyword)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Manajemen User</h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola akun Staff &amp; Leader/SPV, divisi, status aktif, dan reset
            password.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah User</span>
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
              placeholder="Cari nama atau username..."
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
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            <option value="">Semua Role</option>
            <option value="SPV">SPV (Admin)</option>
            <option value="LEADER">Leader (Admin)</option>
            <option value="STAFF">Staff</option>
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
            <p className="text-sm font-medium">Memuat daftar user...</p>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
              <Users className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-800">
              Tidak ada user yang sesuai filter
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tambahkan user baru atau ubah filter pencarian Anda.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Nama &amp; Username</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Divisi</th>
                  <th className="px-4 py-3">Akses Divisi</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredUsers.map((item) => {
                  const isSelf = item.id === currentUserId;
                  const isProtectedAllAdmin =
                    !isAllDivisions && item.divisiAkses === "ALL";

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {item.name}
                          {isSelf && (
                            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              Anda
                            </span>
                          )}
                        </p>
                        <p className="font-mono text-xs text-slate-500">
                          @{item.username}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                            item.role === "SPV" || item.role === "LEADER_SPV"
                              ? "bg-purple-50 text-purple-700"
                              : item.role === "LEADER"
                                ? "bg-blue-50 text-blue-700"
                                : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {isAdminRole(item.role) && (
                            <ShieldCheck className="h-3.5 w-3.5" />
                          )}
                          {formatRoleLabel(item.role)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-700">
                        {isAdminRole(item.role) && item.divisiAkses === "ALL"
                          ? "Semua Divisi"
                          : item.division.name}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {isAdminRole(item.role)
                          ? resolveDivisionName(item.divisiAkses)
                          : "-"}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                            item.isActive
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-red-50 text-red-700"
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
                            disabled={isProtectedAllAdmin}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(item);
                              setNewPassword("");
                              setResetError(null);
                            }}
                            disabled={isProtectedAllAdmin}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Reset PW</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleToggleActive(item)}
                            disabled={
                              isSelf ||
                              isProtectedAllAdmin ||
                              togglingId === item.id
                            }
                            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                              item.isActive
                                ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            }`}
                          >
                            {togglingId === item.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : item.isActive ? (
                              <UserX className="h-3.5 w-3.5" />
                            ) : (
                              <UserCheck className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {item.isActive ? "Nonaktifkan" : "Aktifkan"}
                            </span>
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

      {/* Modal Tambah / Edit User */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                {editingUser ? "Edit Akun User" : "Tambah Akun User Baru"}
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

            <form onSubmit={handleSaveUser} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={isSaving}
                  placeholder="Contoh: Budi Santoso"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              {!editingUser ? (
                <>
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      disabled={isSaving}
                      placeholder="Contoh: budi.ops"
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                      Password Awal (min. 8 karakter)
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="new-password"
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={isSaving}
                      placeholder="Masukkan password awal"
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                </>
              ) : (
                <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  Username:{" "}
                  <span className="font-mono font-semibold text-slate-900">
                    @{editingUser.username}
                  </span>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Role
                  </label>
                  <select
                    value={role}
                    onChange={(e) => {
                      const nextRole = e.target.value as
                        | "STAFF"
                        | "LEADER"
                        | "SPV";
                      setRole(nextRole);
                      if (isAdminRole(nextRole) && !divisiAkses) {
                        setDivisiAkses(
                          isAllDivisions ? "ALL" : allowedDivisionId
                        );
                      }
                    }}
                    disabled={isSaving}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  >
                    {editingUser?.id !== currentUserId && (
                      <option value="STAFF">Staff (Eksekusi)</option>
                    )}
                    <option value="LEADER">Leader (Admin)</option>
                    <option value="SPV">SPV (Admin)</option>
                  </select>
                </div>

                {isAdminRole(role) ? (
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                      Akses Divisi
                    </label>
                    <select
                      value={isAllDivisions ? divisiAkses : allowedDivisionId}
                      onChange={(e) => setDivisiAkses(e.target.value)}
                      disabled={isSaving || !isAllDivisions}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                    >
                      {isAllDivisions && (
                        <option value="ALL">ALL (Semua Divisi)</option>
                      )}
                      {divisions.map((div) => (
                        <option key={div.id} value={div.id}>
                          Khusus Divisi: {div.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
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
                )}
              </div>

              {editingUser && editingUser.id !== currentUserId && (
                <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    disabled={isSaving}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  <span>Akun Aktif (dapat login ke aplikasi)</span>
                </label>
              )}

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
                  <span>{editingUser ? "Simpan Perubahan" : "Buat Akun"}</span>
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
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                Reset Password User
              </h2>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-3 text-sm text-slate-600">
              Atur password baru untuk{" "}
              <span className="font-semibold text-slate-900">
                {resetTarget.name}
              </span>{" "}
              (<span className="font-mono">@{resetTarget.username}</span>).
            </p>

            {resetError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{resetError}</span>
              </div>
            )}

            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Password Baru (min. 8 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={isResetting}
                  placeholder="Masukkan password baru"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  disabled={isResetting}
                  className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isResetting}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  {isResetting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Simpan Password Baru</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

