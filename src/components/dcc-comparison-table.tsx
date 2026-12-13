"use client";

import { Boxes } from "lucide-react";

export interface DccComparisonItem {
  id: string;
  locationName?: string;
  productId?: string;
  skuNumber: string;
  productName: string;
  rackName: string;
  inventoryStatus: string;
  systemQty: number;
  actualQty: number | null;
  varianceQty: number | null;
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
}

export function DccComparisonTable({
  items,
  summary,
  compact = false,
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
        Math.abs((i.varianceQty ?? i.actualQty - i.systemQty)) < 0.0001
    ).length,
    varianceItems: items.filter(
      (i) =>
        i.isCounted &&
        i.actualQty !== null &&
        Math.abs((i.varianceQty ?? i.actualQty - i.systemQty)) >= 0.0001
    ).length,
    totalSystemQty: items.reduce((acc, i) => acc + i.systemQty, 0),
    totalActualQty: items.reduce((acc, i) => acc + (i.actualQty ?? 0), 0),
    totalVarianceQty: items.reduce(
      (acc, i) =>
        acc +
        (i.isCounted && i.actualQty !== null
          ? i.varianceQty ?? i.actualQty - i.systemQty
          : 0),
      0
    ),
  };

  return (
    <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-teal-900">
          <Boxes className="h-3.5 w-3.5 text-teal-700" />
          <span>Hasil Hitung Fisik DCC ({computedSummary.totalItems} SKU)</span>
        </p>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-slate-800">
            Dihitung: {computedSummary.countedItems}/
            {computedSummary.totalItems}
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
          compact ? "max-h-64 overflow-y-auto" : "max-h-80 overflow-y-auto"
        }`}
      >
        <table className="w-full min-w-[540px] text-left text-xs">
          <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-600">
            <tr>
              <th className="px-2.5 py-2">Rack</th>
              <th className="px-2.5 py-2">SKU &amp; Produk</th>
              <th className="px-2.5 py-2 text-right">System</th>
              <th className="px-2.5 py-2 text-right">Actual</th>
              <th className="px-2.5 py-2 text-right">Variance</th>
              <th className="px-2.5 py-2">Catatan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((item) => {
              const variance =
                item.isCounted && item.actualQty !== null
                  ? item.varianceQty ??
                    Math.round((item.actualQty - item.systemQty) * 1000) / 1000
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
                        ? "bg-emerald-50/30"
                        : "bg-red-50/40"
                  }
                >
                  <td className="whitespace-nowrap px-2.5 py-2 font-mono font-semibold text-slate-800">
                    {item.rackName || "-"}
                  </td>
                  <td className="px-2.5 py-2">
                    <p className="font-mono font-bold text-slate-900">
                      {item.skuNumber}
                    </p>
                    <p className="line-clamp-1 text-[11px] text-slate-600">
                      {item.productName || "-"}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono font-semibold text-slate-700">
                    {item.systemQty.toLocaleString("id-ID")}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono font-bold text-slate-900">
                    {item.actualQty !== null
                      ? item.actualQty.toLocaleString("id-ID")
                      : "-"}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono">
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
                  </td>
                  <td className="max-w-[160px] px-2.5 py-2 text-[11px] text-slate-600">
                    <span className="line-clamp-2">{item.itemNotes || "-"}</span>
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

