import { connection } from "next/server";
import { CaseFormClient } from "@/components/case/form/CaseFormClient";
import { getMeta } from "@/server/meta";
import { formPl } from "@/shared/strings-pl";

export default async function NewCasePage() {
  await connection();
  const meta = getMeta();
  return (
    <div className="mx-auto w-full max-w-3xl">
      <h1 className="mb-6 text-[22px] leading-tight font-extrabold">{formPl.title}</h1>
      <CaseFormClient meta={meta} />
    </div>
  );
}
