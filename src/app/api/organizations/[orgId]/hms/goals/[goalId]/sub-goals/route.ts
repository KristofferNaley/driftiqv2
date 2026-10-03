import { delmalInn, leggTilDelmal } from "@/lib/internkontroll";
import { lesKropp, orgRute } from "@/lib/api";

export const POST = orgRute<{ goalId: string }>("internkontroll.endre", {
  handler: async ({ db, orgId, params, req }) => leggTilDelmal(db, orgId, params.goalId, await lesKropp(req, delmalInn)),
});
