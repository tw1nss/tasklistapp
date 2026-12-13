export const DEFAULT_SUPERSET_BASE_URL = "https://dash.astronauts.id";

/**
 * Mengekstrak angka Chart ID (slice_id) dari input user:
 * - Angka langsung: "27917" -> "27917"
 * - URL address bar Superset:
 *   "https://dash.astronauts.id/explore/?form_data_key=...&slice_id=27917" -> "27917"
 *   "https://dash.astronauts.id/superset/explore/?slice_id=27917" -> "27917"
 *   "https://dash.astronauts.id/api/v1/chart/27917/data/" -> "27917"
 *   "https://dash.astronauts.id/superset/explore/?form_data=%7B%22slice_id%22%3A27917%7D" -> "27917"
 */
export function extractChartId(input: string | null | undefined): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) {
    return trimmed;
  }

  // Coba parse sebagai URL
  try {
    const candidate =
      trimmed.startsWith("http://") || trimmed.startsWith("https://")
        ? trimmed
        : `https://placeholder.local/${trimmed.replace(/^\/+/, "")}`;
    const url = new URL(candidate);

    const directSliceId = url.searchParams.get("slice_id")?.trim();
    if (directSliceId && /^\d+$/.test(directSliceId)) {
      return directSliceId;
    }

    const formDataRaw = url.searchParams.get("form_data")?.trim();
    if (formDataRaw) {
      try {
        const parsed = JSON.parse(formDataRaw) as { slice_id?: unknown };
        if (
          parsed &&
          parsed.slice_id !== undefined &&
          /^\d+$/.test(String(parsed.slice_id).trim())
        ) {
          return String(parsed.slice_id).trim();
        }
      } catch {
        const matchInForm = formDataRaw.match(/"?slice_id"?\s*:\s*(\d+)/i);
        if (matchInForm?.[1]) return matchInForm[1];
      }
    }

    const pathMatch = url.pathname.match(
      /\/(?:api\/v1\/chart|superset\/(?:slice|csv)|chart|explore)\/(\d+)(?:\/|$)/i
    );
    if (pathMatch?.[1]) {
      return pathMatch[1];
    }
  } catch {
    // Lanjut ke fallback regex
  }

  const queryMatch = trimmed.match(/slice_id(?:=|%3D|"\s*:\s*)(\d+)/i);
  if (queryMatch?.[1]) {
    return queryMatch[1];
  }

  const pathFallback = trimmed.match(/\/chart\/(\d+)(?:\/|\?|$)/i);
  if (pathFallback?.[1]) {
    return pathFallback[1];
  }

  return null;
}

/**
 * Mengekstrak origin (scheme + host) jika user menempel URL lengkap Superset.
 */
export function extractOriginFromUrl(
  input: string | null | undefined
): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Normalisasi header Cookie Superset:
 * - Menghapus awalan "Cookie:" bila user menyalin nama headernya.
 * - Jika user hanya menempel nilai token `session` tanpa tanda `=`,
 *   otomatis diformat menjadi `session=<nilai>`.
 */
export function normalizeSupersetCookie(raw: string): string {
  let cleaned = raw.trim();
  if (!cleaned) return "";

  if (/^cookie\s*:/i.test(cleaned)) {
    cleaned = cleaned.replace(/^cookie\s*:/i, "").trim();
  }

  if (!cleaned.includes("=")) {
    return `session=${cleaned}`;
  }

  return cleaned;
}

