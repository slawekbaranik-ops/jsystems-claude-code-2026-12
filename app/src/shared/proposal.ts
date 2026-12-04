import { z } from "zod";
import { decisionSchema, reasonCodeSchema, routeSchema } from "./enums";

/** Output of the routing function (ADR 002 §3.5). `hardRule` is true when a hard rule forced the result. */
export const routingResultSchema = z.object({
  decision: decisionSchema.nullable(),
  route: routeSchema,
  reasonCodes: z.array(reasonCodeSchema),
  hardRule: z.boolean(),
});
export type RoutingResult = z.infer<typeof routingResultSchema>;

export const proposalSchema = routingResultSchema.extend({
  id: z.string(),
  seq: z.number().int().min(1),
  source: z.enum(["initial", "chat_update"]),
  requestedByAgent: decisionSchema.nullable(),
  createdAt: z.string(),
  supersededAt: z.string().nullable(),
});
export type Proposal = z.infer<typeof proposalSchema>;
