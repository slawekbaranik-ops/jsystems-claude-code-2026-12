import { describe, expect, it } from "vitest";
import {
  CASE_STATUSES,
  CASE_TYPES,
  CASE_TYPE_LABELS,
  DECISIONS,
  DECISION_LABELS,
  DECISION_SOURCES,
  DECISION_SOURCE_LABELS,
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_CATEGORY_LABELS,
  JEV_NEXT_STEPS,
  JEV_NEXT_STEP_LABELS,
  JEV_QUESTION_KEYS,
  JEV_QUESTION_LABELS,
  KNOWN_ISSUE_KINDS,
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  REASON_CATEGORIES,
  REASON_CATEGORY_LABELS,
  REASON_CODES,
  REASON_CODE_LABELS,
  ROUTES,
  ROUTE_LABELS,
  RULE_CODES,
  RULE_CODE_LABELS,
  RULE_STATUSES,
  RULE_STATUS_LABELS,
  reasonCodeLabel,
  reasonCodeSchema,
  decisionSchema,
  equipmentCategorySchema,
} from "@/shared/enums";

describe("enums", () => {
  it("has exactly 7 equipment categories with a Polish label each", () => {
    expect(EQUIPMENT_CATEGORIES).toEqual([
      "headphones",
      "laptop",
      "monitor",
      "router",
      "smartphone",
      "smartwatch",
      "tablet",
    ]);
    for (const c of EQUIPMENT_CATEGORIES) expect(EQUIPMENT_CATEGORY_LABELS[c]).toBeTruthy();
    expect(EQUIPMENT_CATEGORY_LABELS.headphones).toBe("Słuchawki");
    expect(equipmentCategorySchema.safeParse("tablet").success).toBe(true);
    expect(equipmentCategorySchema.safeParse("phone").success).toBe(false);
  });

  it("has exactly 9 reason categories with the data keys and Polish labels", () => {
    expect(REASON_CATEGORIES).toHaveLength(9);
    expect(REASON_CATEGORIES).toContain("does not meet expectations");
    expect(REASON_CATEGORIES).toContain("wrong item delivered");
    for (const r of REASON_CATEGORIES) expect(REASON_CATEGORY_LABELS[r]).toBeTruthy();
    expect(REASON_CATEGORY_LABELS["wrong item delivered"]).toBe("Dostarczono niewłaściwy produkt");
    expect(REASON_CATEGORY_LABELS["battery issue"]).toBe("Problem z baterią");
  });

  it("has labelled small enums", () => {
    expect(CASE_TYPES).toEqual(["return", "complaint"]);
    expect(CASE_TYPE_LABELS).toEqual({ return: "Zwrot", complaint: "Reklamacja" });
    expect(DECISIONS).toEqual(["accept", "reject", "partial_refund"]);
    expect(DECISION_LABELS.partial_refund).toBe("Częściowy zwrot środków");
    expect(decisionSchema.safeParse("accept").success).toBe(true);
    expect(ROUTES).toEqual(["auto", "human", "ask_info"]);
    expect(ROUTE_LABELS.human).toBe("Wymaga decyzji człowieka");
    expect(ROUTE_LABELS.ask_info).toBe("Potrzebne dodatkowe informacje");
    expect(ORDER_STATUSES).toEqual(["completed", "cancelled", "pending"]);
    expect(ORDER_STATUS_LABELS.pending).toBe("Oczekujące");
    expect(RULE_CODES).toEqual(["R1", "R2", "R3", "R4", "R5", "R6"]);
    expect(RULE_CODE_LABELS.R6).toBe("Znana wada na karcie produktu");
    expect(RULE_STATUSES).toEqual(["pass", "fail", "not_verified", "not_applicable"]);
    expect(RULE_STATUS_LABELS.not_verified).toBe("nie zweryfikowano");
    expect(JEV_QUESTION_KEYS).toHaveLength(4);
    expect(JEV_QUESTION_LABELS.next_step).toBe("Następny krok");
    expect(JEV_NEXT_STEPS).toEqual(["decide_automatically", "send_to_human", "ask_customer"]);
    expect(JEV_NEXT_STEP_LABELS.ask_customer).toBe("Dopytaj klienta");
    expect(KNOWN_ISSUE_KINDS).toEqual(["qualifying", "not_qualifying", "note"]);
    expect(DECISION_SOURCES).toEqual(["ai", "human"]);
    expect(DECISION_SOURCE_LABELS).toEqual({ ai: "AI", human: "człowiek" });
    expect(CASE_STATUSES).toEqual(["processing", "open", "closed", "failed"]);
  });

  it("has 19 reason code entries (B-22 IMAGE_CONDITION_UNCLEAR; B-23/B-24 REQUESTED_DIFFERS_FROM_JEV, RETURN_INCOMPLETE), each with a Polish line", () => {
    expect(REASON_CODES).toHaveLength(19);
    expect(REASON_CODE_LABELS.REQUESTED_DIFFERS_FROM_JEV).toBe(
      "Zmiana decyzji z czatu różni się od rekomendacji modelu – wymaga decyzji człowieka.",
    );
    expect(REASON_CODE_LABELS.RETURN_INCOMPLETE).toBe(
      "Zwrot niekompletny lub bez oryginalnego opakowania – wymaga decyzji człowieka.",
    );
    for (const c of REASON_CODES) expect(REASON_CODE_LABELS[c].length).toBeGreaterThan(5);
  });

  describe("reasonCodeSchema", () => {
    it("accepts the 18 plain codes", () => {
      const plain = REASON_CODES.filter((c) => c !== "LOW_CONFIDENCE");
      expect(plain).toHaveLength(18);
      for (const c of plain) expect(reasonCodeSchema.safeParse(c).success).toBe(true);
    });
    it("accepts LOW_CONFIDENCE:<question key>", () => {
      expect(reasonCodeSchema.safeParse("LOW_CONFIDENCE:next_step").success).toBe(true);
      for (const k of JEV_QUESTION_KEYS)
        expect(reasonCodeSchema.safeParse(`LOW_CONFIDENCE:${k}`).success).toBe(true);
    });
    it("rejects unknown suffixes, bare LOW_CONFIDENCE and unknown codes", () => {
      expect(reasonCodeSchema.safeParse("LOW_CONFIDENCE:foo").success).toBe(false);
      expect(reasonCodeSchema.safeParse("LOW_CONFIDENCE").success).toBe(false);
      expect(reasonCodeSchema.safeParse("NOPE").success).toBe(false);
    });
    it("labels LOW_CONFIDENCE codes with the question", () => {
      expect(reasonCodeLabel("LOW_CONFIDENCE:next_step")).toContain("Następny krok");
      expect(reasonCodeLabel("NEED_INFO")).toBe(REASON_CODE_LABELS.NEED_INFO);
    });
  });
});
