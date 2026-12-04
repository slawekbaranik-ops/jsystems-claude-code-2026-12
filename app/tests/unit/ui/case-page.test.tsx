// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CaseList } from "@/components/case/list/CaseList";
import { DecisionActions } from "@/components/case/panel/DecisionActions";
import { DecisionPanel } from "@/components/case/panel/DecisionPanel";
import { applyProposalEvent } from "@/components/case/panel/proposal-state";
import { ChatInput } from "@/components/chat/ChatInput";
import { MessageParts, visibleMessages } from "@/components/chat/MessageParts";
import type { CaseDTO } from "@/shared/case-dto";
import type { Proposal } from "@/shared/proposal";
import type { EvaluatedJudgment } from "@/shared/jev";
import { casePl, listPl } from "@/shared/strings-pl";
import type { AppUIMessage } from "@/shared/ui-messages";

afterEach(cleanup);

const meta = (kind: "kickoff" | "normal") => ({ kind, createdAt: "2026-07-01T10:00:00.000Z" });

const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: "p1",
  seq: 1,
  source: "initial",
  decision: "accept",
  route: "auto",
  reasonCodes: ["KNOWN_ISSUE_QUALIFIES"],
  hardRule: false,
  requestedByAgent: null,
  createdAt: "2026-07-01T10:00:00.000Z",
  supersededAt: null,
  ...over,
});

const noul = (over: Partial<EvaluatedJudgment> = {}): EvaluatedJudgment => ({
  questionKey: "known_issue_match",
  type: "noul",
  pYes: 0.09,
  probabilities: null,
  confidence: 0.9,
  refusal: null,
  value: "no",
  probability: 0.09,
  displayPercent: 0.91,
  threshold: { yesMin: 0.8, noMax: 0.2 },
  passed: true,
  used: true,
  ...over,
});

function makeDto(over: Partial<CaseDTO> = {}): CaseDTO {
  return {
    id: "c1",
    createdAt: "2026-07-01T10:00:00.000Z",
    businessDate: "2026-07-01",
    caseType: "complaint",
    status: "open",
    jevStatus: "ok",
    form: {} as CaseDTO["form"],
    order: { id: 3223, status: "completed", orderDate: "2026-06-20", customerId: 7 },
    product: { id: 5, name: "Nexon X15", category: "laptop" },
    customerId: 7,
    mismatches: [],
    warnings: [],
    photoUrl: "/api/cases/c1/photo",
    imageAnalysis: {
      modelId: "m",
      promptVersion: "v1",
      findings: {
        caseType: "complaint",
        findings: {
          shows_device: true,
          device_kind_guess: "laptop",
          damage_visible: false,
          damage_type: "none",
          likely_cause: "unknown",
          cause_confidence: "low",
          description_pl: "Widoczny laptop bez uszkodzeń.",
        },
      },
    },
    rules: [
      { code: "R1", status: "pass", values: {}, summaryPl: "Zamówienie 3223 istnieje" },
      { code: "R4", status: "fail", values: {}, summaryPl: "Dni od zakupu: 15 (limit 14)" },
      { code: "R5", status: "not_verified", values: {}, summaryPl: "Brak danych o gwarancji" },
    ],
    jev: {
      status: "ok",
      snapshot: "s",
      judgments: [
        noul(),
        noul({ questionKey: "user_caused_damage", pYes: 0.82, value: "yes", probability: 0.82, displayPercent: 0.82, passed: false }),
        {
          questionKey: "recommended_decision",
          type: "choice",
          pYes: null,
          probabilities: { accept: 0.7, reject: 0.3 },
          confidence: 0.7,
          refusal: null,
          value: "accept",
          probability: 0.7,
          displayPercent: 0.7,
          threshold: { minTop: 0.6 },
          passed: true,
          used: true,
        },
      ],
    },
    currentProposal: proposal(),
    supersededProposals: [],
    finalDecision: null,
    messages: [],
    ...over,
  };
}

const noop = async () => ({ ok: true as const });

