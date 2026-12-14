"use client";

import { Boxes, Camera, CheckCircle2, XCircle } from "lucide-react";

export interface DccComparisonItem {
  id: string;
  locationName?: string;
  productId?: string;
  skuNumber: string;
  productName: string;
  rackName: string;
  rackStorageName?: string | null;
  slocCode?: string | null;
  inventoryStatus: string;
  systemQty: number;
  slocActualStatus?: string | null;
  slocActualNote?: string | null;
  expiredDate?: string | null;
  sisaMsltcDays?: number | null;
  fisikGood?: number | null;
  fisikBad?: number | null;
  badReason?: string | null;
  salesQty?: number | null;
  actualQty: number | null;
  varianceQty: number | null;
  labelBarcodeProduct?: string | null;
  labelSloc?: string | null;
  evidencePhoto1?: string | null;
  evidencePhoto2?: string | null;
  itemNotes: string | null;
  isCounted: boolean;
}

export interface DccComparisonSummary {
  totalItems: number;
  countedItems: number;
  matchedItems: number;
  varianceItems: number;
  totalSystemQty: number;
  totalActualQty: number;
  totalVarianceQty: number;
}

interface DccComparisonTableProps {
  items: DccComparisonItem[];
  summary?: DccComparisonSummary | null;
  compact?: boolean;
  onPreviewPhoto?: (url: string) => void;
}

function renderLabelPill(value: string | null | undefined, label: string) {
  if (value === "ADA") {
    return (
      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
        <CheckCircle2 className="h-2.5 w-2.5" />
        {label}: Ada
      </span>
    );
  }
  if (value === "TIDAK_ADA") {
    return (
      <span className="inline-flex items-center gap-0.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800">
        <XCircle className="h-2.5 w-2.5" />
        {label}: Tidak
      </span>
    );
  }
  return (
    <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
      {label}: -
    </span>
  );
}

