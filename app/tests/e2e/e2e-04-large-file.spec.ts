import { expect, test } from "@playwright/test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { IMAGES, countCaseRows, expectPolishOnly, shot } from "./helpers";

test("E2E-04: 10.5 MB photo is rejected under the photo field and creates no case", async ({ page }) => {
  const one = readFileSync(path.join(IMAGES, "laptop-1.png"));
  const parts: Buffer[] = [];
  for (let total = 0; total < 10.5 * 1024 * 1024; total += one.length) parts.push(one);
  const dir = mkdtempSync(path.join(os.tmpdir(), "e2e04-"));
  const big = path.join(dir, "big.png");
  writeFileSync(big, Buffer.concat(parts));
  try {
    const before = await countCaseRows(page);
    await page.goto("/");
    await page.locator('[data-field="caseType"] label', { hasText: "Reklamacja" }).click();
    await page.getByLabel("Numer zamówienia").fill("5025");
    await expect(page.locator("#field-modelText")).not.toHaveValue("", { timeout: 15_000 });
    await page.getByLabel("Kategoria przyczyny").selectOption({ label: "Problem z baterią" });
    await page.locator("#field-description").fill("Bateria trzyma coraz krócej.");
    await page.locator("#field-photo").setInputFiles(big);
    await page.getByRole("button", { name: "Przeanalizuj sprawę" }).click();
    await expect(page.locator('[data-field="photo"]').getByText("Plik przekracza limit 10 MB")).toBeVisible();
    await expectPolishOnly(page, "form with a validation error");
    await expect(page).toHaveURL(/\/$/);
    await shot(page, "E2E-04");
    expect(await countCaseRows(page)).toBe(before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