function panel(dto: CaseDTO, extra: Partial<React.ComponentProps<typeof DecisionPanel>> = {}) {
  return render(
    <DecisionPanel
      dto={dto}
      proposal={dto.currentProposal}
      history={dto.supersededProposals}
      onConfirm={noop}
      onOverride={noop}
      {...extra}
    />,
  );
}

describe("DecisionPanel warnings (T20 defect: mismatches shown twice)", () => {
  it("shows each form-vs-order difference once, from the stored warnings", () => {
    const warning = "Data zakupu w formularzu (2025-10-20) różni się od zamówienia (2025-10-18)";
    panel(
      makeDto({
        mismatches: [{ field: "purchaseDate", formValue: "2025-10-20", orderValue: "2025-10-18" }],
        warnings: [warning],
      }),
    );
    const note = screen.getByRole("note");
    expect(within(note).getAllByText(/2025-10-20/)).toHaveLength(1);
    expect(within(note).getByText(warning)).toBeTruthy();
  });
});

describe("MessageParts", () => {
  const msg = (parts: unknown[], metadata = meta("normal"), role: "user" | "assistant" = "assistant"): AppUIMessage =>
    ({ id: "m1", role, metadata, parts }) as AppUIMessage;

  it("renders text parts as markdown", async () => {
    render(<MessageParts message={msg([{ type: "text", text: "Proponuję **akceptację** zgłoszenia." }])} />);
    expect(await screen.findByText("akceptację")).toBeTruthy();
  });

  it("renders a tool part as a Polish status line, with a check when finished", () => {
    render(
      <MessageParts
        message={msg([
          { type: "tool-lookup_order", toolCallId: "t1", state: "input-available", input: { orderId: 1 } },
          { type: "tool-search_product_cards", toolCallId: "t2", state: "output-available", input: {}, output: [] },
        ])}
      />,
    );
    expect(screen.getByText(casePl.tools.lookup_order)).toBeTruthy();
    const done = screen.getByText(casePl.tools.search_product_cards).closest("[data-tool-state]");
    expect(done?.getAttribute("data-tool-state")).toBe("done");
    expect(done?.textContent).toContain("✓");
  });

  it("does not render data-proposal, reasoning or unknown parts in the bubble", () => {
    const { container } = render(
      <MessageParts
        message={msg([
          { type: "data-proposal", data: { proposalId: "p2", decision: "reject", route: "human", reasonCodes: [] } },
          { type: "reasoning", text: "tajne rozumowanie" },
          { type: "source-url", sourceId: "s", url: "https://example.com" },
          { type: "mystery-part", foo: 1 },
        ])}
      />,
    );
    expect(container.textContent).toBe("");
  });

  it("hides kickoff messages", () => {
    const kickoff = msg([{ type: "text", text: "Rozpocznij analizę sprawy" }], meta("kickoff"), "user");
    const reply = { ...msg([{ type: "text", text: "Odpowiedź" }]), id: "m2" };
    expect(visibleMessages([kickoff, reply]).map((m) => m.id)).toEqual(["m2"]);
  });
});

describe("applyProposalEvent", () => {
  it("replaces the current proposal and pushes the previous one to history", () => {
    const state = { current: proposal(), history: [] as Proposal[] };
    const next = applyProposalEvent(
      state,
      { proposalId: "p2", decision: "reject", route: "human", reasonCodes: ["NEED_INFO"] },
      "2026-07-01T11:00:00.000Z",
    );
    expect(next.current.id).toBe("p2");
    expect(next.current.seq).toBe(2);
    expect(next.current.decision).toBe("reject");
    expect(next.history.map((p) => p.id)).toEqual(["p1"]);
    expect(next.history[0]?.supersededAt).toBe("2026-07-01T11:00:00.000Z");
  });

  it("ignores an event for the proposal that is already current", () => {
    const state = { current: proposal(), history: [] as Proposal[] };
    const next = applyProposalEvent(state, { proposalId: "p1", decision: "accept", route: "auto", reasonCodes: [] }, "x");
    expect(next).toBe(state);
  });
});

