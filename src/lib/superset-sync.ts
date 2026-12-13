import { prisma } from "@/lib/prisma";

export const DCC_SYNC_TARGETS = [
  "all",
  "stockOnhand",
  "slocMaster",
  "msltc",
  "rackMaster",
] as const;

export type DccSyncTarget = (typeof DCC_SYNC_TARGETS)[number];
export type DccDatasetKey = Exclude<DccSyncTarget, "all">;

const BATCH_SIZE = 500;
const FETCH_TIMEOUT_MS = 60_000;
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export class SupersetAuthError extends Error {
  constructor(
    message = "Cookie Superset expired atau tidak valid, silakan perbarui cookie"
  ) {
    super(message);
    this.name = "SupersetAuthError";
  }
}

export class SupersetFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupersetFetchError";
  }
}

export interface DatasetSyncResult {
  dataset: DccDatasetKey;
  status: "success" | "skipped" | "error";
  count: number;
  format?: "csv" | "json";
  durationMs: number;
  message: string;
}

export function safeParseRawJson(
  raw: string | null | undefined
): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function normalizeColumnKey(key: string): string {
  return key
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s\-/.]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function parseNumberValue(value: unknown, fallback = 0): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }
  if (value === null || value === undefined) return fallback;
  const str = String(value).trim();
  if (!str) return fallback;
  // Tangani format angka dengan pemisah ribuan (mis. "1,250.5")
  const cleaned = str.replace(/,/g, "");
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : fallback;
}

function parseNullableInt(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.trunc(value) : null;
  }
  const str = String(value).trim();
  if (!str) return null;
  const cleaned = str.replace(/,/g, "");
  const num = Number(cleaned);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function toStringValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function toNullableString(value: unknown): string | null {
  const s = toStringValue(value);
  return s.length > 0 ? s : null;
}

/**
 * Parser CSV sesuai RFC 4180 (menangani BOM, tanda kutip, koma di dalam kutip,
 * kutip ganda ter-escape "", serta newline di dalam sel) yang hemat memori.
 */
export function parseCsvToRecords(csvText: string): Record<string, unknown>[] {
  const text = csvText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") {
        i += 1;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else if (ch === "\n") {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  if (rows.length < 2) {
    return [];
  }

  const headers = rows[0].map((h, idx) => h.trim() || `col_${idx}`);
  const records: Record<string, unknown>[] = [];

  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    // Lewati baris yang benar-benar kosong
    if (cells.length === 1 && cells[0].trim() === "") {
      continue;
    }

    const obj: Record<string, unknown> = {};
    let hasAnyValue = false;
    for (let c = 0; c < headers.length; c++) {
      const val = c < cells.length ? cells[c] : "";
      if (val.trim() !== "") hasAnyValue = true;
      obj[headers[c]] = val;
    }

    if (hasAnyValue) {
      records.push(obj);
    }
  }

  return records;
}

/**
 * Mengekstrak array record dari respons JSON Superset:
 * - /api/v1/chart/data -> result[0].data
 * - legacy / custom -> data atau result.data atau array objek langsung
 */
export function parseSupersetJsonRecords(
  json: unknown
): Record<string, unknown>[] {
  if (Array.isArray(json)) {
    return json.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object" && !Array.isArray(item)
    );
  }

  if (!json || typeof json !== "object") {
    return [];
  }

  const root = json as Record<string, unknown>;

  // Format standar Superset /api/v1/chart/data
  if (Array.isArray(root.result) && root.result.length > 0) {
    const first = root.result[0] as Record<string, unknown> | undefined;
    if (first && Array.isArray(first.data)) {
      return first.data.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item)
      );
    }
  }

  // Format alternatif result.data
  if (
    root.result &&
    typeof root.result === "object" &&
    !Array.isArray(root.result)
  ) {
    const resObj = root.result as Record<string, unknown>;
    if (Array.isArray(resObj.data)) {
      return resObj.data.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item)
      );
    }
  }

  // Format alternatif data[]
  if (Array.isArray(root.data)) {
    return root.data.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object" && !Array.isArray(item)
    );
  }

  return [];
}

function isHtmlLoginResponse(contentType: string, bodyText: string): boolean {
  const lowerCt = contentType.toLowerCase();
  const sample = bodyText.slice(0, 500).trim().toLowerCase();

  if (lowerCt.includes("text/html")) {
    return true;
  }

  if (
    sample.startsWith("<!doctype html") ||
    sample.startsWith("<html") ||
    sample.includes("<title>superset") ||
    sample.includes('name="csrf_token"') ||
    sample.includes("/login/")
  ) {
    return true;
  }

  return false;
}

