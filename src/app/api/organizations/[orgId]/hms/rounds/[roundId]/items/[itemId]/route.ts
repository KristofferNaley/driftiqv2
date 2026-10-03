import { endrePunkt, punktEndring, slettPunkt } from "@/lib/internkontroll";
import { lesKropp, orgRute } from "@/lib/api";

export const PUT = orgRute<{ roundId: string; itemId: string }>("internkontroll.endre", {
  handler: async ({ db, orgId, params, req }) =>
    endrePunkt(db, orgId, params.roundId, params.itemId, await lesKropp(req, punktEndring)),
});

export const DELETE = orgRute<{ roundId: string; itemId: string }>("internkontroll.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettPunkt(db, orgId, params.roundId, params.itemId),
});
