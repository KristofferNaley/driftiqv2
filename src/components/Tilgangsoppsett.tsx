"use client";

import { useState } from "react";
import {
  ADMINMODULER,
  MODULNIVAER,
  MODULNIVA_ETIKETT,
  MODUL_ETIKETT,
  SENSITIVE_MODULER,
  beregnTilgang,
  oppsummer,
  rettigheterFor,
  tillater,
  type EffektivTilgang,
  type Modulnivaa,
  type Modultilgang,
  type Tilgangsmodul,
} from "@/lib/rettigheter";
import type { Moduloppsett } from "@/lib/klient";

/**
 * Tilgang per modul (BL-185): tabellen i brukermodalen og under Innstillinger ›
 * Tilgangsnivåer. Brukeren velger bare Ingen, Lese og Redigere. Klikk på modulnavnet viser
 * hva nivået gir i klartekst, aldri nøklene.
 *
 * Utregningen er `beregnTilgang` fra den importfrie `rettigheter.ts`, den samme serveren
 * bruker. Det som vises her, er altså det brukeren får.
 */

/** Gruppene i tabellen. Følger menyen, men med Leverandører og Økonomi under avtaler. */
export const TILGANG_GRUPPER: ReadonlyArray<{ navn: string; moduler: readonly Tilgangsmodul[] }> = [
  { navn: "Daglig drift", moduler: ["tasks", "avvik", "driftslogg", "ai_radgiver", "oppslagstavle"] },
  { navn: "Planlegging og HMS", moduler: ["arshjul", "vedlikehold", "internkontroll", "rutiner"] },
  { navn: "Arkiv og avtaler", moduler: ["kontrakter", "dokumentarkiv", "parkering", "leverandorer", "okonomi"] },
  { navn: "Administrasjon", moduler: ["brukere", "innstillinger", "fakturering"] },
];

const INGEN: Modultilgang = { nivaa: "ingen", serSensitive: false };

export function effektiv(
  kontoadmin: boolean,
  moduler: Moduloppsett,
  unntak: Moduloppsett = {},
): EffektivTilgang {
  return beregnTilgang({ niva: { kontoadmin, moduler }, unntak, iDag: "0000-01-01" })!;
}

const lik = (a?: Modultilgang, b?: Modultilgang) =>
  (a?.nivaa ?? "ingen") === (b?.nivaa ?? "ingen") &&
  (a?.serSensitive ?? false) === (b?.serSensitive ?? false);

/**
 * Tabellen. To bruksmåter:
 *
 * - **Bruker:** `grunn` er nivåets moduler, `unntak` brukerens avvik. Endres en modul til noe
 *   annet enn nivået, blir det et unntak; settes den tilbake, forsvinner unntaket.
 * - **Nivå:** `unntak` utelates og endringene går rett i `grunn` via `onGrunn`. `laast` for
 *   standardnivåene.
 */
