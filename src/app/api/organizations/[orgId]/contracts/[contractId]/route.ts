import { lesKropp, orgRute } from "@/lib/api";
import { endreKontrakt, hentKontrakt, kontraktEndring, slettKontrakt } from "@/lib/kontrakter";

type P = { contractId: string };

export const GET = orgRute<P>("kontrakter.se", {
  handler: ({ db, orgId, params }) => hentKontrakt(db, orgId, params.contractId),
});

export const PUT = orgRute<P>("kontrakter.endre", {
  handler: async ({ db, orgId, params, req }) =>
    endreKontrakt(db, orgId, params.contractId, await lesKropp(req, kontraktEndring)),
});

export const DELETE = orgRute<P>("kontrakter.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettKontrakt(db, orgId, params.contractId),
});
