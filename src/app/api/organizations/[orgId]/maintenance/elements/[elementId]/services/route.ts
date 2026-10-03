import { lesKropp, orgRute } from "@/lib/api";
import { leggTilService, serviceInn } from "@/lib/vedlikehold";

export const POST = orgRute<{ elementId: string }>("vedlikehold.endre", {
  handler: async ({ db, orgId, params, req }) =>
    leggTilService(db, orgId, params.elementId, await lesKropp(req, serviceInn)),
});
