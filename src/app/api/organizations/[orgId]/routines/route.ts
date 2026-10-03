import { lesKropp, orgRute } from "@/lib/api";
import { hentRutiner, opprettRutine, rutineInn } from "@/lib/rutiner";

export const GET = orgRute("rutiner.se", {
  handler: ({ db, orgId }) => hentRutiner(db, orgId),
});

export const POST = orgRute("rutiner.endre", {
  handler: async ({ db, orgId, req }) => opprettRutine(db, orgId, await lesKropp(req, rutineInn)),
});
