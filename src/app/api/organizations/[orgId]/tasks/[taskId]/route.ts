import { lesKropp, orgRute } from "@/lib/api";
import { deaktiverOppgave, endreOppgave, hentOppgave, oppgaveEndring } from "@/lib/oppgaver";

type P = { taskId: string };

export const GET = orgRute<P>("oppgaver.se", {
  handler: ({ db, orgId, params }) => hentOppgave(db, orgId, params.taskId),
});

export const PUT = orgRute<P>("oppgaver.endre", {
  handler: async ({ db, orgId, params, req }) =>
    endreOppgave(db, orgId, params.taskId, await lesKropp(req, oppgaveEndring)),
});

/** Deaktiverer, sletter aldri — derfor svarer den med oppgaven og ikke 204. */
export const DELETE = orgRute<P>("oppgaver.slett", {
  handler: ({ db, orgId, params }) => deaktiverOppgave(db, orgId, params.taskId),
});
