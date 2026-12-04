// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CaseForm } from "@/components/case/form/CaseForm";
import type { SubmitResult } from "@/components/case/form/submit-case";
import { EQUIPMENT_CATEGORIES, EQUIPMENT_CATEGORY_LABELS, REASON_CATEGORIES, REASON_CATEGORY_LABELS } from "@/shared/enums";
import { CASE_LIMITS, FORM_MESSAGES, ORDER_NOT_FOUND_MESSAGE, PICK_ORDER_ITEM_MESSAGE } from "@/shared/form";
import type { MetaResponse } from "@/shared/api";
import type { OrderLookupView } from "@/shared/order";
import { formPl } from "@/shared/strings-pl";

afterEach(cleanup);

const meta: MetaResponse = {
  equipmentCategories: EQUIPMENT_CATEGORIES.map((value) => ({ value, label: EQUIPMENT_CATEGORY_LABELS[value] })),
  reasonCategories: REASON_CATEGORIES.map((value) => ({ value, label: REASON_CATEGORY_LABELS[value] })),
  businessDate: "2026-07-01",
  limits: CASE_LIMITS,
};

const singleOrder: OrderLookupView = {
  orderId: 1001,
  status: "completed",
  orderDate: "2026-06-20",
  customerId: 7,
  items: [{ productId: 11, name: "Sony WH-1000XM5", category: "headphones", quantity: 1 }],
  earlierCases: { returns: 1, complaints: 2 },
};
const multiOrder: OrderLookupView = {
  ...singleOrder,
  orderId: 1002,
  items: [
    { productId: 21, name: "Dell XPS 13", category: "laptop", quantity: 1 },
    { productId: 22, name: "Dell U2723QE", category: "monitor", quantity: 1 },
  ],
};

const okResult: SubmitResult = { ok: true, caseId: "c1" };

function setup(over: Partial<React.ComponentProps<typeof CaseForm>> = {}) {
  const submitCase = vi.fn(async (): Promise<SubmitResult> => okResult);
  const user = userEvent.setup({ applyAccept: false });
  render(
    <CaseForm
      meta={meta}
      submitCase={submitCase}
      lookupOrder={async () => null}
      onSuccess={() => {}}
      {...over}
    />,
  );
  return { user, submitCase };
}

const jpg = () => new File([new Uint8Array(1000)], "foto.jpg", { type: "image/jpeg" });

async function fillValid(user: ReturnType<typeof userEvent.setup>, opts: { complaint?: boolean } = {}) {
  await user.click(screen.getByRole("radio", { name: opts.complaint ? "Reklamacja" : "Zwrot" }));
  await user.selectOptions(screen.getByLabelText(formPl.labels.equipmentCategory), "laptop");
  await user.type(screen.getByLabelText(formPl.labels.modelText), "Dell XPS 13");
  fireEvent.change(screen.getByLabelText(formPl.labels.purchaseDate), { target: { value: "2026-06-20" } });
  await user.selectOptions(screen.getByLabelText(formPl.labels.reasonCategory), "changed mind");
  if (opts.complaint) await user.type(screen.getByLabelText(/^Opis/), "Nie działa");
  await user.upload(screen.getByLabelText(formPl.labels.photo), jpg());
}

const submitBtn = () => screen.getByRole("button", { name: formPl.submit });

describe("CaseForm options", () => {
  it("offers exactly Zwrot and Reklamacja", () => {
    setup();
    const names = screen.getAllByRole("radio").map((r) => r.closest("label")?.textContent?.trim());
    expect(names).toEqual(["Zwrot", "Reklamacja"]);
  });
  it("lists 7 equipment categories and 9 reasons with Polish labels", () => {
    setup();
    const eq = within(screen.getByLabelText(formPl.labels.equipmentCategory)).getAllByRole("option").filter((o) => (o as HTMLOptionElement).value);
    expect(eq.map((o) => o.textContent)).toEqual(Object.values(EQUIPMENT_CATEGORY_LABELS));
    expect(eq).toHaveLength(7);
    const re = within(screen.getByLabelText(formPl.labels.reasonCategory)).getAllByRole("option").filter((o) => (o as HTMLOptionElement).value);
    expect(re.map((o) => o.textContent)).toEqual(Object.values(REASON_CATEGORY_LABELS));
    expect(re).toHaveLength(9);
  });
  it("shows the Polish photo hint by case type and the description counter", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("radio", { name: "Zwrot" }));
    expect(screen.getByText(new RegExp(formPl.photoHint.return))).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Reklamacja" }));
    expect(screen.getByText(new RegExp(formPl.photoHint.complaint))).toBeTruthy();
    expect(screen.getByText("0/2000")).toBeTruthy();
    expect(screen.getByText(formPl.labels.descriptionRequired)).toBeTruthy();
  });
});

