"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Save,
  Send,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { handleUnauthorizedResponse } from "@/lib/client-auth";
import { compressProofImage } from "@/lib/image-compress";

export interface StaffDccTaskItem {
  id: string;
  locationName: string;
  productId: string;
  skuNumber: string;
  productName: string;
  rackName: string;
  rackStorageName: string | null;
  slocCode: string | null;
  inventoryStatus: string;
  systemQty: number;
  slocActualStatus: "MATCH" | "UNMATCH" | string | null;
  slocActualNote: string | null;
  expiredDate: string | null;
  sisaMsltcDays: number | null;
  fisikGood: number | null;
  fisikBad: number | null;
  badReason: string | null;
  salesQty: number | null;
  actualQty: number | null;
  varianceQty: number | null;
  labelBarcodeProduct: "ADA" | "TIDAK_ADA" | string | null;
  labelSloc: "ADA" | "TIDAK_ADA" | string | null;
  evidencePhoto1: string | null;
  evidencePhoto2: string | null;
  itemNotes: string | null;
  isCounted: boolean;
}

export interface StaffDccSummary {
  totalItems: number;
  countedItems: number;
  matchedItems: number;
  varianceItems: number;
  totalSystemQty: number;
  totalActualQty: number;
  totalVarianceQty: number;
}

interface ItemDraft {
  slocActualStatus: "MATCH" | "UNMATCH" | null;
  slocActualNote: string;
  expiredDate: string;
  fisikGood: string;
  fisikBad: string;
  badReason: string;
  salesQty: string;
  labelBarcodeProduct: "ADA" | "TIDAK_ADA" | null;
  labelSloc: "ADA" | "TIDAK_ADA" | null;
  itemNotes: string;
}

interface DccStaffInputFormProps {
  taskId: string;
  taskTitle: string;
  taskStatus: string;
  revisionNotes: string | null;
  staffNotes: string | null;
  picName: string;
  items: StaffDccTaskItem[];
  onItemsUpdated: (items: StaffDccTaskItem[], summary: StaffDccSummary) => void;
  onTaskSubmitted: (updatedTask: unknown) => void;
  onPreviewPhoto: (url: string) => void;
  onToast: (type: "success" | "error", message: string) => void;
  onClose: () => void;
}

function getTodayWibYmdLocal(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

function calcSisaDays(
  expiredDate: string,
  fallbackDays: number | null
): number | null {
  const trimmed = expiredDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const expMs = Date.parse(`${trimmed}T00:00:00Z`);
    const todayMs = Date.parse(`${getTodayWibYmdLocal()}T00:00:00Z`);
    if (Number.isFinite(expMs) && Number.isFinite(todayMs)) {
      return Math.round((expMs - todayMs) / (24 * 60 * 60 * 1000));
    }
  }
  if (trimmed === "") return null;
  return fallbackDays;
}

