import { lesKropp, orgRute } from "@/lib/api";
import { endrePlass, plassEndring, slettPlass } from "@/lib/parkering";

type P = { spotId: string };

export const PUT = orgRute<P>("parkering.endre", {
  handler: async ({ db, orgId, params, req }) =>
    endrePlass(db, orgId, params.spotId, await lesKropp(req, plassEndring)),
});

export const DELETE = orgRute<P>("parkering.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettPlass(db, orgId, params.spotId),
});
