import { lesKropp, orgRute } from "@/lib/api";
import { endreHendelse, hendelseInn, slettHendelse } from "@/lib/oppslagstavle";

export const PUT = orgRute<{ hendelseId: string }>("oppslagstavle.endre", {
  handler: async ({ db, orgId, params, req }) =>
    endreHendelse(db, orgId, params.hendelseId, await lesKropp(req, hendelseInn)),
});

export const DELETE = orgRute<{ hendelseId: string }>("oppslagstavle.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettHendelse(db, orgId, params.hendelseId),
});
