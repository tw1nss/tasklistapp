import { prisma } from "@/lib/prisma";
import {
  DEFAULT_SUPERSET_BASE_URL,
  extractChartId,
  extractOriginFromUrl,
  normalizeSupersetCookie,
} from "@/lib/superset-chart";

export {
  DEFAULT_SUPERSET_BASE_URL,
  extractChartId,
  extractOriginFromUrl,
  normalizeSupersetCookie,
};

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
const DEFAULT_ROW_LIMIT = 50_000;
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
  chartId?: string | null;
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
 * kutip ganda ter-escape "", serta newline di dalam sel).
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

function rowsFromColnamesAndMatrix(
  colnames: unknown,
  data: unknown
): Record<string, unknown>[] {
  if (!Array.isArray(colnames) || !Array.isArray(data)) return [];
  const headers = colnames.map((c, idx) =>
    typeof c === "string" && c.trim() ? c.trim() : `col_${idx}`
  );
  const out: Record<string, unknown>[] = [];
  for (const row of data) {
    if (Array.isArray(row)) {
      const obj: Record<string, unknown> = {};
      for (let i = 0; i < headers.length; i++) {
        obj[headers[i]] = i < row.length ? row[i] : null;
      }
      out.push(obj);
    }
  }
  return out;
}

/**
 * Mengekstrak array record dari respons JSON Superset:
 * - /api/v1/chart/{id}/data/ & /api/v1/chart/data -> result[0].data (objek maupun matriks colnames)
 * - explore_json / legacy -> data.records atau data atau result.data atau array langsung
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

  if (Array.isArray(root.result) && root.result.length > 0) {
    for (const entry of root.result) {
      if (!entry || typeof entry !== "object") continue;
      const itemObj = entry as Record<string, unknown>;
      if (Array.isArray(itemObj.data) && itemObj.data.length > 0) {
        const objectRows = itemObj.data.filter(
          (item): item is Record<string, unknown> =>
            Boolean(item) && typeof item === "object" && !Array.isArray(item)
        );
        if (objectRows.length > 0) return objectRows;

        const matrixRows = rowsFromColnamesAndMatrix(
          itemObj.colnames,
          itemObj.data
        );
        if (matrixRows.length > 0) return matrixRows;
      }
    }
  }

  if (
    root.result &&
    typeof root.result === "object" &&
    !Array.isArray(root.result)
  ) {
    const resObj = root.result as Record<string, unknown>;
    if (Array.isArray(resObj.data)) {
      const objectRows = resObj.data.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item)
      );
      if (objectRows.length > 0) return objectRows;
      const matrixRows = rowsFromColnamesAndMatrix(
        resObj.colnames,
        resObj.data
      );
      if (matrixRows.length > 0) return matrixRows;
    }
  }

  if (Array.isArray(root.data)) {
    const objectRows = root.data.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object" && !Array.isArray(item)
    );
    if (objectRows.length > 0) return objectRows;
  }

  if (
    root.data &&
    typeof root.data === "object" &&
    !Array.isArray(root.data)
  ) {
    const dataObj = root.data as Record<string, unknown>;
    if (Array.isArray(dataObj.records)) {
      return dataObj.records.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item)
      );
    }
    if (Array.isArray(dataObj.data)) {
      const objectRows = dataObj.data.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item)
      );
      if (objectRows.length > 0) return objectRows;
    }
  }

  return [];
}

function isHtmlLoginResponse(contentType: string, bodyText: string): boolean {
  const lowerCt = contentType.toLowerCase();
  const sample = bodyText.slice(0, 600).trim().toLowerCase();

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

function isSupersetUnauthorizedJson(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return false;
  }
  const obj = parsed as Record<string, unknown>;
  const msg = typeof obj.msg === "string" ? obj.msg.toLowerCase() : "";
  const message =
    typeof obj.message === "string" ? obj.message.toLowerCase() : "";
  return (
    msg.includes("not authorized") ||
    msg.includes("unauthorized") ||
    message.includes("not authorized") ||
    message.includes("session expired")
  );
}

async function performHttpRequest(
  url: string,
  options: {
    method: "GET" | "POST";
    headers: Record<string, string>;
    body?: string;
  }
): Promise<{
  status: number;
  ok: boolean;
  finalUrl: string;
  contentType: string;
  bodyText: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: options.method,
      headers: options.headers,
      body: options.body,
      redirect: "follow",
      cache: "no-store",
      signal: controller.signal,
    });

    const contentType = res.headers.get("content-type") || "";
    const bodyText = await res.text();

    if (res.status === 401 || res.status === 403) {
      throw new SupersetAuthError();
    }
    if (res.url && res.url.toLowerCase().includes("/login")) {
      throw new SupersetAuthError();
    }
    if (isHtmlLoginResponse(contentType, bodyText)) {
      throw new SupersetAuthError();
    }

    return {
      status: res.status,
      ok: res.ok,
      finalUrl: res.url,
      contentType,
      bodyText,
    };
  } catch (err) {
    if (err instanceof SupersetAuthError) throw err;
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

function parseJsonBodySafe(bodyText: string): unknown | null {
  const trimmed = bodyText.trim();
  if (!trimmed || (!trimmed.startsWith("{") && !trimmed.startsWith("["))) {
    return null;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

async function tryFetchCsrfToken(
  origin: string,
  baseHeaders: Record<string, string>
): Promise<string | null> {
  try {
    const res = await performHttpRequest(
      `${origin}/api/v1/security/csrf_token/`,
      {
        method: "GET",
        headers: baseHeaders,
      }
    );
    if (!res.ok) return null;
    const parsed = parseJsonBodySafe(res.bodyText);
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as { result?: unknown }).result === "string"
    ) {
      return (parsed as { result: string }).result;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Membangun body POST /api/v1/chart/data dari metadata chart (GET /api/v1/chart/{sliceId}).
 */
