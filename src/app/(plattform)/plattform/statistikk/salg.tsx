"use client";

import type { Salg } from "@/lib/statistikkregler";
import { desimal, Kort, TomVisning } from "./deler";

/**
 * Fane 3: «Hvor faller leadene av?» Trakten er stedet med prosenter — der er nevneren
 * leadene, ikke kundene, og den blir stor nok til å bety noe.
 */
export function SalgFane({ data }: { data: Salg }) {
  const forste = data.trakt[0]?.n ?? 0;

  return (
    <div className="pf-st-grid2 like">
      <Kort
        tittel="Fra lead til kunde"
        hoyre={forste ? `${data.trakt[data.trakt.length - 1]!.n} av ${forste} ble kunde` : undefined}
      >
        {forste ? (
          <>
            {data.trakt.map((t, i) => {
              const over = i > 0 ? data.trakt[i - 1]!.n : null;
              return (
                <div key={t.trinn} className="pf-st-stolperad">
                  <span className="lbl">{t.etikett}</span>
                  <span className="spor">
                    <span className="fyll" style={{ width: `${(t.n / forste) * 100}%` }} />
                  </span>
                  <span className="verdi">
                    <b>{t.n}</b>
                    {over ? ` · ${Math.round((t.n / over) * 100)} %` : ""}
                  </span>
                </div>
              );
            })}
            <p className="pf-dempet">
              Leads registrert i perioden, og hvor langt hver av dem kom. Prosenten er andelen fra
              trinnet over. En avslått lead teller i trinnene den nådde før avslaget.
            </p>
          </>
        ) : (
          <TomVisning
            tittel="Ingen leads i perioden"
            forklaring="Trakten fylles når leads kommer inn fra nettsiden eller legges inn manuelt under Leads."
          />
        )}
      </Kort>

      <Kort tittel="Tid i hvert trinn" hoyre="Median, dager">
        {data.tidITrinn.some((t) => t.medianDager !== null) ? (
          <>
            <ul className="pf-st-liste">
              {data.tidITrinn.map((t) => (
                <li key={t.fra}>
                  <span>
                    {t.fra} til {t.til.toLowerCase()}
                    <span className="pf-under">
                      {t.antall} {t.antall === 1 ? "lead" : "leads"}
                    </span>
                  </span>
                  <span className="pf-st-hoyretall">
                    {t.medianDager === null ? "Ingen data" : `${desimal(t.medianDager)} dager`}
                  </span>
                </li>
              ))}
            </ul>
            <p className="pf-dempet">Det lengste trinnet er der salget stopper opp.</p>
          </>
        ) : (
          <TomVisning
            tittel="Ingen overganger å måle"
            forklaring="Vises når minst én lead i perioden har gått videre ett trinn. Tidspunktet for hvert bytte lagres fra og med 01.10.2026."
          />
        )}
      </Kort>

      <Kort tittel="Hvor leadene kommer fra">
        {data.kilder.length ? (
          <ul className="pf-st-liste">
            {data.kilder.map((k) => (
              <li key={k.etikett}>
                <span className={k.nokkel === null ? "pf-ikke-satt" : undefined}>{k.etikett}</span>
                <span className="pf-st-hoyretall">
                  {k.leads} {k.leads === 1 ? "lead" : "leads"} · {k.kunder} {k.kunder === 1 ? "kunde" : "kunder"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <TomVisning tittel="Ingen leads i perioden" forklaring="Kilden settes på leaden under Leads. Leads fra nettsiden får den automatisk." />
        )}
      </Kort>

      <Kort tittel="Hvorfor de sa nei">
        {data.avslag.length ? (
          <ul className="pf-st-liste">
            {data.avslag.map((g) => (
              <li key={g.etikett}>
                <span className={g.nokkel === null ? "pf-ikke-satt" : undefined}>{g.etikett}</span>
                <span className="pf-st-hoyretall">{g.n}</span>
              </li>
            ))}
          </ul>
        ) : (
          <TomVisning
            tittel="Ingen avslåtte leads i perioden"
            forklaring="Vises når en lead avslås. Grunnen velges fra en fast liste i avslagsdialogen."
          />
        )}
      </Kort>

      <p className="pf-dempet pf-st-bred">Leads har ingen kunde ennå, og dermed ikke noe demoflagg. Demofilteret virker ikke på denne fanen.</p>
    </div>
  );
}

export function salgCsv(d: Salg): string[][] {
  return [
    ["Trinn", "Leads som kom minst hit"],
    ...d.trakt.map((t) => [t.etikett, String(t.n)]),
    [],
    ["Overgang", "Median dager", "Antall leads"],
    ...d.tidITrinn.map((t) => [`${t.fra} til ${t.til}`, t.medianDager === null ? "" : String(t.medianDager), String(t.antall)]),
    [],
    ["Kilde", "Leads", "Kunder"],
    ...d.kilder.map((k) => [k.etikett, String(k.leads), String(k.kunder)]),
    [],
    ["Avslagsgrunn", "Antall"],
    ...d.avslag.map((g) => [g.etikett, String(g.n)]),
  ];
}
