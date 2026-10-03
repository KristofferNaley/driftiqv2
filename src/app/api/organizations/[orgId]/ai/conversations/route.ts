import { orgRute } from "@/lib/api";
import { hentSamtaler } from "@/lib/ai";

/** Kun brukerens egne samtaler — se kommentaren på `aiConversations`. */
export const GET = orgRute("ai.se", {
  handler: ({ db, orgId, bruker }) => hentSamtaler(db, orgId, bruker.id),
});
