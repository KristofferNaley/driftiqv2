import { orgRute } from "@/lib/api";
import { slettVedlegg } from "@/lib/avvik";
import { aktorFor } from "@/lib/aktor";

export const DELETE = orgRute<{ devId: string; vedleggId: string }>("avvik.journal", {
  status: 204,
  handler: ({ db, orgId, bruker, params }) =>
    slettVedlegg(db, orgId, params.devId, params.vedleggId, aktorFor(bruker)),
});
