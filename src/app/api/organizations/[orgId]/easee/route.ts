import { aktorFor } from "@/lib/aktor";
import { lesKropp, orgRute } from "@/lib/api";
import { hentKobling, kobleFra, kobleTil, koblingInn } from "@/lib/easeekobling";

/**
 * Easee-koblingen (docs/easee.md). Status uten hemmeligheter kan alle med modulen lese.
 * Å koble til og fra er kontoadmin: innloggingen gir innsyn i kundens ladeanlegg.
 */
export const GET = orgRute("parkering.se", {
  handler: ({ db, orgId }) => hentKobling(db, orgId),
});

export const PUT = orgRute("parkering.administrer", {
  handler: async ({ db, orgId, bruker, req }) => kobleTil(db, orgId, aktorFor(bruker), await lesKropp(req, koblingInn)),
});

export const DELETE = orgRute("parkering.administrer", {
  status: 204,
  handler: ({ db, orgId, bruker }) => kobleFra(db, orgId, aktorFor(bruker)),
});
