import { endreSjekkliste, hentSjekkliste, sjekklisteEndring, slettSjekkliste } from "@/lib/internkontroll";
import { lesKropp, orgRute } from "@/lib/api";

type P = { checklistId: string };
export const GET = orgRute<P>("internkontroll.se", { handler: ({ db, orgId, params }) => hentSjekkliste(db, orgId, params.checklistId) });
export const PUT = orgRute<P>("internkontroll.endre", {
  handler: async ({ db, orgId, params, req }) => endreSjekkliste(db, orgId, params.checklistId, await lesKropp(req, sjekklisteEndring)),
});
export const DELETE = orgRute<P>("internkontroll.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettSjekkliste(db, orgId, params.checklistId),
});
