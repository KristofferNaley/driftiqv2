import { plattformRute } from "@/lib/api";
import { hentOversikt, lesFilter } from "@/lib/statistikk";

/** Statistikk: «Vokser forretningen?» — `?periode=3m|12m|alt&demo=1`, samme filter som resten av siden. */
export const GET = plattformRute({
  nivaa: "plattformadmin",
  handler: ({ db, req }) => hentOversikt(db, lesFilter(req.url)),
});
