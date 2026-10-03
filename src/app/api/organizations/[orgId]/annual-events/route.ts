import { lesKropp, orgRute } from "@/lib/api";
import { hendelseInn, hentHendelser, opprettHendelse } from "@/lib/arshjul";

export const GET = orgRute("arshjul.se", {
  handler: ({ db, orgId }) => hentHendelser(db, orgId),
});

export const POST = orgRute("arshjul.endre", {
  handler: async ({ db, orgId, req }) =>
    opprettHendelse(db, orgId, await lesKropp(req, hendelseInn)),
});