function buildChartDataPayloadFromMetadata(
  metaJson: unknown,
  sliceId: string
): Record<string, unknown> | null {
  if (!metaJson || typeof metaJson !== "object") return null;
  const root = metaJson as Record<string, unknown>;
  const result =
    root.result && typeof root.result === "object"
      ? (root.result as Record<string, unknown>)
      : null;
  if (!result) return null;

  // 1. Jika Superset menyimpan query_context langsung
  if (result.query_context) {
    const rawQc = result.query_context;
    let qc: Record<string, unknown> | null = null;
    if (typeof rawQc === "string") {
      try {
        qc = JSON.parse(rawQc) as Record<string, unknown>;
      } catch {
        qc = null;
      }
    } else if (typeof rawQc === "object" && !Array.isArray(rawQc)) {
      qc = { ...(rawQc as Record<string, unknown>) };
    }

    if (qc && qc.datasource && Array.isArray(qc.queries)) {
      const queries = (qc.queries as Record<string, unknown>[]).map((q) => ({
        ...q,
        row_limit:
          typeof q.row_limit === "number" && q.row_limit > 0
            ? Math.max(q.row_limit, DEFAULT_ROW_LIMIT)
            : DEFAULT_ROW_LIMIT,
      }));
      return {
        ...qc,
        queries,
        result_format: "json",
        result_type: "full",
      };
    }
  }

  // 2. Bangun dari datasource_id + datasource_type + params
  const dsId = result.datasource_id;
  const dsType =
    typeof result.datasource_type === "string"
      ? result.datasource_type
      : "table";
  let params: Record<string, unknown> = {};
  if (typeof result.params === "string") {
    try {
      params = JSON.parse(result.params) as Record<string, unknown>;
    } catch {
      params = {};
    }
  } else if (result.params && typeof result.params === "object") {
    params = result.params as Record<string, unknown>;
  }

  if (dsId !== undefined && dsId !== null) {
    const columns = Array.isArray(params.all_columns)
      ? params.all_columns
      : Array.isArray(params.groupby)
        ? params.groupby
        : [];
    const metrics = Array.isArray(params.metrics) ? params.metrics : [];
    const filters = Array.isArray(params.adhoc_filters)
      ? params.adhoc_filters
      : [];

    return {
      datasource: { id: Number(dsId) || dsId, type: dsType },
      force: false,
      queries: [
        {
          columns,
          metrics,
          filters: [],
          extras: { having: "", where: "" },
          applied_time_extras: {},
          orderby: [],
          annotation_layers: [],
          row_limit: DEFAULT_ROW_LIMIT,
          series_limit: 0,
          order_desc: true,
          url_params: {},
          custom_params: {},
          custom_form_data: {},
        },
      ],
      form_data: {
        ...params,
        slice_id: Number(sliceId) || sliceId,
        adhoc_filters: filters,
      },
      result_format: "json",
      result_type: "full",
    };
  }

  return null;
}

