"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Bryter } from "@/components/skjema";
import { api } from "@/lib/klient";
import {
  erFane,
  erPeriode,
  FANER,
  PERIODER,
  STANDARD_PERIODE,
  type Fane,
  type Filter,
} from "@/lib/statistikkregler";
import { Ramme } from "../ramme";
import { Sporsmal } from "./deler";
import { KundehelseFane, kundehelseCsv } from "./kundehelse";
import { OversiktFane, oversiktCsv } from "./oversikt";
import { ProduktbrukFane, produktbrukCsv } from "./produktbruk";
import { SalgFane, salgCsv } from "./salg";
import { SupportFane, supportCsv } from "./support";

/**
 * Statistikk — fem faner, ett spørsmål hver (BL-182, mockup i backlog-kortet).
 *
 * Perioden og demobryteren gjelder ALT på siden: de sendes til hvert endepunkt og filtreres
 * i SQL-en (`lib/statistikk.ts`). Før dette fulgte nøkkeltallene bryteren mens grafene alltid
 * holdt demo utenfor.
 *
 * Valgene ligger i URL-en (`?fane=salg&periode=3m&demo=1`), så en lenke viser det samme.
 * URL-en leses fra `window.location` etter montering og skrives med `replaceState` —
 * `useSearchParams()` ville tvunget hele treet til klientrendring (CLAUDE.md, Next-feller).
 */

const PERIODE_TEKST: Record<Filter["periode"], string> = {
  "3m": "siste 3 mnd",
  "12m": "siste 12 mnd",
  alt: "i hele perioden",
};

/** Semikolon og BOM — kombinasjonen norsk Excel åpner riktig (samme som leads-eksporten). */
function lastNedCsv(filnavn: string, rader: string[][]) {
  const felt = (v: string) => `"${v.replaceAll('"', '""')}"`;
  const tekst = "﻿" + rader.map((r) => r.map(felt).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([tekst], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filnavn;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Fanene: visning og CSV per fane. Svaret fra endepunktet er typet i `statistikkregler.ts`;
 * registeret vet bare at det er fanens egen form.
 */
type Visning = {
  vis: (data: never, periodeTekst: string) => ReactNode;
  csv: (data: never) => string[][];
};
const VISNINGER: Partial<Record<Fane, Visning>> = {
  oversikt: { vis: (d, p) => <OversiktFane data={d} periodeTekst={p} />, csv: oversiktCsv },
  kundehelse: { vis: (d) => <KundehelseFane data={d} />, csv: kundehelseCsv },
  salg: { vis: (d) => <SalgFane data={d} />, csv: salgCsv },
  produktbruk: { vis: (d) => <ProduktbrukFane data={d} />, csv: produktbrukCsv },
  support: { vis: (d) => <SupportFane data={d} />, csv: supportCsv },
};
const SYNLIGE = FANER.filter((f) => VISNINGER[f.nokkel]);

export default function Statistikk() {
  const [fane, setFane] = useState<Fane>("oversikt");
  const [filter, setFilter] = useState<Filter>({ periode: STANDARD_PERIODE, medDemo: false });
  const [lest, setLest] = useState(false);
  const [data, setData] = useState<{ nokkel: string; data: unknown } | null>(null);
  const [feil, setFeil] = useState<string | null>(null);

  // URL → tilstand, én gang etter montering.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const f = q.get("fane");
    const p = q.get("periode");
    if (erFane(f) && VISNINGER[f]) setFane(f);
    setFilter({ periode: erPeriode(p) ? p : STANDARD_PERIODE, medDemo: q.get("demo") === "1" });
    setLest(true);
  }, []);

  // Tilstand → URL og data.
  const nokkel = `${fane}|${filter.periode}|${filter.medDemo ? 1 : 0}`;
  useEffect(() => {
    if (!lest) return;
    const q = new URLSearchParams({ fane, periode: filter.periode });
    if (filter.medDemo) q.set("demo", "1");
    window.history.replaceState(null, "", `${window.location.pathname}?${q}`);

    let avbrutt = false;
    setFeil(null);
    api
      .hent<unknown>(`/plattform/statistikk/${fane}?periode=${filter.periode}&demo=${filter.medDemo ? 1 : 0}`)
      .then((d) => {
        if (!avbrutt) setData({ nokkel, data: d });
      })
      .catch((e) => {
        if (!avbrutt) setFeil(e instanceof Error ? e.message : "Kunne ikke hente statistikken");
      });
    return () => {
      avbrutt = true;
    };
  }, [lest, fane, filter, nokkel]);

  const aktuell = data?.nokkel === nokkel ? data.data : null;
  const valgtFane = FANER.find((f) => f.nokkel === fane)!;
  const visning = VISNINGER[fane]!;

  function eksporter() {
    if (!aktuell) return;
    const rader = visning.csv(aktuell as never);
    const demo = filter.medDemo ? "-med-demo" : "";
    lastNedCsv(`statistikk-${fane}-${filter.periode}${demo}.csv`, rader);
  }

  return (
    <Ramme tittel="Statistikk">
      <div className="pf-st-filter">
        <div className="pf-st-segment" role="group" aria-label="Periode">
          {PERIODER.map((p) => (
            <button
              key={p.nokkel}
              type="button"
              aria-pressed={filter.periode === p.nokkel}
              onClick={() => setFilter((f) => ({ ...f, periode: p.nokkel }))}
            >
              {p.etikett}
            </button>
          ))}
        </div>
        <div className="pf-st-demo">
          <Bryter
            etikett="Ta med demo- og testkunder"
            verdi={filter.medDemo}
            onEndre={(v) => setFilter((f) => ({ ...f, medDemo: v }))}
          />
        </div>
        <button type="button" className="btn btn-ghost pf-st-eksport" disabled={!aktuell} onClick={eksporter}>
          Eksporter CSV
        </button>
      </div>

      <div className="pf-faner" role="tablist" aria-label="Statistikk">
        {SYNLIGE.map((f) => (
          <button
            key={f.nokkel}
            type="button"
            role="tab"
            aria-selected={fane === f.nokkel}
            className={`pf-fane${fane === f.nokkel ? " valgt" : ""}`}
            onClick={() => setFane(f.nokkel)}
          >
            {f.etikett}
          </button>
        ))}
      </div>

      <Sporsmal sporsmal={valgtFane.sporsmal}>
        {filter.medDemo ? "Demo- og testkunder er med." : "Demo- og testkunder er holdt utenfor."}
      </Sporsmal>

      {feil && <div className="feilmelding">{feil}</div>}
      {!aktuell
        ? !feil && <p className="pf-dempet">Henter …</p>
        : visning.vis(aktuell as never, PERIODE_TEKST[filter.periode])}
    </Ramme>
  );
}
