import { plattformRute } from "@/lib/api";
import { hentKundehelse, lesFilter } from "@/lib/statistikk";

/** Statistikk: «Hvilke kunder står i fare for å slutte?» — `?periode=3m|12m|alt&demo=1`, samme filter som resten av siden. */
export const GET = plattformRute({
  nivaa: "plattformadmin",
  handler: ({ db, req }) => hentKundehelse(db, lesFilter(req.url)),
});
