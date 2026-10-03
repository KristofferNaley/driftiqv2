import { lesKropp, orgRute } from "@/lib/api";
import { endreOppslag, oppslagInn, slettOppslag } from "@/lib/oppslagstavle";

export const PUT = orgRute<{ postId: string }>("oppslagstavle.endre", {
  handler: async ({ db, orgId, params, req }) =>
    endreOppslag(db, orgId, params.postId, await lesKropp(req, oppslagInn)),
});

export const DELETE = orgRute<{ postId: string }>("oppslagstavle.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettOppslag(db, orgId, params.postId),
});
