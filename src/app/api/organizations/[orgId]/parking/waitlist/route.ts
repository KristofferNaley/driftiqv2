import { lesKropp, orgRute } from "@/lib/api";
import { hentVenteliste, leggPaVenteliste, ventelisteInn } from "@/lib/parkering";

export const GET = orgRute("parkering.se", {
  handler: ({ db, orgId }) => hentVenteliste(db, orgId),
});

export const POST = orgRute("parkering.endre", {
  handler: async ({ db, orgId, req }) =>
    leggPaVenteliste(db, orgId, await lesKropp(req, ventelisteInn)),
});
