const ALLOWED_INPUT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024; // 2 MB hard backend cap
const MAX_WIDTH = 1280;
const MAX_HEIGHT = 720;
const QUALITY_STEPS = [0.82, 0.7, 0.55] as const;

export interface CompressedThumbnail {
  file: File;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: "image/webp" | "image/jpeg",
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function replaceExtension(filename: string, ext: string): string {
  const base = filename.replace(/\.[^/.]+$/, "").trim() || "thumbnail";
  return `${base}.${ext}`;
}

/**
 * Resizes and re-encodes a course thumbnail in the browser using HTML5 Canvas.
 * - Caps dimensions to 1280x720 while preserving aspect ratio (never upscales)
 * - Strips EXIF/GPS/camera metadata by redrawing raw pixels
 * - Exports WebP (falls back to JPEG if browser lacks WebP encoding)
 * - Steps down quality until output fits under 2 MB
 *
 * NOTE: This is for UX & bandwidth only. The backend still enforces hard
 * 2 MB limits and verifies real file magic bytes.
 */
export async function compressThumbnail(input: File): Promise<CompressedThumbnail> {
  if (!ALLOWED_INPUT_TYPES.has(input.type.toLowerCase())) {
    throw new Error("Only JPEG, PNG, or WebP images are supported.");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(input, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Invalid or corrupted image file. Please choose another image.");
  }

  try {
    const scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Browser failed to initialize image processor.");
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);

    let outputBlob: Blob | null = null;
    let outputMime: "image/webp" | "image/jpeg" = "image/webp";

    for (const quality of QUALITY_STEPS) {
      let blob = await canvasToBlob(canvas, "image/webp", quality);
      if (blob && blob.type === "image/webp") {
        outputMime = "image/webp";
      } else {
        // Fallback for rare browsers that cannot encode WebP
        blob = await canvasToBlob(canvas, "image/jpeg", quality);
        outputMime = "image/jpeg";
      }

      if (blob && blob.size <= MAX_OUTPUT_BYTES) {
        outputBlob = blob;
        break;
      }
      outputBlob = blob;
    }

    if (!outputBlob) {
      throw new Error("Could not compress this image. Please try another file.");
    }
    if (outputBlob.size > MAX_OUTPUT_BYTES) {
      throw new Error("Image is still larger than 2 MB after compression. Please pick a simpler image.");
    }

    const ext = outputMime === "image/webp" ? "webp" : "jpg";
    const file = new File([outputBlob], replaceExtension(input.name, ext), {
      type: outputMime,
      lastModified: Date.now(),
    });

    return {
      file,
      originalBytes: input.size,
      compressedBytes: file.size,
      width,
      height,
    };
  } finally {
    bitmap.close();
  }
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