describe("DecisionPanel", () => {
  it("shows a noul 'no' judgment as 1 - P(yes) and a 'yes' as P(yes)", () => {
    panel(makeDto());
    expect(screen.getByText("Nie 91%")).toBeTruthy();
    expect(screen.getByText("Tak 82%")).toBeTruthy();
  });

  it("shows a choice judgment with its label and percentage", () => {
    panel(makeDto());
    expect(screen.getByText("Akceptacja 70%")).toBeTruthy();
  });

  it("shows each rule with its summary", () => {
    panel(makeDto());
    expect(screen.getByText("Dni od zakupu: 15 (limit 14)")).toBeTruthy();
    expect(screen.getByText("Brak danych o gwarancji")).toBeTruthy();
  });

  it("shows the unavailable notice when Jev is down", () => {
    panel(makeDto({ jevStatus: "unavailable", jev: { status: "unavailable", snapshot: null, judgments: [] } }));
    expect(screen.getByText(casePl.jevUnavailable)).toBeTruthy();
  });

  it("shows the human-route label, reason labels and the order number or 'brak'", () => {
    panel(
      makeDto({
        order: null,
        currentProposal: proposal({ route: "human", decision: null, reasonCodes: ["NEED_INFO"] }),
      }),
    );
    expect(screen.getByText("Wymaga decyzji człowieka")).toBeTruthy();
    expect(screen.getByText("Potrzebne są dodatkowe informacje od klienta.")).toBeTruthy();
    expect(screen.getByText(/brak/)).toBeTruthy();
  });

  it("lists superseded proposals under 'Poprzednie propozycje'", () => {
    panel(makeDto({ supersededProposals: [proposal({ id: "p0", decision: "reject", supersededAt: "2026-07-01T10:30:00.000Z" })] }));
    expect(screen.getByText(/Poprzednie propozycje/)).toBeTruthy();
  });

  it("closed case: hides the actions and shows the final decision, source, reason and date", () => {
    panel(
      makeDto({
        status: "closed",
        finalDecision: {
          decision: "reject",
          decisionSource: "human",
          overrideReason: "Klient przekroczył okres gwarancji",
          proposalId: "p1",
          decidedAt: "2026-07-01T12:00:00.000Z",
        },
      }),
    );
    expect(screen.queryByRole("button", { name: casePl.confirm })).toBeNull();
    expect(screen.queryByRole("button", { name: casePl.override })).toBeNull();
    expect(screen.getByText("Klient przekroczył okres gwarancji")).toBeTruthy();
    expect(screen.getByText(/człowiek/)).toBeTruthy();
  });
});

