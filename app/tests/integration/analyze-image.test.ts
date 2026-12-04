import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeImage } from "@/server/ai/analyze-image";
import { processUpload } from "@/server/images/process";
import { complaintFindingsSchema, returnFindingsSchema } from "@/shared/image-findings";

const IMAGE_DIR = path.resolve(process.cwd(), "../assets/example-images");
const FILES = ["laptop-1.png", "laptop-2.webp", "phone-1.jpg", "phone-2.jpeg", "phone-3.jpeg"];
const CASE_TYPES = ["complaint", "return"] as const;
const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]|\b(na|nie|jest|widać|zdjęci|urządzeni|ekran|obudow)/i;

async function jpegOf(file: string): Promise<Buffer> {
  const processed = await processUpload(readFileSync(path.join(IMAGE_DIR, file)));
  if (!processed.ok) throw new Error(`processUpload failed for ${file}: ${processed.code}`);
  return processed.jpeg;
}

describe("analyzeImage (real model)", () => {
  describe.concurrent.each(FILES)("%s", (file) => {
    it.concurrent.each(CASE_TYPES)("%s case returns schema-valid findings", async (caseType) => {
      const jpeg = await jpegOf(file);
      const result = await analyzeImage({
        jpeg,
        caseType,
        reasonCategory: caseType === "complaint" ? "screen defect" : "changed mind",
      });
      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (!result.ok) return;
      // Enum-valued summary only (never asserted): visible in the run output for review.
      const enums = Object.fromEntries(
        Object.entries(result.findings.findings).filter(([, v]) => typeof v !== "string" || v.length < 14),
      );
      console.info(`[analyze-image] ${file} ${caseType} ${JSON.stringify(enums)} cost=${result.costUsd}`);

      const schema = caseType === "complaint" ? complaintFindingsSchema : returnFindingsSchema;
      const parsed = schema.safeParse(result.findings.findings);
      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
      expect(result.findings.caseType).toBe(caseType);
      expect(result.findings.findings.description_pl.trim().length).toBeGreaterThan(0);
      expect(result.findings.findings.description_pl).toMatch(POLISH);
      expect(result.modelId.length).toBeGreaterThan(0);
      expect(result.promptVersion).toBe(`image-${caseType}@1`);
      expect(result.latencyMs).toBeGreaterThan(0);
      expect(result.costUsd === null || (typeof result.costUsd === "number" && result.costUsd >= 0)).toBe(true);
    });
  });

  it("returns image_analysis_failed (no throw) for a nonexistent model", async () => {
    const jpeg = await jpegOf("phone-2.jpeg");
    const result = await analyzeImage({
      jpeg,
      caseType: "complaint",
      reasonCategory: "screen defect",
      modelId: "openai/does-not-exist",
    });
    expect(result).toEqual({
      ok: false,
      code: "image_analysis_failed",
      messagePl: "Nie udało się przeanalizować zdjęcia. Spróbuj ponownie.",
    });
  });
});
