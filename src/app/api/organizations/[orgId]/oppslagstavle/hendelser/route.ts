import { lesKropp, orgRute } from "@/lib/api";
import { aktorFor } from "@/lib/aktor";
import { hendelseInn, hentHendelser, opprettHendelse } from "@/lib/oppslagstavle";

export const GET = orgRute("oppslagstavle.se", {
  handler: ({ db, orgId }) => hentHendelser(db, orgId),
});

export const POST = orgRute("oppslagstavle.endre", {
  handler: async ({ db, orgId, bruker, req }) =>
    opprettHendelse(db, orgId, aktorFor(bruker), await lesKropp(req, hendelseInn)),
});
