"use client";

import { BRUKT_DAGER, type Produktbruk } from "@/lib/statistikkregler";
import { Kort, navneliste, punkter, tall, TomVisning } from "./deler";
import { Linjegraf } from "./grafer";

/**
 * Fane 4: «Hvilke moduler brukes faktisk?» En modul som er slått på men ikke brukt, er den
 * kunden stryker først ved fornyelse — derfor står navnene på dem som ikke bruker den.
 */
export function ProduktbrukFane({ data }: { data: Produktbruk }) {
  const synlige = data.moduler.filter((m) => m.pa > 0);
  const harRegistreringer = data.registreringerPerMnd.some((n) => n > 0);

  return (
    <div className="pf-st-grid2 like">
      <Kort tittel={`Slått på mot brukt siste ${BRUKT_DAGER} dager`}>
        {synlige.length ? (
          <>
            <div className="pf-st-tegnforklaring">
              <span><i className="brukt" />Brukt</span>
              <span><i className="pa" />Slått på, ikke brukt</span>
            </div>
            {synlige.map((m) => (
              <div key={m.nokkel}>
                <div className="pf-st-stolperad">
                  <span className="lbl">{m.etikett}</span>
                  <span className="spor">
                    <span className="skygge" style={{ width: `${(m.pa / Math.max(data.kunder, 1)) * 100}%` }} />
                    <span className="fyll" style={{ width: `${(m.brukt / Math.max(data.kunder, 1)) * 100}%` }} />
                  </span>
                  <span className="verdi">
                    <b>{m.brukt}</b> av {m.pa}
                    {m.ubrukt.length > 0 && <span className="badge warn pf-st-ubrukt">{m.ubrukt.length} ubrukt</span>}
                  </span>
                </div>
                {m.ubrukt.length > 0 && <p className="pf-st-ubrukt-navn">Ikke brukt hos {navneliste(m.ubrukt)}</p>}
              </div>
            ))}
            <p className="pf-dempet">
              Full bredde er alle {data.kunder} {data.kunder === 1 ? "kunde" : "kunder"} i utvalget. Brukt betyr minst
              én registrering i modulen. Bare antall, aldri innhold.
            </p>
          </>
        ) : (
          <TomVisning
            tittel="Ingen moduler å vise"
            forklaring="Fylles når kunder i utvalget har moduler slått på. Slå på demo- og testkunder for å se demokundene."
          />
        )}
      </Kort>

      <div className="pf-kolonne">
        <Kort tittel="Registreringer per måned" hoyre="Alle kunder i utvalget">
          {harRegistreringer ? (
            <Linjegraf
              punkter={punkter(data.maaneder, data.registreringerPerMnd)}
              format={tall}
              tittel="Registreringer per måned"
              enhet="Registreringer"
              hoyde={200}
            />
          ) : (
            <TomVisning
              tittel="Ingen registreringer i perioden"
              forklaring="Teller nye avvik, utkvitteringer, driftslogg, kontrakter, dokumenter og annet kundene registrerer i modulene."
            />
          )}
        </Kort>

        <Kort tittel="AI-rådgiver" hoyre="I perioden">
          <ul className="pf-st-liste">
            <li>Spørsmål besvart<span className="pf-st-hoyretall">{tall(data.ai.sporsmal)}</span></li>
            <li>Tokens brukt<span className="pf-st-hoyretall">{tall(data.ai.tokens)}</span></li>
            <li>
              Kunder med modulen på
              <span className="pf-st-hoyretall">
                {data.ai.kunderMedModul} av {data.kunder}
              </span>
            </li>
          </ul>
          {/* Tokens, ikke kroner: prisen per token endres, og et lagret kronebeløp ville vært
              feil dagen etter. */}
          <p className="pf-dempet">Vist i tokens og ikke kroner, fordi prisen per token endres.</p>
        </Kort>
      </div>
    </div>
  );
}

export function produktbrukCsv(d: Produktbruk): string[][] {
  return [
    ["Modul", "Slått på", `Brukt siste ${BRUKT_DAGER} dager`, "Ikke brukt hos"],
    ...d.moduler.map((m) => [m.etikett, String(m.pa), String(m.brukt), m.ubrukt.join(", ")]),
    [],
    ["Måned", "Registreringer"],
    ...d.maaneder.map((m, i) => [m, String(d.registreringerPerMnd[i] ?? 0)]),
    [],
    ["AI-rådgiver", "Verdi"],
    ["Spørsmål besvart", String(d.ai.sporsmal)],
    ["Tokens brukt", String(d.ai.tokens)],
    ["Kunder med modulen på", String(d.ai.kunderMedModul)],
  ];
}
