import { CheckIcon, Loader2Icon } from "lucide-react";
import { cn } from "@/lib/utils";
import { formPl } from "@/shared/strings-pl";
import { formExtra } from "./form-strings";
import type { StepKey } from "./submit-case";

const STEPS: StepKey[] = ["image", "rules", "jev", "saving"];

/** "Analiza zdjęcia → Reguły → Model decyzyjny → Uzasadnienie" with the current step highlighted. */
export function ProcessingSteps({ current }: { current: StepKey | null }) {
  const currentIndex = current ? STEPS.indexOf(current) : -1;
  return (
    <ol aria-label={formExtra.stepsLabel} aria-live="polite" className="flex flex-wrap items-center gap-2">
      {STEPS.map((step, i) => {
        const state = i < currentIndex ? "done" : i === currentIndex ? "current" : "pending";
        return (
          <li
            key={step}
            data-step={step}
            data-state={state}
            aria-current={state === "current" ? "step" : undefined}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm",
              state === "current" && "border-primary bg-primary font-bold text-primary-foreground",
              state === "done" && "border-success/30 bg-success-soft font-medium text-success",
              state === "pending" && "border-border bg-muted font-medium text-muted-foreground",
            )}
          >
            {state === "current" ? (
              <Loader2Icon aria-hidden className="size-3.5 animate-spin" />
            ) : state === "done" ? (
              <CheckIcon aria-hidden className="size-3.5" />
            ) : null}
            <span>{formPl.steps[step]}</span>
          </li>
        );
      })}
    </ol>
  );
}
