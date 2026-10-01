"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  AKTIVITET_FALL_ANDEL,
  HELSE_RANG,
  INNLOGGING_FARE_DAGER,
  INNLOGGING_VARSEL_DAGER,
  type Kundehelse,
  type KundeRad,
} from "@/lib/statistikkregler";
import { HelseMerke, kr, punkter, sidenTekst, TomVisning } from "./deler";
import { Sparklinje } from "./grafer";

type Kolonne = "navn" | "helse" | "andeler" | "arssum" | "onboarding" | "sistAktiv";

const NOKKEL: Record<Kolonne, (k: KundeRad) => number | string> = {
  navn: (k) => k.navn.toLocaleLowerCase("nb"),
  helse: (k) => HELSE_RANG[k.helse],
  andeler: (k) => k.andeler ?? -1,
  arssum: (k) => k.arssum ?? -1,
  onboarding: (k) => k.onboarding,
  // Aldri innlogget sorteres som lengst siden.
  sistAktiv: (k) => (k.sistAktiv ? -new Date(k.sistAktiv).getTime() : Number.MAX_SAFE_INTEGER),
};

const andelProsent = Math.round(AKTIVITET_FALL_ANDEL * 100);

/** Fane 2: «Hvilke kunder står i fare for å slutte?» — én rad per kunde, de som trenger deg først. */
export function KundehelseFane({ data }: { data: Kundehelse }) {
  const [sortering, setSortering] = useState<{ kolonne: Kolonne; stigende: boolean }>({
    kolonne: "helse",
    stigende: true,
  });

  const rader = useMemo(() => {
    const f = NOKKEL[sortering.kolonne];
    return [...data.kunder].sort((a, b) => {
      const x = f(a);
      const y = f(b);
      const r = x < y ? -1 : x > y ? 1 : a.navn.localeCompare(b.navn, "nb");
      return sortering.stigende ? r : -r;
    });
  }, [data.kunder, sortering]);

  const hode = (kolonne: Kolonne, etikett: string, tall = false) => {
    const valgt = sortering.kolonne === kolonne;
    return (
      <th
        className={tall ? "tall" : undefined}
        aria-sort={valgt ? (sortering.stigende ? "ascending" : "descending") : "none"}
      >
        <button
          type="button"
          className="pf-st-sorter"
          onClick={() => setSortering({ kolonne, stigende: valgt ? !sortering.stigende : true })}
        >
          {etikett}
          {valgt ? (sortering.stigende ? " ↑" : " ↓") : ""}
        </button>
      </th>
    );
  };

  return (
    <>
      {data.kunder.length === 0 ? (
        <TomVisning
          tittel="Ingen kunder i utvalget"
          forklaring="Tabellen fylles med aktive kunder. Slå på «Ta med demo- og testkunder» for å se demokundene."
        />
      ) : (
        <div className="pf-kort">
          <div className="pf-st-tabellramme">
            <table className="pf-st-tabell">
              <thead>
                <tr>
                  {hode("navn", "Kunde")}
                  {hode("helse", "Helse")}
                  <th>Hvorfor</th>
                  {hode("andeler", "Andeler", true)}
                  {hode("arssum", "Årlig beløp", true)}
                  {hode("onboarding", "Onboarding")}
                  {hode("sistAktiv", "Sist aktiv")}
                  <th>Aktivitet, 12 mnd</th>
                </tr>
              </thead>
              <tbody>
                {rader.map((k) => (
                  <tr key={k.id}>
                    <td>
                      <Link href={`/plattform/kunder/${k.id}`} className="pf-navn-lenke">
                        {k.navn}
                      </Link>
                      <span className="pf-under">{k.status}</span>
                    </td>
                    <td>
                      <HelseMerke helse={k.helse} />
                    </td>
                    <td className="pf-st-hvorfor">
                      {k.varsler.length ? k.varsler.join(". ") : <span className="pf-dempet">Ingen varsler</span>}
                    </td>
                    <td className="tall">{k.andeler ?? <span className="pf-ikke-satt">Ikke satt</span>}</td>
                    <td className="tall">{k.arssum === null ? <span className="pf-ikke-satt">Ingen avtale</span> : kr(k.arssum)}</td>
                    <td>
                      <span className="pf-st-meter" aria-hidden>
                        <span style={{ width: `${k.onboarding}%` }} />
                      </span>
                      <span className="pf-dempet"> {k.onboarding} %</span>
                    </td>
                    <td className={k.sistAktiv ? undefined : "pf-ikke-satt"}>{sidenTekst(k.sistAktiv)}</td>
                    <td>
                      <Sparklinje punkter={punkter(k.aktivitet.map((a) => a.mnd), k.aktivitet.map((a) => a.n))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="pf-kort">
        <div className="pf-kort-kropp pf-st-regler">
          <b>Slik settes helse</b>
          <div className="pf-st-regelrad">
            <span><HelseMerke helse="God" /> ingen varsler</span>
            <span><HelseMerke helse="Følg med" /> ett varsel</span>
            <span>
              <HelseMerke helse="I faresonen" /> to varsler, eller ingen innlogging på {INNLOGGING_FARE_DAGER} dager
            </span>
          </div>
          <p className="pf-dempet">
            Varsler: ingen i styret har logget inn på {INNLOGGING_VARSEL_DAGER} dager; registreringene
            siste 3 måneder er under {andelProsent} % av de 3 månedene før; pilot med onboarding under
            100 %. Grensene tar høyde for at mange styrer bruker DriftIQ én til to ganger i måneden.
            Plattformbrukere og agentkontoer teller ikke som innlogging. Aktivitet er antall
            registreringer i modulene, aldri innholdet. Demokunder får ikke helse.
          </p>
        </div>
      </div>
    </>
  );
}

export function kundehelseCsv(d: Kundehelse): string[][] {
  return [
    ["Kunde", "Status", "Helse", "Hvorfor", "Andeler", "Årlig beløp", "Onboarding %", "Sist aktiv", "Registreringer 12 mnd"],
    ...d.kunder.map((k) => [
      k.navn,
      k.status,
      k.helse,
      k.varsler.join(". "),
      k.andeler === null ? "" : String(k.andeler),
      k.arssum === null ? "" : String(k.arssum),
      String(k.onboarding),
      k.sistAktiv ? k.sistAktiv.slice(0, 10) : "Aldri",
      String(k.aktivitet.reduce((n, a) => n + a.n, 0)),
    ]),
  ];
}