export function DccComparisonTable({
  items,
  summary,
  compact = false,
  onPreviewPhoto,
}: DccComparisonTableProps) {
  if (!items || items.length === 0) return null;

  const computedSummary: DccComparisonSummary = summary ?? {
    totalItems: items.length,
    countedItems: items.filter((i) => i.isCounted && i.actualQty !== null)
      .length,
    matchedItems: items.filter(
      (i) =>
        i.isCounted &&
        i.actualQty !== null &&
        Math.abs(i.varianceQty ?? i.actualQty - i.systemQty) < 0.0001
    ).length,
    varianceItems: items.filter(
      (i) =>
        i.isCounted &&
        i.actualQty !== null &&
        Math.abs(i.varianceQty ?? i.actualQty - i.systemQty) >= 0.0001
    ).length,
    totalSystemQty: items.reduce((acc, i) => acc + i.systemQty, 0),
    totalActualQty: items.reduce((acc, i) => acc + (i.actualQty ?? 0), 0),
    totalVarianceQty: items.reduce(
      (acc, i) =>
        acc +
        (i.isCounted && i.actualQty !== null
          ? (i.varianceQty ?? i.actualQty - i.systemQty)
          : 0),
      0
    ),
  };

  function handleOpenPhoto(path: string) {
    const url = `/api/proofs/${path}`;
    if (onPreviewPhoto) {
      onPreviewPhoto(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-teal-900">
          <Boxes className="h-3.5 w-3.5 text-teal-700" />
          <span>Detail Input DCC ({computedSummary.totalItems} SKU)</span>
        </p>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-slate-800">
            Lengkap: {computedSummary.countedItems}/{computedSummary.totalItems}
          </span>
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">
            Match: {computedSummary.matchedItems}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 ${
              computedSummary.varianceItems > 0
                ? "bg-red-100 text-red-800"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            Selisih: {computedSummary.varianceItems}
          </span>
        </div>
      </div>

      <div
        className={`mt-2.5 overflow-x-auto rounded-lg border border-slate-200 bg-white ${
          compact ? "max-h-72 overflow-y-auto" : "max-h-[420px] overflow-y-auto"
        }`}
      >
        <table className="w-full min-w-[920px] text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-600">
            <tr>
              <th className="px-2.5 py-2">Rack / Storage</th>
              <th className="px-2.5 py-2">SKU &amp; Produk</th>
              <th className="px-2.5 py-2">SLOC Actual &amp; Exp</th>
              <th className="px-2.5 py-2 text-right">Sistem</th>
              <th className="px-2.5 py-2 text-right">Good / Bad / Sales</th>
              <th className="px-2.5 py-2 text-right">Total &amp; Selisih</th>
              <th className="px-2.5 py-2">Label</th>
              <th className="px-2.5 py-2">Evidence</th>
              <th className="px-2.5 py-2">Catatan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((item) => {
              const variance =
                item.actualQty !== null
                  ? (item.varianceQty ??
                    Math.round((item.actualQty - item.systemQty) * 1000) / 1000)
                  : null;
              const isMatch =
                variance !== null && Math.abs(variance) < 0.0001;

              return (
                <tr
                  key={item.id}
                  className={
                    variance === null
                      ? ""
                      : isMatch
                        ? "bg-emerald-50/25"
                        : "bg-red-50/35"
                  }
                >
                  {/* Rack & Storage */}
                  <td className="px-2.5 py-2 align-top">
                    <p className="whitespace-nowrap font-mono font-bold text-slate-900">
                      {item.rackName || "-"}
                    </p>
                    {item.slocCode && (
                      <p className="font-mono text-[10px] font-semibold text-blue-700">
                        SLOC: {item.slocCode}
                      </p>
                    )}
                    {item.rackStorageName && (
                      <p className="mt-0.5 text-[10px] font-medium text-indigo-700">
                        {item.rackStorageName}
                      </p>
                    )}
                  </td>

                  {/* SKU & Produk */}
                  <td className="max-w-[200px] px-2.5 py-2 align-top">
                    <p className="font-mono font-bold text-slate-900">
                      {item.skuNumber}
                    </p>
                    <p className="line-clamp-2 text-[11px] text-slate-600">
                      {item.productName || "-"}
                    </p>
                  </td>

                  {/* SLOC Actual & Expired Date */}
                  <td className="whitespace-nowrap px-2.5 py-2 align-top">
                    <div className="space-y-1">
                      <div>
                        {item.slocActualStatus === "MATCH" ? (
                          <span className="inline-flex rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            SLOC: Match
                          </span>
                        ) : item.slocActualStatus === "UNMATCH" ? (
                          <span className="inline-flex rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800">
                            SLOC: Unmatch
                          </span>
                        ) : (
                          <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                            SLOC: -
                          </span>
                        )}
                      </div>
                      {item.slocActualNote && (
                        <p className="max-w-[140px] whitespace-normal text-[10px] font-medium text-red-700">
                          Aktual: {item.slocActualNote}
                        </p>
                      )}
                      <p className="font-mono text-[10px] text-slate-700">
                        Exp: {item.expiredDate || "-"}
                      </p>
                      {item.sisaMsltcDays !== null &&
                        item.sisaMsltcDays !== undefined && (
                          <span
                            className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              item.sisaMsltcDays <= 0
                                ? "bg-red-100 text-red-800"
                                : item.sisaMsltcDays <= 30
                                  ? "bg-amber-100 text-amber-900"
                                  : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            MSLTC: {item.sisaMsltcDays} hari
                          </span>
                        )}
                    </div>
                  </td>

                  {/* System Qty */}
                  <td className="whitespace-nowrap px-2.5 py-2 text-right align-top font-mono font-bold text-slate-800">
                    {item.systemQty.toLocaleString("id-ID")}
                  </td>

                  {/* Breakdown Good / Bad / Sales */}
                  <td className="whitespace-nowrap px-2.5 py-2 text-right align-top font-mono text-[11px]">
                    <div className="space-y-0.5">
                      <p className="text-emerald-700">
                        G:{" "}
                        <strong>
                          {item.fisikGood !== null && item.fisikGood !== undefined
                            ? item.fisikGood.toLocaleString("id-ID")
                            : "-"}
                        </strong>
                      </p>
                      <p className="text-amber-700">
                        B:{" "}
                        <strong>
                          {item.fisikBad !== null && item.fisikBad !== undefined
                            ? item.fisikBad.toLocaleString("id-ID")
                            : "-"}
                        </strong>
                      </p>
                      <p className="text-sky-700">
                        S:{" "}
                        <strong>
                          {item.salesQty !== null && item.salesQty !== undefined
                            ? item.salesQty.toLocaleString("id-ID")
                            : "-"}
                        </strong>
                      </p>
                    </div>
                  </td>

                  {/* Total Actual & Variance */}
                  <td className="whitespace-nowrap px-2.5 py-2 text-right align-top font-mono">
                    <p className="text-sm font-extrabold text-slate-900">
                      {item.actualQty !== null
                        ? item.actualQty.toLocaleString("id-ID")
                        : "-"}
                    </p>
                    <div className="mt-1">
                      {variance === null ? (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                          Belum
                        </span>
                      ) : isMatch ? (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                          0 (Match)
                        </span>
                      ) : variance > 0 ? (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          +{variance.toLocaleString("id-ID")}
                        </span>
                      ) : (
                        <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800">
                          {variance.toLocaleString("id-ID")}
                        </span>
                      )}
                    </div>
                  </td>

                  {/* Label Barcode & Label SLOC */}
                  <td className="px-2.5 py-2 align-top">
                    <div className="flex flex-col gap-1">
                      {renderLabelPill(item.labelBarcodeProduct, "Barcode")}
                      {renderLabelPill(item.labelSloc, "SLOC")}
                    </div>
                  </td>

                  {/* Evidence 1 & Evidence 2 */}
                  <td className="px-2.5 py-2 align-top">
                    <div className="flex items-center gap-1.5">
                      {item.evidencePhoto1 ? (
                        <button
                          type="button"
                          onClick={() => handleOpenPhoto(item.evidencePhoto1!)}
                          title="Lihat Evidence 1"
                          className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`/api/proofs/${item.evidencePhoto1}`}
                            alt={`Ev 1 ${item.skuNumber}`}
                            className="h-12 w-12 object-cover transition group-hover:scale-105"
                          />
                          <span className="absolute bottom-0 inset-x-0 bg-slate-900/70 text-center text-[9px] font-bold text-white">
                            Ev 1
                          </span>
                        </button>
                      ) : (
                        <span className="inline-flex h-12 w-12 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-[9px] text-slate-400">
                          <Camera className="h-3 w-3" />
                          <span>Ev 1</span>
                        </span>
                      )}

                      {item.evidencePhoto2 && (
                        <button
                          type="button"
                          onClick={() => handleOpenPhoto(item.evidencePhoto2!)}
                          title="Lihat Evidence 2"
                          className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`/api/proofs/${item.evidencePhoto2}`}
                            alt={`Ev 2 ${item.skuNumber}`}
                            className="h-12 w-12 object-cover transition group-hover:scale-105"
                          />
                          <span className="absolute bottom-0 inset-x-0 bg-slate-900/70 text-center text-[9px] font-bold text-white">
                            Ev 2
                          </span>
                        </button>
                      )}
                    </div>
                  </td>

                  {/* Catatan & Alasan Barang Bad */}
                  <td className="max-w-[190px] px-2.5 py-2 align-top text-[11px] text-slate-600">
                    {item.badReason && (
                      <div className="mb-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-800">
                        <span className="font-extrabold uppercase">
                          Alasan Bad:
                        </span>{" "}
                        {item.badReason}
                      </div>
                    )}
                    <span className="line-clamp-2">
                      {item.itemNotes || (item.badReason ? "" : "-")}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
