import { lesKropp, orgRute } from "@/lib/api";
import { hentUtseende, lagreUtseende, utseendeInn } from "@/lib/oppslagstavle";

export const GET = orgRute("oppslagstavle.se", {
  handler: ({ db, orgId }) => hentUtseende(db, orgId),
});

export const PUT = orgRute("oppslagstavle.administrer", {
  handler: async ({ db, orgId, req }) => lagreUtseende(db, orgId, await lesKropp(req, utseendeInn)),
});
