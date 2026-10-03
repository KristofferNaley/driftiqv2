import { lesKropp, orgRute } from "@/lib/api";
import { aktorFor } from "@/lib/aktor";
import { blokkInn, hentBlokker, opprettBlokk } from "@/lib/tavleblokker";

/** Innholdsblokker med egne innstillinger — vær og avganger (docs/entur-yr.md). */
export const GET = orgRute("oppslagstavle.se", {
  handler: ({ db, orgId }) => hentBlokker(db, orgId),
});

export const POST = orgRute("oppslagstavle.endre", {
  handler: async ({ db, orgId, bruker, req }) => opprettBlokk(db, orgId, aktorFor(bruker), await lesKropp(req, blokkInn)),
});
