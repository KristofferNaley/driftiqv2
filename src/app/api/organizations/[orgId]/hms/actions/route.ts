import { lesKropp, orgRute } from "@/lib/api";
import { opprettTiltak, tiltakInn } from "@/lib/internkontroll";

export const POST = orgRute("internkontroll.endre", {
  handler: async ({ db, orgId, req }) => opprettTiltak(db, orgId, await lesKropp(req, tiltakInn)),
});
