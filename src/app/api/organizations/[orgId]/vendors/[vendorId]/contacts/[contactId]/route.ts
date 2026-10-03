import { lesKropp, orgRute } from "@/lib/api";
import { endreKontakt, kontaktInn, slettKontakt } from "@/lib/leverandorer";

type P = { vendorId: string; contactId: string };

export const PUT = orgRute<P>("leverandorer.endre", {
  handler: async ({ db, orgId, params, req }) =>
    endreKontakt(db, orgId, params.vendorId, params.contactId, await lesKropp(req, kontaktInn.partial())),
});

export const DELETE = orgRute<P>("leverandorer.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettKontakt(db, orgId, params.vendorId, params.contactId),
});
