import path from "path";
import { isValidUuid } from "@/lib/rbac";

export const MAX_PROOF_SIZE_BYTES = 2 * 1024 * 1024; // 2MB

const YEAR_MONTH_REGEX = /^\d{4}-\d{2}$/;
const PROOF_FILENAME_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_\d+\.(webp|jpg|jpeg|png)$/i;

export type AllowedImageMime = "image/webp" | "image/jpeg" | "image/png";

const ALLOWED_MIMES: ReadonlySet<string> = new Set([
  "image/webp",
  "image/jpeg",
  "image/png",
]);

/**
 * Root direktori penyimpanan foto bukti kerja di luar folder public/:
 * ./data/uploads/proofs
 */
export function getProofsRootDir(): string {
  return path.resolve(process.cwd(), "data", "uploads", "proofs");
}

/**
 * Validasi magic bytes gambar agar header Content-Type tidak bisa dipalsukan.
 */
export function detectImageTypeFromBuffer(buffer: Buffer): {
  mime: AllowedImageMime;
  ext: "webp" | "jpg" | "png";
} | null {
  if (buffer.length < 12) return null;

  // WebP: "RIFF" .... "WEBP"
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }

  return null;
}

export function isAllowedMimeType(mime: string): boolean {
  return ALLOWED_MIMES.has(mime.toLowerCase());
}

export function getContentTypeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}

/**
 * Validasi ketat 3 segmen path foto bukti kerja:
 * {divisionId}/{YYYY-MM}/{taskId}_{timestamp}.webp (atau .jpg/.png)
 * Menggunakan path.resolve + cek prefix rootDir untuk mencegah path traversal (../).
 */
export function resolveSafeProofPath(segments: string[]): {
  relativePath: string;
  absolutePath: string;
  divisionId: string;
  taskId: string;
  filename: string;
} | null {
  if (segments.length !== 3) {
    return null;
  }

  const [divisionId, yearMonth, filename] = segments;

  for (const seg of segments) {
    if (
      !seg ||
      seg.includes("..") ||
      seg.includes("/") ||
      seg.includes("\\") ||
      seg.includes("\0")
    ) {
      return null;
    }
  }

  if (!isValidUuid(divisionId)) {
    return null;
  }
  if (!YEAR_MONTH_REGEX.test(yearMonth)) {
    return null;
  }
  if (!PROOF_FILENAME_REGEX.test(filename)) {
    return null;
  }

  const taskId = filename.split("_")[0];
  if (!isValidUuid(taskId)) {
    return null;
  }

  const rootDir = getProofsRootDir();
  const absolutePath = path.resolve(rootDir, divisionId, yearMonth, filename);

  if (!absolutePath.startsWith(rootDir + path.sep)) {
    return null;
  }

  return {
    relativePath: `${divisionId}/${yearMonth}/${filename}`,
    absolutePath,
    divisionId,
    taskId,
    filename,
  };
}
