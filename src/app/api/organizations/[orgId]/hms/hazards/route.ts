import { fareInn, hentFarer, opprettFare } from "@/lib/internkontroll";
import { lesKropp, orgRute } from "@/lib/api";

export const GET = orgRute("internkontroll.se", { handler: ({ db, orgId }) => hentFarer(db, orgId) });
export const POST = orgRute("internkontroll.endre", {
  handler: async ({ db, orgId, req }) => opprettFare(db, orgId, await lesKropp(req, fareInn)),
});
