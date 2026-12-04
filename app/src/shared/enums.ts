import { z } from "zod";

export const CASE_TYPES = ["return", "complaint"] as const;
export type CaseType = (typeof CASE_TYPES)[number];
export const caseTypeSchema = z.enum(CASE_TYPES);
export const CASE_TYPE_LABELS: Record<CaseType, string> = { return: "Zwrot", complaint: "Reklamacja" };

export const EQUIPMENT_CATEGORIES = [
  "headphones",
  "laptop",
  "monitor",
  "router",
  "smartphone",
  "smartwatch",
  "tablet",
] as const;
export type EquipmentCategory = (typeof EQUIPMENT_CATEGORIES)[number];
export const equipmentCategorySchema = z.enum(EQUIPMENT_CATEGORIES);
export const EQUIPMENT_CATEGORY_LABELS: Record<EquipmentCategory, string> = {
  headphones: "Słuchawki",
  laptop: "Laptop",
  monitor: "Monitor",
  router: "Router",
  smartphone: "Smartfon",
  smartwatch: "Smartwatch",
  tablet: "Tablet",
};

export const REASON_CATEGORIES = [
  "battery issue",
  "changed mind",
  "connectivity issues",
  "damaged in transport",
  "does not meet expectations",
  "manufacturing defect",
  "performance issues",
  "screen defect",
  "wrong item delivered",
] as const;
export type ReasonCategory = (typeof REASON_CATEGORIES)[number];
export const reasonCategorySchema = z.enum(REASON_CATEGORIES);
export const REASON_CATEGORY_LABELS: Record<ReasonCategory, string> = {
  "battery issue": "Problem z baterią",
  "changed mind": "Zmiana decyzji",
  "connectivity issues": "Problemy z łącznością",
  "damaged in transport": "Uszkodzenie w transporcie",
  "does not meet expectations": "Niespełnione oczekiwania",
  "manufacturing defect": "Wada fabryczna",
  "performance issues": "Problemy z wydajnością",
  "screen defect": "Wada ekranu",
  "wrong item delivered": "Dostarczono niewłaściwy produkt",
};

export const DECISIONS = ["accept", "reject", "partial_refund"] as const;
export type Decision = (typeof DECISIONS)[number];
export const decisionSchema = z.enum(DECISIONS);
export const DECISION_LABELS: Record<Decision, string> = {
  accept: "Akceptacja",
  reject: "Odrzucenie",
  partial_refund: "Częściowy zwrot środków",
};

export const ROUTES = ["auto", "human", "ask_info"] as const;
export type Route = (typeof ROUTES)[number];
export const routeSchema = z.enum(ROUTES);
export const ROUTE_LABELS: Record<Route, string> = {
  auto: "Decyzja automatyczna",
  human: "Wymaga decyzji człowieka",
  ask_info: "Potrzebne dodatkowe informacje",
};

export const ORDER_STATUSES = ["completed", "cancelled", "pending"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  completed: "Zrealizowane",
  cancelled: "Anulowane",
  pending: "Oczekujące",
};

export const RULE_CODES = ["R1", "R2", "R3", "R4", "R5", "R6"] as const;
export type RuleCode = (typeof RULE_CODES)[number];
export const ruleCodeSchema = z.enum(RULE_CODES);
export const RULE_CODE_LABELS: Record<RuleCode, string> = {
  R1: "Zamówienie znalezione",
  R2: "Zamówienie zrealizowane",
  R3: "Dni od zakupu",
  R4: "Okno zwrotu otwarte",
  R5: "Gwarancja aktywna",
  R6: "Znana wada na karcie produktu",
};

export const RULE_STATUSES = ["pass", "fail", "not_verified", "not_applicable"] as const;
export type RuleStatus = (typeof RULE_STATUSES)[number];
export const ruleStatusSchema = z.enum(RULE_STATUSES);
export const RULE_STATUS_LABELS: Record<RuleStatus, string> = {
  pass: "spełniona",
  fail: "niespełniona",
  not_verified: "nie zweryfikowano",
  not_applicable: "nie dotyczy",
};

export const JEV_QUESTION_KEYS = [
  "known_issue_match",
  "user_caused_damage",
  "recommended_decision",
  "next_step",
] as const;
export type JevQuestionKey = (typeof JEV_QUESTION_KEYS)[number];
export const jevQuestionKeySchema = z.enum(JEV_QUESTION_KEYS);
export const JEV_QUESTION_LABELS: Record<JevQuestionKey, string> = {
  known_issue_match: "Dopasowanie do znanej wady",
  user_caused_damage: "Uszkodzenie z winy użytkownika",
  recommended_decision: "Rekomendowana decyzja",
  next_step: "Następny krok",
};

export const JEV_NEXT_STEPS = ["decide_automatically", "send_to_human", "ask_customer"] as const;
export type JevNextStep = (typeof JEV_NEXT_STEPS)[number];
export const jevNextStepSchema = z.enum(JEV_NEXT_STEPS);
export const JEV_NEXT_STEP_LABELS: Record<JevNextStep, string> = {
  decide_automatically: "Decyzja automatyczna",
  send_to_human: "Przekaż człowiekowi",
  ask_customer: "Dopytaj klienta",
};

export const KNOWN_ISSUE_KINDS = ["qualifying", "not_qualifying", "note"] as const;
export type KnownIssueKind = (typeof KNOWN_ISSUE_KINDS)[number];
export const knownIssueKindSchema = z.enum(KNOWN_ISSUE_KINDS);

