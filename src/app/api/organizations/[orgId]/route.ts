import { ApiFeil, lesKropp, orgRute } from "@/lib/api";
import { endreOrg, hentOrg, krevGyldigOrgnr, kreverAdmin, orgEndring } from "@/lib/organisasjon";
import { lagringsstatus } from "@/lib/lagring";
import { krevRettighet } from "@/lib/tilgang";

export const GET = orgRute("org.se", {
  handler: async ({ db, orgId }) => ({
    ...(await hentOrg(db, orgId)),
    lagring: await lagringsstatus(db, orgId),
  }),
});

/**
 * Ruta krever bare medlemskap — den egentlige gaten avgjøres av hvilke felter som sendes.
 * Sendes ett kontofelt (navn, org.nr., …), kreves `innstillinger.endre` (Kontoadmin) for hele
 * kallet. Bare driftsfeltene (bygningsinfo, ansatte — grunnlaget for internkontrollen) holder
 * med `internkontroll.endre`. Bevisst strengt: ellers kunne et driftsfelt brukes som
 * følgesvenn for en navneendring.
 */
export const PUT = orgRute("org.se", {
  handler: async ({ db, orgId, tilgang, req }) => {
    const data = await lesKropp(req, orgEndring);
    const felter = Object.keys(data);
    if (felter.length === 0) throw new ApiFeil(400, "Ingen felter å endre");
    krevRettighet(tilgang, kreverAdmin(felter) ? "innstillinger.endre" : "internkontroll.endre");
    krevGyldigOrgnr(data.orgNr);
    return endreOrg(db, orgId, data);
  },
});