function parseRequiredNonNegative(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function parseOptionalNonNegative(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return 0;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function buildInitialDraft(item: StaffDccTaskItem): ItemDraft {
  return {
    slocActualStatus:
      item.slocActualStatus === "MATCH" || item.slocActualStatus === "UNMATCH"
        ? item.slocActualStatus
        : null,
    slocActualNote: item.slocActualNote ?? "",
    expiredDate: item.expiredDate ?? "",
    fisikGood:
      item.fisikGood !== null && item.fisikGood !== undefined
        ? String(item.fisikGood)
        : "",
    fisikBad:
      item.fisikBad !== null && item.fisikBad !== undefined
        ? String(item.fisikBad)
        : "0",
    badReason: item.badReason ?? "",
    salesQty:
      item.salesQty !== null && item.salesQty !== undefined
        ? String(item.salesQty)
        : "0",
    labelBarcodeProduct:
      item.labelBarcodeProduct === "ADA" ||
      item.labelBarcodeProduct === "TIDAK_ADA"
        ? item.labelBarcodeProduct
        : null,
    labelSloc:
      item.labelSloc === "ADA" || item.labelSloc === "TIDAK_ADA"
        ? item.labelSloc
        : null,
    itemNotes: item.itemNotes ?? "",
  };
}

function evaluateDraftCompleteness(
  draft: ItemDraft,
  item: StaffDccTaskItem
): { complete: boolean; missing: string[]; badRequiresExtra: boolean } {
  const missing: string[] = [];

  if (!draft.slocActualStatus) missing.push("SLOC Actual");

  // Expired Date opsional; hanya cek format bila diisi
  if (
    draft.expiredDate.trim() !== "" &&
    !/^\d{4}-\d{2}-\d{2}$/.test(draft.expiredDate.trim())
  ) {
    missing.push("Format Expired Date");
  }

  // Fisik Good WAJIB >= 0
  if (parseRequiredNonNegative(draft.fisikGood) === null) {
    missing.push("Fisik Good");
  }

  // Fisik Bad & Sales opsional (default 0)
  const parsedBad = parseOptionalNonNegative(draft.fisikBad);
  if (parsedBad === null) missing.push("Fisik Bad tidak valid");
  if (parseOptionalNonNegative(draft.salesQty) === null) {
    missing.push("Sales tidak valid");
  }

  if (!draft.labelBarcodeProduct) missing.push("Label Barcode Product");
  if (!draft.labelSloc) missing.push("Label SLOC");

  // Kondisi Barang Bad > 0: wajib Alasan Barang Bad + minimal Evidence 1
  const badQty = parsedBad ?? 0;
  const badRequiresExtra = badQty > 0;
  if (badRequiresExtra) {
    if (!draft.badReason.trim()) {
      missing.push("Alasan Barang Bad");
    }
    if (!item.evidencePhoto1) {
      missing.push("Foto Evidence 1");
    }
  }

  return {
    complete: missing.length === 0,
    missing,
    badRequiresExtra,
  };
}

function formatProofUrl(path: string | null): string | null {
  if (!path) return null;
  return `/api/proofs/${path}`;
}

export function DccStaffInputForm({
  taskId,
  taskTitle,
  taskStatus,
  revisionNotes,
  staffNotes,
  picName,
  items,
  onItemsUpdated,
  onTaskSubmitted,
  onPreviewPhoto,
  onToast,
  onClose,
}: DccStaffInputFormProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, ItemDraft>>(() => {
    const init: Record<string, ItemDraft> = {};
    for (const item of items) {
      init[item.id] = buildInitialDraft(item);
    }
    return init;
  });
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(() => new Set());
  const [completionNotes, setCompletionNotes] = useState(staffNotes ?? "");
  const [isSavingItem, setIsSavingItem] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<"1" | "2" | null>(null);
  const [deletingSlot, setDeletingSlot] = useState<"1" | "2" | null>(null);
  const [uploadInfo, setUploadInfo] = useState<string | null>(null);
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const camera1Ref = useRef<HTMLInputElement | null>(null);
  const camera2Ref = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const item of items) {
        if (!next[item.id]) {
          next[item.id] = buildInitialDraft(item);
        }
      }
      return next;
    });
    if (selectedIndex >= items.length && items.length > 0) {
      setSelectedIndex(0);
    }
  }, [items, selectedIndex]);

  const currentItem = items[selectedIndex] ?? items[0] ?? null;
  const currentDraft: ItemDraft = currentItem
    ? (drafts[currentItem.id] ?? buildInitialDraft(currentItem))
    : {
        slocActualStatus: null,
        slocActualNote: "",
        expiredDate: "",
        fisikGood: "",
        fisikBad: "0",
        badReason: "",
        salesQty: "0",
        labelBarcodeProduct: null,
        labelSloc: null,
        itemNotes: "",
      };

  const allStatus = useMemo(() => {
    let completeCount = 0;
    const perItem: Record<
      string,
      { complete: boolean; missing: string[]; badRequiresExtra: boolean }
    > = {};
    for (const item of items) {
      const draft = drafts[item.id] ?? buildInitialDraft(item);
      const check = evaluateDraftCompleteness(draft, item);
      perItem[item.id] = check;
      if (check.complete) completeCount += 1;
    }
    return {
      completeCount,
      totalCount: items.length,
      allComplete: items.length > 0 && completeCount === items.length,
      perItem,
    };
  }, [items, drafts]);

  function updateCurrentField<K extends keyof ItemDraft>(
    field: K,
    value: ItemDraft[K]
  ) {
    if (!currentItem) return;
    setFormError(null);
    setDrafts((prev) => ({
      ...prev,
      [currentItem.id]: {
        ...(prev[currentItem.id] ?? buildInitialDraft(currentItem)),
        [field]: value,
      },
    }));
    setDirtyIds((prev) => {
      const next = new Set(prev);
      next.add(currentItem.id);
      return next;
    });
  }

  function stepStockField(
    field: "fisikGood" | "fisikBad" | "salesQty",
    delta: number
  ) {
    const currentVal = parseOptionalNonNegative(currentDraft[field]) ?? 0;
    const nextVal = Math.max(0, Math.round((currentVal + delta) * 1000) / 1000);
    updateCurrentField(field, String(nextVal));
  }

  function buildPayloadForItem(item: StaffDccTaskItem, draft: ItemDraft) {
    const fisikGood = parseRequiredNonNegative(draft.fisikGood);
    const fisikBad = parseOptionalNonNegative(draft.fisikBad) ?? 0;
    const salesQty = parseOptionalNonNegative(draft.salesQty) ?? 0;
    const actualQty =
      fisikGood !== null
        ? Math.round((fisikGood + fisikBad + salesQty) * 1000) / 1000
        : null;

    return {
      id: item.id,
      slocActualStatus: draft.slocActualStatus,
      slocActualNote:
        draft.slocActualStatus === "UNMATCH"
          ? draft.slocActualNote.trim() || null
          : null,
      expiredDate: draft.expiredDate.trim() || null,
      fisikGood,
      fisikBad,
      badReason: fisikBad > 0 ? draft.badReason.trim() || null : null,
      salesQty,
      actualQty,
      labelBarcodeProduct: draft.labelBarcodeProduct,
      labelSloc: draft.labelSloc,
      itemNotes: draft.itemNotes.trim() || null,
    };
  }

  async function saveItemsToServer(
    targetItems: StaffDccTaskItem[],
    silent = false
  ): Promise<boolean> {
    if (targetItems.length === 0) return true;
    setFormError(null);

    // Validasi aturan wajib Fisik Bad > 0 sebelum kirim ke server
    for (const item of targetItems) {
      const draft = drafts[item.id] ?? buildInitialDraft(item);
      const badQty = parseOptionalNonNegative(draft.fisikBad);
      if (badQty === null) {
        setFormError(`SKU ${item.skuNumber}: Nilai Fisik Bad tidak valid.`);
        return false;
      }
      if (badQty > 0) {
        if (!draft.badReason.trim()) {
          setFormError(
            `SKU ${item.skuNumber}: Alasan / Keterangan Barang Bad wajib diisi karena Fisik Bad > 0.`
          );
          return false;
        }
        if (!item.evidencePhoto1) {
          setFormError(
            `SKU ${item.skuNumber}: Minimal 1 foto bukti (Evidence 1) wajib diunggah karena Fisik Bad > 0.`
          );
          return false;
        }
      }
    }

    setIsSavingItem(true);

    try {
      const payloadItems = targetItems.map((item) =>
        buildPayloadForItem(item, drafts[item.id] ?? buildInitialDraft(item))
      );

      const res = await fetch(`/api/tasks/${taskId}/dcc-items`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: payloadItems }),
      });
      if (handleUnauthorizedResponse(res)) return false;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || "Gagal menyimpan progres Input DCC.");
        return false;
      }

      const freshItems: StaffDccTaskItem[] = data.dccItems ?? items;
      onItemsUpdated(freshItems, data.dccSummary);
      setDirtyIds((prev) => {
        const next = new Set(prev);
        for (const item of targetItems) next.delete(item.id);
        return next;
      });
      if (!silent) {
        onToast(
          "success",
          targetItems.length === 1
            ? `Data SKU ${targetItems[0].skuNumber} berhasil disimpan.`
            : `Progres ${targetItems.length} item DCC berhasil disimpan.`
        );
      }
      return true;
    } catch {
      setFormError("Koneksi terputus saat menyimpan progres Input DCC.");
      return false;
    } finally {
      setIsSavingItem(false);
    }
  }

  async function handleSelectIndex(nextIndex: number) {
    if (
      nextIndex < 0 ||
      nextIndex >= items.length ||
      nextIndex === selectedIndex
    ) {
      return;
    }
    // Auto-save item aktif jika dirty dan tidak terhalang syarat Fisik Bad > 0 yang belum lengkap
    if (currentItem && dirtyIds.has(currentItem.id)) {
      const draft = drafts[currentItem.id] ?? buildInitialDraft(currentItem);
      const badQty = parseOptionalNonNegative(draft.fisikBad) ?? 0;
      const canAutoSave =
        badQty === 0 || (Boolean(draft.badReason.trim()) && Boolean(currentItem.evidencePhoto1));
      if (canAutoSave) {
        await saveItemsToServer([currentItem], true);
      }
    }
    setUploadInfo(null);
    setFormError(null);
    setSelectedIndex(nextIndex);
  }

  async function handleEvidenceCapture(
    slot: "1" | "2",
    file: File | undefined
  ) {
    if (!file || !currentItem) return;
    setFormError(null);
    setUploadInfo(null);
    setUploadingSlot(slot);

    try {
      const compressed = await compressProofImage(file);
      const formData = new FormData();
      formData.append("file", compressed.file);
      formData.append("dccItemId", currentItem.id);
      formData.append("evidenceSlot", slot);

      const res = await fetch(`/api/tasks/${taskId}/proof`, {
        method: "POST",
        body: formData,
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || `Gagal mengunggah Evidence ${slot}.`);
        return;
      }

      if (data.dccItems && data.dccSummary) {
        onItemsUpdated(data.dccItems, data.dccSummary);
      }
      const compressedKb = Math.max(
        1,
        Math.round(compressed.compressedBytes / 1024)
      );
      setUploadInfo(
        `Evidence ${slot} tersimpan (${compressedKb} KB, ${compressed.width}×${compressed.height}px).`
      );
      onToast("success", `Foto Evidence ${slot} berhasil diunggah.`);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : `Gagal memproses foto Evidence ${slot}.`
      );
    } finally {
      setUploadingSlot(null);
      if (slot === "1" && camera1Ref.current) camera1Ref.current.value = "";
      if (slot === "2" && camera2Ref.current) camera2Ref.current.value = "";
    }
  }

  async function handleDeleteEvidence(slot: "1" | "2") {
    if (!currentItem) return;
    setFormError(null);
    setDeletingSlot(slot);
    try {
      const res = await fetch(
        `/api/tasks/${taskId}/proof?dccItemId=${encodeURIComponent(currentItem.id)}&evidenceSlot=${slot}`,
        { method: "DELETE" }
      );
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || `Gagal menghapus Evidence ${slot}.`);
        return;
      }
      if (data.dccItems && data.dccSummary) {
        onItemsUpdated(data.dccItems, data.dccSummary);
      }
      onToast("success", `Foto Evidence ${slot} berhasil dihapus.`);
    } catch {
      setFormError("Koneksi terputus saat menghapus foto evidence.");
    } finally {
      setDeletingSlot(null);
    }
  }

  async function handleSubmitDccReview() {
    setFormError(null);

    if (!allStatus.allComplete) {
      const firstIncompleteIdx = items.findIndex(
        (it) => !allStatus.perItem[it.id]?.complete
      );
      if (firstIncompleteIdx >= 0) {
        const incompleteItem = items[firstIncompleteIdx];
        const missing = allStatus.perItem[incompleteItem.id]?.missing ?? [];
        setSelectedIndex(firstIncompleteIdx);
        setFormError(
          `SKU ${incompleteItem.skuNumber} (${incompleteItem.rackName}) belum lengkap: ${missing.join(", ")}.`
        );
      } else {
        setFormError("Lengkapi seluruh item DCC sebelum mengirim review SPV.");
      }
      return;
    }

    setIsSubmittingReview(true);
    try {
      const unsavedItems = items.filter(
        (it) => dirtyIds.has(it.id) || !it.isCounted
      );
      if (unsavedItems.length > 0) {
        const saved = await saveItemsToServer(unsavedItems, true);
        if (!saved) {
          setIsSubmittingReview(false);
          return;
        }
      }

      const res = await fetch(`/api/my-tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SUBMIT_REVIEW",
          staffNotes: completionNotes.trim() || null,
        }),
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || "Gagal mengirim tugas DCC untuk review.");
        return;
      }

      onTaskSubmitted(data.task);
    } catch {
      setFormError("Tidak dapat terhubung ke server.");
    } finally {
      setIsSubmittingReview(false);
    }
  }

  if (!currentItem) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 dark:bg-slate-950/80">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
          <p className="text-sm font-bold">
            Tidak ada item SKU pada tugas DCC ini.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-100 px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            Tutup
          </button>
        </div>
      </div>
    );
  }

  const goodParsed = parseRequiredNonNegative(currentDraft.fisikGood);
  const goodNum = goodParsed ?? 0;
  const badNum = parseOptionalNonNegative(currentDraft.fisikBad) ?? 0;
  const salesNum = parseOptionalNonNegative(currentDraft.salesQty) ?? 0;
  const totalFisik = Math.round((goodNum + badNum + salesNum) * 1000) / 1000;
  const varianceQty =
    Math.round((totalFisik - currentItem.systemQty) * 1000) / 1000;
  const isMatchQty = Math.abs(varianceQty) < 0.0001;
  const hasBadStock = badNum > 0;

  const sisaDays = calcSisaDays(
    currentDraft.expiredDate,
    currentItem.sisaMsltcDays
  );
  const currentCheck = allStatus.perItem[currentItem.id] ?? {
    complete: false,
    missing: [],
    badRequiresExtra: hasBadStock,
  };
  const ev1Url = formatProofUrl(currentItem.evidencePhoto1);
  const ev2Url = formatProofUrl(currentItem.evidencePhoto2);

  const isBusy =
    isSavingItem ||
    uploadingSlot !== null ||
    deletingSlot !== null ||
    isSubmittingReview;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 dark:bg-slate-950/80 sm:items-center sm:p-4">
      <div className="flex max-h-[95vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:rounded-2xl">
        {/* Sticky Theme-Aware Header */}
        <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-teal-700 ring-1 ring-teal-200 dark:bg-teal-500/20 dark:text-teal-300 dark:ring-teal-500/40">
                  <Boxes className="h-3.5 w-3.5" />
                  INPUT DCC
                </span>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  {allStatus.completeCount}/{allStatus.totalCount} SKU Lengkap
                </span>
              </div>
              <h2 className="mt-1 truncate text-base font-bold text-slate-900 dark:text-slate-100">
                {taskTitle}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup form Input DCC"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Progress Bar & Multi-Item SKU/Rack Selector */}
          <div className="mt-3">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className={`h-full rounded-full transition-all ${
                  allStatus.allComplete ? "bg-emerald-500" : "bg-teal-600 dark:bg-teal-400"
                }`}
                style={{
                  width: `${
                    allStatus.totalCount > 0
                      ? Math.round(
                          (allStatus.completeCount / allStatus.totalCount) * 100
                        )
                      : 0
                  }%`,
                }}
              />
            </div>

            {items.length > 1 && (
              <div className="mt-2.5 flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={selectedIndex <= 0 || isBusy}
                  onClick={() => void handleSelectIndex(selectedIndex - 1)}
                  aria-label="SKU sebelumnya"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>

                <div className="flex flex-1 gap-1.5 overflow-x-auto pb-0.5">
                  {items.map((it, idx) => {
                    const active = idx === selectedIndex;
                    const done = allStatus.perItem[it.id]?.complete;
                    return (
                      <button
                        key={it.id}
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSelectIndex(idx)}
                        className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                          active
                            ? "border-teal-600 bg-teal-600 text-white shadow-xs dark:border-teal-400"
                            : done
                              ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-600/50 dark:bg-emerald-950/50 dark:text-emerald-300"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        }`}
                      >
                        {done ? (
                          <CheckCircle2
                            className={`h-3.5 w-3.5 shrink-0 ${
                              active
                                ? "text-white"
                                : "text-emerald-600 dark:text-emerald-400"
                            }`}
                          />
                        ) : (
                          <span className="h-2 w-2 rounded-full bg-amber-500" />
                        )}
                        <span className="font-mono">{it.skuNumber}</span>
                        <span className="text-[10px] opacity-75">
                          ({it.rackName})
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={selectedIndex >= items.length - 1 || isBusy}
                  onClick={() => void handleSelectIndex(selectedIndex + 1)}
                  aria-label="SKU berikutnya"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Scrollable 4-Section Input Body */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-white px-4 py-4 dark:bg-slate-900 sm:px-5">
          {taskStatus === "REVISION" && revisionNotes && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950 dark:border-amber-500/50 dark:bg-amber-950/50 dark:text-amber-100">
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Catatan Revisi SPV
              </p>
              <p className="mt-1">{revisionNotes}</p>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-red-300 bg-red-50 px-3.5 py-3 text-sm text-red-800 dark:border-red-500/50 dark:bg-red-950/60 dark:text-red-100"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
              <span>{formError}</span>
            </div>
          )}

          {/* ===================================================== */}
          {/* 1. INFORMASI SKU (Read-only, otomatis terisi)         */}
          {/* ===================================================== */}
          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/70">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-700">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                1. INFORMASI SKU
              </h3>
              <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                Item {selectedIndex + 1} / {items.length}
              </span>
            </div>

            <div className="space-y-3">
              {/* PIC DCC */}
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                  PIC DCC (Otomatis dari Login)
                </label>
                <div className="flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
                  {picName}
                </div>
              </div>

              {/* SKU No * & Product Name */}
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                  SKU No <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <div className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 font-mono text-base font-extrabold text-teal-700 dark:border-slate-700 dark:bg-slate-950 dark:text-teal-300">
                  <span>{currentItem.skuNumber}</span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-sans text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {currentItem.inventoryStatus}
                  </span>
                </div>
                <div className="mt-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold leading-snug text-slate-800 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-200">
                  {currentItem.productName || "-"}
                </div>
              </div>

              {/* SLOC Existing & Stock Sistem (Live) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                    SLOC Existing
                  </label>
                  <div className="flex min-h-[44px] flex-col justify-center rounded-xl border border-slate-200 bg-white px-3.5 py-2 dark:border-slate-700 dark:bg-slate-950">
                    <span className="font-mono text-sm font-extrabold text-slate-900 dark:text-slate-100">
                      {currentItem.rackName || "-"}
                    </span>
                    {currentItem.slocCode && (
                      <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                        SLOC: {currentItem.slocCode}
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                    Stock Sistem (Live)
                  </label>
                  <div className="flex min-h-[44px] items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-3.5 dark:border-blue-500/40 dark:bg-blue-950/40">
                    <span className="text-xs font-semibold text-blue-800 dark:text-blue-200">
                      Qty Live
                    </span>
                    <span className="font-mono text-xl font-extrabold text-blue-700 dark:text-blue-300">
                      {currentItem.systemQty.toLocaleString("id-ID")}
                    </span>
                  </div>
                </div>
              </div>

              {/* rack_storage_name */}
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                  rack_storage_name
                </label>
                <div className="flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-indigo-700 dark:border-slate-700 dark:bg-slate-950 dark:text-indigo-300">
                  {currentItem.rackStorageName ||
                    "Belum tersedia di RackMaster"}
                </div>
              </div>
            </div>
          </section>

          {/* ===================================================== */}
          {/* 2. LOKASI & EXPIRED DATE                              */}
          {/* ===================================================== */}
          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/70">
            <h3 className="mb-3 flex items-center gap-1.5 border-b border-slate-200 pb-2.5 text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:border-slate-700 dark:text-teal-400">
              <MapPin className="h-4 w-4" />
              <span>2. LOKASI &amp; EXPIRED DATE</span>
            </h3>

            <div className="space-y-3.5">
              {/* SLOC Actual * */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  SLOC Actual <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      updateCurrentField("slocActualStatus", "MATCH")
                    }
                    className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border text-sm font-extrabold transition ${
                      currentDraft.slocActualStatus === "MATCH"
                        ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Match</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      updateCurrentField("slocActualStatus", "UNMATCH")
                    }
                    className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border text-sm font-extrabold transition ${
                      currentDraft.slocActualStatus === "UNMATCH"
                        ? "border-red-600 bg-red-600 text-white shadow-sm"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    <AlertTriangle className="h-4 w-4" />
                    <span>Unmatch</span>
                  </button>
                </div>

                {currentDraft.slocActualStatus === "UNMATCH" && (
                  <div className="mt-2.5">
                    <label className="mb-1 block text-xs font-semibold text-amber-800 dark:text-amber-300">
                      Lokasi / Rak Aktual Ditemukan (Opsional)
                    </label>
                    <input
                      type="text"
                      value={currentDraft.slocActualNote}
                      onChange={(e) =>
                        updateCurrentField("slocActualNote", e.target.value)
                      }
                      disabled={isBusy}
                      placeholder="Contoh: Ditemukan di rak L1-AMD-RB3-T2-1"
                      className="min-h-[44px] w-full rounded-xl border border-amber-400 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none dark:border-amber-500/50 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                  </div>
                )}
              </div>

              {/* Expired Date (Opsional) & Sisa MSLTC */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <Calendar className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    <span>Expired Date (Opsional)</span>
                  </label>
                  <input
                    type="date"
                    value={currentDraft.expiredDate}
                    onChange={(e) =>
                      updateCurrentField("expiredDate", e.target.value)
                    }
                    disabled={isBusy}
                    className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Sisa MSLTC
                  </label>
                  <div
                    className={`flex min-h-[46px] items-center justify-between rounded-xl border px-3.5 text-sm font-extrabold ${
                      sisaDays === null
                        ? "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400"
                        : sisaDays <= 0
                          ? "border-red-300 bg-red-50 text-red-700 dark:border-red-500/60 dark:bg-red-950/60 dark:text-red-300"
                          : sisaDays <= 30
                            ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/60 dark:bg-amber-950/60 dark:text-amber-300"
                            : "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/50 dark:bg-emerald-950/50 dark:text-emerald-300"
                    }`}
                  >
                    <span>Sisa Hari</span>
                    <span className="font-mono text-base">
                      {sisaDays === null ? "— Hari" : `${sisaDays} Hari`}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* ===================================================== */}
          {/* 3. STOK FISIK (Fisik Good wajib, Bad & Sales opsional) */}
          {/* ===================================================== */}
          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/70">
            <h3 className="mb-3 border-b border-slate-200 pb-2.5 text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:border-slate-700 dark:text-teal-400">
              3. STOK FISIK
            </h3>

            <div className="space-y-3">
              {/* Fisik Good * (WAJIB) */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-950">
                <div>
                  <label className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    Fisik Good <span className="text-red-600 dark:text-red-400">*</span>
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Wajib diisi (≥ 0)
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => stepStockField("fisikGood", -1)}
                    aria-label="Kurangi Fisik Good"
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-slate-100 text-slate-800 active:scale-95 hover:bg-slate-200 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    <Minus className="h-5 w-5" />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="any"
                    value={currentDraft.fisikGood}
                    onChange={(e) =>
                      updateCurrentField("fisikGood", e.target.value)
                    }
                    disabled={isBusy}
                    placeholder="0"
                    aria-label="Fisik Good"
                    className="h-11 w-24 rounded-xl border border-slate-300 bg-white px-2 text-center font-mono text-base font-extrabold text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => stepStockField("fisikGood", 1)}
                    aria-label="Tambah Fisik Good"
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-teal-600 bg-teal-600 text-white active:scale-95 hover:bg-teal-700 disabled:opacity-50"
                  >
                    <Plus className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Fisik Bad (OPSIONAL) */}
              <div
                className={`rounded-xl border p-2.5 transition ${
                  hasBadStock
                    ? "border-amber-400 bg-amber-50/60 dark:border-amber-500/60 dark:bg-amber-950/30"
                    : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <label className="text-sm font-bold text-amber-700 dark:text-amber-400">
                      Fisik Bad
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Opsional (default 0)
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => stepStockField("fisikBad", -1)}
                      aria-label="Kurangi Fisik Bad"
                      className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-slate-100 text-slate-800 active:scale-95 hover:bg-slate-200 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      <Minus className="h-5 w-5" />
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      step="any"
                      value={currentDraft.fisikBad}
                      onChange={(e) =>
                        updateCurrentField("fisikBad", e.target.value)
                      }
                      disabled={isBusy}
                      placeholder="0"
                      aria-label="Fisik Bad"
                      className="h-11 w-24 rounded-xl border border-slate-300 bg-white px-2 text-center font-mono text-base font-extrabold text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => stepStockField("fisikBad", 1)}
                      aria-label="Tambah Fisik Bad"
                      className="flex h-11 w-11 items-center justify-center rounded-xl border border-amber-600 bg-amber-600 text-white active:scale-95 hover:bg-amber-700 disabled:opacity-50"
                    >
                      <Plus className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                {/* Muncul otomatis saat Fisik Bad > 0 */}
                {hasBadStock && (
                  <div className="mt-3 space-y-2 border-t border-amber-300/80 pt-3 dark:border-amber-500/40">
                    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 dark:border-red-500/40 dark:bg-red-950/60 dark:text-red-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                      <span>
                        Karena <strong>Fisik Bad &gt; 0</strong>, Anda{" "}
                        <strong>WAJIB</strong> mengisi Alasan Barang Bad di
                        bawah ini dan mengunggah minimal{" "}
                        <strong>1 foto bukti (Evidence 1)</strong>.
                      </span>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold text-red-700 dark:text-red-300">
                        Alasan / Keterangan Barang Bad{" "}
                        <span className="text-red-600 dark:text-red-400">*</span>
                      </label>
                      <textarea
                        rows={2}
                        value={currentDraft.badReason}
                        onChange={(e) =>
                          updateCurrentField("badReason", e.target.value)
                        }
                        disabled={isBusy}
                        placeholder="Tulis penyebab barang bad (contoh: kemasan penyok, bocor, segel rusak, expired)..."
                        className="w-full rounded-xl border border-red-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:outline-none dark:border-red-500/50 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Sales (Jika ada) — OPSIONAL */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-950">
                <div>
                  <label className="text-sm font-bold text-sky-700 dark:text-sky-400">
                    Sales (Jika ada)
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Opsional (default 0)
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => stepStockField("salesQty", -1)}
                    aria-label="Kurangi Sales"
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-slate-100 text-slate-800 active:scale-95 hover:bg-slate-200 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    <Minus className="h-5 w-5" />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="any"
                    value={currentDraft.salesQty}
                    onChange={(e) =>
                      updateCurrentField("salesQty", e.target.value)
                    }
                    disabled={isBusy}
                    placeholder="0"
                    aria-label="Sales (Jika ada)"
                    className="h-11 w-24 rounded-xl border border-slate-300 bg-white px-2 text-center font-mono text-base font-extrabold text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => stepStockField("salesQty", 1)}
                    aria-label="Tambah Sales"
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-600 bg-sky-600 text-white active:scale-95 hover:bg-sky-700 disabled:opacity-50"
                  >
                    <Plus className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Ringkasan Otomatis Total Fisik vs Stock Sistem & Selisih */}
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-white p-3 text-center dark:border-slate-700 dark:bg-slate-950">
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Total Fisik
                  </p>
                  <p className="mt-0.5 font-mono text-lg font-extrabold text-slate-900 dark:text-slate-100">
                    {goodParsed === null
                      ? "—"
                      : totalFisik.toLocaleString("id-ID")}
                  </p>
                </div>
                <div className="border-x border-slate-200 dark:border-slate-800">
                  <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Stock Sistem
                  </p>
                  <p className="mt-0.5 font-mono text-lg font-extrabold text-blue-700 dark:text-blue-300">
                    {currentItem.systemQty.toLocaleString("id-ID")}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Selisih
                  </p>
                  <p
                    className={`mt-0.5 font-mono text-lg font-extrabold ${
                      goodParsed === null
                        ? "text-slate-400"
                        : isMatchQty
                          ? "text-emerald-600 dark:text-emerald-400"
                          : varianceQty > 0
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {goodParsed === null
                      ? "—"
                      : isMatchQty
                        ? "0 (Match)"
                        : varianceQty > 0
                          ? `+${varianceQty.toLocaleString("id-ID")}`
                          : varianceQty.toLocaleString("id-ID")}
                  </p>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Catatan Item SKU (Opsional)
                </label>
                <input
                  type="text"
                  value={currentDraft.itemNotes}
                  onChange={(e) =>
                    updateCurrentField("itemNotes", e.target.value)
                  }
                  disabled={isBusy}
                  placeholder="Catatan tambahan singkat (opsional)..."
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>
          </section>

          {/* ===================================================== */}
          {/* 4. LABEL & KAMERA EVIDENCE                            */}
          {/* ===================================================== */}
          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/70">
            <h3 className="mb-3 flex items-center gap-1.5 border-b border-slate-200 pb-2.5 text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:border-slate-700 dark:text-teal-400">
              <Tag className="h-4 w-4" />
              <span>4. LABEL &amp; KAMERA EVIDENCE</span>
            </h3>

            <div className="space-y-4">
              {/* Label Barcode Product * */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Label Barcode Product{" "}
                  <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      updateCurrentField("labelBarcodeProduct", "ADA")
                    }
                    className={`min-h-[46px] rounded-xl border text-sm font-extrabold transition ${
                      currentDraft.labelBarcodeProduct === "ADA"
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    Ada
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      updateCurrentField("labelBarcodeProduct", "TIDAK_ADA")
                    }
                    className={`min-h-[46px] rounded-xl border text-sm font-extrabold transition ${
                      currentDraft.labelBarcodeProduct === "TIDAK_ADA"
                        ? "border-red-600 bg-red-600 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    Tidak ada
                  </button>
                </div>
              </div>

              {/* Label Sloc * */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Label Sloc{" "}
                  <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => updateCurrentField("labelSloc", "ADA")}
                    className={`min-h-[46px] rounded-xl border text-sm font-extrabold transition ${
                      currentDraft.labelSloc === "ADA"
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    Ada
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => updateCurrentField("labelSloc", "TIDAK_ADA")}
                    className={`min-h-[46px] rounded-xl border text-sm font-extrabold transition ${
                      currentDraft.labelSloc === "TIDAK_ADA"
                        ? "border-red-600 bg-red-600 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    Tidak ada
                  </button>
                </div>
              </div>

              {/* Info Aturan Foto Evidence */}
              {hasBadStock ? (
                <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 dark:border-red-500/50 dark:bg-red-950/50 dark:text-red-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  <span>
                    <strong>Evidence 1 WAJIB diunggah</strong> sebagai bukti
                    fisik karena terdapat Barang Bad ({badNum}).
                  </span>
                </div>
              ) : (
                <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
                  Foto bukti bersifat <strong>opsional</strong> saat Fisik Bad =
                  0. Foto hanya diwajibkan jika ada Barang Bad (&gt; 0).
                </p>
              )}

              {/* Evidence 1 & Evidence 2 Kamera Langsung */}
              <input
                ref={camera1Ref}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) =>
                  void handleEvidenceCapture("1", e.target.files?.[0])
                }
                disabled={isBusy}
                className="sr-only"
              />
              <input
                ref={camera2Ref}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) =>
                  void handleEvidenceCapture("2", e.target.files?.[0])
                }
                disabled={isBusy}
                className="sr-only"
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Evidence 1 (Wajib hanya bila Fisik Bad > 0) */}
                <div
                  className={`rounded-xl border bg-white p-3 dark:bg-slate-950 ${
                    hasBadStock && !ev1Url
                      ? "border-red-400 dark:border-red-500/60"
                      : "border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Evidence 1{" "}
                      {hasBadStock && (
                        <span className="text-red-600 dark:text-red-400">*</span>
                      )}
                    </span>
                    <span
                      className={`text-[10px] font-bold ${
                        hasBadStock
                          ? "text-red-600 dark:text-red-400"
                          : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {hasBadStock ? "Wajib (Bad > 0)" : "Opsional"}
                    </span>
                  </div>

                  {ev1Url ? (
                    <div className="relative overflow-hidden rounded-xl border border-emerald-300 bg-slate-100 dark:border-emerald-500/40 dark:bg-black">
                      <button
                        type="button"
                        onClick={() => onPreviewPhoto(ev1Url)}
                        className="block w-full"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={ev1Url}
                          alt={`Evidence 1 - ${currentItem.skuNumber}`}
                          className="h-32 w-full object-cover"
                        />
                      </button>
                      <div className="mt-2 flex gap-1.5 p-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => camera1Ref.current?.click()}
                          className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          <span>Foto Ulang</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteEvidence("1")}
                          aria-label="Hapus Evidence 1"
                          className="flex h-11 w-11 items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-700"
                        >
                          {deletingSlot === "1" ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => camera1Ref.current?.click()}
                      className={`flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed px-3 py-3 text-sm font-extrabold transition disabled:opacity-50 ${
                        hasBadStock
                          ? "border-red-400 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-500/60 dark:bg-red-950/40 dark:text-red-300"
                          : "border-teal-400 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-500/60 dark:bg-teal-950/40 dark:text-teal-300"
                      }`}
                    >
                      {uploadingSlot === "1" ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        <Camera className="h-5 w-5" />
                      )}
                      <span>
                        {uploadingSlot === "1"
                          ? "Mengompresi..."
                          : "Buka Kamera"}
                      </span>
                    </button>
                  )}
                </div>

                {/* Evidence 2 (Selalu Opsional) */}
                <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-950">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Evidence 2
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Opsional
                    </span>
                  </div>

                  {ev2Url ? (
                    <div className="relative overflow-hidden rounded-xl border border-slate-300 bg-slate-100 dark:border-slate-600 dark:bg-black">
                      <button
                        type="button"
                        onClick={() => onPreviewPhoto(ev2Url)}
                        className="block w-full"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={ev2Url}
                          alt={`Evidence 2 - ${currentItem.skuNumber}`}
                          className="h-32 w-full object-cover"
                        />
                      </button>
                      <div className="mt-2 flex gap-1.5 p-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => camera2Ref.current?.click()}
                          className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          <span>Foto Ulang</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteEvidence("2")}
                          aria-label="Hapus Evidence 2"
                          className="flex h-11 w-11 items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-700"
                        >
                          {deletingSlot === "2" ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => camera2Ref.current?.click()}
                      className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-sm font-extrabold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {uploadingSlot === "2" ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        <Camera className="h-5 w-5" />
                      )}
                      <span>
                        {uploadingSlot === "2"
                          ? "Mengompresi..."
                          : "Buka Kamera"}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {uploadInfo && (
                <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{uploadInfo}</span>
                </p>
              )}
            </div>
          </section>

          {/* Status Item Saat Ini + Tombol Simpan Progres Item */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/70">
            {currentCheck.complete ? (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Item {currentItem.skuNumber} sudah lengkap &amp; siap dikirim.
                </span>
              </div>
            ) : (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200">
                Belum lengkap pada SKU ini:{" "}
                <strong>{currentCheck.missing.join(", ")}</strong>
              </div>
            )}

            <button
              type="button"
              disabled={isBusy}
              onClick={() => void saveItemsToServer([currentItem], false)}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-50"
            >
              {isSavingItem ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>Simpan Progres SKU Ini</span>
            </button>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                Catatan Tugas Keseluruhan (Opsional)
              </label>
              <textarea
                rows={2}
                value={completionNotes}
                onChange={(e) => setCompletionNotes(e.target.value)}
                disabled={isBusy}
                placeholder="Catatan tambahan untuk SPV saat review..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
          </div>
        </div>

        {/* Sticky Footer: Submit Review SPV */}
        <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900 sm:px-5">
          {!allStatus.allComplete && (
            <p className="mb-2 text-center text-xs font-semibold text-amber-700 dark:text-amber-300">
              Lengkapi semua item ({allStatus.completeCount}/
              {allStatus.totalCount} SKU) untuk mengirim ke Review SPV.
            </p>
          )}
          <div className="flex gap-2.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={isBusy || !allStatus.allComplete}
              onClick={() => void handleSubmitDccReview()}
              className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-extrabold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isSubmittingReview ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>Kirim DCC untuk Review SPV</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