/**
 * Mengambil data chart Superset berdasarkan Chart ID / URL Atas Browser (`slice_id`)
 * dengan fallback otomatis ke 4 strategi endpoint Superset.
 */
export async function fetchSupersetChartDataset(
  baseUrlInput: string | null | undefined,
  chartInput: string,
  rawCookieHeader: string,
  csrfToken?: string | null
): Promise<{
  rows: Record<string, unknown>[];
  format: "csv" | "json";
  chartId: string | null;
}> {
  const cookieHeader = normalizeSupersetCookie(rawCookieHeader);
  if (!cookieHeader) {
    throw new SupersetAuthError();
  }

  const trimmedInput = chartInput.trim();
  const sliceId = extractChartId(trimmedInput);

  // Tentukan baseUrl efektif (prioritaskan origin URL jika user menempel URL lengkap, fallback ke baseUrl config)
  const originFromChart = extractOriginFromUrl(trimmedInput);
  const configuredBase = (baseUrlInput || DEFAULT_SUPERSET_BASE_URL)
    .trim()
    .replace(/\/+$/, "");
  const origin = originFromChart || configuredBase || DEFAULT_SUPERSET_BASE_URL;

  // Jika input adalah URL langsung tanpa slice_id (backward compatibility), fetch langsung
  if (!sliceId) {
    if (
      trimmedInput.startsWith("http://") ||
      trimmedInput.startsWith("https://")
    ) {
      const headers: Record<string, string> = {
        Cookie: cookieHeader,
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "application/json, text/csv, text/plain, */*",
        Referer: origin,
      };
      if (csrfToken?.trim()) headers["X-CSRFToken"] = csrfToken.trim();

      const res = await performHttpRequest(trimmedInput, {
        method: "GET",
        headers,
      });
      if (!res.ok) {
        throw new SupersetFetchError(
          `Superset mengembalikan HTTP ${res.status}: ${res.bodyText.slice(0, 180)}`
        );
      }
      const parsedJson = parseJsonBodySafe(res.bodyText);
      if (parsedJson !== null) {
        if (isSupersetUnauthorizedJson(parsedJson)) {
          throw new SupersetAuthError();
        }
        return {
          rows: parseSupersetJsonRecords(parsedJson),
          format: "json",
          chartId: null,
        };
      }
      return {
        rows: parseCsvToRecords(res.bodyText),
        format: "csv",
        chartId: null,
      };
    }

    throw new SupersetFetchError(
      `Chart ID (slice_id) tidak ditemukan pada "${trimmedInput}". Masukkan angka Chart ID (mis. 27917) atau tempel URL Superset.`
    );
  }

  const baseHeaders: Record<string, string> = {
    Cookie: cookieHeader,
    "User-Agent": BROWSER_USER_AGENT,
    Accept: "application/json, text/csv, text/plain, */*",
    Referer: `${origin}/explore/?slice_id=${sliceId}`,
    Origin: origin,
  };
  if (csrfToken?.trim()) {
    baseHeaders["X-CSRFToken"] = csrfToken.trim();
  }

  const attemptErrors: string[] = [];
  let emptyFallback: {
    rows: Record<string, unknown>[];
    format: "csv" | "json";
    chartId: string | null;
  } | null = null;

  // Strategi 1: GET {origin}/api/v1/chart/{sliceId}/data/?format=json
  {
    const url = `${origin}/api/v1/chart/${sliceId}/data/?format=json`;
    const res = await performHttpRequest(url, {
      method: "GET",
      headers: baseHeaders,
    });
    if (res.ok) {
      const parsed = parseJsonBodySafe(res.bodyText);
      if (parsed !== null) {
        if (isSupersetUnauthorizedJson(parsed)) throw new SupersetAuthError();
        const rows = parseSupersetJsonRecords(parsed);
        if (rows.length > 0) {
          return { rows, format: "json", chartId: sliceId };
        }
        emptyFallback = { rows: [], format: "json", chartId: sliceId };
      } else if (res.bodyText.trim().length > 0) {
        const rows = parseCsvToRecords(res.bodyText);
        if (rows.length > 0) {
          return { rows, format: "csv", chartId: sliceId };
        }
        emptyFallback = { rows: [], format: "csv", chartId: sliceId };
      }
    } else {
      attemptErrors.push(`v1/chart/${sliceId}/data?format=json -> HTTP ${res.status}`);
    }
  }

  // Strategi 2: GET {origin}/api/v1/chart/{sliceId}/data/?format=csv
  {
    const url = `${origin}/api/v1/chart/${sliceId}/data/?format=csv`;
    const res = await performHttpRequest(url, {
      method: "GET",
      headers: { ...baseHeaders, Accept: "text/csv, text/plain, */*" },
    });
    if (res.ok && res.bodyText.trim().length > 0) {
      const maybeJson = parseJsonBodySafe(res.bodyText);
      if (maybeJson !== null) {
        if (isSupersetUnauthorizedJson(maybeJson)) throw new SupersetAuthError();
        const rows = parseSupersetJsonRecords(maybeJson);
        if (rows.length > 0) {
          return { rows, format: "json", chartId: sliceId };
        }
        if (!emptyFallback) {
          emptyFallback = { rows: [], format: "json", chartId: sliceId };
        }
      } else {
        const rows = parseCsvToRecords(res.bodyText);
        if (rows.length > 0) {
          return { rows, format: "csv", chartId: sliceId };
        }
        if (!emptyFallback) {
          emptyFallback = { rows: [], format: "csv", chartId: sliceId };
        }
      }
    } else if (!res.ok) {
      attemptErrors.push(`v1/chart/${sliceId}/data?format=csv -> HTTP ${res.status}`);
    }
  }

  // Strategi 3: GET {origin}/api/v1/chart/{sliceId} -> POST {origin}/api/v1/chart/data
  {
    const metaUrl = `${origin}/api/v1/chart/${sliceId}`;
    const metaRes = await performHttpRequest(metaUrl, {
      method: "GET",
      headers: baseHeaders,
    });

    if (metaRes.ok) {
      const metaJson = parseJsonBodySafe(metaRes.bodyText);
      if (metaJson && isSupersetUnauthorizedJson(metaJson)) {
        throw new SupersetAuthError();
      }
      const queryPayload = buildChartDataPayloadFromMetadata(metaJson, sliceId);
      if (queryPayload) {
        let effectiveCsrf = csrfToken?.trim() || null;
        if (!effectiveCsrf) {
          effectiveCsrf = await tryFetchCsrfToken(origin, baseHeaders);
        }

        const postHeaders: Record<string, string> = {
          ...baseHeaders,
          "Content-Type": "application/json",
          Accept: "application/json",
        };
        if (effectiveCsrf) {
          postHeaders["X-CSRFToken"] = effectiveCsrf;
        }

        const dataRes = await performHttpRequest(
          `${origin}/api/v1/chart/data`,
          {
            method: "POST",
            headers: postHeaders,
            body: JSON.stringify(queryPayload),
          }
        );

        if (dataRes.ok) {
          const parsed = parseJsonBodySafe(dataRes.bodyText);
          if (parsed !== null) {
            if (isSupersetUnauthorizedJson(parsed)) {
              throw new SupersetAuthError();
            }
            const rows = parseSupersetJsonRecords(parsed);
            if (rows.length > 0) {
              return { rows, format: "json", chartId: sliceId };
            }
            if (!emptyFallback) {
              emptyFallback = { rows: [], format: "json", chartId: sliceId };
            }
          }
        } else {
          attemptErrors.push(`POST v1/chart/data -> HTTP ${dataRes.status}`);
        }
      }
    } else {
      attemptErrors.push(`GET v1/chart/${sliceId} -> HTTP ${metaRes.status}`);
    }
  }

  // Strategi 4 (Fallback): GET {origin}/superset/explore_json/?form_data={"slice_id":...}&csv=true
  {
    const formData = encodeURIComponent(
      JSON.stringify({ slice_id: Number(sliceId) || sliceId })
    );
    const legacyUrl = `${origin}/superset/explore_json/?form_data=${formData}&csv=true`;
    const res = await performHttpRequest(legacyUrl, {
      method: "GET",
      headers: { ...baseHeaders, Accept: "text/csv, application/json, */*" },
    });
    if (res.ok && res.bodyText.trim().length > 0) {
      const maybeJson = parseJsonBodySafe(res.bodyText);
      if (maybeJson !== null) {
        if (isSupersetUnauthorizedJson(maybeJson)) throw new SupersetAuthError();
        const rows = parseSupersetJsonRecords(maybeJson);
        if (rows.length > 0) {
          return { rows, format: "json", chartId: sliceId };
        }
        if (!emptyFallback) {
          emptyFallback = { rows: [], format: "json", chartId: sliceId };
        }
      } else {
        const rows = parseCsvToRecords(res.bodyText);
        if (rows.length > 0) {
          return { rows, format: "csv", chartId: sliceId };
        }
        if (!emptyFallback) {
          emptyFallback = { rows: [], format: "csv", chartId: sliceId };
        }
      }
    } else {
      attemptErrors.push(`superset/explore_json -> HTTP ${res.status}`);
    }
  }

  if (emptyFallback) {
    return emptyFallback;
  }

  throw new SupersetFetchError(
    `Gagal mengambil data Chart ID ${sliceId} dari Superset (${attemptErrors.join("; ")}).`
  );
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
    l1CategoryName: [
      "l1_category_name",
      "l1_category",
      "category_l1",
      "category_name",
      "category",
    ],
    sohLatestTimestamp: [
      "soh_latest_timestamp",
      "latest_timestamp",
      "soh_timestamp",
      "snapshot_timestamp",
      "updated_at",
    ],
    qty: [
      "stock",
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
    l1CategoryName: toNullableString(mapped.l1CategoryName),
    qty: parseNumberValue(mapped.qty, 0),
    sohLatestTimestamp: toNullableString(mapped.sohLatestTimestamp),
    sloc: toNullableString(mapped.sloc),
    rawJson: JSON.stringify(extras),
    syncedAt,
  };
}

