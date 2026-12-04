import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteUpload, saveUpload } from "@/server/images/storage";

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

describe("upload storage", () => {
  let dataDir: string;

  beforeEach(async () => {
    dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "upload-storage-"));
  });

  afterEach(async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  it("saveUpload writes uploads/<caseId>.jpg and returns its path", async () => {
    const written = await saveUpload(dataDir, "case-001", JPEG_BYTES);
    const expected = path.join(dataDir, "uploads", "case-001.jpg");
    expect(written).toBe(expected);
    const onDisk = await fs.readFile(expected);
    expect(onDisk.equals(JPEG_BYTES)).toBe(true);
  });

  it("deleteUpload removes the file", async () => {
    await saveUpload(dataDir, "case-002", JPEG_BYTES);
    await deleteUpload(dataDir, "case-002");
    await expect(fs.access(path.join(dataDir, "uploads", "case-002.jpg"))).rejects.toThrow();
  });

  it("deleteUpload is a no-op when the file is already gone", async () => {
    await expect(deleteUpload(dataDir, "never-saved")).resolves.toBeUndefined();
  });

  it("saveUpload then deleteUpload round trip leaves no file behind", async () => {
    await saveUpload(dataDir, "case-003", JPEG_BYTES);
    await deleteUpload(dataDir, "case-003");
    const remaining = await fs.readdir(path.join(dataDir, "uploads"));
    expect(remaining).not.toContain("case-003.jpg");
  });

  it("rejects a caseId that could escape the uploads folder", async () => {
    await expect(saveUpload(dataDir, "../evil", JPEG_BYTES)).rejects.toThrow();
    await expect(deleteUpload(dataDir, "../evil")).rejects.toThrow();
  });
});
