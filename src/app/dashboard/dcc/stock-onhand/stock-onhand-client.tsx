"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPlus,
  Clock,
  Eye,
  Filter,
  Layers,
  Loader2,
  PackageSearch,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Users,
  X,
} from "lucide-react";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import {
  formatRoleLabel,
  MAX_DCC_ITEMS_PER_BATCH,
  type UserRole,
} from "@/lib/constants";

interface StockOnhandRow {
  id: string;
  locationName: string;
  productId: string;
  skuNumber: string;
  productName: string;
  inventoryStatus: string;
  rackName: string;
  l1CategoryName: string | null;
  qty: number;
  sohLatestTimestamp: string | null;
  sloc: string | null;
  slocName: string | null;
  slocCategory: string | null;
  rackZone: string | null;
  msltc: {
    expiredDate: string | null;
    remainingDays: number | null;
    statusMsltc: string | null;
  } | null;
  rawData: Record<string, unknown>;
  syncedAt: string;
}

interface StockOnhandResponse {
  summary: {
    totalRecords: number;
    totalQty: number;
    uniqueRackCount: number;
    lastSyncAt: string | null;
  };
  filterOptions: {
    locations: string[];
    inventoryStatuses: string[];
    categories: string[];
    zones: string[];
    masterRacks: string[];
    slocs: { code: string; label: string }[];
    msltcStatuses: string[];
  };
  items: StockOnhandRow[];
  pagination: {
    page: number;
    pageSize: number;
    totalRecords: number;
    totalPages: number;
  };
}

interface StockOnhandClientProps {
  isAllDivisions: boolean;
  allowedDivisionId: string;
}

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

