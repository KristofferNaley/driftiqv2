import { lesKropp, orgRute } from "@/lib/api";
import { aktorFor } from "@/lib/aktor";
import { sensitivInn, settSensitiv } from "@/lib/sensitiv";

/** «Sensitiv sak» (BL-185). Krever Redigere og «Ser sensitive» i modulen; se lib/sensitiv.ts. */
export const PUT = orgRute<{ roundId: string }>("internkontroll.sensitiv_merk", {
  handler: async ({ db, orgId, params, bruker, req }) =>
    settSensitiv(db, orgId, "vernerunde", params.roundId, (await lesKropp(req, sensitivInn)).sensitiv, aktorFor(bruker)),
});
