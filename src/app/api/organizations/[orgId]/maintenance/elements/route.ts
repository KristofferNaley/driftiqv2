import { lesKropp, orgRute } from "@/lib/api";
import { elementInn, hentElementer, opprettElement } from "@/lib/vedlikehold";

export const GET = orgRute("vedlikehold.se", {
  handler: ({ db, orgId }) => hentElementer(db, orgId),
});

export const POST = orgRute("vedlikehold.endre", {
  handler: async ({ db, orgId, req }) => opprettElement(db, orgId, await lesKropp(req, elementInn)),
});
