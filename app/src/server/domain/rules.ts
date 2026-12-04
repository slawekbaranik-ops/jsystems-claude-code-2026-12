import type { RuleCode, RuleStatus } from "@/shared/enums";
import type { Facts, RuleResult } from "@/shared/rules";
import { addMonthsClamped, compareIso, daysBetween, isWithinBatch } from "./dates";

const RETURN_LIMIT_DAYS = 14;
const WARRANTY_MONTHS = 24;

function result(
  code: RuleCode,
  status: RuleStatus,
  values: RuleResult["values"],
  summaryPl: string,
): RuleResult {
  return { code, status, values, summaryPl };
}

function daysPl(n: number): string {
  return n === 1 ? "1 dzień" : `${n} dni`;
}

/** Evaluates business rules R1..R6 (ADR 002 §3.2). Pure; the business date comes from `facts`. */
export function evaluateRules(facts: Facts): RuleResult[] {
  const { order, caseType, purchaseDate, businessDate } = facts;
  const days = daysBetween(purchaseDate, businessDate);

  const r1 = order
    ? result("R1", "pass", { orderId: order.id }, `Zamówienie nr ${order.id} znalezione`)
    : result("R1", "not_verified", { orderId: null }, "Brak numeru zamówienia – nie zweryfikowano");

  const r2 = !order
    ? result("R2", "not_verified", { status: null }, "Brak zamówienia – status nie zweryfikowany")
    : order.status === "completed"
      ? result("R2", "pass", { status: order.status }, "Zamówienie zrealizowane")
      : result(
          "R2",
          "fail",
          { status: order.status },
          order.status === "cancelled" ? "Zamówienie anulowane" : "Zamówienie oczekujące – niezrealizowane",
        );

  const r3 = result("R3", "pass", { days, purchaseDate, businessDate }, `Dni od zakupu: ${days}`);

  const r4 =
    caseType === "return"
      ? result(
          "R4",
          days <= RETURN_LIMIT_DAYS ? "pass" : "fail",
          { days, limit: RETURN_LIMIT_DAYS },
          `Dni od zakupu: ${days} (limit ${RETURN_LIMIT_DAYS})`,
        )
      : result("R4", "not_applicable", { days, limit: RETURN_LIMIT_DAYS }, "Nie dotyczy reklamacji");

  let r5: RuleResult;
  if (caseType === "complaint") {
    const warrantyEnd = addMonthsClamped(purchaseDate, WARRANTY_MONTHS);
    const active = compareIso(businessDate, warrantyEnd) <= 0;
    const daysPastEnd = active ? 0 : daysBetween(warrantyEnd, businessDate);
    r5 = result(
      "R5",
      active ? "pass" : "fail",
      { purchaseDate, warrantyEnd, daysPastEnd },
      active
        ? `Gwarancja do ${warrantyEnd} – aktywna`
        : `Gwarancja do ${warrantyEnd} – po terminie o ${daysPl(daysPastEnd)}`,
    );
  } else {
    r5 = result(
      "R5",
      "not_applicable",
      { purchaseDate, warrantyEnd: null, daysPastEnd: null },
      "Nie dotyczy zwrotu",
    );
  }

  const issue = facts.knownIssue;
  let r6: RuleResult;
  if (!facts.hasCard || !issue) {
    r6 = result(
      "R6",
      "not_applicable",
      { hasCard: facts.hasCard, issueId: null },
      facts.hasCard ? "Brak znanej wady na karcie produktu" : "Brak karty produktu",
    );
  } else {
    const batchLimited = issue.batchFrom !== null || issue.batchTo !== null;
    const inBatchPeriod = isWithinBatch(purchaseDate, issue.batchFrom, issue.batchTo);
    let summary = `Znana wada: ${issue.textPl}`;
    if (batchLimited) {
      summary += ` – partia ustalona na podstawie daty zakupu (${inBatchPeriod ? "w partii" : "poza partią"})`;
    }
    r6 = result(
      "R6",
      "pass",
      {
        issueId: issue.issueId,
        kind: issue.kind,
        text: issue.textPl,
        qualifies: issue.kind === "qualifying",
        batchLimited,
        inBatchPeriod,
        hasCard: true,
      },
      summary,
    );
  }

  return [r1, r2, r3, r4, r5, r6];
}
