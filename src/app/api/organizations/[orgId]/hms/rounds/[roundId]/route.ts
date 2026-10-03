import { hentRunde, slettRunde } from "@/lib/internkontroll";
import { orgRute } from "@/lib/api";

type P = { roundId: string };
export const GET = orgRute<P>("internkontroll.se", { handler: ({ db, orgId, params }) => hentRunde(db, orgId, params.roundId) });
export const DELETE = orgRute<P>("internkontroll.endre", {
  status: 204,
  handler: ({ db, orgId, params }) => slettRunde(db, orgId, params.roundId),
});
