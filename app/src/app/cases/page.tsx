import { connection } from "next/server";
import { CaseList } from "@/components/case/list/CaseList";
import { createCaseRepository } from "@/server/db/case-repository";
import { listPl } from "@/shared/strings-pl";

export default async function CasesPage() {
  await connection();
  const rows = createCaseRepository().listCases({ limit: 50 });
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-[22px] leading-tight font-extrabold">{listPl.title}</h1>
      <CaseList rows={rows} />
    </div>
  );
}
