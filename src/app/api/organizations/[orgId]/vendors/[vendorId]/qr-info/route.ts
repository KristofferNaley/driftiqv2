import { lesKropp, orgRute } from "@/lib/api";
import { sendLeverandorinfo } from "@/lib/epost";
import { qrInfoInn, sendQrInfo } from "@/lib/leverandorer";

/**
 * Sender meldingen om QR-kvittering til leverandøren.
 *
 * `leverandorer.endre` — dette går UT av huset i lagets navn, og en med Lese skal kunne lese
 * alt uten å kunne sende e-post på styrets vegne. (Før BL-185 manglet ruta modulgaten og var
 * åpen også for kunder uten Leverandører.)
 *
 * Selve sendingen skjer i `etterCommit`, ikke inne i handleren: e-posten er en sidevirkning av
 * loggføringen, og et nettverksavbrudd mot Resend skal ikke rulle tilbake notatet om at
 * meldingen ble sendt. Samme mønster som invitasjonen i `users/route.ts`.
 */
export const POST = orgRute<{ vendorId: string }>("leverandorer.endre", {
  handler: async ({ db, orgId, bruker, params, req, etterCommit }) => {
    const klar = await sendQrInfo(
      db,
      orgId,
      params.vendorId,
      { navn: bruker.name, epost: bruker.email },
      await lesKropp(req, qrInfoInn),
    );
    etterCommit(() => sendLeverandorinfo(klar));
    return { sendt: true, til: klar.til };
  },
});
