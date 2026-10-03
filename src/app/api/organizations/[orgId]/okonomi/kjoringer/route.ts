import { aktorFor } from "@/lib/aktor";
import { lesKropp, orgRute } from "@/lib/api";
import { hentKjoringer, kjoringInn, opprettKjoring } from "@/lib/okonomi";

export const GET = orgRute("okonomi.se", {
  handler: ({ db, orgId }) => hentKjoringer(db, orgId),
});

/** Halvårskjøringen — lager fakturagrunnlaget. */
export const POST = orgRute("okonomi.administrer", {
  handler: async ({ db, orgId, bruker, req }) =>
    opprettKjoring(db, orgId, aktorFor(bruker), await lesKropp(req, kjoringInn)),
});