describe("DecisionActions", () => {
  const setup = (over: Partial<React.ComponentProps<typeof DecisionActions>> = {}) => {
    const onConfirm = vi.fn(noop);
    const onOverride = vi.fn(noop);
    const user = userEvent.setup({ applyAccept: false });
    render(
      <DecisionActions route="auto" decision="accept" closed={false} onConfirm={onConfirm} onOverride={onOverride} {...over} />,
    );
    return { user, onConfirm, onOverride };
  };

  it("confirm is enabled for route auto and calls onConfirm once", async () => {
    const { user, onConfirm } = setup();
    const btn = screen.getByRole("button", { name: casePl.confirm }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    await user.click(btn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("confirm is disabled for route human and for a null decision", () => {
    setup({ route: "human" });
    expect((screen.getByRole("button", { name: casePl.confirm }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    setup({ route: "auto", decision: null });
    expect((screen.getByRole("button", { name: casePl.confirm }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("override with a reason shorter than 10 characters shows the message and does not submit", async () => {
    const { user, onOverride } = setup({ route: "human" });
    await user.click(screen.getByRole("button", { name: casePl.override }));
    await user.type(screen.getByRole("textbox"), "  krótko  ");
    await user.click(screen.getByRole("button", { name: casePl.save }));
    expect(screen.getByText("Podaj powód zmiany decyzji")).toBeTruthy();
    expect(onOverride).not.toHaveBeenCalled();
  });

  it("override with a valid reason submits the chosen decision", async () => {
    const { user, onOverride } = setup({ route: "human" });
    await user.click(screen.getByRole("button", { name: casePl.override }));
    await user.selectOptions(screen.getByRole("combobox"), "reject");
    await user.type(screen.getByRole("textbox"), "Wyraźne ślady użytkowania");
    await user.click(screen.getByRole("button", { name: casePl.save }));
    expect(onOverride).toHaveBeenCalledWith("reject", "Wyraźne ślady użytkowania");
  });

  it("renders nothing when the case is closed", () => {
    const { container } = render(
      <DecisionActions route="auto" decision="accept" closed onConfirm={noop} onOverride={noop} />,
    );
    expect(container.textContent).toBe("");
  });
});

describe("ChatInput", () => {
  it("closed case: disabled input with 'Sprawa zamknięta' and a disabled send button", () => {
    render(<ChatInput busy={false} closed onSend={() => {}} />);
    expect(screen.getByText(casePl.closed)).toBeTruthy();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: casePl.send }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("disables 'Wyślij' while busy", () => {
    render(<ChatInput busy closed={false} onSend={() => {}} />);
    expect((screen.getByRole("button", { name: casePl.send }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("sends the trimmed text and clears the field", async () => {
    const onSend = vi.fn();
    const user = userEvent.setup({ applyAccept: false });
    render(<ChatInput busy={false} closed={false} onSend={onSend} />);
    await user.type(screen.getByRole("textbox"), "  Dlaczego?  ");
    await user.click(screen.getByRole("button", { name: casePl.send }));
    expect(onSend).toHaveBeenCalledWith("Dlaczego?");
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  });
});

describe("CaseList", () => {
  it("shows the empty state with a link to a new case", () => {
    render(<CaseList rows={[]} />);
    expect(screen.getByText(listPl.empty)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Nowa sprawa" }).getAttribute("href")).toBe("/");
  });

  it("renders rows with labels, 'Oczekuje' for an open case and links to the case", () => {
    render(
      <CaseList
        rows={[
          {
            id: "c1",
            createdAt: "2026-07-01T10:05:00.000Z",
            caseType: "complaint",
            productName: "Nexon X15",
            reasonCategory: "battery issue",
            proposedDecision: "accept",
            finalDecision: null,
            decisionSource: null,
          },
        ]}
      />,
    );
    const row = screen.getByRole("link", { name: /Nexon X15/ }).closest("tr")!;
    expect(within(row).getByText("Reklamacja")).toBeTruthy();
    expect(within(row).getByText("Problem z baterią")).toBeTruthy();
    expect(within(row).getByText("Akceptacja")).toBeTruthy();
    expect(within(row).getByText(listPl.pending)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Nexon X15/ }).getAttribute("href")).toBe("/cases/c1");
  });
});

describe("MessageParts untrusted markdown (T21 finding 4)", () => {
  const textMessage = (text: string): AppUIMessage =>
    ({ id: "m-md", role: "assistant", metadata: meta("normal"), parts: [{ type: "text", text, state: "done" }] }) as AppUIMessage;

  it("renders no remote image from model text", () => {
    const { container } = render(
      <MessageParts message={textMessage("Tekst ![x](https://evil.example/a.png?d=1) koniec")} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toContain("evil.example/a.png");
  });

  it("renders no data: image", () => {
    const { container } = render(<MessageParts message={textMessage("![x](data:image/png;base64,AAAA)")} />);
    expect(container.querySelector("img")).toBeNull();
  });

  it("does not keep a javascript: link href", () => {
    const { container } = render(<MessageParts message={textMessage("[klik](javascript:alert(1))")} />);
    for (const a of Array.from(container.querySelectorAll("a"))) {
      expect(a.getAttribute("href") ?? "").not.toMatch(/^javascript:/i);
    }
  });
});
