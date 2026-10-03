import { gjennomgangInn, hentGjennomganger, opprettGjennomgang } from "@/lib/internkontroll";
import { lesKropp, orgRute } from "@/lib/api";

export const GET = orgRute("internkontroll.se", { handler: ({ db, orgId }) => hentGjennomganger(db, orgId) });

/** Å opprette gjennomgangen ER fullføringen — den fødes låst, med øyeblikksbilde. */
export const POST = orgRute("internkontroll.endre", {
  handler: async ({ db, orgId, req }) => opprettGjennomgang(db, orgId, await lesKropp(req, gjennomgangInn)),
});
