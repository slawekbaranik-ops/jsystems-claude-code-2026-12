import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CaseWorkspace } from "@/components/case/panel/CaseWorkspace";
import { createCaseRepository } from "@/server/db/case-repository";

export default async function CasePage({ params }: PageProps<"/cases/[id]">) {
  await connection();
  const { id } = await params;
  const dto = createCaseRepository().getCaseDTO(id);
  if (!dto) notFound();
  return <CaseWorkspace dto={dto} />;
}