describe("CaseForm validation (no request when invalid)", () => {
  it("requires a description for a complaint (blank counts as empty)", async () => {
    const { user, submitCase } = setup();
    await fillValid(user, { complaint: true });
    await user.clear(screen.getByLabelText(/^Opis/));
    await user.type(screen.getByLabelText(/^Opis/), "   ");
    await user.click(submitBtn());
    expect(await screen.findByText(FORM_MESSAGES.descriptionRequired)).toBeTruthy();
    expect(submitCase).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText(/^Opis/));
    expect(screen.getByLabelText(/^Opis/).getAttribute("aria-describedby")).toBeTruthy();
  });
  it("rejects a purchase date later than the business date", async () => {
    const { user, submitCase } = setup();
    await fillValid(user);
    fireEvent.change(screen.getByLabelText(formPl.labels.purchaseDate), { target: { value: "2026-07-02" } });
    await user.click(submitBtn());
    expect(await screen.findByText(FORM_MESSAGES.purchaseDateFuture)).toBeTruthy();
    expect(submitCase).not.toHaveBeenCalled();
  });
  it("requires a photo", async () => {
    const { user, submitCase } = setup();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: /usuń zdjęcie/i }));
    await user.click(submitBtn());
    expect(await screen.findByText(FORM_MESSAGES.photoMissing)).toBeTruthy();
    expect(submitCase).not.toHaveBeenCalled();
  });
  it("rejects a .txt file", async () => {
    const { user, submitCase } = setup();
    await fillValid(user);
    await user.upload(screen.getByLabelText(formPl.labels.photo), new File(["x"], "a.txt", { type: "text/plain" }));
    await user.click(submitBtn());
    expect(await screen.findByText(FORM_MESSAGES.photoFormat)).toBeTruthy();
    expect(submitCase).not.toHaveBeenCalled();
  });
  it("rejects an 11 MB file", async () => {
    const { user, submitCase } = setup();
    await fillValid(user);
    const big = new File([new Uint8Array(11 * 1024 * 1024)], "big.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText(formPl.labels.photo), big);
    await user.click(submitBtn());
    expect(await screen.findByText(FORM_MESSAGES.photoSize)).toBeTruthy();
    expect(submitCase).not.toHaveBeenCalled();
  });
  it("warns (non-blocking) when the order number is empty", async () => {
    const { user, submitCase } = setup();
    expect(screen.getByText(formPl.warningNoOrder)).toBeTruthy();
    await fillValid(user);
    await user.click(submitBtn());
    await waitFor(() => expect(submitCase).toHaveBeenCalledTimes(1));
  });
});

describe("CaseForm order lookup", () => {
  it("prefills fields for a single-item order (AC-09)", async () => {
    const lookupOrder = vi.fn(async () => singleOrder);
    const { user } = setup({ lookupOrder });
    await user.type(screen.getByLabelText(formPl.labels.orderNumber), "1001");
    await waitFor(() => expect((screen.getByLabelText(formPl.labels.modelText) as HTMLInputElement).value).toBe("Sony WH-1000XM5"));
    expect(lookupOrder).toHaveBeenCalledTimes(1);
    expect(lookupOrder).toHaveBeenCalledWith("1001");
    expect((screen.getByLabelText(formPl.labels.equipmentCategory) as HTMLSelectElement).value).toBe("headphones");
    expect((screen.getByLabelText(formPl.labels.purchaseDate) as HTMLInputElement).value).toBe("2026-06-20");
    expect(screen.getByText(/Zrealizowane/)).toBeTruthy();
    expect(screen.queryByText(formPl.warningNoOrder)).toBeNull();
  });
  it("ignores non-digits typed into the order number", async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText(formPl.labels.orderNumber), "12ab3");
    expect((screen.getByLabelText(formPl.labels.orderNumber) as HTMLInputElement).value).toBe("123");
  });
  it("requires picking an item for a multi-item order", async () => {
    const { user, submitCase } = setup({ lookupOrder: async () => multiOrder });
    await fillValid(user);
    await user.type(screen.getByLabelText(formPl.labels.orderNumber), "1002");
    const picker = await screen.findByRole("radiogroup", { name: formPl.labels.orderItem });
    await user.click(submitBtn());
    expect(await screen.findByText(PICK_ORDER_ITEM_MESSAGE)).toBeTruthy();
    expect(submitCase).not.toHaveBeenCalled();
    await user.click(within(picker).getByRole("radio", { name: /Dell U2723QE/ }));
    expect((screen.getByLabelText(formPl.labels.modelText) as HTMLInputElement).value).toBe("Dell U2723QE");
    expect((screen.getByLabelText(formPl.labels.equipmentCategory) as HTMLSelectElement).value).toBe("monitor");
    await user.click(submitBtn());
    await waitFor(() => expect(submitCase).toHaveBeenCalledTimes(1));
  });
  it("blocks submission when the order does not exist (AC-10)", async () => {
    const { user, submitCase } = setup({ lookupOrder: async () => null });
    await fillValid(user);
    await user.type(screen.getByLabelText(formPl.labels.orderNumber), "999");
    expect(await screen.findByText(ORDER_NOT_FOUND_MESSAGE)).toBeTruthy();
    await user.click(submitBtn());
    expect(submitCase).not.toHaveBeenCalled();
  });
  it("shows a mismatch warning with the order value but still submits (AC-11)", async () => {
    const { user, submitCase } = setup({ lookupOrder: async () => singleOrder });
    await fillValid(user);
    await user.type(screen.getByLabelText(formPl.labels.orderNumber), "1001");
    await waitFor(() => expect((screen.getByLabelText(formPl.labels.modelText) as HTMLInputElement).value).toBe("Sony WH-1000XM5"));
    await user.clear(screen.getByLabelText(formPl.labels.modelText));
    await user.type(screen.getByLabelText(formPl.labels.modelText), "Bose QC45");
    const warn = await screen.findByText(/Sony WH-1000XM5/, { selector: "[data-slot='field-warning']" });
    expect(warn).toBeTruthy();
    await user.click(submitBtn());
    await waitFor(() => expect(submitCase).toHaveBeenCalledTimes(1));
  });
});

