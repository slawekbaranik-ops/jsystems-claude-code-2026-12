import { expect, test } from "@playwright/test";
import path from "node:path";
import {
  expectPolishOnly,
  FIRST_MESSAGE_TIMEOUT,
  IMAGES,
  DISCLAIMER_PL,
  chatLog,
  expectPanelStructure,
  expectStepsSeen,
  fillCaseForm,
  overrideDecision,
  panel,
  ruleItem,
  section,
  shot,
  submitAndWaitForCase,
  waitForFirstMessage,
} from "./helpers";

test("E2E-01: complaint, order 5025 - form, streamed message, panel, close, list", async ({ page }) => {
  await page.goto("/");
  await expectPolishOnly(page, "form");
  await fillCaseForm(page, {
    caseType: "Reklamacja",
    orderNumber: "5025",
    reason: "Problem z baterią",
    description: "Laptop wyłącza się nagle przy 25% baterii, bateria trzyma coraz krócej.",
    photo: path.join(IMAGES, "laptop-2.webp"),
  });
  const caseId = await submitAndWaitForCase(page);
  expect(page.url()).toContain(`/cases/${caseId}`);
  await expectStepsSeen(page);

  await waitForFirstMessage(page);
  await expectPolishOnly(page, "case page");
  const log = chatLog(page);
  for (const word of ["Decyzja", "Uzasadnienie", "Następne kroki", DISCLAIMER_PL]) {
    await expect(log).toContainText(word, { timeout: FIRST_MESSAGE_TIMEOUT });
  }

  await expectPanelStructure(page);
  await expect(ruleItem(page, "Gwarancja aktywna")).toContainText(/^spełniona:/);
  await shot(page, "E2E-01-before-decision");

  const confirm = page.getByRole("button", { name: "Zatwierdź decyzję" });
  const confirmed = await confirm.isEnabled();
  if (confirmed) await confirm.click();
  else await overrideDecision(page, "Decyzja zmieniona przez pracownika w teście E2E.");

  await expect(section(page, "Decyzja końcowa")).toBeVisible({ timeout: 15_000 });
  await expect(section(page, "Decyzja końcowa")).toContainText(confirmed ? "AI" : "człowiek");
  await expect(page.getByLabel("Wiadomość")).toBeDisabled();
  await expect(page.getByText("Sprawa zamknięta")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Zatwierdź decyzję" })).toHaveCount(0);
  await shot(page, "E2E-01");

  await page.goto("/cases");
  await expectPolishOnly(page, "case list");
  const first = page.locator("tbody tr").first();
  await expect(first.getByRole("link")).toHaveAttribute("href", `/cases/${caseId}`);
  await expect(first).toContainText("Reklamacja");
  console.log(`E2E-01 case ${caseId} closed via ${confirmed ? "confirm" : "override"}`);
});
