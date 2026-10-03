import { lesKropp, orgRute } from "@/lib/api";
import { aktorFor } from "@/lib/aktor";
import { hentTilgangsnivaer, nivaInn, opprettNiva } from "@/lib/tilgangsnivaer";

/**
 * Tilgangsnivåene: standardnivåene fra DriftIQ og lagets egne (BL-185). Lista trengs av
 * Brukere-modalen og av Innstillinger › Tilgangsnivåer — begge bare for Kontoadmin.
 */
export const GET = orgRute("brukere.endre", {
  handler: ({ db, orgId }) => hentTilgangsnivaer(db, orgId),
});

export const POST = orgRute("innstillinger.endre", {
  status: 201,
  handler: async ({ db, orgId, bruker, req }) =>
    opprettNiva(db, orgId, await lesKropp(req, nivaInn), aktorFor(bruker)),
});
