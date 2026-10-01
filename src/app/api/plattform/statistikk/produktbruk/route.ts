import { plattformRute } from "@/lib/api";
import { hentProduktbruk, lesFilter } from "@/lib/statistikk";

/** Statistikk: «Hvilke moduler brukes faktisk?» — `?periode=3m|12m|alt&demo=1`, samme filter som resten av siden. */
export const GET = plattformRute({
  nivaa: "plattformadmin",
  handler: ({ db, req }) => hentProduktbruk(db, lesFilter(req.url)),
});
