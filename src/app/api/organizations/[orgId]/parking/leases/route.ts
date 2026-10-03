import { lesKropp, orgRute } from "@/lib/api";
import { aktorFor } from "@/lib/aktor";
import { avtaleInn, hentAvtaler, opprettAvtale } from "@/lib/parkering";

export const GET = orgRute("parkering.se", {
  handler: ({ db, orgId }) => hentAvtaler(db, orgId),
});

export const POST = orgRute("parkering.endre", {
  handler: async ({ db, orgId, bruker, req }) => opprettAvtale(db, orgId, await lesKropp(req, avtaleInn), aktorFor(bruker)),
});
