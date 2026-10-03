/**
 * Enhetsregisteret. Ligger som fane under Innstillinger og er ikke en modul kunden kan slå av.
 * Lesing er `org.se` (enhetene vises i nesten alle moduler); endring er `innstillinger.endre`,
 * altså Kontoadmin. Før BL-185 kunne også Redigering endre registeret.
 */
import { lesKropp, orgRute } from "@/lib/api";
import { enhetInn, hentEnheter, opprettEnhet } from "@/lib/enheter";

export const GET = orgRute("org.se", {
  handler: ({ db, orgId, req }) =>
    hentEnheter(db, orgId, {
      medArkiverte: new URL(req.url).searchParams.get("arkiverte") === "true",
    }),
});

export const POST = orgRute("innstillinger.endre", {
  // `redigering`, ikke `admin`: registeret er driftsdata, ikke kontooppsett.
  handler: async ({ db, orgId, req }) => opprettEnhet(db, orgId, await lesKropp(req, enhetInn)),
});
