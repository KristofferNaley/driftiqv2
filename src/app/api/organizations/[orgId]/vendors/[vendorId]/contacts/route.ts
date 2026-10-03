import { lesKropp, orgRute } from "@/lib/api";
import { kontaktInn, leggTilKontakt } from "@/lib/leverandorer";

export const POST = orgRute<{ vendorId: string }>("leverandorer.endre", {
  handler: async ({ db, orgId, params, req }) =>
    leggTilKontakt(db, orgId, params.vendorId, await lesKropp(req, kontaktInn)),
});
