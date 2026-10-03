import { lesKropp, orgRute } from "@/lib/api";
import { hentMal, malInn, opprettMal } from "@/lib/internkontroll";

export const GET = orgRute("internkontroll.se", { handler: ({ db, orgId }) => hentMal(db, orgId) });
export const POST = orgRute("internkontroll.endre", {
  handler: async ({ db, orgId, req }) => opprettMal(db, orgId, await lesKropp(req, malInn)),
});
