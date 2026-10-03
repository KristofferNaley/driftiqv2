import { orgRute, ugyldig } from "@/lib/api";
import { TILGANGSMODULER, type Tilgangsmodul } from "@/lib/rettigheter";
import { skjulteSensitive } from "@/lib/sensitiv";

/**
 * «N saker er skjult fordi de er sensitive» — bare antallet, aldri titler (BL-185). `org.se`
 * fordi svaret er 0 for den som ikke har modulen; RLS-funksjonen avgjør resten.
 */
export const GET = orgRute<{ modul: string }>("org.se", {
  handler: async ({ db, params }) => {
    if (!(TILGANGSMODULER as readonly string[]).includes(params.modul)) throw ugyldig("Ukjent modul");
    return { skjulte: await skjulteSensitive(db, params.modul as Tilgangsmodul) };
  },
});
