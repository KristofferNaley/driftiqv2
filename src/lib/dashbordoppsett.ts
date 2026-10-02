/**
 * Lagring av dashbordoppsettet. Reglene og hvitelista bor i `dashbordwidgets.ts`, som er
 * importfri fordi klienten leser den samme lista.
 *
 * Oppsettet ligger på MEDLEMSKAPET, ikke på brukeren: samme person kan sitte i flere lag og
 * vil ha ulik forside i hvert.
 */

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { userOrgMemberships } from "../db/schema/users";
import { BREDDER, lesOppsett, rensOppsett, type Kortvalg } from "./dashbordwidgets";

export const oppsettInn = z.object({
  /** `null` = tilbakestill til standard. Tom liste betyr det samme, se `rensOppsett`. */
  widgets: z
    .array(
      z.object({
        nokkel: z.string(),
        bredde: z.enum(BREDDER).optional(),
        // Formatet fra før BL-184. En fane som sto åpen over en utrulling, sender fortsatt
        // dette, og skal få lagret i stedet for en 400.
        storrelse: z.enum(["s", "m", "l"]).optional(),
        synlig: z.boolean().optional(),
      }),
    )
    .nullable(),
});

export async function hentOppsett(
  db: Db,
  orgId: string,
  brukerId: string,
): Promise<Kortvalg[] | null> {
  const rader = await db
    .select({ oppsett: userOrgMemberships.dashboardLayout })
    .from(userOrgMemberships)
    .where(and(eq(userOrgMemberships.orgId, orgId), eq(userOrgMemberships.userId, brukerId)))
    .limit(1);
  return lesOppsett(rader[0]?.oppsett);
}

export async function settOppsett(
  db: Db,
  orgId: string,
  brukerId: string,
  widgets: z.infer<typeof oppsettInn>["widgets"],
): Promise<Kortvalg[] | null> {
  // Renses mot hvitelista FØR lagring, med samme funksjon som leser. Uten det kunne en klient
  // med gammel kode lagre en nøkkel som ikke finnes, og widgeten ville forsvunnet stille ved
  // neste innlasting. Lagres alltid i dagens format, med alle kort (også de skjulte).
  const rene = rensOppsett(widgets ?? []);
  await db
    .update(userOrgMemberships)
    .set({ dashboardLayout: rene ? JSON.stringify(rene) : null })
    .where(and(eq(userOrgMemberships.orgId, orgId), eq(userOrgMemberships.userId, brukerId)));
  return rene;
}