describe("CaseForm submit", () => {
  it("sends multipart data and reports the case id", async () => {
    const onSuccess = vi.fn();
    const { user, submitCase } = setup({ onSuccess });
    await fillValid(user);
    await user.click(submitBtn());
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("c1"));
    const fd = (submitCase.mock.calls[0] as unknown as [FormData])[0];
    expect(fd.get("photo")).toBeInstanceOf(File);
    expect(JSON.parse(String(fd.get("form")))).toMatchObject({ caseType: "return", equipmentCategory: "laptop", modelText: "Dell XPS 13" });
  });
  it("shows the banner with retry and keeps values and the file after an error", async () => {
    const submitCase = vi.fn(async (): Promise<SubmitResult> => ({ ok: false, message: formPl.errorBanner }));
    const { user } = setup({ submitCase });
    await fillValid(user);
    await user.click(submitBtn());
    expect(await screen.findByText(formPl.errorBanner)).toBeTruthy();
    expect(screen.getByRole("button", { name: formPl.retry })).toBeTruthy();
    expect((screen.getByLabelText(formPl.labels.modelText) as HTMLInputElement).value).toBe("Dell XPS 13");
    expect(screen.getByText("foto.jpg")).toBeTruthy();
    expect((submitBtn() as HTMLButtonElement).disabled).toBe(false);
    await user.click(screen.getByRole("button", { name: formPl.retry }));
    await waitFor(() => expect(submitCase).toHaveBeenCalledTimes(2));
  });
  it("shows server field errors under fields", async () => {
    const submitCase = vi.fn(async (): Promise<SubmitResult> => ({
      ok: false,
      message: "Błąd",
      fields: { modelText: "Podaj nazwę lub model" },
    }));
    const { user } = setup({ submitCase });
    await fillValid(user);
    await user.click(submitBtn());
    expect(await screen.findByText("Podaj nazwę lub model")).toBeTruthy();
  });
  it("shows the processing steps and disables the form while submitting", async () => {
    let finish!: (r: SubmitResult) => void;
    const submitCase = vi.fn(
      (_fd: FormData, onStep: (s: "image" | "rules" | "jev" | "saving") => void) =>
        new Promise<SubmitResult>((resolve) => {
          onStep("rules");
          finish = resolve;
        }),
    );
    const { user } = setup({ submitCase });
    await fillValid(user);
    await user.click(submitBtn());
    const step = await screen.findByText(formPl.steps.rules);
    expect(step.closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText(formPl.steps.image)).toBeTruthy();
    expect(screen.getByText(formPl.steps.jev)).toBeTruthy();
    expect(screen.getByText(formPl.steps.saving)).toBeTruthy();
    expect((submitBtn() as HTMLButtonElement).disabled).toBe(true);
    finish({ ok: false, message: "x" });
    await waitFor(() => expect((submitBtn() as HTMLButtonElement).disabled).toBe(false));
  });
});
