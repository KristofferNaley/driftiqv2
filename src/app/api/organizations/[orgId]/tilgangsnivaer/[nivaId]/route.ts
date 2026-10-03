import { lesKropp, orgRute } from "@/lib/api";
import { aktorFor } from "@/lib/aktor";
import { endreNiva, nivaEndring, slettNiva } from "@/lib/tilgangsnivaer";

/** Endring gjelder alle som har nivået; unntak på enkeltbrukere beholdes. */
export const PUT = orgRute<{ nivaId: string }>("innstillinger.endre", {
  handler: async ({ db, orgId, params, bruker, req }) =>
    endreNiva(db, orgId, params.nivaId, await lesKropp(req, nivaEndring), aktorFor(bruker)),
});

/** Avvises mens nivået er i bruk — brukerne må flyttes først. */
export const DELETE = orgRute<{ nivaId: string }>("innstillinger.endre", {
  status: 204,
  handler: async ({ db, orgId, params, bruker }) => {
    await slettNiva(db, orgId, params.nivaId, aktorFor(bruker));
  },
});
