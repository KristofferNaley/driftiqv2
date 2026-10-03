import { orgRute, ugyldig } from "@/lib/api";
import { hentLogo, lastOppLogo, slettLogo } from "@/lib/oppslagstavle";

export const GET = orgRute("oppslagstavle.se", {
  handler: ({ db, orgId }) => hentLogo(db, orgId),
});

export const POST = orgRute("oppslagstavle.administrer", {
  handler: async ({ db, orgId, req }) => {
    const fil = (await req.formData()).get("fil");
    if (!(fil instanceof File)) throw ugyldig("Mangler fil");
    return lastOppLogo(db, orgId, fil);
  },
});

export const DELETE = orgRute("oppslagstavle.administrer", {
  handler: ({ db, orgId }) => slettLogo(db, orgId),
});