export async function fetchSupersetDataset(
  rawUrl: string,
  cookieHeader: string,
  csrfToken?: string | null
): Promise<{ rows: Record<string, unknown>[]; format: "csv" | "json" }> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new SupersetFetchError("Format URL endpoint Superset tidak valid.");
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new SupersetFetchError(
      "URL Superset wajib menggunakan protokol http:// atau https://."
    );
  }

  const isChartDataPost =
    parsedUrl.pathname.toLowerCase().includes("/api/v1/chart/data") &&
    parsedUrl.searchParams.get("format")?.toLowerCase() !== "csv" &&
    !parsedUrl.searchParams.has("form_data");

  const baseHeaders: Record<string, string> = {
    Cookie: cookieHeader,
    "User-Agent": BROWSER_USER_AGENT,
    Accept: "application/json, text/csv, text/plain, */*",
    Referer: parsedUrl.origin,
  };

  if (csrfToken && csrfToken.trim()) {
    baseHeaders["X-CSRFToken"] = csrfToken.trim();
  }

  async function doFetch(method: "GET" | "POST") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const headers =
        method === "POST"
          ? { ...baseHeaders, "Content-Type": "application/json" }
          : baseHeaders;

      return await fetch(parsedUrl.toString(), {
        method,
        headers,
        body: method === "POST" ? JSON.stringify({}) : undefined,
        redirect: "follow",
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new SupersetFetchError(
          "Timeout saat mengambil data dari Superset (> 60 detik)."
        );
      }
      throw new SupersetFetchError(
        `Gagal terhubung ke server Superset: ${
          err instanceof Error ? err.message : "Network error"
        }`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  let response = await doFetch(isChartDataPost ? "POST" : "GET");

  // Fallback jika endpoint /api/v1/chart/data menolak POST dan meminta GET
  if (isChartDataPost && response.status === 405) {
    response = await doFetch("GET");
  }

  if (response.status === 401 || response.status === 403) {
    throw new SupersetAuthError();
  }

  if (response.url && response.url.toLowerCase().includes("/login")) {
    throw new SupersetAuthError();
  }

  const contentType = response.headers.get("content-type") || "";
  const bodyText = await response.text();

  if (isHtmlLoginResponse(contentType, bodyText)) {
    throw new SupersetAuthError();
  }

  if (!response.ok) {
    throw new SupersetFetchError(
      `Superset mengembalikan HTTP ${response.status}: ${bodyText.slice(0, 180)}`
    );
  }

  const trimmed = bodyText.trim();
  if (!trimmed) {
    return { rows: [], format: "csv" };
  }

  const looksLikeJson =
    contentType.toLowerCase().includes("application/json") ||
    trimmed.startsWith("{") ||
    trimmed.startsWith("[");

  if (looksLikeJson) {
    try {
      const parsed = JSON.parse(trimmed);
      // Beberapa respons error Superset berstatus 200 dengan pesan unauthorized
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        typeof (parsed as { msg?: unknown }).msg === "string" &&
        (parsed as { msg: string }).msg.toLowerCase().includes("not authorized")
      ) {
        throw new SupersetAuthError();
      }
      return { rows: parseSupersetJsonRecords(parsed), format: "json" };
    } catch (err) {
      if (err instanceof SupersetAuthError) throw err;
      throw new SupersetFetchError(
        "Respons JSON dari Superset tidak dapat diparse."
      );
    }
  }

  return { rows: parseCsvToRecords(bodyText), format: "csv" };
}

/**
 * Helper pemetaan kolom secara case-insensitive dan menyimpan kolom tambahan ke rawJson.
 */
function extractFields(
  row: Record<string, unknown>,
  fieldAliases: Record<string, string[]>
): { mapped: Record<string, unknown>; extras: Record<string, unknown> } {
  const normalizedEntries: {
    originalKey: string;
    normKey: string;
    value: unknown;
  }[] = [];

  for (const [k, v] of Object.entries(row)) {
    normalizedEntries.push({
      originalKey: k,
      normKey: normalizeColumnKey(k),
      value: v,
    });
  }

  const mapped: Record<string, unknown> = {};
  const consumedNormKeys = new Set<string>();

  for (const [targetField, aliases] of Object.entries(fieldAliases)) {
    for (const alias of aliases) {
      const found = normalizedEntries.find((e) => e.normKey === alias);
      if (found) {
        mapped[targetField] = found.value;
        consumedNormKeys.add(found.normKey);
        break;
      }
    }
  }

  const extras: Record<string, unknown> = {};
  for (const entry of normalizedEntries) {
    if (!consumedNormKeys.has(entry.normKey)) {
      extras[entry.originalKey] = entry.value;
    }
  }

  return { mapped, extras };
}

