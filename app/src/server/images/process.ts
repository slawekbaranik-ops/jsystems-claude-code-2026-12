import "server-only";
import sharp from "sharp";

/** 10 MiB, checked on the raw buffer before any decoding (ADR 001 §3.6). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_SIDE_PX = 1568;
const MIN_SHORT_SIDE_PX = 64;
const JPEG_QUALITY = 80;

export type UploadErrorCode = "file_too_large" | "unsupported_image";

export type UploadError = {
  ok: false;
  code: UploadErrorCode;
  messagePl: string;
};

export type CheckSizeResult = { ok: true } | UploadError;

export type ProcessUploadResult =
  | {
      ok: true;
      jpeg: Buffer;
      width: number;
      height: number;
      sourceFormat: "jpeg" | "png" | "webp";
    }
  | UploadError;

const MSG_TOO_LARGE = "Plik przekracza limit 10 MB";
const MSG_UNSUPPORTED = "Dozwolone formaty: JPG, PNG, WebP";
const MSG_TOO_SMALL = "Zdjęcie jest zbyt małe";

const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);

/** Pure size check on the raw buffer. Does not call sharp. */
export function checkSize(buf: Buffer, maxBytes: number = MAX_UPLOAD_BYTES): CheckSizeResult {
  if (buf.length > maxBytes) {
    return { ok: false, code: "file_too_large", messagePl: MSG_TOO_LARGE };
  }
  return { ok: true };
}

const unsupported = (): UploadError => ({
  ok: false,
  code: "unsupported_image",
  messagePl: MSG_UNSUPPORTED,
});

/**
 * Validates an uploaded photo and converts it to a metadata-free JPEG.
 * Format is detected from the content, not from the file name or MIME type.
 */
export async function processUpload(
  buf: Buffer,
  opts?: { maxBytes?: number },
): Promise<ProcessUploadResult> {
  const size = checkSize(buf, opts?.maxBytes);
  if (!size.ok) return size;

  let format: string | undefined;
  let shortSide: number;
  try {
    const meta = await sharp(buf).metadata();
    format = meta.format;
    if (!format || !ALLOWED_FORMATS.has(format) || !meta.width || !meta.height) {
      return unsupported();
    }
    // Width and height are symmetric for the shortest-side check, so EXIF orientation does not matter here.
    shortSide = Math.min(meta.width, meta.height);
  } catch {
    return unsupported();
  }

  if (shortSide < MIN_SHORT_SIDE_PX) {
    return { ok: false, code: "unsupported_image", messagePl: MSG_TOO_SMALL };
  }

  try {
    const { data, info } = await sharp(buf)
      .rotate() // apply EXIF orientation
      .resize({
        width: MAX_SIDE_PX,
        height: MAX_SIDE_PX,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer({ resolveWithObject: true }); // metadata is stripped by default

    return {
      ok: true,
      jpeg: data,
      width: info.width,
      height: info.height,
      sourceFormat: format as "jpeg" | "png" | "webp",
    };
  } catch {
    return unsupported();
  }
}
