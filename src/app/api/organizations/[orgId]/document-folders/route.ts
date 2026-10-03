import { lesKropp, orgRute } from "@/lib/api";
import { hentMapper, mappeInn, opprettMappe } from "@/lib/dokumenter";

export const GET = orgRute("dokumentarkiv.se", {
  handler: ({ db, orgId }) => hentMapper(db, orgId),
});

export const POST = orgRute("dokumentarkiv.endre", {
  handler: async ({ db, orgId, req }) => opprettMappe(db, orgId, await lesKropp(req, mappeInn)),
});
