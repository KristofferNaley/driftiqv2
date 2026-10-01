"use client";

import type { ReactNode } from "react";
import { HELSE_MERKE, mndKort, mndLang, type Helse } from "@/lib/statistikkregler";
import type { Punkt } from "./grafer";

/** Byggeklossene fanene deler. Klassene har `pf-st-`-prefiks (Statistikk i panelet). */

export const tall = (n: number) => Math.round(n).toLocaleString("nb-NO");
export const kr = (n: number) => `${tall(n)} kr`;
/** Aksen på inntektsgrafen: «40k» i stedet for «40 000 kr». */
export const krKort = (n: number) => (n >= 1000 ? `${tall(n / 1000)}k` : tall(n));
export const desimal = (n: number) =>
  n.toLocaleString("nb-NO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Månedene som punkter til grafene. Aksen får årstall når serien krysser et årsskifte. */
export function punkter(maaneder: string[], verdier: Array<number | null>, under?: (i: number) => string | undefined): Punkt[] {
  const flereAar = maaneder.length > 0 && maaneder[0]!.slice(0, 4) !== maaneder[maaneder.length - 1]!.slice(0, 4);
  return maaneder.map((m, i) => ({
    kort: mndKort(m, flereAar && (i === 0 || m.endsWith("-01"))),
    lang: mndLang(m),
    verdi: verdier[i] ?? null,
    under: under?.(i),
  }));
}

/** «Navn, Navn og Navn». Få kunder gir navn, ikke prosenter. */
export function navneliste(navn: string[]): string {
  if (navn.length <= 1) return navn.join("");
  return `${navn.slice(0, -1).join(", ")} og ${navn[navn.length - 1]}`;
}

export function Sporsmal({ sporsmal, children }: { sporsmal: string; children?: ReactNode }) {
  return (
    <p className="pf-st-sporsmal">
      <b>{sporsmal}</b> {children}
    </p>
  );
}

export function Kpi({ etikett, verdi, under }: { etikett: string; verdi: ReactNode; under: ReactNode }) {
  return (
    <div className="pf-kpi">
      <div className="pf-kpi-etikett">{etikett}</div>
      <div className="pf-st-kpi-verdi">{verdi}</div>
      <div className="pf-under">{under}</div>
    </div>
  );
}

export function Kort({ tittel, hoyre, children }: { tittel: string; hoyre?: ReactNode; children: ReactNode }) {
  return (
    <div className="pf-kort">
      <div className="pf-kort-hode">
        <span>{tittel}</span>
        {hoyre && <span className="pf-under">{hoyre}</span>}
      </div>
      <div className="pf-kort-kropp">{children}</div>
    </div>
  );
}

/** Tom visning som forklarer hva som fyller den — aldri en tom graf med 0 langs aksen. */
export function TomVisning({ tittel, forklaring }: { tittel: string; forklaring: string }) {
  return (
    <div className="pf-st-tom">
      <b>{tittel}</b>
      <span>{forklaring}</span>
    </div>
  );
}

export function HelseMerke({ helse }: { helse: Helse }) {
  return <span className={`badge ${HELSE_MERKE[helse]}`}>{helse}</span>;
}

/** «I dag», «I går», «12 dager siden», eller «Aldri». */
export function sidenTekst(iso: string | null, naa = Date.now()): string {
  if (!iso) return "Aldri";
  const d = Math.floor((naa - new Date(iso).getTime()) / 86_400_000);
  if (d <= 0) return "I dag";
  if (d === 1) return "I går";
  return `${d} dager siden`;
}

/** «2026-11-15» → «15.11.2026». */
export const datoTekst = (iso: string) => iso.split("-").reverse().join(".");
