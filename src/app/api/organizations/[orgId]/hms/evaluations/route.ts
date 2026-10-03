import { evalueringInn, hentEvalueringer, opprettEvaluering } from "@/lib/internkontroll";
import { lesKropp, orgRute } from "@/lib/api";

export const GET = orgRute("internkontroll.se", { handler: ({ db, orgId }) => hentEvalueringer(db, orgId) });
export const POST = orgRute("internkontroll.endre", {
  handler: async ({ db, orgId, req }) => opprettEvaluering(db, orgId, await lesKropp(req, evalueringInn)),
});
