import { expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";

export const IMAGES = path.resolve(process.cwd(), "..", "assets", "example-images");
export const SHOTS = path.resolve(process.cwd(), "test-results", "e2e");
export const DISCLAIMER_PL = "To jest propozycja – ostateczną decyzję zatwierdza pracownik.";
export const FIRST_MESSAGE_TIMEOUT = 120_000;

export interface CaseInput {
  caseType: "Zwrot" | "Reklamacja";
  orderNumber: string;
  reason: string; // Polish option label
  description?: string;
  photo: string; // absolute path
}

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

/** Fills the new-case form in UI order. Order lookup prefills category, model and date for single-item orders. */
export async function fillCaseForm(page: Page, input: CaseInput) {
  await page.goto("/");
  await expect(page.getByRole("form", { name: "Nowa sprawa" })).toBeVisible();
  await page.locator('[data-field="caseType"] label', { hasText: input.caseType }).click();
  await page.getByLabel("Numer zamówienia").fill(input.orderNumber);
  await expect(page.locator('[data-slot="order-summary"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#field-modelText")).not.toHaveValue("", { timeout: 15_000 });
  await expect(page.locator("#field-purchaseDate")).not.toHaveValue("");
  await page.getByLabel("Kategoria przyczyny").selectOption({ label: input.reason });
  if (input.description) await page.locator("#field-description").fill(input.description);
  await page.locator("#field-photo").setInputFiles(input.photo);
  await expect(page.locator('[data-field="photo"] img')).toBeVisible();
}

/** Installs an observer (read-only, no interception) that records every processing step that was shown. */
export async function observeSteps(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __steps: Set<string> };
    w.__steps = new Set();
    const scan = () => {
      document.querySelectorAll("li[data-step]").forEach((li) => {
        const state = li.getAttribute("data-state");
        if (state === "current" || state === "done") w.__steps.add(li.getAttribute("data-step") ?? "");
      });
    };
    new MutationObserver(scan).observe(document.body, { subtree: true, childList: true, attributes: true });
    scan();
  });
}

export async function submitAndWaitForCase(page: Page): Promise<string> {
  await observeSteps(page);
  await page.getByRole("button", { name: "Przeanalizuj sprawę" }).click();
  await expect(page.getByRole("list", { name: "Postęp analizy" })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("li[data-step]")).toHaveCount(4);
  await page.waitForURL(/\/cases\/[^/]+$/, { timeout: 180_000 });
  return new URL(page.url()).pathname.split("/").pop()!;
}

export const chatLog = (page: Page) => page.getByLabel("Rozmowa o sprawie");
export const panel = (page: Page) => page.getByRole("complementary", { name: "Panel decyzji" });
export const sendButton = (page: Page) => page.getByRole("button", { name: "Wyślij" });

/** Waits until the first assistant message has fully streamed (disclaimer present, reply no longer busy). */
export async function waitForFirstMessage(page: Page) {
  await expect(chatLog(page)).toContainText(DISCLAIMER_PL, { timeout: FIRST_MESSAGE_TIMEOUT });
  await expect(sendButton(page)).toBeEnabled({ timeout: 30_000 });
  const proposal = (await section(page, "Propozycja").innerText()).replace(/\s+/g, " ");
  console.log(`proposal: ${proposal}`);
}

export function section(page: Page, title: string): Locator {
  return panel(page).locator("section", { has: page.getByRole("heading", { name: title, exact: true }) });
}

export const ruleItem = (page: Page, label: string) =>
  section(page, "Reguły").locator("li", { hasText: label });

/** PRD panel: 6 rules, 4 Jev judgments each with a percentage. */
export async function expectPanelStructure(page: Page) {
  await expect(section(page, "Reguły").locator("ul > li")).toHaveCount(6);
  const judgments = section(page, "Model decyzyjny").locator("ul > li");
  await expect(judgments).toHaveCount(4);
  for (let i = 0; i < 4; i++) await expect(judgments.nth(i)).toContainText("%");
}

export async function expectStepsSeen(page: Page) {
  const seen = await page.evaluate(() => [...((window as unknown as { __steps?: Set<string> }).__steps ?? [])]);
  expect.soft(seen.sort()).toEqual(["image", "jev", "rules", "saving"]);
}

export async function overrideDecision(page: Page, reason: string) {
  await page.getByRole("button", { name: "Zmień decyzję" }).click();
  await page.getByLabel("Powód zmiany decyzji").fill(reason);
  await page.getByRole("button", { name: "Zapisz" }).click();
}

export async function countCaseRows(page: Page): Promise<number> {
  await page.goto("/cases");
  await expect(page.getByRole("heading", { name: "Sprawy", exact: true })).toBeVisible();
  return page.locator("tbody tr").count();
}

/** TAC-004-04: the rendered page text contains no English UI words from the deny-list. */
const ENGLISH_DENY_LIST = /\b(Submit|Loading|Error|Send|Cancel|Save|Close|Retry|Scroll to)\b/;
export async function expectPolishOnly(page: Page, screen: string) {
  const text = await page.locator("body").innerText();
  expect(text.match(ENGLISH_DENY_LIST)?.[0] ?? null, `English UI word on ${screen}`).toBeNull();
}
