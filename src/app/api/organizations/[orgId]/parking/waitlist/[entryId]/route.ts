import { orgRute } from "@/lib/api";
import { slettFraVenteliste } from "@/lib/parkering";

export const DELETE = orgRute<{ entryId: string }>("parkering.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettFraVenteliste(db, orgId, params.entryId),
});
