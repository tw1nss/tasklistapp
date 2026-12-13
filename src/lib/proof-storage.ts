import fs from "node:fs/promises";
import path from "node:path";
import { parseProofPaths } from "@/lib/proof-paths";

export const PROOFS_BASE_DIR = path.resolve(
  process.cwd(),
  "data",
  "uploads",
  "proofs"
);

export const MAX_PROOF_SIZE_BYTES = 2 * 1024 * 1024; // 2MB

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/webp",
  "image/jpeg",
  "image/png",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

const SAFE_SEGMENT_REGEX = /^[a-zA-Z0-9._-]+$/;

/**
 * Memverifikasi magic bytes file gambar agar tidak bisa dipalsukan dengan ekstensi/MIME palsu.
 */
export function detectImageMimeFromMagicBytes(
  buffer: Buffer
): AllowedImageMimeType | null {
  if (buffer.length < 12) {
    return null;
  }

  // WebP: "RIFF" (0..3) + "WEBP" (8..11)
  const isWebp =
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50;

  if (isWebp) {
    return "image/webp";
  }

  // JPEG: FF D8 FF
  const isJpeg =
    buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (isJpeg) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  if (isPng) {
    return "image/png";
  }

  return null;
}

/**
 * Memastikan path selalu berada di dalam PROOFS_BASE_DIR untuk mencegah path traversal (../).
 */
export function resolveSafeProofPath(segments: string[]): {
  relativePath: string;
  absolutePath: string;
} | null {
  if (segments.length === 0) {
    return null;
  }

  for (const seg of segments) {
    if (
      !seg ||
      seg === "." ||
      seg === ".." ||
      seg.includes("/") ||
      seg.includes("\\") ||
      seg.includes("\0") ||
      !SAFE_SEGMENT_REGEX.test(seg)
    ) {
      return null;
    }
  }

  const relativePath = segments.join("/");
  const absolutePath = path.resolve(PROOFS_BASE_DIR, ...segments);
  const normalizedBase = PROOFS_BASE_DIR.endsWith(path.sep)
    ? PROOFS_BASE_DIR
    : `${PROOFS_BASE_DIR}${path.sep}`;

  if (!absolutePath.startsWith(normalizedBase)) {
    return null;
  }

  return { relativePath, absolutePath };
}

export function buildProofRelativeSegments(
  divisionId: string,
  taskId: string,
  now = new Date(),
  uniqueSuffix?: string | number
): string[] | null {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const yearMonth = `${year}-${month}`;
  const timestamp = now.getTime();
  const suffixPart =
    uniqueSuffix !== undefined ? `_${String(uniqueSuffix)}` : "";
  const fileName = `${taskId}_${timestamp}${suffixPart}.webp`;

  const resolved = resolveSafeProofPath([divisionId, yearMonth, fileName]);
  if (!resolved) {
    return null;
  }

  return [divisionId, yearMonth, fileName];
}

export async function saveProofFile(
  segments: string[],
  buffer: Buffer
): Promise<{ relativePath: string; absolutePath: string }> {
  const resolved = resolveSafeProofPath(segments);
  if (!resolved) {
    throw new Error("Path penyimpanan foto tidak valid.");
  }

  await fs.mkdir(path.dirname(resolved.absolutePath), { recursive: true });
  await fs.writeFile(resolved.absolutePath, buffer);

  return resolved;
}

export async function deleteProofFileIfExists(
  relativePath: string | null | undefined
): Promise<void> {
  if (!relativePath) return;
  const segments = relativePath.split("/").filter(Boolean);
  const resolved = resolveSafeProofPath(segments);
  if (!resolved) return;

  try {
    await fs.unlink(resolved.absolutePath);
  } catch {
    // Abaikan jika file lama sudah tidak ada di disk
  }
}

export async function deleteProofFiles(
  rawProofPhotoPath: string | null | undefined
): Promise<void> {
  const paths = parseProofPaths(rawProofPhotoPath);
  await Promise.all(paths.map((p) => deleteProofFileIfExists(p)));
}