function findByKeySubstring(
  extras: Record<string, unknown>,
  patterns: string[],
  usedKeys: Set<string>
): { key: string; value: unknown } | null {
  for (const pat of patterns) {
    for (const [k, v] of Object.entries(extras)) {
      if (usedKeys.has(k)) continue;
      if (v === null || v === undefined || String(v).trim() === "") continue;
      if (normalizeColumnKey(k).includes(pat)) {
        return { key: k, value: v };
      }
    }
  }
  return null;
}

function mapSlocMasterRow(row: Record<string, unknown>, syncedAt: Date) {
  const { mapped, extras } = extractFields(row, {
    slocCode: [
      "sloc_code",
      "sloc",
      "sloc_id",
      "sloc_number",
      "storage_location_code",
      "storage_location",
      "storage_loc",
      "sub_location",
      "sublocation",
      "location_code",
      "loc_code",
      "rack_sloc",
      "bin_sloc",
      "kode_sloc",
      "sloc_key",
      "code",
      "id",
    ],
    slocName: [
      "sloc_name",
      "name",
      "description",
      "storage_location_name",
      "sloc_desc",
      "sloc_description",
      "nama_sloc",
      "label",
      "title",
      "product_name",
    ],
    locationName: [
      "location_name",
      "location",
      "warehouse",
      "warehouse_name",
      "site",
      "hub",
      "hub_name",
      "dc",
      "store",
      "branch",
    ],
    category: [
      "category",
      "type",
      "sloc_type",
      "sloc_category",
      "group",
      "sloc_group",
      "zone",
      "area",
      "temperature",
      "storage_type",
      "status",
    ],
  });

  // Fallback pintar berbasis substring agar variasi nama kolom Superset Astro tidak menjatuhkan baris ke 0
  let slocCode = toStringValue(mapped.slocCode);
  let slocName = toNullableString(mapped.slocName);
  let locationName = toNullableString(mapped.locationName);
  let category = toNullableString(mapped.category);
  const usedExtraKeys = new Set<string>();

  if (!slocCode) {
    const match = findByKeySubstring(
      extras,
      [
        "sloc",
        "storage",
        "loc_code",
        "kode",
        "rack",
        "bin",
        "zone",
        "sku",
        "code",
      ],
      usedExtraKeys
    );
    if (match) {
      slocCode = toStringValue(match.value);
      usedExtraKeys.add(match.key);
    } else {
      const firstEntry = Object.entries(extras).find(
        ([k, v]) =>
          !usedExtraKeys.has(k) &&
          v !== null &&
          v !== undefined &&
          String(v).trim() !== ""
      );
      if (firstEntry) {
        slocCode = toStringValue(firstEntry[1]);
        usedExtraKeys.add(firstEntry[0]);
      }
    }
  }

  if (!slocName) {
    const match = findByKeySubstring(
      extras,
      ["name", "desc", "label", "title", "remark"],
      usedExtraKeys
    );
    if (match) {
      slocName = toNullableString(match.value);
      usedExtraKeys.add(match.key);
    }
  }

  if (!locationName) {
    const match = findByKeySubstring(
      extras,
      ["location", "warehouse", "hub", "site", "branch", "store"],
      usedExtraKeys
    );
    if (match) {
      locationName = toNullableString(match.value);
      usedExtraKeys.add(match.key);
    }
  }

  if (!category) {
    const match = findByKeySubstring(
      extras,
      ["cat", "type", "group", "zone", "area", "temp", "status"],
      usedExtraKeys
    );
    if (match) {
      category = toNullableString(match.value);
      usedExtraKeys.add(match.key);
    }
  }

  return {
    slocCode,
    slocName,
    locationName,
    category,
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
    qty: [
      "stock",
      "qty",
      "onhand",
      "onhand_qty",
      "quantity",
      "available_qty",
      "stock_qty",
    ],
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
  const { mapped } = extractFields(row, {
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
    slocCode: [
      "sloc_code",
      "sloc",
      "storage_location",
      "sloc_name",
      "rack_sloc",
    ],
    rackStorageName: [
      "rack_storage_name",
      "storage_name",
      "storage_type",
      "rack_storage",
      "storage_room",
      "room_type",
      "temperature_zone",
      "storage",
    ],
  });

  return {
    rackName: toStringValue(mapped.rackName),
    zone: toNullableString(mapped.zone),
    aisle: toNullableString(mapped.aisle),
    level: toNullableString(mapped.level),
    locationName: toNullableString(mapped.locationName),
    slocCode: toNullableString(mapped.slocCode),
    rackStorageName: toNullableString(mapped.rackStorageName),
    rawJson: JSON.stringify(row),
    syncedAt,
  };
}

export async function syncSingleSupersetDataset(
  dataset: DccDatasetKey,
  baseUrl: string | null | undefined,
  chartInput: string | null | undefined,
  cookieHeader: string,
  csrfToken?: string | null
): Promise<DatasetSyncResult> {
  const startedAt = Date.now();
  const trimmedInput = (chartInput || "").trim();

  if (!trimmedInput) {
    return {
      dataset,
      status: "skipped",
      count: 0,
      chartId: null,
      durationMs: Date.now() - startedAt,
      message: "Chart ID / URL belum diisi (dilewati).",
    };
  }

  const { rows, format, chartId } = await fetchSupersetChartDataset(
    baseUrl,
    trimmedInput,
    cookieHeader,
    csrfToken
  );

  const syncedAt = new Date();
  const chartLabel = chartId ? `Chart #${chartId}, ` : "";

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
      chartId,
      format,
      durationMs: Date.now() - startedAt,
      message: `Berhasil sync ${mappedRows.length.toLocaleString("id-ID")} baris (${chartLabel}${format.toUpperCase()}).`,
    };
  }

  if (dataset === "slocMaster") {
    const mappedRows = rows
      .map((r) => mapSlocMasterRow(r, syncedAt))
      .filter(
        (r) =>
          Boolean(r.slocCode) ||
          Boolean(r.slocName) ||
          Boolean(r.locationName) ||
          Boolean(r.category) ||
          r.rawJson !== "{}"
      );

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
      chartId,
      format,
      durationMs: Date.now() - startedAt,
      message: `Berhasil sync ${mappedRows.length.toLocaleString("id-ID")} baris (${chartLabel}${format.toUpperCase()}).`,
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
      chartId,
      format,
      durationMs: Date.now() - startedAt,
      message: `Berhasil sync ${mappedRows.length.toLocaleString("id-ID")} baris (${chartLabel}${format.toUpperCase()}).`,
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
    chartId,
    format,
    durationMs: Date.now() - startedAt,
    message: `Berhasil sync ${mappedRows.length.toLocaleString("id-ID")} baris (${chartLabel}${format.toUpperCase()}).`,
  };
}
