"use client";

import { useRouter } from "next/navigation";
import type { MetaResponse } from "@/shared/api";
import { CaseForm } from "./CaseForm";

/** Binds `CaseForm` to the router: on `data-case` it navigates to `/cases/{id}`. */
export function CaseFormClient({ meta }: { meta: MetaResponse }) {
  const router = useRouter();
  return <CaseForm meta={meta} onSuccess={(caseId) => router.push(`/cases/${caseId}`)} />;
}
