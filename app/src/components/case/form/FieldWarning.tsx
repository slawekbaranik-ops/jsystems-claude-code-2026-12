import { TriangleAlertIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Non-blocking notice in the warning colour (PRD §4.6, §4.7). */
export function FieldWarning({ id, children, className }: { id?: string; children: string; className?: string }) {
  return (
    <p
      id={id}
      data-slot="field-warning"
      className={cn(
        "mt-1.5 flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm font-medium text-warning",
        className,
      )}
    >
      <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  );
}
