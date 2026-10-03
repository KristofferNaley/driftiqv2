import { orgRute } from "@/lib/api";
import { hentLading } from "@/lib/easeekobling";

/**
 * Lading-fanen: laderne med tilstand, plass og månedsforbruk. GET frisker opp det som er
 * gammelt; POST («Oppdater fra Easee») henter laderliste, tilstand og forbruk på nytt.
 */
export const GET = orgRute("parkering.se", {
  handler: ({ db, orgId }) => hentLading(db, orgId),
});

export const POST = orgRute("parkering.endre", {
  handler: ({ db, orgId }) => hentLading(db, orgId, { frisk: "alt" }),
});
