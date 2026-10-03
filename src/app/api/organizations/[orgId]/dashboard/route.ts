import { orgRute } from "@/lib/api";
import { hentDashbord } from "@/lib/dashbord";

/**
 * Alt dashbordet trenger, i ett kall.
 *
 * `org.se` uten modulgate: dashbordet er `alltid på` og skal fungere uansett hvilke
 * moduler kunden har. Gatingen skjer per felt inne i `hentDashbord` — en avslått modul, eller
 * en modul brukeren har Ingen i, gir
 * `null`, og widgeten tegnes ikke.
 */
export const GET = orgRute("org.se", {
  handler: ({ db, orgId, tilgang }) => hentDashbord(db, orgId, tilgang),
});
