/**
 * Mem-parse kolom Task.proofPhotoPath menjadi array path relatif.
 * Kompatibel penuh dengan format lama (1 string path langsung)
 * maupun format baru (JSON array string untuk multi-foto).
 */
export function parseProofPaths(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(
            parsed
              .filter((item): item is string => typeof item === "string")
              .map((item) => item.trim())
              .filter((item) => item.length > 0)
          )
        );
      }
    } catch {
      return [];
    }
  }

  return [trimmed];
}

export function serializeProofPaths(paths: string[]): string | null {
  const unique = Array.from(
    new Set(paths.map((p) => p.trim()).filter((p) => p.length > 0))
  );
  if (unique.length === 0) return null;
  return JSON.stringify(unique);
}

export function buildProofUrls(raw: string | null | undefined): string[] {
  return parseProofPaths(raw).map((relPath) => `/api/proofs/${relPath}`);
}

