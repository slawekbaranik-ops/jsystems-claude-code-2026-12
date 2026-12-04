import { expect, test } from "@playwright/test";
import path from "node:path";
import {
  IMAGES,
  chatLog,
  expectPanelStructure,
  expectStepsSeen,
  fillCaseForm,
  overrideDecision,
  ruleItem,
  section,
  sendButton,
  shot,
  submitAndWaitForCase,
  waitForFirstMessage,
} from "./helpers";

test("E2E-02: return, order 4968 - R4 days, follow-up tool call, human override", async ({ page }) => {
  await fillCaseForm(page, {
    caseType: "Zwrot",
    orderNumber: "4968",
    reason: "Zmiana decyzji",
    photo: path.join(IMAGES, "phone-1.jpg"),
  });
  const caseId = await submitAndWaitForCase(page);
  await expectStepsSeen(page);
  await waitForFirstMessage(page);
  await expectPanelStructure(page);

  const r4 = ruleItem(page, "Okno zwrotu otwarte");
  const summary = (await r4.innerText()).replace(/\s+/g, " ");
  console.log(`E2E-02 case ${caseId} R4 text: ${summary}`);
  await expect(r4).toContainText("Dni od zakupu: 10 (limit 14)");

  await page.getByLabel("Wiadomość").fill("Czy klient zwracał wcześniej sprzęt?");
  await page.getByLabel("Wiadomość").press("Enter");
  await expect(chatLog(page).getByText("Czy klient zwracał wcześniej sprzęt?")).toBeVisible();
  await expect(chatLog(page).getByText("Sprawdzam historię reklamacji klienta…")).toBeVisible({ timeout: 90_000 });
  await expect(sendButton(page)).toBeEnabled({ timeout: 120_000 });
  await expect(chatLog(page).locator('[data-tool-state="done"]').first()).toBeVisible();
  await shot(page, "E2E-02-after-question");

  await overrideDecision(page, "Pracownik zmienia decyzję w teście E2E.");
  const final = section(page, "Decyzja końcowa");
  await expect(final).toBeVisible({ timeout: 15_000 });
  await expect(final).toContainText("człowiek");
  await expect(final).toContainText("Pracownik zmienia decyzję w teście E2E.");
  await shot(page, "E2E-02");
});
