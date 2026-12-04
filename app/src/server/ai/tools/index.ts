import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { createCaseRepository, RepositoryError } from "@/server/db/case-repository";
import { createReferenceQueries } from "@/server/db/reference-queries";
import { route } from "@/server/domain/routing";
import { getKb } from "@/server/kb/known-issues";
import { KbQueryError, KB_QUERY_TOO_SHORT } from "@/server/kb/search";
import { decisionSchema } from "@/shared/enums";
import type { AppDataTypes } from "@/shared/ui-messages";

export type DataProposal = AppDataTypes["proposal"];

export interface ChatToolDeps {
  caseId: string;
  dataDir?: string;
  /** Called with the new proposal after `publish_updated_proposal` stored it; the route writes the `data-proposal` part. */
  emit?: (proposal: DataProposal) => void;
}

/** The four chat tools (ADR 001 §3.5). All are read-only except `publish_updated_proposal`. */
export function createChatTools(deps: ChatToolDeps) {
  const refs = () => createReferenceQueries(deps.dataDir);
  const repo = () => createCaseRepository(deps.dataDir);

  return {
    lookup_order: tool({
      description: "Zwraca dane zamówienia po numerze: status, datę i pozycje.",
      inputSchema: z.object({ orderId: z.number().int().positive() }),
      execute: async ({ orderId }) => {
        const order = refs().orderWithItems(orderId);
        return order ?? { status: "not_found" as const };
      },
    }),

    lookup_customer_history: tool({
      description:
        "Zwraca dotychczasowe zwroty i reklamacje klienta (maks. 20, najnowsze pierwsze): data, produkt, typ, kategoria przyczyny, decyzja, źródło.",
      inputSchema: z.object({ customerId: z.number().int().positive() }),
      execute: async ({ customerId }) => refs().customerHistory(customerId, 20, { excludeCaseId: deps.caseId }),
    }),

    search_product_cards: tool({
      description: "Wyszukuje fragmenty kart produktów (znane wady, parametry). Zwraca do 3 trafień.",
      inputSchema: z.object({
        query: z.string().min(2).max(200),
        productId: z.number().int().positive().optional(),
      }),
      execute: async ({ query, productId }) => {
        try {
          return getKb().index.search(query, productId);
        } catch (err) {
          if (err instanceof KbQueryError) return { error: KB_QUERY_TOO_SHORT };
          throw err;
        }
      },
    }),

    publish_updated_proposal: tool({
      description:
        "Publikuje zaktualizowaną propozycję decyzji. Reguły twarde i zasada częściowego zwrotu obowiązują, więc wynik może różnić się od żądanej decyzji.",
      inputSchema: z.object({ decision: decisionSchema, reason_pl: z.string().min(1) }),
      execute: async ({ decision }) => {
        const dto = repo().getCaseDTO(deps.caseId);
        if (!dto) return { error: "case_not_found" as const };
        if (dto.status === "closed") return { error: "case_closed" as const };
        const routing = route({
          caseType: dto.caseType,
          rules: dto.rules,
          findings: dto.imageAnalysis.findings,
          jev:
            dto.jev.status === "ok"
              ? { status: "ok", judgments: dto.jev.judgments }
              : { status: "unavailable" },
          requestedDecision: decision,
        });
        let proposalId: string;
        try {
          proposalId = repo().addProposal(deps.caseId, routing, "chat_update", decision);
        } catch (err) {
          if (err instanceof RepositoryError) return { error: err.code };
          throw err;
        }
        const data: DataProposal = {
          proposalId,
          decision: routing.decision,
          route: routing.route,
          reasonCodes: routing.reasonCodes,
        };
        deps.emit?.(data);
        return { requested: decision, ...data, hardRule: routing.hardRule };
      },
    }),
  };
}

export type ChatTools = ReturnType<typeof createChatTools>;
