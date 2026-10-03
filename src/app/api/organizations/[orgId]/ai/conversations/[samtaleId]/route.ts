import { orgRute } from "@/lib/api";
import { hentSamtale, slettSamtale } from "@/lib/ai";

type P = { samtaleId: string };

export const GET = orgRute<P>("ai.se", {
  handler: ({ db, orgId, bruker, params }) => hentSamtale(db, orgId, bruker.id, params.samtaleId),
});

export const DELETE = orgRute<P>("ai.se", {
  status: 204,
  handler: ({ db, orgId, bruker, params }) => slettSamtale(db, orgId, bruker.id, params.samtaleId),
});