function mapStockOnhandRow(row: Record<string, unknown>, syncedAt: Date) {
  const { mapped, extras } = extractFields(row, {
    locationName: [
      "location_name",
      "location",
      "warehouse",
      "warehouse_name",
      "site",
      "hub",
      "dc",
    ],
    productId: ["product_id", "item_id", "prod_id", "id_product"],
    skuNumber: ["sku_number", "sku", "sku_code", "item_code", "product_code"],
    productName: [
      "product_name",
      "item_name",
      "sku_name",
      "name",
      "description",
    ],
    inventoryStatus: [
      "inventory_status",
      "status",
      "stock_status",
      "inv_status",
      "condition",
    ],
    rackName: [
      "rack_name",
      "rack",
      "rack_code",
      "bin",
      "bin_name",
      "slot",
      "location_rack",
    ],
    qty: [
      "qty",
      "onhand",
      "onhand_qty",
      "quantity",
      "available_qty",
      "qty_onhand",
      "stock_qty",
      "on_hand",
      "total_qty",
    ],
    sloc: ["sloc", "sloc_code", "storage_location", "sub_location"],
  });

  return {
    locationName: toStringValue(mapped.locationName),
    productId: toStringValue(mapped.productId),
    skuNumber: toStringValue(mapped.skuNumber),
    productName: toStringValue(mapped.productName),
    inventoryStatus: toStringValue(mapped.inventoryStatus) || "unknown",
    rackName: toStringValue(mapped.rackName),
    qty: parseNumberValue(mapped.qty, 0),
    sloc: toNullableString(mapped.sloc),
    rawJson: JSON.stringify(extras),
    syncedAt,
  };
}

function mapSlocMasterRow(row: Record<string, unknown>, syncedAt: Date) {
  const { mapped, extras } = extractFields(row, {
    slocCode: ["sloc_code", "sloc", "code", "storage_location", "id"],
    slocName: ["sloc_name", "name", "description", "storage_location_name"],
    locationName: ["location_name", "location", "warehouse", "warehouse_name", "site"],
    category: ["category", "type", "sloc_type", "sloc_category", "group"],
  });

  return {
    slocCode: toStringValue(mapped.slocCode),
    slocName: toNullableString(mapped.slocName),
    locationName: toNullableString(mapped.locationName),
    category: toNullableString(mapped.category),
    rawJson: JSON.stringify(extras),
    syncedAt,
  };
}

function mapMsltcRow(row: Record<string, unknown>, syncedAt: Date) {
  const { mapped, extras } = extractFields(row, {
    skuNumber: ["sku_number", "sku", "sku_code", "item_code", "product_id"],
    productName: ["product_name", "item_name", "sku_name", "name"],
    locationName: ["location_name", "location", "warehouse", "warehouse_name"],
    rackName: ["rack_name", "rack", "rack_code", "bin", "bin_name"],
    expiredDate: [
      "expired_date",
      "expiry_date",
      "exp_date",
      "ed",
      "best_before",
      "expire_date",
    ],
    remainingDays: [
      "remaining_days",
      "days_left",
      "days_to_expire",
      "shelf_life_days",
      "sisa_hari",
      "remaining_day",
    ],
    statusMsltc: [
      "status_msltc",
      "msltc_status",
      "status",
      "category",
      "aging_status",
      "msltc",
    ],
    qty: ["qty", "onhand", "onhand_qty", "quantity", "available_qty", "stock_qty"],
  });

  return {
    skuNumber: toStringValue(mapped.skuNumber),
    productName: toNullableString(mapped.productName),
    locationName: toNullableString(mapped.locationName),
    rackName: toNullableString(mapped.rackName),
    expiredDate: toNullableString(mapped.expiredDate),
    remainingDays: parseNullableInt(mapped.remainingDays),
    statusMsltc: toNullableString(mapped.statusMsltc),
    qty: parseNumberValue(mapped.qty, 0),
    rawJson: JSON.stringify(extras),
    syncedAt,
  };
}

