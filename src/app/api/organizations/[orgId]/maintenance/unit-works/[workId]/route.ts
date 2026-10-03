import { lesKropp, orgRute } from "@/lib/api";
import { arbeidEndring, endreArbeid, hentArbeid, slettArbeid } from "@/lib/vedlikehold";

type P = { workId: string };

export const GET = orgRute<P>("vedlikehold.se", {
  handler: ({ db, orgId, params }) => hentArbeid(db, orgId, params.workId),
});

export const PUT = orgRute<P>("vedlikehold.endre", {
  handler: async ({ db, orgId, params, req }) =>
    endreArbeid(db, orgId, params.workId, await lesKropp(req, arbeidEndring)),
});

export const DELETE = orgRute<P>("vedlikehold.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettArbeid(db, orgId, params.workId),
});