export function Modultabell({
  kontoadmin,
  grunn,
  unntak,
  onUnntak,
  onGrunn,
  laast = false,
}: {
  kontoadmin: boolean;
  grunn: Moduloppsett;
  unntak?: Moduloppsett;
  onUnntak?: (u: Moduloppsett) => void;
  onGrunn?: (m: Moduloppsett) => void;
  laast?: boolean;
}) {
  const [apen, setApen] = useState<Tilgangsmodul | null>(null);
  const tilgang = effektiv(kontoadmin, grunn, unntak);
  const brukermodus = unntak !== undefined;

  function sett(modul: Tilgangsmodul, ny: Modultilgang) {
    // «Ser sensitive» kan ikke stå på uten minst Lese.
    const verdi = ny.nivaa === "ingen" ? { ...ny, serSensitive: false } : ny;
    if (brukermodus) {
      const neste = { ...unntak };
      if (lik(verdi, grunn[modul])) delete neste[modul];
      else neste[modul] = verdi;
      onUnntak?.(neste);
    } else {
      onGrunn?.({ ...grunn, [modul]: verdi });
    }
  }

  return (
    <div className="tg-tabell-ramme">
      <table className="tg-tabell">
        <thead>
          <tr>
            <th>Modul</th>
            <th>Tilgang</th>
            <th>Sensitive saker</th>
            {brukermodus && <th aria-label="Unntak" />}
          </tr>
        </thead>
        <tbody>
          {TILGANG_GRUPPER.map((g) => (
            <GruppeRader
              key={g.navn}
              gruppe={g}
              tilgang={tilgang}
              kontoadmin={kontoadmin}
              unntak={unntak}
              laast={laast}
              apen={apen}
              onApen={setApen}
              onSett={sett}
              onNullstill={(m) => {
                const neste = { ...unntak };
                delete neste[m];
                onUnntak?.(neste);
              }}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GruppeRader({
  gruppe,
  tilgang,
  kontoadmin,
  unntak,
  laast,
  apen,
  onApen,
  onSett,
  onNullstill,
}: {
  gruppe: (typeof TILGANG_GRUPPER)[number];
  tilgang: EffektivTilgang;
  kontoadmin: boolean;
  unntak?: Moduloppsett;
  laast: boolean;
  apen: Tilgangsmodul | null;
  onApen: (m: Tilgangsmodul | null) => void;
  onSett: (m: Tilgangsmodul, t: Modultilgang) => void;
  onNullstill: (m: Tilgangsmodul) => void;
}) {
  const brukermodus = unntak !== undefined;
  const kolonner = brukermodus ? 4 : 3;
  const erAdmin = gruppe.navn === "Administrasjon";
  return (
    <>
      <tr className="tg-gruppe">
        <td colSpan={kolonner}>
          {gruppe.navn}
          {erAdmin && !kontoadmin && <span className="tg-gruppe-merknad"> · bare med Kontoadmin</span>}
        </td>
      </tr>
      {gruppe.moduler.map((m) => {
        const t = tilgang.moduler[m] ?? INGEN;
        const adminRad = ADMINMODULER.has(m);
        const sperret = laast || adminRad;
        const harUnntak = brukermodus && !!unntak?.[m];
        return (
          <ModulRad
            key={m}
            modul={m}
            t={t}
            sperret={sperret}
            harUnntak={harUnntak}
            brukermodus={brukermodus}
            apen={apen === m}
            tilgang={tilgang}
            kolonner={kolonner}
            onApen={() => onApen(apen === m ? null : m)}
            onSett={(ny) => onSett(m, ny)}
            onNullstill={() => onNullstill(m)}
          />
        );
      })}
    </>
  );
}

function ModulRad({
  modul,
  t,
  sperret,
  harUnntak,
  brukermodus,
  apen,
  tilgang,
  kolonner,
  onApen,
  onSett,
  onNullstill,
}: {
  modul: Tilgangsmodul;
  t: Modultilgang;
  sperret: boolean;
  harUnntak: boolean;
  brukermodus: boolean;
  apen: boolean;
  tilgang: EffektivTilgang;
  kolonner: number;
  onApen: () => void;
  onSett: (t: Modultilgang) => void;
  onNullstill: () => void;
}) {
  const navn = MODUL_ETIKETT[modul];
  return (
    <>
      <tr className={harUnntak ? "tg-unntak" : undefined}>
        <td>
          <button type="button" className="tg-modulnavn" aria-expanded={apen} onClick={onApen}>
            {apen ? "▾" : "▸"} {navn}
          </button>
        </td>
        <td>
          <span className="tg-segment" role="group" aria-label={`Tilgang til ${navn}`}>
            {MODULNIVAER.map((n: Modulnivaa) => (
              <button
                key={n}
                type="button"
                data-niva={n}
                aria-pressed={t.nivaa === n}
                disabled={sperret}
                onClick={() => onSett({ nivaa: n, serSensitive: t.serSensitive })}
              >
                {MODULNIVA_ETIKETT[n]}
              </button>
            ))}
          </span>
        </td>
        <td>
          {SENSITIVE_MODULER.has(modul) ? (
            <label className="tg-sensitiv">
              <input
                type="checkbox"
                checked={t.serSensitive}
                disabled={sperret || t.nivaa === "ingen"}
                onChange={(e) => onSett({ nivaa: t.nivaa, serSensitive: e.target.checked })}
              />
              <span>Ser sensitive</span>
            </label>
          ) : (
            <span className="tg-dempet">Ingen</span>
          )}
        </td>
        {brukermodus && (
          <td>
            {harUnntak && (
              <span className="tg-unntak-merke">
                Unntak{" "}
                <button type="button" className="tg-nullstill" onClick={onNullstill}>
                  nullstill
                </button>
              </span>
            )}
          </td>
        )}
      </tr>
      {apen && (
        <tr className="tg-detalj">
          <td colSpan={kolonner}>
            <ul className="tg-rettigheter">
              {rettigheterFor(modul).map((r) => {
                const ok = tillater(tilgang, r.nokkel);
                return (
                  <li
                    key={r.nokkel}
                    className={ok ? "tg-har" : "tg-mangler"}
                    aria-label={`${r.etikett}: ${ok ? "har" : "har ikke"}`}
                  >
                    <span aria-hidden>{ok ? "✓" : "·"}</span> {r.etikett}
                  </li>
                );
              })}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

/** «Ser N av M moduler, redigerer N.» og hvor brukeren ser sensitive saker. */
export function Oppsummering({ tilgang }: { tilgang: EffektivTilgang }) {
  const o = oppsummer(tilgang);
  return (
    <div className="tg-oppsummering">
      <b>Oppsummert</b>
      <span>
        Ser {o.ser} av {o.av} moduler, redigerer {o.redigerer}.
      </span>
      <span>
        {o.sensitive.length
          ? `Ser sensitive saker i ${o.sensitive.map((m) => MODUL_ETIKETT[m]).join(", ")}.`
          : "Ser ingen sensitive saker."}
      </span>
      <span className="tg-dempet">
        Lese i Avvik kan melde avvik. Lese i Oppgaver kan kvittere ut med QR. Klikk på en modul
        for å se hva nivået gir.
      </span>
    </div>
  );
}

/** Menyen brukeren får: moduler med Ingen er strøket. Dashbordet er alltid med. */
export function MenyForhandsvisning({ navn, tilgang }: { navn: string; tilgang: EffektivTilgang }) {
  return (
    <aside className="tg-meny">
      <h3>Slik ser {navn} menyen</h3>
      <p className="tg-dempet">Moduler uten tilgang skjules.</p>
      <div className="tg-meny-punkt">
        Dashboard <span className="tg-meny-niva">alltid</span>
      </div>
      {TILGANG_GRUPPER.map((g) => (
        <div key={g.navn}>
          <div className="tg-meny-gruppe">{g.navn}</div>
          {g.moduler.map((m) => {
            const t = tilgang.moduler[m] ?? INGEN;
            return (
              <div key={m} className={`tg-meny-punkt${t.nivaa === "ingen" ? " tg-av" : ""}`}>
                {MODUL_ETIKETT[m]}
                <span className="tg-meny-niva">
                  {t.nivaa === "redigere" ? "redigere" : t.nivaa === "lese" ? "lese" : ""}
                  {t.serSensitive && t.nivaa !== "ingen" ? " · sensitiv" : ""}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </aside>
  );
}
