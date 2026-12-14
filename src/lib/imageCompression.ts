export interface CompressedImageResult {
  file: File;
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
  mimeType: "image/webp" | "image/jpeg";
}

const MAX_DIMENSION = 1280;
const INITIAL_QUALITY = 0.7;
const TARGET_MAX_BYTES = 250 * 1024; // 250KB
const ABSOLUTE_MAX_BYTES = 2 * 1024 * 1024; // 2MB

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new Error(
          "Gagal membaca file gambar. Pastikan format foto valid (JPG/PNG/WebP)."
        )
      );
    img.src = src;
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

function drawResizedCanvas(
  img: HTMLImageElement,
  maxSide: number
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;

  const longest = Math.max(naturalWidth, naturalHeight);
  const scale = longest > maxSide ? maxSide / longest : 1;

  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Browser tidak mendukung Canvas 2D untuk kompresi foto.");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);

  return { canvas, width, height };
}

/**
 * Mengompresi foto di sisi browser menggunakan Canvas API:
 * - Sisi terpanjang maks 1280px
 * - Format utama image/webp (fallback image/jpeg) kualitas 0.7
 * - Target ukuran file di bawah 250KB
 */
export async function compressProofImage(
  inputFile: File
): Promise<CompressedImageResult> {
  if (!inputFile.type.startsWith("image/")) {
    throw new Error("File yang dipilih harus berupa gambar.");
  }

  const objectUrl = URL.createObjectURL(inputFile);
  try {
    const img = await loadImage(objectUrl);

    let { canvas, width, height } = drawResizedCanvas(img, MAX_DIMENSION);

    let preferredMime: "image/webp" | "image/jpeg" = "image/webp";
    let blob = await canvasToBlob(canvas, "image/webp", INITIAL_QUALITY);

    if (!blob || blob.type !== "image/webp") {
      preferredMime = "image/jpeg";
      blob = await canvasToBlob(canvas, "image/jpeg", INITIAL_QUALITY);
    }

    if (!blob) {
      throw new Error("Gagal mengompresi foto di browser.");
    }

    const qualitySteps = [0.6, 0.5, 0.4];
    for (const q of qualitySteps) {
      if (blob.size <= TARGET_MAX_BYTES) break;
      const nextBlob = await canvasToBlob(canvas, preferredMime, q);
      if (nextBlob && nextBlob.size < blob.size) {
        blob = nextBlob;
      }
    }

    if (blob.size > TARGET_MAX_BYTES && Math.max(width, height) > 960) {
      const smaller = drawResizedCanvas(img, 960);
      const smallerBlob = await canvasToBlob(
        smaller.canvas,
        preferredMime,
        0.6
      );
      if (smallerBlob && smallerBlob.size < blob.size) {
        canvas = smaller.canvas;
        width = smaller.width;
        height = smaller.height;
        blob = smallerBlob;
      }
    }

    if (blob.size > ABSOLUTE_MAX_BYTES) {
      throw new Error(
        "Ukuran foto setelah kompresi masih melebihi 2MB. Ambil ulang foto."
      );
    }

    const ext = preferredMime === "image/webp" ? "webp" : "jpg";
    const compressedFile = new File([blob], `proof_${Date.now()}.${ext}`, {
      type: preferredMime,
      lastModified: Date.now(),
    });

    return {
      file: compressedFile,
      originalSize: inputFile.size,
      compressedSize: compressedFile.size,
      width,
      height,
      mimeType: preferredMime,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
