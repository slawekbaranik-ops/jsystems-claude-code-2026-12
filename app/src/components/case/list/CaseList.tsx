import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { CaseListRow } from "@/shared/case-dto";
import {
  CASE_TYPE_LABELS,
  DECISION_LABELS,
  DECISION_SOURCE_LABELS,
  REASON_CATEGORY_LABELS,
} from "@/shared/enums";
import { common, listPl } from "@/shared/strings-pl";

const DASH = "—";

const dateFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Warsaw",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** `YYYY-MM-DD HH:mm` in Europe/Warsaw; deterministic on server and client. */
export function formatCreatedAt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dateFormat.format(d);
}

export function CaseList({ rows }: { rows: CaseListRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-xl border border-border p-8">
        <p className="text-lg font-medium">{listPl.empty}</p>
        <Link href="/" className={cn(buttonVariants({ variant: "default" }), "h-10 px-4 text-base")}>
          {common.nav.newCase}
        </Link>
      </div>
    );
  }
  const c = listPl.columns;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{c.createdAt}</TableHead>
          <TableHead>{c.caseType}</TableHead>
          <TableHead>{c.product}</TableHead>
          <TableHead>{c.reasonCategory}</TableHead>
          <TableHead>{c.proposedDecision}</TableHead>
          <TableHead>{c.finalDecision}</TableHead>
          <TableHead>{c.decisionSource}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="whitespace-nowrap">{formatCreatedAt(r.createdAt)}</TableCell>
            <TableCell>{CASE_TYPE_LABELS[r.caseType]}</TableCell>
            <TableCell>
              <Link href={`/cases/${r.id}`} className="font-medium text-brand hover:underline">
                {r.productName}
              </Link>
            </TableCell>
            <TableCell>{REASON_CATEGORY_LABELS[r.reasonCategory]}</TableCell>
            <TableCell>{r.proposedDecision ? DECISION_LABELS[r.proposedDecision] : DASH}</TableCell>
            <TableCell>{r.finalDecision ? DECISION_LABELS[r.finalDecision] : listPl.pending}</TableCell>
            <TableCell>{r.decisionSource ? DECISION_SOURCE_LABELS[r.decisionSource] : DASH}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
