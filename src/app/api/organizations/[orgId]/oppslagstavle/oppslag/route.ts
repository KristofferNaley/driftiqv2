import { lesKropp, orgRute } from "@/lib/api";
import { aktorFor } from "@/lib/aktor";
import { hentOppslag, oppslagInn, opprettOppslag } from "@/lib/oppslagstavle";

export const GET = orgRute("oppslagstavle.se", {
  handler: ({ db, orgId }) => hentOppslag(db, orgId),
});

/** Tekstoppslag. Bildeoppslag begynner som kladd (`oppslag/kladd`) og får filene én og én. */
export const POST = orgRute("oppslagstavle.endre", {
  handler: async ({ db, orgId, bruker, req }) =>
    opprettOppslag(db, orgId, aktorFor(bruker), await lesKropp(req, oppslagInn)),
});
