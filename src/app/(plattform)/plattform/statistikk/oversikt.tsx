"use client";

import { FORNYELSE_MANEDER, type Oversikt } from "@/lib/statistikkregler";
import { datoTekst, HelseMerke, kr, krKort, Kort, Kpi, navneliste, punkter, tall, TomVisning } from "./deler";
import { Linjegraf } from "./grafer";

/** Fane 1: «Vokser forretningen?» Inntekt er AVTALT pris (låste avtalepriser), ikke listepris. */
export function OversiktFane({ data, periodeTekst }: { data: Oversikt; periodeTekst: string }) {
  const endring = data.inntektNaa - data.inntektVedStart;
  const harInntekt = data.inntektPerMnd.some((v) => v > 0);
  const snittPerAndel = data.andelerBetalende > 0 ? data.arssumBetalende / data.andelerBetalende : null;

  return (
    <>
      <div className="pf-kpi-grid">
        <Kpi
          etikett="Avtalt årlig inntekt"
          verdi={kr(data.inntektNaa)}
          under={
            !harInntekt ? (
              "Ingen avtaler med pris ennå"
            ) : endring === 0 ? (
              `Uendret ${periodeTekst}`
            ) : (
              <>
                <span className={endring > 0 ? "pf-st-opp" : "pf-st-ned"}>
                  {endring > 0 ? "+" : "−"}
                  {kr(Math.abs(endring))}
                </span>{" "}
                {periodeTekst}
              </>
            )
          }
        />
        <Kpi
          etikett="Betalende kunder"
          verdi={tall(data.betalende.length)}
          under={
            [
              data.pilot.length ? `${data.pilot.length} på pilot (${navneliste(data.pilot)})` : "Ingen på pilot",
              data.demo.length ? `${data.demo.length} demo` : null,
            ]
              .filter(Boolean)
              .join(", ")
          }
        />
        <Kpi
          etikett="Andeler under forvaltning"
          verdi={tall(data.andeler)}
          under={snittPerAndel === null ? "Snitt per andel krever en betalende kunde" : `Snitt ${kr(snittPerAndel)} per andel hos betalende`}
        />
        <Kpi
          etikett="Trenger oppfølging"
          verdi={tall(data.oppfolging.length)}
          under={data.oppfolging.length ? navneliste(data.oppfolging.map((o) => o.navn)) : "Ingen kunder å følge opp"}
        />
      </div>

      <div className="pf-st-grid2">
        <Kort tittel="Avtalt årlig inntekt" hoyre="Låste avtalepriser ved månedsslutt">
          {harInntekt ? (
            <Linjegraf
              punkter={punkter(data.maaneder, data.inntektPerMnd)}
              format={kr}
              akseformat={krKort}
              tittel="Avtalt årlig inntekt per måned"
              enhet="Avtalt årlig inntekt"
            />
          ) : (
            <TomVisning
              tittel="Ingen inntekt å vise ennå"
              forklaring="Grafen fylles når en kunde i utvalget har en avtale med pris over 0 kr. Avtalen registreres under Kunder, fanen Abonnement."
            />
          )}
        </Kort>

        <Kort tittel={`Fornyelser neste ${FORNYELSE_MANEDER} måneder`}>
          {data.fornyelser.length ? (
            <>
              <ul className="pf-st-liste">
                {data.fornyelser.map((f) => (
                  <li key={f.id}>
                    <span>
                      <b>{f.navn}</b>
                      <span className="pf-under">
                        {datoTekst(f.dato)} · {f.arssum === null ? "Ingen avtalt pris" : kr(f.arssum)}
                      </span>
                    </span>
                    <HelseMerke helse={f.helse} />
                  </li>
                ))}
              </ul>
              <p className="pf-dempet">En fornyelse med «Følg med» eller «I faresonen» bør tas før datoen.</p>
            </>
          ) : (
            <TomVisning
              tittel="Ingen fornyelser de neste månedene"
              forklaring="Lista fylles når en avtale har fornyelsesdato. Den settes på kunden, fanen Abonnement, under «Neste fornyelse»."
            />
          )}
        </Kort>
      </div>
    </>
  );
}

export function oversiktCsv(d: Oversikt): string[][] {
  return [
    ["Måned", "Avtalt årlig inntekt (kr)"],
    ...d.maaneder.map((m, i) => [m, String(d.inntektPerMnd[i] ?? 0)]),
    [],
    ["Fornyelse", "Kunde", "Årlig beløp (kr)", "Helse"],
    ...d.fornyelser.map((f) => [f.dato, f.navn, f.arssum === null ? "" : String(f.arssum), f.helse]),
  ];
}