function mapRackMasterRow(row: Record<string, unknown>, syncedAt: Date) {
  const { mapped, extras } = extractFields(row, {
    rackName: [
      "rack_name",
      "rack",
      "rack_code",
      "bin",
      "bin_name",
      "location_code",
    ],
    zone: ["zone", "area", "rack_zone", "section"],
    aisle: ["aisle", "lorong", "row"],
    level: ["level", "tier", "floor", "lantai"],
    locationName: ["location_name", "location", "warehouse", "warehouse_name"],
    slocCode: ["sloc_code", "sloc", "storage_location"],
  });

  return {
    rackName: toStringValue(mapped.rackName),
    zone: toNullableString(mapped.zone),
    aisle: toNullableString(mapped.aisle),
    level: toNullableString(mapped.level),
    locationName: toNullableString(mapped.locationName),
    slocCode: toNullableString(mapped.slocCode),
    rawJson: JSON.stringify(extras),
    syncedAt,
  };
}

export async function syncSingleSupersetDataset(
  dataset: DccDatasetKey,
  url: string | null | undefined,
  cookieHeader: string,
  csrfToken?: string | null
): Promise<DatasetSyncResult> {
  const startedAt = Date.now();
  const trimmedUrl = (url || "").trim();

  if (!trimmedUrl) {
    return {
      dataset,
      status: "skipped",
      count: 0,
      durationMs: Date.now() - startedAt,
      message: "URL endpoint belum diisi (dilewati).",
    };
  }

  const { rows, format } = await fetchSupersetDataset(
    trimmedUrl,
    cookieHeader,
    csrfToken
  );

  const syncedAt = new Date();

  if (dataset === "stockOnhand") {
    const mappedRows = rows
      .map((r) => mapStockOnhandRow(r, syncedAt))
      .filter((r) => r.skuNumber || r.productId || r.productName || r.rackName);

    await prisma.$transaction(
      async (tx) => {
        await tx.stockOnhand.deleteMany({});
        for (let i = 0; i < mappedRows.length; i += BATCH_SIZE) {
          await tx.stockOnhand.createMany({
            data: mappedRows.slice(i, i + BATCH_SIZE),
          });
        }
      },
      { maxWait: 15_000, timeout: 60_000 }
    );

    return {
      dataset,
      status: "success",
      count: mappedRows.length,
      format,
      durationMs: Date.now() - startedAt,
      message: `Berhasil sync ${mappedRows.length.toLocaleString("id-ID")} baris (${format.toUpperCase()}).`,
    };
  }

  if (dataset === "slocMaster") {
    const mappedRows = rows
      .map((r) => mapSlocMasterRow(r, syncedAt))
      .filter((r) => r.slocCode || r.slocName);

    await prisma.$transaction(
      async (tx) => {
        await tx.slocMaster.deleteMany({});
        for (let i = 0; i < mappedRows.length; i += BATCH_SIZE) {
          await tx.slocMaster.createMany({
            data: mappedRows.slice(i, i + BATCH_SIZE),
          });
        }
      },
      { maxWait: 15_000, timeout: 60_000 }
    );

    return {
      dataset,
      status: "success",
      count: mappedRows.length,
      format,
      durationMs: Date.now() - startedAt,
      message: `Berhasil sync ${mappedRows.length.toLocaleString("id-ID")} baris (${format.toUpperCase()}).`,
    };
  }

  if (dataset === "msltc") {
    const mappedRows = rows
      .map((r) => mapMsltcRow(r, syncedAt))
      .filter((r) => r.skuNumber || r.productName);

    await prisma.$transaction(
      async (tx) => {
        await tx.msltcItem.deleteMany({});
        for (let i = 0; i < mappedRows.length; i += BATCH_SIZE) {
          await tx.msltcItem.createMany({
            data: mappedRows.slice(i, i + BATCH_SIZE),
          });
        }
      },
      { maxWait: 15_000, timeout: 60_000 }
    );

    return {
      dataset,
      status: "success",
      count: mappedRows.length,
      format,
      durationMs: Date.now() - startedAt,
      message: `Berhasil sync ${mappedRows.length.toLocaleString("id-ID")} baris (${format.toUpperCase()}).`,
    };
  }

  // dataset === "rackMaster"
  const mappedRows = rows
    .map((r) => mapRackMasterRow(r, syncedAt))
    .filter((r) => r.rackName);

  await prisma.$transaction(
    async (tx) => {
      await tx.rackMaster.deleteMany({});
      for (let i = 0; i < mappedRows.length; i += BATCH_SIZE) {
        await tx.rackMaster.createMany({
          data: mappedRows.slice(i, i + BATCH_SIZE),
        });
      }
    },
    { maxWait: 15_000, timeout: 60_000 }
  );

  return {
    dataset,
    status: "success",
    count: mappedRows.length,
    format,
    durationMs: Date.now() - startedAt,
    message: `Berhasil sync ${mappedRows.length.toLocaleString("id-ID")} baris (${format.toUpperCase()}).`,
  };
}

