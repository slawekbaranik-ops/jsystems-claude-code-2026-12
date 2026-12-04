import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { checkSize, MAX_UPLOAD_BYTES, processUpload } from "@/server/images/process";

// Real photos from the course repository. Used unchanged; never assert what they show.
const examplesDir = fileURLToPath(new URL("../../../../assets/example-images/", import.meta.url));
const readExample = (name: string) => fs.readFileSync(path.join(examplesDir, name));

const JPEG_MAGIC = [0xff, 0xd8, 0xff];

function isJpeg(buf: Buffer): boolean {
  return JPEG_MAGIC.every((byte, i) => buf[i] === byte);
}

describe("checkSize", () => {
  it("limit is 10 MiB", () => {
    expect(MAX_UPLOAD_BYTES).toBe(10 * 1024 * 1024);
  });

  it("accepts a buffer of exactly the limit", () => {
    expect(checkSize(Buffer.alloc(MAX_UPLOAD_BYTES))).toEqual({ ok: true });
  });

  it("rejects a buffer over the limit with Polish message", () => {
    const result = checkSize(Buffer.alloc(Math.round(10.5 * 1024 * 1024)));
    expect(result).toEqual({
      ok: false,
      code: "file_too_large",
      messagePl: "Plik przekracza limit 10 MB",
    });
  });
});

describe("processUpload", () => {
  it("rejects a 10.5 MB buffer as file_too_large", async () => {
    const big = Buffer.alloc(Math.round(10.5 * 1024 * 1024));
    const result = await processUpload(big);
    expect(result).toEqual({
      ok: false,
      code: "file_too_large",
      messagePl: "Plik przekracza limit 10 MB",
    });
  });

  it("honours a custom maxBytes option", async () => {
    const photo = readExample("phone-2.jpeg");
    const result = await processUpload(photo, { maxBytes: photo.length - 1 });
    expect(result).toMatchObject({ ok: false, code: "file_too_large" });
  });

  it("rejects a text buffer claimed as .jpg as unsupported_image", async () => {
    const text = Buffer.from("To jest zwykły tekst, a nie zdjęcie.\n", "utf8");
    const result = await processUpload(text);
    expect(result).toEqual({
      ok: false,
      code: "unsupported_image",
      messagePl: "Dozwolone formaty: JPG, PNG, WebP",
    });
  });

  it("rejects a 32x32 PNG as too small", async () => {
    // Synthetic non-photo buffer, allowed for the size check only.
    const tiny = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 200, g: 200, b: 200 } },
    })
      .png()
      .toBuffer();
    const result = await processUpload(tiny);
    expect(result).toEqual({
      ok: false,
      code: "unsupported_image",
      messagePl: "Zdjęcie jest zbyt małe",
    });
  });

  it("accepts laptop-1.png, which is JPEG content, as sourceFormat jpeg", async () => {
    const result = await processUpload(readExample("laptop-1.png"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sourceFormat).toBe("jpeg");
    expect(isJpeg(result.jpeg)).toBe(true);
    expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(1568);
  });

  it("accepts laptop-2.webp as sourceFormat webp", async () => {
    const result = await processUpload(readExample("laptop-2.webp"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sourceFormat).toBe("webp");
    expect(isJpeg(result.jpeg)).toBe(true);
  });

  it("accepts a real photo re-encoded as PNG and reports sourceFormat png", async () => {
    const asPng = await sharp(readExample("phone-1.jpg")).png().toBuffer();
    const result = await processUpload(asPng);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sourceFormat).toBe("png");
  });

  it.each(["phone-1.jpg", "phone-2.jpeg", "phone-3.jpeg", "laptop-1.png", "laptop-2.webp"])(
    "processes %s: JPEG output, longest side <= 1568, no upscaling, no metadata",
    async (name) => {
      const source = readExample(name);
      const sourceMeta = await sharp(source).metadata();
      const sourceLongest = Math.max(sourceMeta.width ?? 0, sourceMeta.height ?? 0);

      const result = await processUpload(source);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(isJpeg(result.jpeg)).toBe(true);
      expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(1568);
      expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(sourceLongest);

      const outMeta = await sharp(result.jpeg).metadata();
      expect(outMeta.format).toBe("jpeg");
      expect(outMeta.width).toBe(result.width);
      expect(outMeta.height).toBe(result.height);
      expect(outMeta.exif).toBeUndefined();
    },
  );

  it("downscales laptop-1.png so the longest side is exactly 1568", async () => {
    const result = await processUpload(readExample("laptop-1.png"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Math.max(result.width, result.height)).toBe(1568);
  });
});
