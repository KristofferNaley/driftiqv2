import { aktorFor } from "@/lib/aktor";
import { lesKropp, orgRute } from "@/lib/api";
import { budsjettInn, hentBudsjetter, opprettBudsjett } from "@/lib/okonomi";

export const GET = orgRute("okonomi.se", {
  handler: ({ db, orgId }) => hentBudsjetter(db, orgId),
});

export const POST = orgRute("okonomi.administrer", {
  handler: async ({ db, orgId, bruker, req }) =>
    opprettBudsjett(db, orgId, aktorFor(bruker), await lesKropp(req, budsjettInn)),
});
