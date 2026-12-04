import "server-only";
import fs from "node:fs/promises";
import path from "node:path";

// Case ids become file names, so only a safe character set is accepted (blocks path traversal).
const CASE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function uploadPath(dataDir: string, caseId: string): string {
  if (!CASE_ID_PATTERN.test(caseId)) {
    throw new Error(`Invalid caseId for upload path: ${JSON.stringify(caseId)}`);
  }
  return path.join(dataDir, "uploads", `${caseId}.jpg`);
}

/** Writes the processed JPEG to <dataDir>/uploads/<caseId>.jpg and returns that path. */
export async function saveUpload(dataDir: string, caseId: string, jpeg: Buffer): Promise<string> {
  const target = uploadPath(dataDir, caseId);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, jpeg);
  return target;
}

/** Removes <dataDir>/uploads/<caseId>.jpg. A missing file is not an error. */
export async function deleteUpload(dataDir: string, caseId: string): Promise<void> {
  await fs.rm(uploadPath(dataDir, caseId), { force: true });
}
