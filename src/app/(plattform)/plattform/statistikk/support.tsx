"use client";

import Link from "next/link";
import { fmNr } from "@/lib/idag";
import { TYPE_ETIKETT } from "@/lib/feilmeldingtyper";
import { SVAR_SENEST_KL, SVARTID_MAL, type Support } from "@/lib/statistikkregler";
import { desimal, Kort, Kpi, punkter, tall, TomVisning } from "./deler";
import { Stolpegraf } from "./grafer";

const dager = (n: number) => `${n} ${n === 1 ? "dag" : "dager"}`;
const arbeidsdager = (n: number) => `${desimal(n)} ${n === 1 ? "arbeidsdag" : "arbeidsdager"}`;

/** Fane 5: «Holder vi det vi lover?» Målet er svar samme arbeidsdag. */
export function SupportFane({ data }: { data: Support }) {
  const harSvartider = data.svartidPerMnd.some((m) => m.snitt !== null);
  const innenfor = data.snittSvartid !== null && data.snittSvartid <= SVARTID_MAL;

  return (
    <>
      <div className="pf-kpi-grid">
        <Kpi etikett="Innmeldinger" verdi={tall(data.innmeldinger)} under="i perioden" />
        <Kpi
          etikett="Åpne nå"
          verdi={tall(data.apne)}
          under={data.eldsteApneDager === null ? "Ingen åpne saker" : `Eldste har ventet ${dager(data.eldsteApneDager)}`}
        />
        <Kpi
          etikett="Snitt svartid"
          verdi={data.snittSvartid === null ? "Ingen svar" : arbeidsdager(data.snittSvartid)}
          under={
            data.snittSvartid === null ? (
              "Ingen besvarte saker i perioden"
            ) : (
              <>
                <span className={innenfor ? "pf-st-opp" : "pf-st-ned"}>{innenfor ? "Innenfor målet" : "Over målet"}</span>
                {` · ${data.besvarte} ${data.besvarte === 1 ? "sak" : "saker"}`}
              </>
            )
          }
        />
        <Kpi
          etikett="Per betalende kunde"
          verdi={data.betalende === 0 ? "Ingen betalende" : desimal(data.innmeldinger / data.betalende)}
          under={data.betalende === 0 ? "Krever minst én betalende kunde" : `innmeldinger i perioden, ${data.betalende} betalende`}
        />
      </div>

      <div className="pf-st-grid2">
        <Kort tittel="Snitt svartid per måned" hoyre="Arbeidsdager">
          {harSvartider ? (
            <Stolpegraf
              punkter={punkter(
                data.maaneder,
                data.svartidPerMnd.map((m) => m.snitt),
                (i) => `${data.svartidPerMnd[i]!.antall} ${data.svartidPerMnd[i]!.antall === 1 ? "sak" : "saker"}`,
              )}
              format={desimal}
              tittel="Snitt svartid per måned i arbeidsdager"
              enhet="Snitt svartid, arbeidsdager"
              mal={{ verdi: SVARTID_MAL, etikett: "Mål: samme arbeidsdag" }}
              overMal
            />
          ) : (
            <TomVisning
              tittel="Ingen besvarte saker i perioden"
              forklaring="Grafen fylles når innmeldinger fra kunder i utvalget får svar. Interne notater teller ikke som svar."
            />
          )}
          <p className="pf-dempet">
            Svar samme arbeidsdag teller som 1. Innmeldinger etter kl. {SVAR_SENEST_KL} eller i helga har
            frist neste arbeidsdag.
          </p>
        </Kort>

        <Kort tittel="Åpne saker, eldst først">
          {data.apneSaker.length ? (
            <ul className="pf-st-liste">
              {data.apneSaker.map((s) => (
                <li key={s.id}>
                  <span style={{ minWidth: 0 }}>
                    <Link href={`/plattform/saker?apen=${s.id}`} className="pf-navn-lenke">
                      {fmNr(s.nummer)}
                    </Link>{" "}
                    {s.beskrivelse}
                    <span className="pf-under">
                      {TYPE_ETIKETT[s.type] ?? s.type} · {s.kunde}
                    </span>
                  </span>
                  <span className="pf-st-hoyretall">{dager(s.dager)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <TomVisning tittel="Ingen åpne saker" forklaring="Innmeldinger som ikke er løst, vises her med den eldste øverst." />
          )}
        </Kort>
      </div>
    </>
  );
}

export function supportCsv(d: Support): string[][] {
  return [
    ["Måned", "Snitt svartid (arbeidsdager)", "Besvarte saker"],
    ...d.svartidPerMnd.map((m) => [m.mnd, m.snitt === null ? "" : String(m.snitt), String(m.antall)]),
    [],
    ["Sak", "Type", "Kunde", "Dager åpen"],
    ...d.apneSaker.map((s) => [fmNr(s.nummer), TYPE_ETIKETT[s.type] ?? s.type, s.kunde, String(s.dager)]),
  ];
}
