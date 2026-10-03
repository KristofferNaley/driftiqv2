import { lesKropp, orgRute } from "@/lib/api";
import { arbeidInn, hentArbeider, registrerArbeid } from "@/lib/vedlikehold";
import { aktorFor } from "@/lib/aktor";

export const GET = orgRute("vedlikehold.se", {
  handler: ({ db, orgId, req }) => {
    const p = new URL(req.url).searchParams;
    return hentArbeider(db, orgId, {
      unitId: p.get("unitId") ?? undefined,
      elementId: p.get("elementId") ?? undefined,
    });
  },
});

/** Enhetsmerket kopieres inn ved registrering — se kommentaren på `unitWorks.unitLabel`. */
export const POST = orgRute("vedlikehold.endre", {
  handler: async ({ db, orgId, bruker, req }) =>
    registrerArbeid(db, orgId, aktorFor(bruker), await lesKropp(req, arbeidInn)),
});
