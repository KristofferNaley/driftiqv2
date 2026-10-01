import { plattformRute } from "@/lib/api";
import { hentSupport, lesFilter } from "@/lib/statistikk";

/** Statistikk: «Holder vi det vi lover?» — `?periode=3m|12m|alt&demo=1`, samme filter som resten av siden. */
export const GET = plattformRute({
  nivaa: "plattformadmin",
  handler: ({ db, req }) => hentSupport(db, lesFilter(req.url)),
});
