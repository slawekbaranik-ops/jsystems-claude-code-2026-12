import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CreateCaseBundle } from "@/server/db/case-repository";

/** Vitest runs from `app/`. */
export const APP_ROOT = process.cwd();

export function makeTempDir(prefix = "hsdc-db-"): string {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

export function seedScript(dataDir: string) {
  return spawnSync(process.execPath, ["scripts/seed.mjs"], {
    cwd: APP_ROOT,
    env: { ...process.env, DATA_DIR: dataDir },
    encoding: "utf8",
  });
}

/** Seeds a temp DATA_DIR once; throws with the script output on failure. */
export function seedOrThrow(dataDir: string): string {
  return execFileSync(process.execPath, ["scripts/seed.mjs"], {
    cwd: APP_ROOT,
    env: { ...process.env, DATA_DIR: dataDir },
    encoding: "utf8",
  });
}

export function migrateScript(dataDir: string) {
  return spawnSync(process.execPath, ["scripts/migrate.mjs"], {
    cwd: APP_ROOT,
    env: { ...process.env, DATA_DIR: dataDir },
    encoding: "utf8",
  });
}

const noul = (questionKey: "known_issue_match" | "user_caused_damage", pYes: number) => ({
  questionKey,
  type: "noul" as const,
  pYes,
  probabilities: null,
  confidence: pYes,
  refusal: null,
  value: pYes >= 0.8 ? "yes" : "no",
  probability: pYes,
  displayPercent: Math.round((pYes >= 0.8 ? pYes : 1 - pYes) * 100),
  threshold: { yesMin: 0.8, noMax: 0.2 },
  passed: true,
  used: true,
});

const choice = (
  questionKey: "recommended_decision" | "next_step",
  probabilities: Record<string, number>,
  value: string,
) => ({
  questionKey,
  type: "choice" as const,
  pYes: null,
  probabilities,
  confidence: probabilities[value] ?? null,
  refusal: null,
  value,
  probability: probabilities[value] ?? null,
  displayPercent: Math.round((probabilities[value] ?? 0) * 100),
  threshold: { minTop: 0.6 },
  passed: true,
  used: true,
});

export function makeBundle(overrides: Partial<CreateCaseBundle> = {}): CreateCaseBundle {
  const bundle: CreateCaseBundle = {
    businessDate: "2026-07-01",
    caseType: "complaint",
    orderId: 4,
    productId: 7,
    customerId: 513,
    reasonCategory: "battery issue",
    equipmentCategory: "smartphone",
    modelText: "Test phone",
    purchaseDate: "2026-06-10",
    description: "Bateria szybko się rozładowuje",
    form: {
      caseType: "complaint",
      orderNumber: "4",
      orderItemProductId: 7,
      equipmentCategory: "smartphone",
      modelText: "Test phone",
      purchaseDate: "2026-06-10",
      reasonCategory: "battery issue",
      description: "Bateria szybko się rozładowuje",
    },
    mismatches: [],
    imagePath: "uploads/test.jpg",
    imageWidth: 800,
    imageHeight: 600,
    warnings: [],
    imageAnalysis: {
      modelId: "openai/gpt-6-luna",
      promptVersion: "v1",
      findings: {
        caseType: "complaint",
        findings: {
          shows_device: true,
          device_kind_guess: "smartphone",
          damage_visible: false,
          damage_type: "none",
          likely_cause: "unknown",
          cause_confidence: "low",
          description_pl: "Urządzenie bez widocznych uszkodzeń.",
        },
      },
      cost: 0.001,
      latencyMs: 1200,
    },
    rules: (["R1", "R2", "R3", "R4", "R5", "R6"] as const).map((code) => ({
      code,
      status: "pass" as const,
      values: { n: 1, ok: true, note: null },
      summaryPl: `Reguła ${code}`,
    })),
    jev: {
      status: "ok",
      request: {
        modelRequested: "typesafe/jev-1.13",
        modelSnapshot: "typesafe/jev-1.13-2026-11-01",
        requestId: "req-1",
        cost: 0.002,
        latencyMs: 900,
        state: { phase: "done" },
      },
      judgments: [
        noul("known_issue_match", 0.9),
        noul("user_caused_damage", 0.1),
        choice("recommended_decision", { accept: 0.8, reject: 0.1, partial_refund: 0.1 }, "accept"),
        choice("next_step", { decide_automatically: 0.7, send_to_human: 0.2, ask_customer: 0.1 }, "decide_automatically"),
      ],
    },
    proposal: { decision: "accept", route: "auto", reasonCodes: ["KNOWN_ISSUE_QUALIFIES"], hardRule: false },
  };
  return { ...bundle, ...overrides };
}
