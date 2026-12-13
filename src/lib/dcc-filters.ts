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

export function parseNumericParam(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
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

  if (zone) {
    const racksInZone = await prisma.rackMaster.findMany({
      where: { zone },
      select: { rackName: true },
    });
    const rackNames = racksInZone.map((r) => r.rackName);
    if (rackNames.length === 0) {
      andConditions.push({ id: "__no_match__" });
    } else {
      andConditions.push({ rackName: { in: rackNames } });
    }
  }

  if (sloc) {
    const racksInSloc = await prisma.rackMaster.findMany({
      where: { slocCode: sloc },
      select: { rackName: true },
    });
    const rackNamesInSloc = racksInSloc.map((r) => r.rackName);
    if (rackNamesInSloc.length > 0) {
      andConditions.push({
        OR: [{ sloc }, { rackName: { in: rackNamesInSloc } }],
      });
    } else {
      andConditions.push({ sloc });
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
