// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DecisionActions } from "@/components/case/panel/DecisionActions";

afterEach(cleanup);

const ok = async () => ({ ok: true as const });
const confirmButton = () => screen.getByRole("button", { name: "Zatwierdź decyzję" }) as HTMLButtonElement;

describe("DecisionActions confirm guards (finding 1)", () => {
  it("confirm is disabled while the chat is streaming and enabled when idle", () => {
    const { rerender } = render(
      <DecisionActions route="auto" decision="accept" closed={false} chatBusy onConfirm={ok} onOverride={ok} />,
    );
    expect(confirmButton().disabled).toBe(true);
    rerender(<DecisionActions route="auto" decision="accept" closed={false} chatBusy={false} onConfirm={ok} onOverride={ok} />);
    expect(confirmButton().disabled).toBe(false);
  });

  it("confirm sends the proposal id that is shown", async () => {
    const onConfirm = vi.fn(ok);
    render(<DecisionActions route="auto" decision="accept" closed={false} proposalId="p-shown" onConfirm={onConfirm} onOverride={ok} />);
    await userEvent.setup().click(confirmButton());
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith("p-shown");
  });

  it("shows the server message when the proposal changed (409)", async () => {
    const msg = "Propozycja zmieniła się – odśwież sprawę i sprawdź nową propozycję.";
    const onConfirm = vi.fn(async () => ({ ok: false as const, message: msg, code: "proposal_changed" }));
    render(<DecisionActions route="auto" decision="accept" closed={false} proposalId="p-old" onConfirm={onConfirm} onOverride={ok} />);
    await userEvent.setup().click(confirmButton());
    expect((await screen.findByRole("alert")).textContent).toBe(msg);
  });
});
