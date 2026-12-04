import { describe, expect, it } from "vitest";
import { validateUIMessages } from "ai";
import {
  DISCLAIMER_PL,
  KICKOFF_TEXT,
  dataPartSchemas,
  messageMetadataSchema,
  type AppUIMessage,
} from "@/shared/ui-messages";

describe("ui-messages", () => {
  it("exposes the fixed strings", () => {
    expect(KICKOFF_TEXT).toBe("Rozpocznij analizę sprawy");
    expect(DISCLAIMER_PL).toBe("To jest propozycja – ostateczną decyzję zatwierdza pracownik.");
    expect(DISCLAIMER_PL).toContain("–");
  });

  it("metadata schema", () => {
    expect(messageMetadataSchema.safeParse({ kind: "kickoff", createdAt: "2026-07-01T10:00:00Z" }).success).toBe(true);
    expect(messageMetadataSchema.safeParse({ kind: "other", createdAt: "x" }).success).toBe(false);
    expect(messageMetadataSchema.safeParse({ kind: "normal" }).success).toBe(false);
  });

  it("status part", () => {
    expect(dataPartSchemas.status.safeParse({ step: "jev", state: "running" }).success).toBe(true);
    expect(dataPartSchemas.status.safeParse({ step: "nope", state: "running" }).success).toBe(false);
    expect(dataPartSchemas.status.safeParse({ step: "jev", state: "paused" }).success).toBe(false);
  });

  it("case part", () => {
    expect(dataPartSchemas.case.safeParse({ caseId: "abc", status: "open" }).success).toBe(true);
    expect(dataPartSchemas.case.safeParse({ caseId: "abc", status: "weird" }).success).toBe(false);
    expect(dataPartSchemas.case.safeParse({ status: "open" }).success).toBe(false);
  });

  it("proposal part", () => {
    const ok = {
      proposalId: "p1",
      decision: "accept",
      route: "auto",
      reasonCodes: ["RETURN_CONDITIONS_MET", "LOW_CONFIDENCE:next_step"],
    };
    expect(dataPartSchemas.proposal.safeParse(ok).success).toBe(true);
    expect(dataPartSchemas.proposal.safeParse({ ...ok, decision: null }).success).toBe(true);
    expect(dataPartSchemas.proposal.safeParse({ ...ok, reasonCodes: ["BAD"] }).success).toBe(false);
    expect(dataPartSchemas.proposal.safeParse({ ...ok, route: "x" }).success).toBe(false);
  });

  it("sql-result part", () => {
    const ok = { columns: ["a"], rows: [[1], ["x"]], truncated: false, sql: "select 1" };
    expect(dataPartSchemas["sql-result"].safeParse(ok).success).toBe(true);
    expect(dataPartSchemas["sql-result"].safeParse({ ...ok, truncated: "no" }).success).toBe(false);
  });

  it("validateUIMessages accepts data parts keyed without the data- prefix", async () => {
    const messages = [
      {
        id: "m1",
        role: "assistant",
        metadata: { kind: "normal", createdAt: "2026-07-01T10:00:00Z" },
        parts: [{ type: "data-case", data: { caseId: "c1", status: "open" } }],
      },
    ];
    const out = await validateUIMessages<AppUIMessage>({
      messages,
      metadataSchema: messageMetadataSchema,
      dataSchemas: dataPartSchemas,
    });
    expect(out).toHaveLength(1);

    const bad = [{ ...messages[0], parts: [{ type: "data-case", data: { caseId: 5 } }] }];
    await expect(
      validateUIMessages<AppUIMessage>({
        messages: bad,
        metadataSchema: messageMetadataSchema,
        dataSchemas: dataPartSchemas,
      }),
    ).rejects.toThrow();
  });
});
