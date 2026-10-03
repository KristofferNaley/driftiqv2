import { lesKropp, orgRute } from "@/lib/api";
import { endreMal, hentEttMal, malEndring, slettMal } from "@/lib/internkontroll";

type P = { goalId: string };
export const GET = orgRute<P>("internkontroll.se", { handler: ({ db, orgId, params }) => hentEttMal(db, orgId, params.goalId) });
export const PUT = orgRute<P>("internkontroll.endre", {
  handler: async ({ db, orgId, params, req }) => endreMal(db, orgId, params.goalId, await lesKropp(req, malEndring)),
});
export const DELETE = orgRute<P>("internkontroll.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettMal(db, orgId, params.goalId),
});
