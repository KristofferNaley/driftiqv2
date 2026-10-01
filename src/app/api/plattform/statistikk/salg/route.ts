import { plattformRute } from "@/lib/api";
import { hentSalg, lesFilter } from "@/lib/statistikk";

/** Statistikk: «Hvor faller leadene av?» — `?periode=3m|12m|alt&demo=1`, samme filter som resten av siden. */
export const GET = plattformRute({
  nivaa: "plattformadmin",
  handler: ({ db, req }) => hentSalg(db, lesFilter(req.url)),
});
