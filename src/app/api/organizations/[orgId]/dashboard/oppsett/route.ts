import { lesKropp, orgRute } from "@/lib/api";
import { hentOppsett, oppsettInn, settOppsett } from "@/lib/dashbordoppsett";

/**
 * Dashbordoppsettet for DEN INNLOGGEDE brukeren i denne org-en.
 *
 * `org.egne` også på skriving — dette er ikke kundens data, det er hvordan denne personen
 * vil se sin egen forside. En som bare har Lese skal kunne flytte på sine egne
 * widgets uten å kunne endre noe andre ser.
 */
export const GET = orgRute("org.se", {
  handler: ({ db, orgId, bruker }) => hentOppsett(db, orgId, bruker.id),
});

export const PUT = orgRute("org.egne", {
  handler: async ({ db, orgId, bruker, req }) =>
    settOppsett(db, orgId, bruker.id, (await lesKropp(req, oppsettInn)).widgets),
});
