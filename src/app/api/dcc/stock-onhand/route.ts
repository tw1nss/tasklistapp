import { NextRequest, NextResponse } from "next/server";
import { requireLeaderSpv } from "@/lib/api-auth";
import {
  buildMsltcLookup,
  buildRackLookup,
  buildStockOnhandWhere,
  parseNumericParam,
  resolveMsltcMeta,
  resolveRackMeta,
} from "@/lib/dcc-filters";
import { prisma } from "@/lib/prisma";
import { safeParseRawJson } from "@/lib/superset-sync";

const ALLOWED_PAGE_SIZES = [25, 50, 100] as const;

export async function GET(request: NextRequest) {
  try {
    const auth = await requireLeaderSpv();
    if (!auth.ok) return auth.response;

    const params = request.nextUrl.searchParams;
    const rawPage = Number(params.get("page") || "1");
    const page =
      Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

    const rawPageSize = Number(params.get("pageSize") || "25");
    const pageSize = (ALLOWED_PAGE_SIZES as readonly number[]).includes(
      rawPageSize
    )
      ? rawPageSize
      : 25;

    const where = await buildStockOnhandWhere({
      q: params.get("q") || "",
      locationName: params.get("locationName") || "",
      rackName: params.get("rackName") || "",
      zone: params.get("zone") || "",
      l1CategoryName: params.get("l1CategoryName") || "",
      inventoryStatus: params.get("inventoryStatus") || "",
      qtyOp: params.get("qtyOp") || "",
      qtyVal: parseNumericParam(params.get("qtyVal")),
      qtyMin: parseNumericParam(params.get("qtyMin")),
      qtyMax: parseNumericParam(params.get("qtyMax")),
      sloc: params.get("sloc") || "",
      msltc: params.get("msltc") || "",
    });

    const [
      totalRecords,
      qtyAggregate,
      uniqueRackGroups,
      itemsRaw,
      config,
      distinctLocations,
      distinctStatuses,
      distinctCategories,
      distinctZones,
      distinctRackSlocs,
      distinctMasterRacks,
      distinctMsltcStatuses,
    ] = await Promise.all([
      prisma.stockOnhand.count({ where }),
      prisma.stockOnhand.aggregate({
        where,
        _sum: { qty: true },
      }),
      prisma.stockOnhand.groupBy({
        by: ["rackName"],
        where,
      }),
      prisma.stockOnhand.findMany({
        where,
        orderBy: [{ rackName: "asc" }, { skuNumber: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.supersetConfig.findFirst({
        orderBy: { updatedAt: "desc" },
        select: { lastSyncAt: true },
      }),
      prisma.stockOnhand.findMany({
        distinct: ["locationName"],
        select: { locationName: true },
        orderBy: { locationName: "asc" },
      }),
      prisma.stockOnhand.findMany({
        distinct: ["inventoryStatus"],
        select: { inventoryStatus: true },
        orderBy: { inventoryStatus: "asc" },
      }),
      prisma.stockOnhand.findMany({
        where: { l1CategoryName: { not: null } },
        distinct: ["l1CategoryName"],
        select: { l1CategoryName: true },
        orderBy: { l1CategoryName: "asc" },
      }),
      // Dropdown Zona diambil dari data unik di RackMaster
      prisma.rackMaster.findMany({
        where: { zone: { not: null } },
        distinct: ["zone"],
        select: { zone: true },
        orderBy: { zone: "asc" },
      }),
      // Dropdown SLOC diambil dari data unik slocCode di RackMaster
      prisma.rackMaster.findMany({
        where: { slocCode: { not: null } },
        distinct: ["slocCode"],
        select: { slocCode: true },
        orderBy: { slocCode: "asc" },
      }),
      prisma.rackMaster.findMany({
        distinct: ["rackName"],
        select: { rackName: true },
        orderBy: { rackName: "asc" },
        take: 500,
      }),
      prisma.msltcItem.findMany({
        where: { statusMsltc: { not: null } },
        distinct: ["statusMsltc"],
        select: { statusMsltc: true },
        orderBy: { statusMsltc: "asc" },
      }),
    ]);

    // Enrich halaman saat ini dengan detail rak/SLOC dari RackMaster & expired/remainingDays dari MsltcItem
    const pageSkus = Array.from(
      new Set(itemsRaw.map((item) => item.skuNumber).filter(Boolean))
    );
    const pageRacks = Array.from(
      new Set(itemsRaw.map((item) => item.rackName).filter(Boolean))
    );

    const [matchedMsltc, matchedRacks] = await Promise.all([
      pageSkus.length > 0
        ? prisma.msltcItem.findMany({
            where: { skuNumber: { in: pageSkus } },
            select: {
              skuNumber: true,
              rackName: true,
              expiredDate: true,
              remainingDays: true,
              statusMsltc: true,
            },
          })
        : Promise.resolve([]),
      pageRacks.length > 0
        ? prisma.rackMaster.findMany({
            where: { rackName: { in: pageRacks } },
            select: {
              rackName: true,
              locationName: true,
              zone: true,
              aisle: true,
              level: true,
              slocCode: true,
              rackStorageName: true,
              rawJson: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const rackLookup = buildRackLookup(matchedRacks);
    const msltcLookup = buildMsltcLookup(matchedMsltc);

    const items = itemsRaw.map((item) => {
      const rackMeta = resolveRackMeta(
        rackLookup,
        item.rackName,
        item.locationName
      );
      const msltcMeta = resolveMsltcMeta(
        msltcLookup,
        item.skuNumber,
        item.rackName
      );

      return {
        id: item.id,
        locationName: item.locationName,
        productId: item.productId,
        skuNumber: item.skuNumber,
        productName: item.productName,
        inventoryStatus: item.inventoryStatus,
        rackName: item.rackName,
        l1CategoryName: item.l1CategoryName ?? null,
        qty: item.qty,
        sohLatestTimestamp: item.sohLatestTimestamp ?? null,
        sloc: rackMeta?.slocCode ?? null,
        slocName: rackMeta?.rackStorageName ?? null,
        slocCategory: rackMeta?.zone ?? null,
        rackZone: rackMeta?.zone ?? null,
        rackAisle: rackMeta?.aisle ?? null,
        rackLevel: rackMeta?.level ?? null,
        rackStorageName: rackMeta?.rackStorageName ?? null,
        msltc: msltcMeta,
        rawData: safeParseRawJson(item.rawJson),
        syncedAt: item.syncedAt.toISOString(),
      };
    });

    const slocOptions = distinctRackSlocs
      .map((s) => s.slocCode?.trim() || "")
      .filter(Boolean)
      .map((code) => ({ code, label: code }));

    const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
    const latestRowSync =
      itemsRaw[0]?.syncedAt ? itemsRaw[0].syncedAt.toISOString() : null;

    return NextResponse.json({
      summary: {
        totalRecords,
        totalQty: Math.round((qtyAggregate._sum.qty ?? 0) * 100) / 100,
        uniqueRackCount: uniqueRackGroups.length,
        lastSyncAt: config?.lastSyncAt
          ? config.lastSyncAt.toISOString()
          : latestRowSync,
      },
      filterOptions: {
        locations: distinctLocations
          .map((l) => l.locationName)
          .filter(Boolean),
        inventoryStatuses: distinctStatuses
          .map((s) => s.inventoryStatus)
          .filter(Boolean),
        categories: distinctCategories
          .map((c) => c.l1CategoryName)
          .filter((c): c is string => Boolean(c)),
        zones: distinctZones
          .map((z) => z.zone)
          .filter((z): z is string => Boolean(z)),
        masterRacks: distinctMasterRacks
          .map((r) => r.rackName)
          .filter(Boolean),
        slocs: slocOptions,
        msltcStatuses: distinctMsltcStatuses
          .map((m) => m.statusMsltc)
          .filter((s): s is string => Boolean(s)),
      },
      items,
      pagination: {
        page,
        pageSize,
        totalRecords,
        totalPages,
      },
    });
  } catch (error) {
    console.error("[GET /api/dcc/stock-onhand] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat data Stock Update Onhand." },
      { status: 500 }
    );
  }
}
