"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ClipboardPlus,
  Filter,
  Loader2,
  PackageSearch,
  RotateCcw,
  Search,
  Users,
  X,
} from "lucide-react";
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

interface StockPreviewRow {
  id: string;
  locationName: string;
  productId: string;
  skuNumber: string;
  productName: string;
  inventoryStatus: string;
  rackName: string;
  l1CategoryName: string | null;
  qty: number;
  sloc: string | null;
  rackZone?: string | null;
  rackStorageName?: string | null;
  msltc: {
    expiredDate?: string | null;
    remainingDays: number | null;
    statusMsltc: string | null;
  } | null;
}

interface StockPreviewResponse {
  summary: {
    totalRecords: number;
    totalQty: number;
    uniqueRackCount: number;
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
  items: StockPreviewRow[];
  pagination: {
    page: number;
    pageSize: number;
    totalRecords: number;
    totalPages: number;
  };
}

interface CreateDccTaskModalProps {
  open: boolean;
  onClose: () => void;
  divisions: DivisionOption[];
  users: UserOption[];
  isAllDivisions: boolean;
  allowedDivisionId: string;
  onCreated: (message: string) => void;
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

export function CreateDccTaskModal({
  open,
  onClose,
  divisions,
  users,
  isAllDivisions,
  allowedDivisionId,
  onCreated,
}: CreateDccTaskModalProps) {
  // Stock Onhand filter states
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [locationName, setLocationName] = useState("");
  const [rackInput, setRackInput] = useState("");
  const [appliedRack, setAppliedRack] = useState("");
  const [l1CategoryName, setL1CategoryName] = useState("");
  const [zone, setZone] = useState("");
  const [inventoryStatus, setInventoryStatus] = useState("");
  const [sloc, setSloc] = useState("");
  const [msltc, setMsltc] = useState("");
  const [qtyOp, setQtyOp] = useState("");
  const [qtyVal, setQtyVal] = useState("");
  const [qtyMin, setQtyMin] = useState("");
  const [qtyMax, setQtyMax] = useState("");
  const [page, setPage] = useState(1);

  const [stockData, setStockData] = useState<StockPreviewResponse | null>(null);
  const [isLoadingStock, setIsLoadingStock] = useState(false);
  const [stockError, setStockError] = useState<string | null>(null);

  // Selection mode
  const [sourceMode, setSourceMode] = useState<"filtered" | "selected">(
    "filtered"
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Task assignment states
  const [dccMode, setDccMode] = useState<"SINGLE" | "SPLIT_BY_RACK">(
    "SPLIT_BY_RACK"
  );
  const [divisionId, setDivisionId] = useState(allowedDivisionId);
  const [singleAssignee, setSingleAssignee] = useState("");
  const [multiAssignees, setMultiAssignees] = useState<string[]>([]);
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH">("MEDIUM");
  const [dueAt, setDueAt] = useState(defaultDueAtLocal());
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const eligibleUsers = useMemo(
    () => users.filter((u) => u.isActive && u.divisionId === divisionId),
    [users, divisionId]
  );

  // Reset form when modal opens
  useEffect(() => {
    if (!open) return;

    const initialDiv =
      (!isAllDivisions ? allowedDivisionId : divisions[0]?.id) ||
      allowedDivisionId;
    setDivisionId(initialDiv);

    const candidates = users.filter(
      (u) => u.isActive && u.divisionId === initialDiv
    );
    const staffCandidates = candidates.filter((u) => u.role === "STAFF");
    const defaultPool =
      staffCandidates.length > 0 ? staffCandidates : candidates;

    setSingleAssignee(defaultPool[0]?.id ?? "");
    setMultiAssignees(defaultPool.map((u) => u.id));
    setSourceMode("filtered");
    setSelectedIds(new Set());
    setDccMode("SPLIT_BY_RACK");
    setPriority("MEDIUM");
    setDueAt(defaultDueAtLocal());
    setTitle("");
    setDescription("");
    setFormError(null);
  }, [open, isAllDivisions, allowedDivisionId, divisions, users]);

  const fetchStockPreview = useCallback(async () => {
    if (!open) return;
    setIsLoadingStock(true);
    setStockError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "25");
      if (appliedSearch) params.set("q", appliedSearch);
      if (locationName) params.set("locationName", locationName);
      if (appliedRack) params.set("rackName", appliedRack);
      if (l1CategoryName) params.set("l1CategoryName", l1CategoryName);
      if (zone) params.set("zone", zone);
      if (inventoryStatus) params.set("inventoryStatus", inventoryStatus);
      if (sloc) params.set("sloc", sloc);
      if (msltc) params.set("msltc", msltc);
      if (qtyOp) {
        params.set("qtyOp", qtyOp);
        if (qtyOp === "between") {
          if (qtyMin.trim()) params.set("qtyMin", qtyMin.trim());
          if (qtyMax.trim()) params.set("qtyMax", qtyMax.trim());
        } else if (qtyVal.trim()) {
          params.set("qtyVal", qtyVal.trim());
        }
      }

      const res = await fetch(`/api/dcc/stock-onhand?${params.toString()}`, {
        cache: "no-store",
      });
      if (handleUnauthorizedResponse(res)) return;
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Gagal memuat data Stock Onhand.");
      }
      setStockData(json);
    } catch (err) {
      setStockError(
        err instanceof Error ? err.message : "Gagal memuat data Stock Onhand."
      );
    } finally {
      setIsLoadingStock(false);
    }
  }, [
    open,
    page,
    appliedSearch,
    locationName,
    appliedRack,
    l1CategoryName,
    zone,
    inventoryStatus,
    sloc,
    msltc,
    qtyOp,
    qtyVal,
    qtyMin,
    qtyMax,
  ]);

