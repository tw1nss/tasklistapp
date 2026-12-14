import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export interface StockOnhandFilterParams {
  q?: string;
  locationName?: string;
  rackName?: string;
  zone?: string;
  l1CategoryName?: string;
  inventoryStatus?: string;
  qtyOp?: string;
  qtyVal?: string | number | null;
  qtyMin?: string | number | null;
  qtyMax?: string | number | null;
  sloc?: string;
  msltc?: string;
}

export interface RackMetaRecord {
  rackName: string;
  locationName: string | null;
  slocCode: string | null;
  zone: string | null;
  aisle: string | null;
  level: string | null;
  rackStorageName: string | null;
  rawJson?: string | null;
}

export interface ResolvedRackMeta {
  slocCode: string | null;
  zone: string | null;
  aisle: string | null;
  level: string | null;
  rackStorageName: string | null;
}

export interface MsltcMetaRecord {
  skuNumber: string;
  rackName: string | null;
  expiredDate: string | null;
  remainingDays: number | null;
  statusMsltc: string | null;
}

export interface ResolvedMsltcMeta {
  expiredDate: string | null;
  remainingDays: number | null;
  statusMsltc: string | null;
}

export function parseNumericParam(
  raw: string | number | null | undefined
): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function extractRackStorageFromRaw(
  rawJson: string | null | undefined
): string | null {
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const candidateKeys = [
      "rack_storage_name",
      "storage_name",
      "storage_type",
      "rack_storage",
      "storage_room",
      "room_type",
      "temperature_zone",
      "storage",
    ];
    for (const [k, v] of Object.entries(obj)) {
      const norm = k
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      if (candidateKeys.includes(norm) && v !== null && v !== undefined) {
        const str = String(v).trim();
        if (str) return str;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export interface RackLookup {
  byRackAndLocation: Map<string, ResolvedRackMeta>;
  byRackOnly: Map<string, ResolvedRackMeta>;
}

function normKey(v: string | null | undefined): string {
  return (v ?? "").trim().toLowerCase();
}

export function buildRackLookup(racks: RackMetaRecord[]): RackLookup {
  const byRackAndLocation = new Map<string, ResolvedRackMeta>();
  const byRackOnly = new Map<string, ResolvedRackMeta>();

  for (const r of racks) {
    const rackKey = normKey(r.rackName);
    if (!rackKey) continue;

    const meta: ResolvedRackMeta = {
      slocCode: r.slocCode?.trim() || null,
      zone: r.zone?.trim() || null,
      aisle: r.aisle?.trim() || null,
      level: r.level?.trim() || null,
      rackStorageName:
        r.rackStorageName?.trim() || extractRackStorageFromRaw(r.rawJson),
    };

    const locKey = normKey(r.locationName);
    if (locKey) {
      const compositeKey = `${rackKey}::${locKey}`;
      if (!byRackAndLocation.has(compositeKey)) {
        byRackAndLocation.set(compositeKey, meta);
      }
    }

    if (!byRackOnly.has(rackKey)) {
      byRackOnly.set(rackKey, meta);
    } else {
      // Lengkapi field null dari baris lain dengan rackName yang sama
      const prev = byRackOnly.get(rackKey)!;
      byRackOnly.set(rackKey, {
        slocCode: prev.slocCode ?? meta.slocCode,
        zone: prev.zone ?? meta.zone,
        aisle: prev.aisle ?? meta.aisle,
        level: prev.level ?? meta.level,
        rackStorageName: prev.rackStorageName ?? meta.rackStorageName,
      });
    }
  }

  return { byRackAndLocation, byRackOnly };
}

export function resolveRackMeta(
  lookup: RackLookup,
  rackName: string | null | undefined,
  locationName?: string | null
): ResolvedRackMeta | null {
  const rackKey = normKey(rackName);
  if (!rackKey) return null;
  const locKey = normKey(locationName);
  if (locKey) {
    const exact = lookup.byRackAndLocation.get(`${rackKey}::${locKey}`);
    if (exact) return exact;
  }
  return lookup.byRackOnly.get(rackKey) ?? null;
}

export interface MsltcLookup {
  bySkuAndRack: Map<string, ResolvedMsltcMeta>;
  bySkuOnly: Map<string, ResolvedMsltcMeta>;
}

function shouldReplaceMsltc(
  prev: ResolvedMsltcMeta | undefined,
  next: ResolvedMsltcMeta
): boolean {
  if (!prev) return true;
  if (
    next.remainingDays !== null &&
    (prev.remainingDays === null || next.remainingDays < prev.remainingDays)
  ) {
    return true;
  }
  return false;
}

export function buildMsltcLookup(rows: MsltcMetaRecord[]): MsltcLookup {
  const bySkuAndRack = new Map<string, ResolvedMsltcMeta>();
  const bySkuOnly = new Map<string, ResolvedMsltcMeta>();

  for (const row of rows) {
    const skuKey = normKey(row.skuNumber);
    if (!skuKey) continue;

    const meta: ResolvedMsltcMeta = {
      expiredDate: row.expiredDate?.trim() || null,
      remainingDays: row.remainingDays ?? null,
      statusMsltc: row.statusMsltc?.trim() || null,
    };

    const rackKey = normKey(row.rackName);
    if (rackKey) {
      const compositeKey = `${skuKey}::${rackKey}`;
      if (shouldReplaceMsltc(bySkuAndRack.get(compositeKey), meta)) {
        bySkuAndRack.set(compositeKey, meta);
      }
    }

    if (shouldReplaceMsltc(bySkuOnly.get(skuKey), meta)) {
      bySkuOnly.set(skuKey, meta);
    }
  }

  return { bySkuAndRack, bySkuOnly };
}

export function resolveMsltcMeta(
  lookup: MsltcLookup,
  skuNumber: string | null | undefined,
  rackName?: string | null
): ResolvedMsltcMeta | null {
  const skuKey = normKey(skuNumber);
  if (!skuKey) return null;
  const rackKey = normKey(rackName);
  if (rackKey) {
    const exact = lookup.bySkuAndRack.get(`${skuKey}::${rackKey}`);
    if (exact) return exact;
  }
  return lookup.bySkuOnly.get(skuKey) ?? null;
}

export function normalizeDateToYmd(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Sudah format YYYY-MM-DD atau ISO datetime
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // Format DD/MM/YYYY atau DD-MM-YYYY
  const dmyMatch = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, "0");
    const mm = dmyMatch[2].padStart(2, "0");
    const yyyy = dmyMatch[3];
    return `${yyyy}-${mm}-${dd}`;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const yyyy = parsed.getUTCFullYear();
  const mm = String(parsed.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(parsed.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function getTodayWibYmd(): string {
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

export function computeSisaMsltcDays(
  expiredDateYmd: string | null | undefined
): number | null {
  const normalized = normalizeDateToYmd(expiredDateYmd);
  if (!normalized) return null;
  const expUtc = Date.parse(`${normalized}T00:00:00Z`);
  const todayUtc = Date.parse(`${getTodayWibYmd()}T00:00:00Z`);
  if (!Number.isFinite(expUtc) || !Number.isFinite(todayUtc)) return null;
  return Math.round((expUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

export interface DccCompletenessCheck {
  complete: boolean;
  missingFields: string[];
}

export function checkDccItemCompleteness(item: {
  slocActualStatus?: string | null;
  expiredDate?: string | null;
  fisikGood?: number | null;
  fisikBad?: number | null;
  badReason?: string | null;
  salesQty?: number | null;
  labelBarcodeProduct?: string | null;
  labelSloc?: string | null;
  evidencePhoto1?: string | null;
}): DccCompletenessCheck {
  const missingFields: string[] = [];

  if (
    item.slocActualStatus !== "MATCH" &&
    item.slocActualStatus !== "UNMATCH"
  ) {
    missingFields.push("SLOC Actual");
  }
  // Expired Date bersifat opsional; hanya validasi format bila diisi
  if (
    item.expiredDate &&
    item.expiredDate.trim() !== "" &&
    !normalizeDateToYmd(item.expiredDate)
  ) {
    missingFields.push("Format Expired Date tidak valid");
  }
  if (
    item.fisikGood === null ||
    item.fisikGood === undefined ||
    !Number.isFinite(item.fisikGood) ||
    item.fisikGood < 0
  ) {
    missingFields.push("Fisik Good");
  }
  if (
    item.labelBarcodeProduct !== "ADA" &&
    item.labelBarcodeProduct !== "TIDAK_ADA"
  ) {
    missingFields.push("Label Barcode Product");
  }
  if (item.labelSloc !== "ADA" && item.labelSloc !== "TIDAK_ADA") {
    missingFields.push("Label SLOC");
  }

  // Kondisi Barang Bad (> 0): wajib isi Alasan Barang Bad dan minimal 1 foto Evidence 1
  const badQty =
    item.fisikBad !== null &&
    item.fisikBad !== undefined &&
    Number.isFinite(item.fisikBad)
      ? item.fisikBad
      : 0;
  if (badQty > 0) {
    if (!item.badReason || !item.badReason.trim()) {
      missingFields.push("Alasan Barang Bad");
    }
    if (!item.evidencePhoto1 || !item.evidencePhoto1.trim()) {
      missingFields.push("Evidence 1 (wajib karena Fisik Bad > 0)");
    }
  }

  return {
    complete: missingFields.length === 0,
    missingFields,
  };
}

export async function buildStockOnhandWhere(
  filters: StockOnhandFilterParams
): Promise<Prisma.StockOnhandWhereInput> {
  const andConditions: Prisma.StockOnhandWhereInput[] = [];

  const q = filters.q?.trim() || "";
  const locationName = filters.locationName?.trim() || "";
  const rackName = filters.rackName?.trim() || "";
  const zone = filters.zone?.trim() || "";
  const l1CategoryName = filters.l1CategoryName?.trim() || "";
  const inventoryStatus = filters.inventoryStatus?.trim() || "";
  const qtyOp = filters.qtyOp?.trim() || "";
  const qtyVal = parseNumericParam(filters.qtyVal);
  const qtyMin = parseNumericParam(filters.qtyMin);
  const qtyMax = parseNumericParam(filters.qtyMax);
  const sloc = filters.sloc?.trim() || "";
  const msltcFilter = filters.msltc?.trim() || "";

  if (q) {
    andConditions.push({
      OR: [
        { skuNumber: { contains: q } },
        { productId: { contains: q } },
        { productName: { contains: q } },
      ],
    });
  }

  if (locationName) {
    andConditions.push({ locationName });
  }

  if (rackName) {
    andConditions.push({ rackName: { contains: rackName } });
  }

  if (inventoryStatus) {
    andConditions.push({ inventoryStatus });
  }

  if (l1CategoryName) {
    andConditions.push({ l1CategoryName });
  }

  // Filter Zona berdasarkan rackName yang terdaftar di RackMaster
  if (zone) {
    const racksInZone = await prisma.rackMaster.findMany({
      where: {
        zone,
        ...(locationName ? { locationName } : {}),
      },
      select: { rackName: true },
    });
    const rackNames = Array.from(
      new Set(racksInZone.map((r) => r.rackName).filter(Boolean))
    );
    if (rackNames.length === 0) {
      andConditions.push({ id: "__no_match__" });
    } else {
      andConditions.push({ rackName: { in: rackNames } });
    }
  }

  // Filter SLOC berdasarkan rackName yang terdaftar pada slocCode di RackMaster
  if (sloc) {
    const racksInSloc = await prisma.rackMaster.findMany({
      where: {
        slocCode: sloc,
        ...(locationName ? { locationName } : {}),
      },
      select: { rackName: true },
    });
    const rackNamesInSloc = Array.from(
      new Set(racksInSloc.map((r) => r.rackName).filter(Boolean))
    );
    if (rackNamesInSloc.length === 0) {
      andConditions.push({ id: "__no_match__" });
    } else {
      andConditions.push({ rackName: { in: rackNamesInSloc } });
    }
  }

  if (qtyOp === "eq" && qtyVal !== null) {
    andConditions.push({ qty: qtyVal });
  } else if (qtyOp === "gt" && qtyVal !== null) {
    andConditions.push({ qty: { gt: qtyVal } });
  } else if (qtyOp === "gte" && qtyVal !== null) {
    andConditions.push({ qty: { gte: qtyVal } });
  } else if (qtyOp === "lt" && qtyVal !== null) {
    andConditions.push({ qty: { lt: qtyVal } });
  } else if (qtyOp === "lte" && qtyVal !== null) {
    andConditions.push({ qty: { lte: qtyVal } });
  } else if (qtyOp === "between") {
    const rangeCond: Prisma.FloatFilter = {};
    if (qtyMin !== null) rangeCond.gte = qtyMin;
    if (qtyMax !== null) rangeCond.lte = qtyMax;
    if (qtyMin !== null || qtyMax !== null) {
      andConditions.push({ qty: rangeCond });
    }
  }

  if (msltcFilter) {
    const msltcWhere: Prisma.MsltcItemWhereInput = msltcFilter.startsWith(
      "status:"
    )
      ? { statusMsltc: msltcFilter.slice("status:".length) }
      : {};
    const msltcSkus = await prisma.msltcItem.findMany({
      where: msltcWhere,
      select: { skuNumber: true },
      distinct: ["skuNumber"],
    });
    const skuList = msltcSkus.map((m) => m.skuNumber).filter(Boolean);
    if (skuList.length === 0) {
      andConditions.push({ id: "__no_match__" });
    } else {
      andConditions.push({ skuNumber: { in: skuList } });
    }
  }

  return andConditions.length > 0 ? { AND: andConditions } : {};
}

export interface DccSummary {
  totalItems: number;
  countedItems: number;
  matchedItems: number;
  varianceItems: number;
  totalSystemQty: number;
  totalActualQty: number;
  totalVarianceQty: number;
}

export function computeDccSummary(
  items: {
    systemQty: number;
    actualQty: number | null;
    varianceQty: number | null;
    isCounted: boolean;
  }[]
): DccSummary {
  let countedItems = 0;
  let matchedItems = 0;
  let varianceItems = 0;
  let totalSystemQty = 0;
  let totalActualQty = 0;
  let totalVarianceQty = 0;

  for (const item of items) {
    totalSystemQty += item.systemQty;
    if (item.isCounted && item.actualQty !== null) {
      countedItems += 1;
      totalActualQty += item.actualQty;
      const variance =
        item.varianceQty !== null
          ? item.varianceQty
          : Math.round((item.actualQty - item.systemQty) * 1000) / 1000;
      totalVarianceQty += variance;
      if (Math.abs(variance) < 0.0001) {
        matchedItems += 1;
      } else {
        varianceItems += 1;
      }
    }
  }

  return {
    totalItems: items.length,
    countedItems,
    matchedItems,
    varianceItems,
    totalSystemQty: Math.round(totalSystemQty * 1000) / 1000,
    totalActualQty: Math.round(totalActualQty * 1000) / 1000,
    totalVarianceQty: Math.round(totalVarianceQty * 1000) / 1000,
  };
}
