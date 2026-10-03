/**
 * «Sensitiv sak» (BL-185): merking og antallet skjulte. Synligheten håndheves i RLS
 * (`src/db/rls/tilgang.ts`); her er bare skrivingen og loggføringen.
 *
 * Den som merker, må selv ha «Ser sensitive» i modulen — rettigheten `<modul>.sensitiv_merk`
 * krever det, og policyens WITH CHECK stopper resten. En sak man ikke ser, finnes ikke
 * (404), også når man prøver å fjerne merkingen.
 *
 * Hendelsesloggen får sakstypen og id-en/nummeret, ikke tittelen: loggen leses også av
 * plattformadmin i support-modus, som ikke skal se sensitive saker.
 */

import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { deviations } from "../db/schema/avvik";
import { documents } from "../db/schema/dokumenter";
import { logEntries } from "../db/schema/driftslogg";
import { hazards, hmsEvaluations, safetyRounds } from "../db/schema/internkontroll";
import { contracts } from "../db/schema/kontrakter";
import { supplierInvoices } from "../db/schema/okonomi";
import type { Aktor } from "./aktor";
import { ikkeFunnet } from "./api";
import { loggHendelse } from "./hendelser";
import type { Tilgangsmodul } from "./rettigheter";

export const sensitivInn = z.object({ sensitiv: z.boolean() });

/** Sakstypene som kan merkes, med tabell, modul og ordet hendelsesloggen bruker. */
const SAKSTYPER = {
  avvik: { tabell: deviations, modul: "avvik", ord: "avvik" },
  logglinje: { tabell: logEntries, modul: "driftslogg", ord: "logglinje" },
  risiko: { tabell: hazards, modul: "internkontroll", ord: "risiko" },
  vernerunde: { tabell: safetyRounds, modul: "internkontroll", ord: "vernerunde" },
  evaluering: { tabell: hmsEvaluations, modul: "internkontroll", ord: "evaluering" },
  kontrakt: { tabell: contracts, modul: "kontrakter", ord: "kontrakt" },
  dokument: { tabell: documents, modul: "dokumentarkiv", ord: "dokument" },
  faktura: { tabell: supplierInvoices, modul: "okonomi", ord: "leverandørfaktura" },
} as const;

export type Sakstype = keyof typeof SAKSTYPER;

export async function settSensitiv(
  db: Db,
  orgId: string,
  type: Sakstype,
  id: string,
  sensitiv: boolean,
  av: Aktor,
) {
  const { tabell, modul, ord } = SAKSTYPER[type];
  const [rad] = await db
    .update(tabell)
    .set({
      sensitive: sensitiv,
      sensitiveSetBy: sensitiv ? av.navn : null,
      sensitiveSetByUserId: sensitiv ? av.brukerId : null,
      sensitiveSetAt: sensitiv ? new Date() : null,
    })
    .where(and(eq(tabell.id, id), eq(tabell.orgId, orgId)))
    .returning({ id: tabell.id });
  if (!rad) throw ikkeFunnet("Saken");

  const nummer = type === "avvik" ? await avviksnummer(db, id) : null;
  await loggHendelse(db, orgId, av, {
    modul,
    entitet: type,
    entitetId: id,
    hendelse: sensitiv
      ? `Merket ${ord}${nummer ? ` #${nummer}` : ""} som sensitiv`
      : `Fjernet sensitiv-merkingen på ${ord}${nummer ? ` #${nummer}` : ""}`,
  });
  return { id, sensitiv };
}

async function avviksnummer(db: Db, id: string): Promise<number | null> {
  const [r] = await db
    .select({ n: deviations.number })
    .from(deviations)
    .where(eq(deviations.id, id))
    .limit(1);
  return r?.n ?? null;
}

/** Tabellene med sensitive saker per modul — det «N saker er skjult» teller over. */
const TABELLER_PER_MODUL: Partial<Record<Tilgangsmodul, readonly string[]>> = {
  avvik: ["deviations"],
  driftslogg: ["log_entries"],
  internkontroll: ["hazards", "safety_rounds", "hms_evaluations"],
  kontrakter: ["contracts"],
  dokumentarkiv: ["documents"],
  okonomi: ["supplier_invoices"],
};

/**
 * Hvor mange sensitive saker i modulen den innloggede IKKE ser. Bare et tall — RLS-funksjonen
 * `rls_skjulte_sensitive` teller som tabelleier og gir aldri ut tittel eller innhold. 0 for
 * den som ser dem, og for den som ikke har modulen i det hele tatt.
 */
export async function skjulteSensitive(db: Db, modul: Tilgangsmodul): Promise<number> {
  let sum = 0;
  for (const tabell of TABELLER_PER_MODUL[modul] ?? []) {
    const r = await db.execute<{ n: number }>(sql`SELECT rls_skjulte_sensitive(${tabell}) AS n`);
    sum += Number(r.rows[0]?.n ?? 0);
  }
  return sum;
}
