export interface CompressedImageResult {
  file: File;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  mimeType: string;
}

const MAX_LONGEST_SIDE = 1280;
const INITIAL_QUALITY = 0.68;
const TARGET_MAX_BYTES = 180 * 1024; // Target < 180KB per foto agar hemat storage server untuk multi-foto

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Gagal membaca file gambar. Pastikan file adalah foto valid."));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

export async function compressProofImage(
  file: File
): Promise<CompressedImageResult> {
  if (!file.type.startsWith("image/")) {
    throw new Error("File yang dipilih harus berupa gambar.");
  }

  const img = await loadImageElement(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  if (!srcWidth || !srcHeight) {
    throw new Error("Dimensi gambar tidak valid.");
  }

  const longestSide = Math.max(srcWidth, srcHeight);
  const scale = longestSide > MAX_LONGEST_SIDE ? MAX_LONGEST_SIDE / longestSide : 1;

  let targetWidth = Math.max(1, Math.round(srcWidth * scale));
  let targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Browser tidak mendukung Canvas untuk kompresi foto.");
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  // Prioritaskan image/webp kualitas 0.7, fallback ke image/jpeg bila browser tidak mendukung WebP encoding
  let mimeType = "image/webp";
  let blob = await canvasToBlob(canvas, "image/webp", INITIAL_QUALITY);

  if (!blob || blob.type !== "image/webp") {
    mimeType = "image/jpeg";
    blob = await canvasToBlob(canvas, "image/jpeg", INITIAL_QUALITY);
  }

  if (!blob) {
    throw new Error("Gagal mengompresi foto di browser.");
  }

  // Jika masih di atas 250KB, turunkan kualitas bertahap agar hemat kuota & cepat diunggah
  const fallbackQualities = [0.55, 0.45];
  for (const quality of fallbackQualities) {
    if (blob.size <= TARGET_MAX_BYTES) break;
    const smaller = await canvasToBlob(canvas, mimeType, quality);
    if (smaller && smaller.size < blob.size) {
      blob = smaller;
    }
  }

  // Jika masih > 250KB pada foto sangat detail, perkecil dimensi ke maks 960px
  if (blob.size > TARGET_MAX_BYTES && Math.max(targetWidth, targetHeight) > 960) {
    const downScale = 960 / Math.max(targetWidth, targetHeight);
    targetWidth = Math.max(1, Math.round(targetWidth * downScale));
    targetHeight = Math.max(1, Math.round(targetHeight * downScale));
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    const resized = await canvasToBlob(canvas, mimeType, 0.65);
    if (resized && resized.size < blob.size) {
      blob = resized;
    }
  }

  const ext = mimeType === "image/webp" ? "webp" : "jpg";
  const compressedFile = new File([blob], `proof_${Date.now()}.${ext}`, {
    type: mimeType,
    lastModified: Date.now(),
  });

  return {
    file: compressedFile,
    originalBytes: file.size,
    compressedBytes: compressedFile.size,
    width: targetWidth,
    height: targetHeight,
    mimeType,
  };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

