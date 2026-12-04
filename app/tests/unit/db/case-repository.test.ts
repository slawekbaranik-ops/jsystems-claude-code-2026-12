import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { caseDtoSchema } from "@/shared/case-dto";
import type { AppUIMessage } from "@/shared/ui-messages";
import { closeAll, getAppReader, getWriter } from "@/server/db/connections";
import { createCaseRepository, RepositoryError, type CaseRepository } from "@/server/db/case-repository";
import { makeBundle, makeTempDir, removeDir, seedOrThrow } from "./helpers";

const count = (table: string) =>
  (getAppReader(dataDir).prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

const dataDir = makeTempDir();
let repo: CaseRepository;

async function expectRepoError(fn: () => unknown, code: string) {
  let err: unknown;
  try {
    await fn();
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(RepositoryError);
  expect((err as RepositoryError).code).toBe(code);
}

const confirmOf = (id: string) => ({ action: "confirm" as const, proposalId: repo.getCaseDTO(id)!.currentProposal.id });

describe("CaseRepository", () => {
  beforeAll(() => {
    seedOrThrow(dataDir);
    repo = createCaseRepository(dataDir);
  }, 120_000);
  afterAll(() => {
    closeAll();
    removeDir(dataDir);
  });

  it("createCase round trip returns a valid DTO with 6 rules, 4 judgments and 1 proposal", () => {
    const id = repo.createCase(makeBundle());
    const dto = repo.getCaseDTO(id);
    expect(dto).not.toBeNull();
    expect(caseDtoSchema.safeParse(dto).success).toBe(true);
    expect(dto!.rules).toHaveLength(6);
    expect(dto!.jev.judgments).toHaveLength(4);
    expect(dto!.jev.status).toBe("ok");
    expect(dto!.jev.snapshot).toBe("typesafe/jev-1.13-2026-11-01");
    expect(dto!.currentProposal.seq).toBe(1);
    expect(dto!.currentProposal.source).toBe("initial");
    expect(dto!.supersededProposals).toHaveLength(0);
    expect(dto!.status).toBe("open");
    expect(dto!.finalDecision).toBeNull();
    expect(dto!.order?.id).toBe(4);
    expect(dto!.photoUrl).toBe(`/api/cases/${id}/photo`);
    expect(dto!.rules[0]!.summaryPl).toBe("Reguła R1");
    expect(dto!.jev.judgments[0]!.displayPercent).toBe(90);
  });

  it("getCaseDTO returns null for an unknown id", () => {
    expect(repo.getCaseDTO("00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("stores jev unavailable without judgments", () => {
    const id = repo.createCase(
      makeBundle({
        jev: { status: "unavailable", modelRequested: "typesafe/jev-1.13", errorCode: "timeout" },
        proposal: { decision: null, route: "human", reasonCodes: ["JEV_UNAVAILABLE"], hardRule: false },
      }),
    );
    const dto = repo.getCaseDTO(id)!;
    expect(dto.jev.status).toBe("unavailable");
    expect(dto.jev.judgments).toHaveLength(0);
    expect(dto.jev.snapshot).toBeNull();
    expect(dto.currentProposal.route).toBe("human");
  });

  it("a constraint failure mid-transaction leaves no rows", () => {
    const before = ["cases", "image_analyses", "rule_results", "jev_requests", "jev_judgments", "proposals"].map(count);
    const bundle = makeBundle();
    bundle.rules = [...bundle.rules, bundle.rules[0]!]; // duplicate (case_id, rule_code)
    expect(() => repo.createCase(bundle)).toThrow();
    const after = ["cases", "image_analyses", "rule_results", "jev_requests", "jev_judgments", "proposals"].map(count);
    expect(after).toEqual(before);
  });

  it("appendMessages is idempotent by id and keeps increasing seq", () => {
    const id = repo.createCase(makeBundle());
    const msg = (mid: string, role: "user" | "assistant", kind: "kickoff" | "normal"): AppUIMessage => ({
      id: mid,
      role,
      parts: [{ type: "text", text: `tekst ${mid}` }],
      metadata: { kind, createdAt: "2026-07-01T10:00:00.000Z" },
    });
    repo.appendMessages(id, [msg("m1", "user", "kickoff"), msg("m2", "assistant", "normal")]);
    repo.appendMessages(id, [msg("m2", "assistant", "normal"), msg("m3", "user", "normal")]);
    const rows = getAppReader(dataDir)
      .prepare("SELECT id, seq, kind FROM chat_messages WHERE case_id = ? ORDER BY seq")
      .all(id) as { id: string; seq: number; kind: string }[];
    expect(rows.map((r) => [r.id, r.seq, r.kind])).toEqual([
      ["m1", 1, "kickoff"],
      ["m2", 2, "normal"],
      ["m3", 3, "normal"],
    ]);
    expect(repo.getCaseDTO(id)!.messages.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
  });

  it("addProposal supersedes the current proposal; closed case throws case_closed", async () => {
    const id = repo.createCase(makeBundle());
    const p2 = repo.addProposal(
      id,
      { decision: "reject", route: "human", reasonCodes: ["NEED_INFO"], hardRule: false },
      "chat_update",
      "reject",
    );
    const dto = repo.getCaseDTO(id)!;
    expect(dto.currentProposal.id).toBe(p2);
    expect(dto.currentProposal.seq).toBe(2);
    expect(dto.currentProposal.source).toBe("chat_update");
    expect(dto.currentProposal.requestedByAgent).toBe("reject");
    expect(dto.supersededProposals).toHaveLength(1);
    expect(dto.supersededProposals[0]!.supersededAt).not.toBeNull();

    repo.finalize(id, { action: "override", decision: "accept", reason: "Powód dłuższy niż dziesięć znaków" });
    await expectRepoError(
      () => repo.addProposal(id, { decision: "accept", route: "auto", reasonCodes: [], hardRule: false }, "chat_update", null),
      "case_closed",
    );
  });

  it("confirm follows an auto proposal and closes the case; a second finalize throws already_decided", async () => {
    const id = repo.createCase(makeBundle());
    const fd = repo.finalize(id, confirmOf(id));
    expect(fd.decision).toBe("accept");
    expect(fd.decisionSource).toBe("ai");
    expect(fd.overrideReason).toBeNull();
    const dto = repo.getCaseDTO(id)!;
    expect(dto.status).toBe("closed");
    expect(dto.finalDecision?.decision).toBe("accept");
    await expectRepoError(() => repo.finalize(id, confirmOf(id)), "already_decided");
    await expectRepoError(
      () => repo.finalize(id, { action: "override", decision: "reject", reason: "Powód dłuższy niż dziesięć znaków" }),
      "already_decided",
    );
  });

  it("confirm with a stale proposal id throws proposal_changed and leaves the case open (finding 1)", async () => {
    const id = repo.createCase(makeBundle());
    const stale = repo.getCaseDTO(id)!.currentProposal.id;
    const fresh = repo.addProposal(id, { decision: "reject", route: "auto", reasonCodes: [], hardRule: false }, "chat_update", null);
    await expectRepoError(() => repo.finalize(id, { action: "confirm", proposalId: stale }), "proposal_changed");
    expect(repo.getCaseDTO(id)!.status).toBe("open");
    const fd = repo.finalize(id, { action: "confirm", proposalId: fresh });
    expect(fd.decision).toBe("reject");
    expect(fd.proposalId).toBe(fresh);
  });

  it("appendMessagesIfNoAssistant persists once; a second kickoff turn is skipped (finding 9)", () => {
    const id = repo.createCase(makeBundle());
    const msg = (mid: string, role: "user" | "assistant"): AppUIMessage => ({
      id: mid,
      role,
      parts: [{ type: "text", text: mid }],
      metadata: { kind: role === "user" ? "kickoff" : "normal", createdAt: new Date().toISOString() },
    });
    expect(repo.appendMessagesIfNoAssistant(id, [msg("k1", "user"), msg("a1", "assistant")])).toBe(true);
    expect(repo.appendMessagesIfNoAssistant(id, [msg("k2", "user"), msg("a2", "assistant")])).toBe(false);
    expect(repo.getCaseDTO(id)!.messages.map((m) => m.id)).toEqual(["k1", "a1"]);
  });

  it("confirm on a human route throws confirm_not_allowed and leaves the case open", async () => {
    const id = repo.createCase(
      makeBundle({ proposal: { decision: "accept", route: "human", reasonCodes: ["CONFLICT_RULES_JEV"], hardRule: false } }),
    );
    await expectRepoError(() => repo.finalize(id, confirmOf(id)), "confirm_not_allowed");
    expect(repo.getCaseDTO(id)!.status).toBe("open");
  });

  it("confirm with a null decision throws confirm_not_allowed", async () => {
    const id = repo.createCase(
      makeBundle({ proposal: { decision: null, route: "auto", reasonCodes: [], hardRule: false } }),
    );
    await expectRepoError(() => repo.finalize(id, confirmOf(id)), "confirm_not_allowed");
  });

  it("override with a 9-character reason throws reason_required; 10 characters succeeds as human", async () => {
    const id = repo.createCase(makeBundle());
    await expectRepoError(
      () => repo.finalize(id, { action: "override", decision: "reject", reason: "123456789" }),
      "reason_required",
    );
    expect(repo.getCaseDTO(id)!.status).toBe("open");
    const fd = repo.finalize(id, { action: "override", decision: "reject", reason: "1234567890" });
    expect(fd.decisionSource).toBe("human");
    expect(fd.decision).toBe("reject");
    expect(fd.overrideReason).toBe("1234567890");
  });

  it("the final_decisions CHECK rejects a human decision without a reason", () => {
    const id = repo.createCase(makeBundle());
    const proposalId = (getAppReader(dataDir).prepare("SELECT id FROM proposals WHERE case_id = ?").get(id) as { id: string })
      .id;
    expect(() =>
      getWriter(dataDir)
        .prepare(
          "INSERT INTO final_decisions (case_id, proposal_id, decision, decision_source, override_reason, decided_at) VALUES (?, ?, 'accept', 'human', 'short', '2026-07-01T00:00:00Z')",
        )
        .run(id, proposalId),
    ).toThrow();
  });

  it("unknown case ids throw case_not_found", async () => {
    await expectRepoError(() => repo.finalize("nope", { action: "confirm", proposalId: "x" }), "case_not_found");
    await expectRepoError(
      () => repo.addProposal("nope", { decision: null, route: "human", reasonCodes: [], hardRule: false }, "chat_update", null),
      "case_not_found",
    );
  });

  it("listCases returns rows newest first with proposed/final decisions and paginates", () => {
    const a = repo.createCase(makeBundle({ createdAt: "2030-01-01T10:00:00.000Z", modelText: "List A" }));
    const b = repo.createCase(makeBundle({ createdAt: "2030-01-01T11:00:00.000Z", modelText: "List B" }));
    repo.finalize(a, confirmOf(a));
    const rows = repo.listCases({ limit: 2 });
    expect(rows.map((r) => r.id)).toEqual([b, a]);
    expect(rows[0]!.proposedDecision).toBe("accept");
    expect(rows[0]!.finalDecision).toBeNull();
    expect(rows[1]!.finalDecision).toBe("accept");
    expect(rows[1]!.decisionSource).toBe("ai");
    expect(rows[1]!.reasonCategory).toBe("battery issue");
    const page2 = repo.listCases({ limit: 1, cursor: rows[0]!.id });
    expect(page2.map((r) => r.id)).toEqual([a]);
  });
});