  useEffect(() => {
    void fetchStockPreview();
  }, [fetchStockPreview]);

  if (!open) return null;

  const items = stockData?.items ?? [];
  const summary = stockData?.summary;
  const options = stockData?.filterOptions;
  const pagination = stockData?.pagination;

  const allOnPageSelected =
    items.length > 0 && items.every((item) => selectedIds.has(item.id));

  function handleApplySearch() {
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
    setL1CategoryName("");
    setZone("");
    setInventoryStatus("");
    setSloc("");
    setMsltc("");
    setQtyOp("");
    setQtyVal("");
    setQtyMin("");
    setQtyMax("");
    setPage(1);
    setSelectedIds(new Set());
    setSourceMode("filtered");
  }

  function toggleSelectRow(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      if (next.size > 0) {
        setSourceMode("selected");
      } else {
        setSourceMode("filtered");
      }
      return next;
    });
  }

  function toggleSelectAllOnPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        for (const item of items) next.delete(item.id);
      } else {
        for (const item of items) next.add(item.id);
      }
      if (next.size > 0) {
        setSourceMode("selected");
      } else {
        setSourceMode("filtered");
      }
      return next;
    });
  }

  function handleDivisionChange(nextDivId: string) {
    setDivisionId(nextDivId);
    const candidates = users.filter(
      (u) => u.isActive && u.divisionId === nextDivId
    );
    const staffCandidates = candidates.filter((u) => u.role === "STAFF");
    const defaultPool =
      staffCandidates.length > 0 ? staffCandidates : candidates;
    setSingleAssignee(defaultPool[0]?.id ?? "");
    setMultiAssignees(defaultPool.map((u) => u.id));
  }

  function toggleMultiAssignee(userId: string) {
    setMultiAssignees((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId]
    );
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    if (sourceMode === "selected" && selectedIds.size === 0) {
      setFormError(
        "Centang minimal 1 baris SKU di tabel atau pilih mode Semua Hasil Filter Aktif."
      );
      return;
    }

    if (sourceMode === "filtered" && (summary?.totalRecords ?? 0) === 0) {
      setFormError(
        "Tidak ada data Stock Onhand yang cocok dengan filter saat ini."
      );
      return;
    }

    if (!divisionId) {
      setFormError("Divisi wajib dipilih.");
      return;
    }

    if (dccMode === "SINGLE" && !singleAssignee) {
      setFormError("Pilih PIC Staff terlebih dahulu.");
      return;
    }

    if (dccMode === "SPLIT_BY_RACK" && multiAssignees.length === 0) {
      setFormError(
        "Pilih minimal 1 PIC Staff untuk pembagian tugas per rack."
      );
      return;
    }

    if (!dueAt) {
      setFormError("Deadline wajib diisi.");
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        source: sourceMode,
        stockOnhandIds:
          sourceMode === "selected" ? Array.from(selectedIds) : undefined,
        filters:
          sourceMode === "filtered"
            ? {
                q: appliedSearch || undefined,
                locationName: locationName || undefined,
                rackName: appliedRack || undefined,
                l1CategoryName: l1CategoryName || undefined,
                zone: zone || undefined,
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
        divisionId,
        assignedTo: dccMode === "SINGLE" ? singleAssignee : undefined,
        assigneeIds: dccMode === "SPLIT_BY_RACK" ? multiAssignees : undefined,
        priority,
        dueAt: new Date(dueAt).toISOString(),
        title: title.trim() || null,
        description: description.trim() || null,
      };

      const res = await fetch("/api/dcc/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (handleUnauthorizedResponse(res)) return;

      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(json?.error || "Gagal membuat tugas DCC.");
        setIsSubmitting(false);
        return;
      }

      onCreated(
        `Berhasil membuat ${Number(json.createdCount ?? 0).toLocaleString("id-ID")} tugas DCC (${Number(json.totalItems ?? 0).toLocaleString("id-ID")} SKU).`
      );
      onClose();
    } catch {
      setFormError("Tidak dapat terhubung ke server.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        className="max-h-[94vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3.5 dark:border-slate-800">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
              <Boxes className="h-5 w-5 text-teal-600 dark:text-teal-400" />
              <span>Buat &amp; Assign Tugas DCC (Daily Cycle Count)</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              Filter data Stock Update Onhand, pilih item atau proses seluruh
              hasil filter tanpa batas maksimal, lalu assign ke Staff.
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-5">
          {/* BAGIAN 1: Filter & Preview Stock Update Onhand */}
          <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Filter className="h-4 w-4 text-blue-600" />
                <span>1. Filter Stock Update Onhand</span>
                <span className="ml-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-800">
                  {isLoadingStock
                    ? "..."
                    : `${(summary?.totalRecords ?? 0).toLocaleString("id-ID")} SKU • ${(summary?.uniqueRackCount ?? 0).toLocaleString("id-ID")} Rack`}
                </span>
              </h3>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
                  <input
                    type="checkbox"
                    checked={msltc !== ""}
                    onChange={(e) => {
                      setMsltc(e.target.checked ? "only" : "");
                      setPage(1);
                    }}
                    className="h-3.5 w-3.5 rounded border-amber-400 text-amber-600"
                  />
                  <span>Hanya MSLTC</span>
                </label>

                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleApplySearch();
                    }
                  }}
                  placeholder="Cari SKU, Product ID, Nama..."
                  className="min-h-[38px] w-full rounded-xl border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <select
                value={locationName}
                onChange={(e) => {
                  setLocationName(e.target.value);
                  setPage(1);
                }}
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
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
                list="modal-dcc-rack-options"
                value={rackInput}
                onChange={(e) => setRackInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleApplySearch();
                  }
                }}
                placeholder="Prefix Rack (mis. L2-AMD-A9)"
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <datalist id="modal-dcc-rack-options">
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
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">Semua Kategori L1</option>
                {(options?.categories ?? []).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={zone}
                onChange={(e) => {
                  setZone(e.target.value);
                  setPage(1);
                }}
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">Semua Zona</option>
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
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">Semua Status</option>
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
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">Semua SLOC</option>
                {(options?.slocs ?? []).map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.label}
                  </option>
                ))}
              </select>

              <div className="flex gap-1.5">
                <select
                  value={qtyOp}
                  onChange={(e) => {
                    setQtyOp(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-[38px] w-24 shrink-0 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                >
                  <option value="">Qty: All</option>
                  <option value="eq">=</option>
                  <option value="gt">&gt;</option>
                  <option value="gte">&gt;=</option>
                  <option value="lt">&lt;</option>
                  <option value="lte">&lt;=</option>
                  <option value="between">Range</option>
                </select>
                {qtyOp === "between" ? (
                  <>
                    <input
                      type="number"
                      step="any"
                      value={qtyMin}
                      onChange={(e) => {
                        setQtyMin(e.target.value);
                        setPage(1);
                      }}
                      placeholder="Min"
                      className="min-h-[38px] w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-xs"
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
                      className="min-h-[38px] w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    />
                  </>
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
                    placeholder="Qty"
                    className="min-h-[38px] w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                  />
                )}
              </div>

              <button
                type="button"
                onClick={handleApplySearch}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Terapkan Filter</span>
              </button>
            </div>

            {stockError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {stockError}
              </div>
            )}

            {/* Pilihan Sumber Data: Semua Hasil Filter (Unlimited) vs Manual Centang */}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setSourceMode("filtered")}
                className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                  sourceMode === "filtered"
                    ? "border-teal-600 bg-teal-50 text-teal-950 ring-1 ring-teal-600 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-100"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <p className="font-bold">
                  Semua Hasil Filter Aktif (
                  {(summary?.totalRecords ?? 0).toLocaleString("id-ID")} SKU)
                </p>
                <p className="mt-0.5 text-[11px] opacity-80">
                  Mengambil seluruh{" "}
                  {(summary?.totalRecords ?? 0).toLocaleString("id-ID")} baris
                  sesuai filter aktif (tanpa batas maksimal).
                </p>
              </button>

              <button
                type="button"
                onClick={() => setSourceMode("selected")}
                className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                  sourceMode === "selected"
                    ? "border-teal-600 bg-teal-50 text-teal-950 ring-1 ring-teal-600 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-100"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <p className="font-bold">
                  Pilih Manual Baris Tertentu ({selectedIds.size} dicentang)
                </p>
                <p className="mt-0.5 text-[11px] opacity-80">
                  Centang baris SKU/Rack tertentu pada tabel preview di bawah
                  (tanpa batas).
                </p>
              </button>
            </div>

            {/* Tabel Preview Stock Onhand */}
            <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
              {isLoadingStock ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  <span>Memuat data Stock Onhand...</span>
                </div>
              ) : items.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                  <PackageSearch className="h-6 w-6 text-slate-400" />
                  <p className="mt-1.5 text-xs font-semibold text-slate-800">
                    Tidak ada baris Stock Onhand yang cocok
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Ubah filter atau lakukan sync di{" "}
                    <Link
                      href="/dashboard/dcc/settings"
                      className="font-semibold text-blue-600 underline"
                    >
                      Pengaturan Superset
                    </Link>
                    .
                  </p>
                </div>
              ) : (
                <>
                  <div className="max-h-56 overflow-auto">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                        <tr>
                          <th className="w-9 px-3 py-2">
                            <input
                              type="checkbox"
                              checked={allOnPageSelected}
                              onChange={toggleSelectAllOnPage}
                              aria-label="Pilih semua baris halaman ini"
                              className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                            />
                          </th>
                          <th className="px-2.5 py-2">Rack</th>
                          <th className="px-2.5 py-2">SKU &amp; Produk</th>
                          <th className="px-2.5 py-2">Kategori L1</th>
                          <th className="px-2.5 py-2">Location</th>
                          <th className="px-2.5 py-2 text-right">Stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {items.map((row) => {
                          const checked = selectedIds.has(row.id);
                          return (
                            <tr
                              key={row.id}
                              onClick={() => toggleSelectRow(row.id)}
                              className={`cursor-pointer hover:bg-slate-50 ${
                                checked ? "bg-teal-50/50" : ""
                              }`}
                            >
                              <td
                                className="px-3 py-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSelectRow(row.id)}
                                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                                />
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2 font-mono font-bold text-slate-900">
                                <p>{row.rackName || "-"}</p>
                                {(row.sloc || row.rackStorageName) && (
                                  <p className="font-sans text-[10px] font-medium text-slate-500">
                                    {[row.sloc, row.rackStorageName]
                                      .filter(Boolean)
                                      .join(" • ")}
                                  </p>
                                )}
                              </td>
                              <td className="px-2.5 py-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono font-bold text-slate-900">
                                    {row.skuNumber}
                                  </span>
                                  {row.msltc && (
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                      MSLTC
                                      {row.msltc.remainingDays !== null
                                        ? ` (${row.msltc.remainingDays}h)`
                                        : ""}
                                    </span>
                                  )}
                                </div>
                                <p className="line-clamp-1 text-[11px] text-slate-600">
                                  {row.productName}
                                </p>
                              </td>
                              <td className="px-2.5 py-2 text-[11px] text-slate-600">
                                {row.l1CategoryName || "-"}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2 text-[11px] text-slate-600">
                                {row.locationName || "-"}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono font-bold text-slate-900">
                                {row.qty.toLocaleString("id-ID")}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                    <span>
                      Hal <strong>{pagination?.page ?? 1}</strong> /{" "}
                      <strong>{pagination?.totalPages ?? 1}</strong> (
                      {(pagination?.totalRecords ?? 0).toLocaleString("id-ID")}{" "}
                      baris)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-45"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={page >= (pagination?.totalPages ?? 1)}
                        onClick={() =>
                          setPage((p) =>
                            Math.min(pagination?.totalPages ?? 1, p + 1)
                          )
                        }
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-45"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* BAGIAN 2: Pengaturan Penugasan & Assign PIC */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-bold text-slate-900">
              2. Pengaturan Penugasan &amp; Assign PIC Staff
            </h3>

            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setDccMode("SINGLE")}
                className={`rounded-xl border p-3 text-left transition ${
                  dccMode === "SINGLE"
                    ? "border-blue-600 bg-blue-50 ring-2 ring-blue-600/20"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <p className="text-sm font-bold text-slate-900">
                  Gabung Jadi 1 Tugas
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Semua SKU &amp; rack terpilih masuk ke 1 tugas untuk 1 PIC.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setDccMode("SPLIT_BY_RACK")}
                className={`rounded-xl border p-3 text-left transition ${
                  dccMode === "SPLIT_BY_RACK"
                    ? "border-blue-600 bg-blue-50 ring-2 ring-blue-600/20"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <p className="text-sm font-bold text-slate-900">
                  Pisah Otomatis Per Rack
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Buat 1 tugas per rack unik &amp; bagi rata ke PIC Staff
                  terpilih.
                </p>
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Divisi
                </label>
                <select
                  value={divisionId}
                  onChange={(e) => handleDivisionChange(e.target.value)}
                  disabled={isSubmitting || !isAllDivisions}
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
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Prioritas
                </label>
                <select
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as "LOW" | "MEDIUM" | "HIGH")
                  }
                  disabled={isSubmitting}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Deadline
                </label>
                <input
                  type="datetime-local"
                  required
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                  disabled={isSubmitting}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {dccMode === "SINGLE" ? (
              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  PIC Staff
                </label>
                <select
                  value={singleAssignee}
                  onChange={(e) => setSingleAssignee(e.target.value)}
                  disabled={isSubmitting || eligibleUsers.length === 0}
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
                  <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
                    <Users className="h-4 w-4 text-blue-600" />
                    <span>
                      Daftar PIC Staff ({multiAssignees.length} dipilih)
                    </span>
                  </label>
                  {eligibleUsers.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setMultiAssignees(
                          multiAssignees.length === eligibleUsers.length
                            ? []
                            : eligibleUsers.map((u) => u.id)
                        )
                      }
                      className="text-xs font-semibold text-blue-600 hover:underline"
                    >
                      {multiAssignees.length === eligibleUsers.length
                        ? "Kosongkan"
                        : "Pilih Semua"}
                    </button>
                  )}
                </div>
                {eligibleUsers.length === 0 ? (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                    Belum ada user aktif di divisi ini. Pilih divisi lain atau
                    tambahkan Staff terlebih dahulu di menu User.
                  </p>
                ) : (
                  <div className="grid max-h-36 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {eligibleUsers.map((u) => {
                      const checked = multiAssignees.includes(u.id);
                      return (
                        <label
                          key={u.id}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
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
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Prefix / Judul Tugas (opsional)
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Contoh: DCC Shift Pagi"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Catatan Instruksi SPV (opsional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Contoh: Cek fisik rak atas & bawah, catat barang near expired"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {isSubmitting && (
            <div
              role="status"
              className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs text-teal-900 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-100"
            >
              <div className="flex items-center gap-2.5 font-semibold">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-600 dark:text-teal-400" />
                <span>
                  Sedang memproses &amp; membuat tugas DCC untuk{" "}
                  {(sourceMode === "selected"
                    ? selectedIds.size
                    : summary?.totalRecords ?? 0
                  ).toLocaleString("id-ID")}{" "}
                  SKU secara bertahap (chunking)... Mohon tunggu hingga selesai.
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-teal-200/80 dark:bg-teal-900">
                <div className="h-full w-2/3 animate-pulse rounded-full bg-teal-600 dark:bg-teal-400" />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    Memproses{" "}
                    {(sourceMode === "selected"
                      ? selectedIds.size
                      : summary?.totalRecords ?? 0
                    ).toLocaleString("id-ID")}{" "}
                    SKU...
                  </span>
                </>
              ) : (
                <>
                  <ClipboardPlus className="h-4 w-4" />
                  <span>Generate &amp; Assign Tugas DCC</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