export const DECISION_SOURCES = ["ai", "human"] as const;
export type DecisionSource = (typeof DECISION_SOURCES)[number];
export const decisionSourceSchema = z.enum(DECISION_SOURCES);
export const DECISION_SOURCE_LABELS: Record<DecisionSource, string> = { ai: "AI", human: "człowiek" };

export const CASE_STATUSES = ["processing", "open", "closed", "failed"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export const caseStatusSchema = z.enum(CASE_STATUSES);

/**
 * Reason codes. `LOW_CONFIDENCE` is serialized with its question key as
 * `LOW_CONFIDENCE:<JevQuestionKey>`; the other 18 codes are plain.
 */
export const REASON_CODES = [
  "ORDER_NOT_COMPLETED",
  "RETURN_WINDOW_CLOSED",
  "WARRANTY_EXPIRED",
  "IMAGE_NOT_DEVICE",
  "IMAGE_CONDITION_UNCLEAR",
  "JEV_UNAVAILABLE",
  "LOW_CONFIDENCE",
  "USER_DAMAGE_NOT_COVERED",
  "KNOWN_ISSUE_NOT_COVERED",
  "KNOWN_ISSUE_QUALIFIES",
  "KNOWN_ISSUE_OUTSIDE_BATCH",
  "RETURN_CONDITIONS_MET",
  "RETURN_SIGNS_OF_USE",
  "RETURN_INCOMPLETE",
  "NEED_INFO",
  "CONFLICT_RULES_JEV",
  "PARTIAL_REFUND_HUMAN_ONLY",
  "JEV_RECOMMENDATION",
  "REQUESTED_DIFFERS_FROM_JEV",
] as const;
export type BaseReasonCode = (typeof REASON_CODES)[number];
export type PlainReasonCode = Exclude<BaseReasonCode, "LOW_CONFIDENCE">;
export type LowConfidenceCode = `LOW_CONFIDENCE:${JevQuestionKey}`;
export type ReasonCode = PlainReasonCode | LowConfidenceCode;

export const PLAIN_REASON_CODES = REASON_CODES.filter((c): c is PlainReasonCode => c !== "LOW_CONFIDENCE");

export const REASON_CODE_LABELS: Record<BaseReasonCode, string> = {
  ORDER_NOT_COMPLETED: "Zamówienie nie zostało zrealizowane.",
  RETURN_WINDOW_CLOSED: "Okno zwrotu jest już zamknięte.",
  WARRANTY_EXPIRED: "Gwarancja wygasła.",
  IMAGE_NOT_DEVICE: "Zdjęcie nie przedstawia urządzenia.",
  IMAGE_CONDITION_UNCLEAR: "Zdjęcie nie pozwala ocenić stanu produktu – potrzebne dodatkowe zdjęcie lub informacje.",
  JEV_UNAVAILABLE: "Model decyzyjny jest niedostępny.",
  LOW_CONFIDENCE: "Model decyzyjny nie jest wystarczająco pewny odpowiedzi.",
  USER_DAMAGE_NOT_COVERED: "Uszkodzenie z winy użytkownika nie jest objęte gwarancją.",
  KNOWN_ISSUE_NOT_COVERED: "Znana wada nie kwalifikuje się do uznania reklamacji.",
  KNOWN_ISSUE_QUALIFIES: "Zgłoszenie odpowiada znanej wadzie kwalifikującej do uznania.",
  KNOWN_ISSUE_OUTSIDE_BATCH: "Znana wada dotyczy innej partii niż zakupiony egzemplarz.",
  RETURN_CONDITIONS_MET: "Warunki zwrotu są spełnione.",
  RETURN_SIGNS_OF_USE: "Na zdjęciu widać ślady użytkowania.",
  RETURN_INCOMPLETE: "Zwrot niekompletny lub bez oryginalnego opakowania – wymaga decyzji człowieka.",
  NEED_INFO: "Potrzebne są dodatkowe informacje od klienta.",
  CONFLICT_RULES_JEV: "Reguły i model decyzyjny wskazują różne rozstrzygnięcia.",
  PARTIAL_REFUND_HUMAN_ONLY: "Częściowy zwrot środków wymaga decyzji człowieka.",
  JEV_RECOMMENDATION: "Rekomendacja modelu decyzyjnego.",
  REQUESTED_DIFFERS_FROM_JEV: "Zmiana decyzji z czatu różni się od rekomendacji modelu – wymaga decyzji człowieka.",
};

const lowConfidenceRe = /^LOW_CONFIDENCE:(.+)$/;

/** Schema for the 15 plain codes and `LOW_CONFIDENCE:<question key>`. */
export const reasonCodeSchema = z.custom<ReasonCode>(
  (v) => {
    if (typeof v !== "string") return false;
    if ((PLAIN_REASON_CODES as readonly string[]).includes(v)) return true;
    const m = lowConfidenceRe.exec(v);
    return m !== null && (JEV_QUESTION_KEYS as readonly string[]).includes(m[1]!);
  },
  { error: "Nieprawidłowy kod uzasadnienia" },
);

export function lowConfidenceCode(key: JevQuestionKey): LowConfidenceCode {
  return `LOW_CONFIDENCE:${key}`;
}

/** Polish one-line explanation of a (possibly parameterized) reason code. */
export function reasonCodeLabel(code: ReasonCode): string {
  const m = lowConfidenceRe.exec(code);
  if (m) {
    const key = m[1] as JevQuestionKey;
    return `Niska pewność modelu decyzyjnego: ${JEV_QUESTION_LABELS[key]}.`;
  }
  return REASON_CODE_LABELS[code as PlainReasonCode];
}
