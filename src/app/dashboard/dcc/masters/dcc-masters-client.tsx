"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Database,
  Eye,
  Loader2,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { handleUnauthorizedResponse } from "@/lib/client-auth";

type MasterTab = "sloc" | "msltc" | "rack";

interface MasterItem {
  id: string;
  slocCode?: string;
  slocName?: string | null;
  category?: string | null;
  skuNumber?: string;
  productName?: string | null;
  rackName?: string | null;
  expiredDate?: string | null;
  remainingDays?: number | null;
  statusMsltc?: string | null;
  qty?: number;
  zone?: string | null;
  aisle?: string | null;
  level?: string | null;
  locationName?: string | null;
  rackStorageName?: string | null;
  rawData: Record<string, unknown>;
  syncedAt: string;
}

interface MastersResponse {
  type: MasterTab;
  counts: {
    sloc: number;
    msltc: number;
    rack: number;
  };
  items: MasterItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalRecords: number;
    totalPages: number;
  };
}

export function DccMastersClient() {
  const [activeTab, setActiveTab] = useState<MasterTab>("sloc");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);

  const [data, setData] = useState<MastersResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<MasterItem | null>(null);

  const fetchMasters = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("type", activeTab);
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      if (appliedSearch) params.set("q", appliedSearch);

      const res = await fetch(`/api/dcc/masters?${params.toString()}`, {
        cache: "no-store",
      });
      if (handleUnauthorizedResponse(res)) return;
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Gagal memuat Master Data DCC.");
      }
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat Master Data DCC."
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeTab, page, pageSize, appliedSearch]);

  useEffect(() => {
    void fetchMasters();
  }, [fetchMasters]);

  function handleTabChange(nextTab: MasterTab) {
    setActiveTab(nextTab);
    setPage(1);
    setSearchInput("");
    setAppliedSearch("");
  }

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  }

  const tabs: { key: MasterTab; label: string; count: number }[] = [
    { key: "sloc", label: "SLOC Master", count: data?.counts.sloc ?? 0 },
    { key: "msltc", label: "MSLTC", count: data?.counts.msltc ?? 0 },
    { key: "rack", label: "Rack Master", count: data?.counts.rack ?? 0 },
  ];

  const items = data?.items ?? [];
  const pagination = data?.pagination;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Master Data DCC
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Data referensi hasil sinkronisasi Superset Astro: SLOC Master,
            MSLTC, dan Rack Master.
          </p>
        </div>

        <Link
          href="/dashboard/dcc/settings"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
        >
          <Settings2 className="h-4 w-4" />
          <span>Sync Master di Pengaturan</span>
        </Link>
      </div>

      {/* Tabs & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleTabChange(tab.key)}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                  active
                    ? "bg-emerald-600 text-white"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {tab.count.toLocaleString("id-ID")}
                </span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSearchSubmit} className="flex gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari kode, SKU, rack, lokasi..."
              className="min-h-[42px] w-64 rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="min-h-[42px] rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Cari
          </button>
        </form>
      </div>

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
            onClick={() => void fetchMasters()}
            className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Muat Ulang
          </button>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
            <p className="text-sm font-medium">Memuat data master...</p>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
              <Database className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-bold text-slate-900">
              Belum ada data pada tab ini
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Jalankan sync dari menu Pengaturan Superset atau ubah kata kunci
              pencarian.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              {activeTab === "sloc" && (
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-4 py-3">SLOC Code</th>
                      <th className="px-4 py-3">SLOC Name</th>
                      <th className="px-4 py-3">Location</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Kolom Tambahan</th>
                      <th className="px-4 py-3 text-right">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {items.map((item) => {
                      const extraEntries = Object.entries(
                        item.rawData ?? {}
                      ).filter(
                        ([, v]) =>
                          v !== null &&
                          v !== undefined &&
                          String(v).trim() !== ""
                      );
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-mono font-bold text-slate-900">
                            {item.slocCode || "-"}
                          </td>
                          <td className="px-4 py-3 text-slate-800">
                            {item.slocName || "-"}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {item.locationName || "-"}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {item.category || "-"}
                          </td>
                          <td className="max-w-xs px-4 py-3">
                            {extraEntries.length === 0 ? (
                              <span className="text-xs text-slate-400">-</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {extraEntries.slice(0, 3).map(([k, v]) => (
                                  <span
                                    key={k}
                                    className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700"
                                  >
                                    <strong className="mr-1 font-mono text-slate-500">
                                      {k}:
                                    </strong>
                                    {String(v)}
                                  </span>
                                ))}
                                {extraEntries.length > 3 && (
                                  <span className="text-[11px] font-semibold text-blue-600">
                                    +{extraEntries.length - 3}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setDetailItem(item)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Raw</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {activeTab === "msltc" && (
                <table className="w-full min-w-[840px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-4 py-3">SKU Number</th>
                      <th className="px-4 py-3">Product Name</th>
                      <th className="px-4 py-3">Location / Rack</th>
                      <th className="px-4 py-3">Expired Date</th>
                      <th className="px-4 py-3 text-center">Sisa Hari</th>
                      <th className="px-4 py-3">Status MSLTC</th>
                      <th className="px-4 py-3 text-right">Qty</th>
                      <th className="px-4 py-3 text-right">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs font-bold text-slate-900">
                          {item.skuNumber || "-"}
                        </td>
                        <td className="max-w-xs px-4 py-3 text-xs text-slate-800">
                          {item.productName || "-"}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          <p>{item.locationName || "-"}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {item.rackName || "-"}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700">
                          {item.expiredDate || "-"}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${
                              item.remainingDays !== null &&
                              item.remainingDays !== undefined &&
                              item.remainingDays <= 30
                                ? "bg-red-100 text-red-800"
                                : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {item.remainingDays ?? "-"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-slate-700">
                          {item.statusMsltc || "-"}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                          {(item.qty ?? 0).toLocaleString("id-ID")}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setDetailItem(item)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Raw</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {activeTab === "rack" && (
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Rack Name</th>
                      <th className="px-4 py-3">Zone</th>
                      <th className="px-4 py-3">Aisle</th>
                      <th className="px-4 py-3">Level</th>
                      <th className="px-4 py-3">Location</th>
                      <th className="px-4 py-3">SLOC Code</th>
                      <th className="px-4 py-3">Storage / Room</th>
                      <th className="px-4 py-3 text-right">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono font-bold text-slate-900">
                          {item.rackName || "-"}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {item.zone || "-"}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {item.aisle || "-"}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {item.level || "-"}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {item.locationName || "-"}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-blue-700">
                          {item.slocCode || "-"}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {item.rackStorageName || "-"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setDetailItem(item)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Raw</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>Tampilkan</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value) as 25 | 50 | 100);
                    setPage(1);
                  }}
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

      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setDetailItem(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-bold text-slate-900">
                Detail Kolom Tambahan (rawJson)
              </h2>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {Object.keys(detailItem.rawData).length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Tidak ada kolom tambahan pada record ini.
              </p>
            ) : (
              <dl className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50 text-xs">
                {Object.entries(detailItem.rawData).map(([k, v]) => (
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
      )}
    </div>
  );
}