function defaultDueAtLocal(): string {
  const d = new Date();
  d.setHours(17, 0, 0, 0);
  if (d.getTime() < Date.now()) {
    d.setDate(d.getDate() + 1);
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Belum pernah sync";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function StockOnhandClient({
  isAllDivisions,
  allowedDivisionId,
}: StockOnhandClientProps) {
  const [data, setData] = useState<StockOnhandResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    message: string;
    createdCount: number;
  } | null>(null);

  // Filter states (applied)
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [locationName, setLocationName] = useState("");
  const [rackInput, setRackInput] = useState("");
  const [appliedRack, setAppliedRack] = useState("");
  const [zone, setZone] = useState("");
  const [l1CategoryName, setL1CategoryName] = useState("");
  const [inventoryStatus, setInventoryStatus] = useState("");
  const [qtyOp, setQtyOp] = useState("");
  const [qtyVal, setQtyVal] = useState("");
  const [qtyMin, setQtyMin] = useState("");
  const [qtyMax, setQtyMax] = useState("");
  const [sloc, setSloc] = useState("");
  const [msltc, setMsltc] = useState("");

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);

  // Row selection & Detail modal
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [detailRow, setDetailRow] = useState<StockOnhandRow | null>(null);

  // Modal Buat Tugas DCC
  const [dccModalSource, setDccModalSource] = useState<
    "selected" | "filtered" | null
  >(null);
  const [divisions, setDivisions] = useState<DivisionOption[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);
  const [dccMode, setDccMode] = useState<"SINGLE" | "SPLIT_BY_RACK">(
    "SPLIT_BY_RACK"
  );
  const [dccDivisionId, setDccDivisionId] = useState(allowedDivisionId);
  const [dccSingleAssignee, setDccSingleAssignee] = useState("");
  const [dccMultiAssignees, setDccMultiAssignees] = useState<string[]>([]);
  const [dccPriority, setDccPriority] = useState<"LOW" | "MEDIUM" | "HIGH">(
    "MEDIUM"
  );
  const [dccDueAt, setDccDueAt] = useState(defaultDueAtLocal());
  const [dccTitle, setDccTitle] = useState("");
  const [dccDescription, setDccDescription] = useState("");
  const [dccFormError, setDccFormError] = useState<string | null>(null);
  const [isCreatingDcc, setIsCreatingDcc] = useState(false);

  const fetchStock = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      if (appliedSearch) params.set("q", appliedSearch);
      if (locationName) params.set("locationName", locationName);
      if (appliedRack) params.set("rackName", appliedRack);
      if (zone) params.set("zone", zone);
      if (l1CategoryName) params.set("l1CategoryName", l1CategoryName);
      if (inventoryStatus) params.set("inventoryStatus", inventoryStatus);
      if (qtyOp) {
        params.set("qtyOp", qtyOp);
        if (qtyOp === "between") {
          if (qtyMin.trim()) params.set("qtyMin", qtyMin.trim());
          if (qtyMax.trim()) params.set("qtyMax", qtyMax.trim());
        } else if (qtyVal.trim()) {
          params.set("qtyVal", qtyVal.trim());
        }
      }
      if (sloc) params.set("sloc", sloc);
      if (msltc) params.set("msltc", msltc);

      const res = await fetch(`/api/dcc/stock-onhand?${params.toString()}`, {
        cache: "no-store",
      });
      if (handleUnauthorizedResponse(res)) return;
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Gagal memuat data Stock Update Onhand.");
      }

      setData(json);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memuat data Stock Update Onhand."
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    page,
    pageSize,
    appliedSearch,
    locationName,
    appliedRack,
    zone,
    l1CategoryName,
    inventoryStatus,
    qtyOp,
    qtyVal,
    qtyMin,
    qtyMax,
    sloc,
    msltc,
  ]);

  useEffect(() => {
    void fetchStock();
  }, [fetchStock]);

  function handleApplyFilterForm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
    setAppliedRack(rackInput.trim());
  }

  function handleResetFilters() {
    setSearchInput("");
    setAppliedSearch("");
    setLocationName("");
    setRackInput("");
    setAppliedRack("");
    setZone("");
    setL1CategoryName("");
    setInventoryStatus("");
    setQtyOp("");
    setQtyVal("");
    setQtyMin("");
    setQtyMax("");
    setSloc("");
    setMsltc("");
    setPage(1);
    setSelectedIds(new Set());
  }

  const items = data?.items ?? [];
  const allOnPageSelected =
    items.length > 0 && items.every((item) => selectedIds.has(item.id));

  function toggleSelectAllOnPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        for (const item of items) next.delete(item.id);
      } else {
        for (const item of items) next.add(item.id);
      }
      return next;
    });
  }

  function toggleSelectRow(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  const summary = data?.summary;
  const options = data?.filterOptions;
  const pagination = data?.pagination;

  const eligibleUsers = useMemo(
    () => users.filter((u) => u.isActive && u.divisionId === dccDivisionId),
    [users, dccDivisionId]
  );

  const loadAssignMeta = useCallback(async () => {
    setIsLoadingMeta(true);
    setDccFormError(null);
    try {
      const [divRes, userRes] = await Promise.all([
        fetch("/api/divisions", { cache: "no-store" }),
        fetch("/api/users?status=active", { cache: "no-store" }),
      ]);
      if (
        handleUnauthorizedResponse(divRes) ||
        handleUnauthorizedResponse(userRes)
      ) {
        return;
      }
      const divData = await divRes.json().catch(() => null);
      const userData = await userRes.json().catch(() => null);
      if (!divRes.ok) {
        throw new Error(divData?.error || "Gagal memuat daftar divisi.");
      }
      if (!userRes.ok) {
        throw new Error(userData?.error || "Gagal memuat daftar Staff.");
      }

      const nextDivs: DivisionOption[] = divData?.divisions ?? [];
      const nextUsers: UserOption[] = userData?.users ?? [];
      setDivisions(nextDivs);
      setUsers(nextUsers);

      const initialDiv =
        (!isAllDivisions ? allowedDivisionId : nextDivs[0]?.id) ||
        allowedDivisionId;
      setDccDivisionId(initialDiv);

      const candidates = nextUsers.filter(
        (u) => u.isActive && u.divisionId === initialDiv
      );
      const staffCandidates = candidates.filter((u) => u.role === "STAFF");
      const defaultPool =
        staffCandidates.length > 0 ? staffCandidates : candidates;

      setDccSingleAssignee(defaultPool[0]?.id ?? "");
      setDccMultiAssignees(defaultPool.map((u) => u.id));
    } catch (err) {
      setDccFormError(
        err instanceof Error
          ? err.message
          : "Gagal memuat daftar divisi dan Staff."
      );
    } finally {
      setIsLoadingMeta(false);
    }
  }, [isAllDivisions, allowedDivisionId]);

  function openDccModal(source: "selected" | "filtered") {
    setDccModalSource(source);
    setDccMode("SPLIT_BY_RACK");
    setDccPriority("MEDIUM");
    setDccDueAt(defaultDueAtLocal());
    setDccTitle("");
    setDccDescription("");
    setDccFormError(null);
    void loadAssignMeta();
  }

  function handleDccDivisionChange(nextDivId: string) {
    setDccDivisionId(nextDivId);
    const candidates = users.filter(
      (u) => u.isActive && u.divisionId === nextDivId
    );
    const staffCandidates = candidates.filter((u) => u.role === "STAFF");
    const defaultPool =
      staffCandidates.length > 0 ? staffCandidates : candidates;
    setDccSingleAssignee(defaultPool[0]?.id ?? "");
    setDccMultiAssignees(defaultPool.map((u) => u.id));
  }

  function toggleMultiAssignee(userId: string) {
    setDccMultiAssignees((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId]
    );
  }

  async function handleCreateDccTasks(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dccModalSource) return;

    setDccFormError(null);
    setNotice(null);

    if (!dccDivisionId) {
      setDccFormError("Divisi wajib dipilih.");
      return;
    }

    if (dccMode === "SINGLE" && !dccSingleAssignee) {
      setDccFormError("Pilih PIC Staff terlebih dahulu.");
      return;
    }

    if (dccMode === "SPLIT_BY_RACK" && dccMultiAssignees.length === 0) {
      setDccFormError(
        "Pilih minimal 1 PIC Staff untuk pembagian tugas per rack."
      );
      return;
    }

    if (!dccDueAt) {
      setDccFormError("Deadline wajib diisi.");
      return;
    }

    setIsCreatingDcc(true);
    try {
      const payload = {
        source: dccModalSource,
        stockOnhandIds:
          dccModalSource === "selected" ? Array.from(selectedIds) : undefined,
        filters:
          dccModalSource === "filtered"
            ? {
                q: appliedSearch || undefined,
                locationName: locationName || undefined,
                rackName: appliedRack || undefined,
                zone: zone || undefined,
                l1CategoryName: l1CategoryName || undefined,
                inventoryStatus: inventoryStatus || undefined,
                qtyOp: qtyOp || undefined,
                qtyVal:
                  qtyOp && qtyOp !== "between" && qtyVal.trim()
                    ? Number(qtyVal)
                    : null,
                qtyMin:
                  qtyOp === "between" && qtyMin.trim() ? Number(qtyMin) : null,
                qtyMax:
                  qtyOp === "between" && qtyMax.trim() ? Number(qtyMax) : null,
                sloc: sloc || undefined,
                msltc: msltc || undefined,
              }
            : undefined,
        mode: dccMode,
        divisionId: dccDivisionId,
        assignedTo: dccMode === "SINGLE" ? dccSingleAssignee : undefined,
        assigneeIds:
          dccMode === "SPLIT_BY_RACK" ? dccMultiAssignees : undefined,
        priority: dccPriority,
        dueAt: new Date(dccDueAt).toISOString(),
        title: dccTitle.trim() || null,
        description: dccDescription.trim() || null,
      };

      const res = await fetch("/api/dcc/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (handleUnauthorizedResponse(res)) return;

      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setDccFormError(json?.error || "Gagal membuat tugas DCC.");
        setIsCreatingDcc(false);
        return;
      }

      setDccModalSource(null);
      if (dccModalSource === "selected") {
        setSelectedIds(new Set());
      }
      setNotice({
        createdCount: json.createdCount ?? 1,
        message: `Berhasil membuat ${json.createdCount} tugas DCC (${json.totalItems} SKU${
          json.truncated
            ? ` dari ${json.totalMatched} hasil filter — dibatasi maks ${MAX_DCC_ITEMS_PER_BATCH} item per batch`
            : ""
        }).`,
      });
    } catch {
      setDccFormError("Tidak dapat terhubung ke server.");
    } finally {
      setIsCreatingDcc(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Stock Update Onhand (DCC)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau dan filter stok onhand hasil sync Superset Astro lengkap
            dengan info SLOC &amp; MSLTC.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={() => openDccModal("selected")}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <ClipboardPlus className="h-4 w-4" />
            <span>
              Buat Tugas DCC
              {selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}
            </span>
          </button>

          <button
            type="button"
            disabled={isLoading || (summary?.totalRecords ?? 0) === 0}
            onClick={() => openDccModal("filtered")}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Layers className="h-4 w-4" />
            <span>Buat dari Semua Hasil Filter Aktif</span>
          </button>

          <button
            type="button"
            onClick={() => void fetchStock()}
            disabled={isLoading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>

          <Link
            href="/dashboard/dcc/settings"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
          >
            <Settings2 className="h-4 w-4" />
            <span>Sync / Superset</span>
          </Link>
        </div>
      </div>

      {/* 4 Kartu Ringkasan */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Total Record
            </span>
            <PackageSearch className="h-5 w-5 text-blue-600" />
          </div>
          <p className="mt-2.5 text-2xl font-bold text-slate-900">
            {isLoading
              ? "—"
              : (summary?.totalRecords ?? 0).toLocaleString("id-ID")}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Sesuai filter aktif saat ini
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Total Qty Stock
            </span>
            <Boxes className="h-5 w-5 text-emerald-600" />
          </div>
          <p className="mt-2.5 text-2xl font-bold text-emerald-700">
            {isLoading
              ? "—"
              : (summary?.totalQty ?? 0).toLocaleString("id-ID")}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Akumulasi kuantitas stok
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Total Rack Unik
            </span>
            <Layers className="h-5 w-5 text-indigo-600" />
          </div>
          <p className="mt-2.5 text-2xl font-bold text-slate-900">
            {isLoading
              ? "—"
              : (summary?.uniqueRackCount ?? 0).toLocaleString("id-ID")}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Jumlah lokasi rack berbeda
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Terakhir Sync
            </span>
            <Clock className="h-5 w-5 text-amber-600" />
          </div>
          <p className="mt-2.5 text-base font-bold text-slate-900">
            {isLoading ? "—" : formatDateTime(summary?.lastSyncAt ?? null)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Sumber: Superset Astro
          </p>
        </div>
      </section>

      {/* Panel Filter Lengkap (Server-side) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Filter className="h-4 w-4 text-blue-600" />
            <span>Filter Data Stock Onhand</span>
          </h2>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
              <input
                type="checkbox"
                checked={msltc !== ""}
                onChange={(e) => {
                  setMsltc(e.target.checked ? "only" : "");
                  setPage(1);
                }}
                className="h-4 w-4 rounded border-amber-400 text-amber-600"
              />
              <span>Hanya SKU Masuk MSLTC</span>
            </label>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Filter</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleApplyFilterForm} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari SKU, Product ID, Nama..."
                className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <select
              value={locationName}
              onChange={(e) => {
                setLocationName(e.target.value);
                setPage(1);
              }}
              aria-label="Filter Location Name"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">Semua Location</option>
              {(options?.locations ?? []).map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>

            <input
              type="text"
              list="dcc-rack-master-options"
              value={rackInput}
              onChange={(e) => setRackInput(e.target.value)}
              placeholder="Kode / Prefix Rack (mis. L2-AMD-A9)"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <datalist id="dcc-rack-master-options">
              {(options?.masterRacks ?? []).map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>

            <select
              value={l1CategoryName}
              onChange={(e) => {
                setL1CategoryName(e.target.value);
                setPage(1);
              }}
              aria-label="Filter L1 Category"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">Semua Kategori L1</option>
              {(options?.categories ?? []).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <select
              value={zone}
              onChange={(e) => {
                setZone(e.target.value);
                setPage(1);
              }}
              aria-label="Filter Zona RackMaster"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">Semua Zona (RackMaster)</option>
              {(options?.zones ?? []).map((z) => (
                <option key={z} value={z}>
                  Zona: {z}
                </option>
              ))}
            </select>

            <select
              value={inventoryStatus}
              onChange={(e) => {
                setInventoryStatus(e.target.value);
                setPage(1);
              }}
              aria-label="Filter Inventory Status"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">Semua Inventory Status</option>
              {(options?.inventoryStatuses ?? []).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <select
              value={sloc}
              onChange={(e) => {
                setSloc(e.target.value);
                setPage(1);
              }}
              aria-label="Filter SLOC"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">Semua SLOC</option>
              {(options?.slocs ?? []).map((s) => (
                <option key={s.code} value={s.code}>
                  {s.label}
                </option>
              ))}
            </select>

            <select
              value={msltc}
              onChange={(e) => {
                setMsltc(e.target.value);
                setPage(1);
              }}
              aria-label="Filter Status MSLTC"
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">Semua SKU (MSLTC &amp; Normal)</option>
              <option value="only">Hanya SKU Masuk MSLTC</option>
              {(options?.msltcStatuses ?? []).map((st) => (
                <option key={st} value={`status:${st}`}>
                  MSLTC: {st}
                </option>
              ))}
            </select>

            <div className="flex gap-2">
              <select
                value={qtyOp}
                onChange={(e) => {
                  setQtyOp(e.target.value);
                  setPage(1);
                }}
                aria-label="Operator Qty"
                className="min-h-[42px] w-28 shrink-0 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">Qty: Semua</option>
                <option value="eq">Qty =</option>
                <option value="gt">Qty &gt;</option>
                <option value="gte">Qty &gt;=</option>
                <option value="lt">Qty &lt;</option>
                <option value="lte">Qty &lt;=</option>
                <option value="between">Antara</option>
              </select>

              {qtyOp === "between" ? (
                <div className="flex min-w-0 flex-1 gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={qtyMin}
                    onChange={(e) => {
                      setQtyMin(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Min"
                    className="min-h-[42px] w-full min-w-0 rounded-xl border border-slate-300 px-2.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <input
                    type="number"
                    step="any"
                    value={qtyMax}
                    onChange={(e) => {
                      setQtyMax(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Max"
                    className="min-h-[42px] w-full min-w-0 rounded-xl border border-slate-300 px-2.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              ) : (
                <input
                  type="number"
                  step="any"
                  disabled={!qtyOp}
                  value={qtyVal}
                  onChange={(e) => {
                    setQtyVal(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Nilai Qty"
                  className="min-h-[42px] w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                />
              )}
            </div>

            <button
              type="submit"
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              <Search className="h-4 w-4" />
              <span>Terapkan Pencarian</span>
            </button>
          </div>
        </form>
      </section>

      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="font-medium">{notice.message}</span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/tasks"
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Lihat di Daftar Tugas
            </Link>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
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
            onClick={() => void fetchStock()}
            className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <span className="font-semibold">
            {selectedIds.size} baris terpilih untuk Cycle Count
            {selectedIds.size > MAX_DCC_ITEMS_PER_BATCH
              ? ` (maks ${MAX_DCC_ITEMS_PER_BATCH} item per batch)`
              : ""}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openDccModal("selected")}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <ClipboardPlus className="h-3.5 w-3.5" />
              <span>Buat Tugas DCC ({selectedIds.size})</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
            >
              Bersihkan Pilihan
            </button>
          </div>
        </div>
      )}

      {/* Tabel Data Stock Onhand */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            <p className="text-sm font-medium">
              Memuat data Stock Update Onhand...
            </p>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
              <PackageSearch className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-bold text-slate-900">
              Tidak ada data Stock Onhand yang cocok
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Jika belum pernah sync, buka menu{" "}
              <Link
                href="/dashboard/dcc/settings"
                className="font-semibold text-blue-600 underline"
              >
                Pengaturan Superset
              </Link>{" "}
              untuk memasukkan cookie &amp; URL Superset Astro lalu klik Sync.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        onChange={toggleSelectAllOnPage}
                        aria-label="Pilih semua baris di halaman ini"
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                    </th>
                    <th className="px-3 py-3">Location</th>
                    <th className="px-3 py-3">Product ID</th>
                    <th className="px-3 py-3">SKU Number</th>
                    <th className="px-3 py-3">Product Name</th>
                    <th className="px-3 py-3">L1 Category</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Rack Name</th>
                    <th className="px-3 py-3 text-right">Stock (Qty)</th>
                    <th className="px-3 py-3">SLOC / MSLTC</th>
                    <th className="px-3 py-3 text-right">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {items.map((row) => {
                    const checked = selectedIds.has(row.id);
                    return (
                      <tr
                        key={row.id}
                        className={`hover:bg-slate-50/70 ${
                          checked ? "bg-blue-50/40" : ""
                        }`}
                      >
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectRow(row.id)}
                            aria-label={`Pilih SKU ${row.skuNumber}`}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600"
                          />
                        </td>
                        <td className="px-3 py-3 text-xs font-medium text-slate-700">
                          {row.locationName || "-"}
                        </td>
                        <td className="px-3 py-3 font-mono text-xs text-slate-600">
                          {row.productId || "-"}
                        </td>
                        <td className="px-3 py-3 font-mono text-xs font-bold text-slate-900">
                          {row.skuNumber || "-"}
                        </td>
                        <td className="max-w-xs px-3 py-3 text-xs font-medium text-slate-800">
                          <p className="line-clamp-2">
                            {row.productName || "-"}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600">
                          {row.l1CategoryName ? (
                            <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {row.l1CategoryName}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              row.inventoryStatus.toLowerCase() === "available"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            {row.inventoryStatus}
                          </span>
                        </td>
                        <td className="px-3 py-3 font-mono text-xs font-semibold text-slate-900">
                          <p>{row.rackName || "-"}</p>
                          {row.rackZone && (
                            <p className="font-sans text-[10px] font-medium text-slate-500">
                              Zona {row.rackZone}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-sm font-bold text-slate-900">
                          {row.qty.toLocaleString("id-ID")}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-1">
                            {row.sloc && (
                              <span
                                title={row.slocName || row.sloc}
                                className="inline-flex rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700"
                              >
                                SLOC: {row.sloc}
                              </span>
                            )}
                            {row.msltc && (
                              <span
                                title={`Exp: ${row.msltc.expiredDate || "-"}`}
                                className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900"
                              >
                                <AlertTriangle className="h-3 w-3" />
                                MSLTC
                                {row.msltc.remainingDays !== null
                                  ? ` (${row.msltc.remainingDays}h)`
                                  : row.msltc.statusMsltc
                                    ? ` (${row.msltc.statusMsltc})`
                                    : ""}
                              </span>
                            )}
                            {!row.sloc && !row.msltc && (
                              <span className="text-xs text-slate-400">-</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setDetailRow(row)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Detail</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>Tampilkan</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value) as 25 | 50 | 100);
                    setPage(1);
                  }}
                  aria-label="Jumlah baris per halaman"
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-800"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
                <span>
                  baris • Total{" "}
                  <strong>
                    {(pagination?.totalRecords ?? 0).toLocaleString("id-ID")}
                  </strong>{" "}
                  record
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span>
                  Halaman <strong>{pagination?.page ?? 1}</strong> dari{" "}
                  <strong>{pagination?.totalPages ?? 1}</strong>
                </span>
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-45"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={page >= (pagination?.totalPages ?? 1)}
                  onClick={() =>
                    setPage((p) =>
                      Math.min(pagination?.totalPages ?? 1, p + 1)
                    )
                  }
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-45"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Modal Penugasan DCC */}
      {dccModalSource && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => !isCreatingDcc && setDccModalSource(null)}
        >
          <div
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Buat Tugas Daily Cycle Count (DCC)
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {dccModalSource === "selected"
                    ? `Sumber: ${selectedIds.size} baris Stock Onhand yang dicentang.`
                    : `Sumber: Semua hasil filter aktif (${(
                        summary?.totalRecords ?? 0
                      ).toLocaleString("id-ID")} record — maksimal ${MAX_DCC_ITEMS_PER_BATCH} item per batch).`}
                </p>
              </div>
              <button
                type="button"
                disabled={isCreatingDcc}
                onClick={() => setDccModalSource(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {dccModalSource === "filtered" &&
              (summary?.totalRecords ?? 0) > MAX_DCC_ITEMS_PER_BATCH && (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Hasil filter saat ini{" "}
                    <strong>
                      {(summary?.totalRecords ?? 0).toLocaleString("id-ID")}{" "}
                      baris
                    </strong>
                    . Sistem akan mengambil{" "}
                    <strong>{MAX_DCC_ITEMS_PER_BATCH} baris pertama</strong>{" "}
                    (urut per Rack &amp; SKU). Persempit filter Rack/Zona jika
                    ingin lebih spesifik.
                  </span>
                </div>
              )}

            {dccFormError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{dccFormError}</span>
              </div>
            )}

            {isLoadingMeta ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                <span>Memuat daftar divisi &amp; Staff aktif...</span>
              </div>
            ) : (
              <form onSubmit={handleCreateDccTasks} className="mt-4 space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Mode Pembuatan Tugas
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setDccMode("SINGLE")}
                      className={`rounded-xl border p-3.5 text-left transition ${
                        dccMode === "SINGLE"
                          ? "border-blue-600 bg-blue-50 ring-2 ring-blue-600/20"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <p className="text-sm font-bold text-slate-900">
                        Gabung Jadi 1 Tugas
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Semua SKU &amp; rack terpilih masuk ke 1 tugas untuk 1
                        PIC Staff.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDccMode("SPLIT_BY_RACK")}
                      className={`rounded-xl border p-3.5 text-left transition ${
                        dccMode === "SPLIT_BY_RACK"
                          ? "border-blue-600 bg-blue-50 ring-2 ring-blue-600/20"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <p className="text-sm font-bold text-slate-900">
                        Pisah Otomatis Per Rack
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Otomatis membuat 1 tugas per rack unik &amp; dibagi
                        merata ke Staff terpilih.
                      </p>
                    </button>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                      Divisi
                    </label>
                    <select
                      value={dccDivisionId}
                      onChange={(e) => handleDccDivisionChange(e.target.value)}
                      disabled={isCreatingDcc || !isAllDivisions}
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
                      Prioritas
                    </label>
                    <select
                      value={dccPriority}
                      onChange={(e) =>
                        setDccPriority(
                          e.target.value as "LOW" | "MEDIUM" | "HIGH"
                        )
                      }
                      disabled={isCreatingDcc}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    >
                      <option value="LOW">LOW</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="HIGH">HIGH</option>
                    </select>
                  </div>
                </div>

                {dccMode === "SINGLE" ? (
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                      PIC Staff
                    </label>
                    <select
                      value={dccSingleAssignee}
                      onChange={(e) => setDccSingleAssignee(e.target.value)}
                      disabled={isCreatingDcc || eligibleUsers.length === 0}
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
                ) : (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                        <Users className="h-4 w-4 text-blue-600" />
                        <span>
                          Daftar PIC Staff ({dccMultiAssignees.length} dipilih)
                        </span>
                      </label>
                      {eligibleUsers.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDccMultiAssignees(
                              dccMultiAssignees.length === eligibleUsers.length
                                ? []
                                : eligibleUsers.map((u) => u.id)
                            )
                          }
                          className="text-xs font-semibold text-blue-600 hover:underline"
                        >
                          {dccMultiAssignees.length === eligibleUsers.length
                            ? "Kosongkan"
                            : "Pilih Semua"}
                        </button>
                      )}
                    </div>
                    {eligibleUsers.length === 0 ? (
                      <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                        Belum ada user aktif di divisi ini.
                      </p>
                    ) : (
                      <div className="grid max-h-40 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                        {eligibleUsers.map((u) => {
                          const checked = dccMultiAssignees.includes(u.id);
                          return (
                            <label
                              key={u.id}
                              className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                                checked
                                  ? "border-blue-300 bg-white text-slate-900"
                                  : "border-transparent text-slate-600 hover:bg-white"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleMultiAssignee(u.id)}
                                className="h-4 w-4 rounded border-slate-300 text-blue-600"
                              />
                              <span className="truncate">
                                {u.name}{" "}
                                <span className="font-normal text-slate-500">
                                  ({formatRoleLabel(u.role)})
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    <p className="mt-1 text-[11px] text-slate-500">
                      Jika lebih dari 1 PIC dipilih, tugas per rack akan
                      didistribusikan secara bergantian (round-robin).
                    </p>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                      Deadline
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={dccDueAt}
                      onChange={(e) => setDccDueAt(e.target.value)}
                      disabled={isCreatingDcc}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                      Prefix / Judul Tugas (opsional)
                    </label>
                    <input
                      type="text"
                      value={dccTitle}
                      onChange={(e) => setDccTitle(e.target.value)}
                      disabled={isCreatingDcc}
                      placeholder="Contoh: DCC Shift Pagi"
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Catatan Instruksi SPV (opsional)
                  </label>
                  <textarea
                    rows={3}
                    value={dccDescription}
                    onChange={(e) => setDccDescription(e.target.value)}
                    disabled={isCreatingDcc}
                    placeholder="Contoh: Pastikan hitung stok di rak atas dan bawah, cek expired date item MSLTC."
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    disabled={isCreatingDcc}
                    onClick={() => setDccModalSource(null)}
                    className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isCreatingDcc}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
                  >
                    {isCreatingDcc ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Membuat Tugas DCC...</span>
                      </>
                    ) : (
                      <>
                        <ClipboardPlus className="h-4 w-4" />
                        <span>Generate Tugas DCC</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal Detail rawJson */}
      {detailRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setDetailRow(null)}
        >
          <div
            className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="font-mono text-xs font-bold text-blue-700">
                  {detailRow.skuNumber} • {detailRow.rackName}
                </p>
                <h2 className="mt-0.5 text-base font-bold text-slate-900">
                  {detailRow.productName || "Detail Baris Stock Onhand"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="font-semibold text-slate-500">Location</dt>
                <dd className="mt-0.5 font-bold text-slate-900">
                  {detailRow.locationName || "-"}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="font-semibold text-slate-500">Product ID</dt>
                <dd className="mt-0.5 font-mono font-bold text-slate-900">
                  {detailRow.productId || "-"}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="font-semibold text-slate-500">
                  Inventory Status
                </dt>
                <dd className="mt-0.5 font-bold text-slate-900">
                  {detailRow.inventoryStatus}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="font-semibold text-slate-500">Stock (Qty)</dt>
                <dd className="mt-0.5 font-mono font-bold text-emerald-700">
                  {detailRow.qty.toLocaleString("id-ID")}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="font-semibold text-slate-500">L1 Category</dt>
                <dd className="mt-0.5 font-bold text-slate-900">
                  {detailRow.l1CategoryName || "-"}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="font-semibold text-slate-500">
                  SOH Latest Timestamp
                </dt>
                <dd className="mt-0.5 font-mono text-[11px] font-bold text-slate-900">
                  {detailRow.sohLatestTimestamp || "-"}
                </dd>
              </div>
              {detailRow.msltc && (
                <div className="col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <dt className="font-bold text-amber-900">Info MSLTC</dt>
                  <dd className="mt-1 text-amber-950">
                    Status: {detailRow.msltc.statusMsltc || "-"} • Expired:{" "}
                    {detailRow.msltc.expiredDate || "-"} • Sisa Hari:{" "}
                    {detailRow.msltc.remainingDays ?? "-"}
                  </dd>
                </div>
              )}
            </dl>

            <div className="mt-5">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Kolom Tambahan dari Superset (rawJson)
              </h3>
              {Object.keys(detailRow.rawData).length === 0 ? (
                <p className="mt-2 rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                  Tidak ada kolom tambahan selain kolom utama.
                </p>
              ) : (
                <dl className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50 text-xs">
                  {Object.entries(detailRow.rawData).map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-start justify-between gap-4 px-3.5 py-2.5"
                    >
                      <dt className="font-mono font-semibold text-slate-600">
                        {k}
                      </dt>
                      <dd className="text-right font-medium text-slate-900 break-all">
                        {v === null || v === undefined || v === ""
                          ? "-"
                          : typeof v === "object"
                            ? JSON.stringify(v)
                            : String(v)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

