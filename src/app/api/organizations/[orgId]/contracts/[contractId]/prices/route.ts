import { lesKropp, orgRute } from "@/lib/api";
import { leggTilPris, prisInn } from "@/lib/kontrakter";

export const POST = orgRute<{ contractId: string }>("kontrakter.endre", {
  handler: async ({ db, orgId, params, req }) =>
    leggTilPris(db, orgId, params.contractId, await lesKropp(req, prisInn)),
});
