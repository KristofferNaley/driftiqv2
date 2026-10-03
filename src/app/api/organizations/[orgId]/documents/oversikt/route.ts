import { orgRute } from "@/lib/api";
import { hentArkivoversikt } from "@/lib/dokumenter";

export const GET = orgRute("dokumentarkiv.se", {
  handler: ({ db, orgId }) => hentArkivoversikt(db, orgId),
});
