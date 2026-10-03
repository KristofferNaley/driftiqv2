"use client";

import { useEffect, useState } from "react";
import { Feil, Tom, useOrgData } from "@/components/felles";
import { Knapperad, Modal, useSending } from "@/components/skjema";
import { Modultabell, Oppsummering, effektiv } from "@/components/Tilgangsoppsett";
import { tilgangsnivaer, type Moduloppsett, type Tilgangsniva } from "@/lib/klient";
import { ADMINMODULER, type Modultilgang, type Tilgangsmodul } from "@/lib/rettigheter";

/**
 * Innstillinger › Tilgangsnivåer (BL-185). To grupper: «Standard fra DriftIQ» (låst, kan
 * kopieres) og «Lagets egne» (merket Eget). Endring i et eget nivå gjelder alle som har det;
 * unntak på enkeltbrukere beholdes. Et nivå i bruk kan ikke slettes — API-et sier hvor
 * mange som må flyttes.
 */
export function Tilgangsnivaer() {
  const { data, feil, setFeil, laster, last, orgId } = useOrgData((o) => tilgangsnivaer.hent(o));
  const [valgtId, setValgtId] = useState<string | null>(null);
  const liste = data ?? [];
  const valgt = liste.find((n) => n.id === valgtId) ?? liste[0] ?? null;

  async function kopier(n: Tilgangsniva) {
    try {
      // En kopi av Kontoadmin får aldri administrasjonen — den følger bare standardnivået.
      const moduler = Object.fromEntries(
        Object.entries(n.moduler).filter(([m]) => !ADMINMODULER.has(m as Tilgangsmodul)),
      ) as Moduloppsett;
      const { id } = await tilgangsnivaer.opprett(orgId!, {
        navn: `${n.navn} (kopi)`,
        beskrivelse: n.beskrivelse,
        moduler,
      });
      await last();
      setValgtId(id);
    } catch (e) {
      setFeil(e instanceof Error ? e.message : "Kunne ikke kopiere nivået");
    }
  }

  async function nytt() {
    try {
      const { id } = await tilgangsnivaer.opprett(orgId!, { navn: "Nytt nivå", moduler: {} });
      await last();
      setValgtId(id);
    } catch (e) {
      setFeil(e instanceof Error ? e.message : "Kunne ikke lage nivået");
    }
  }

  if (laster) return <Tom tekst="Henter …" />;

  const gruppe = (tittel: string, nivaer: Tilgangsniva[], tomTekst?: string) => (
    <>
      <div className="tg-liste-gruppe">{tittel}</div>
      {nivaer.length === 0 && tomTekst && <div className="tg-liste-tom">{tomTekst}</div>}
      {nivaer.map((n) => (
        <button
          key={n.id}
          type="button"
          className="tg-liste-rad"
          aria-current={valgt?.id === n.id}
          onClick={() => setValgtId(n.id)}
        >
          <b>{n.navn}</b>
          {!n.standard && <span className="tg-merke">Eget</span>}
          <span className="tg-dempet"> · {n.antallBrukere} {n.antallBrukere === 1 ? "bruker" : "brukere"}</span>
          {n.beskrivelse && <small>{n.beskrivelse}</small>}
        </button>
      ))}
    </>
  );

  return (
    <>
      <Feil melding={feil} />
      <div className="tg-nivaoppsett">
        <div className="card">
          <div className="card-header">
            <span className="card-title">Tilgangsnivåer</span>
            <button type="button" className="btn btn-ghost" onClick={() => void nytt()}>
              + Legg til eget
            </button>
          </div>
          {gruppe("Standard fra DriftIQ", liste.filter((n) => n.standard))}
          {gruppe(
            "Lagets egne",
            liste.filter((n) => !n.standard),
            "Ingen ennå. Kopier et standardnivå, eller legg til et eget.",
          )}
        </div>
        {valgt && (
          <NivaRedigering
            key={valgt.id}
            orgId={orgId!}
            niva={valgt}
            onKopier={() => void kopier(valgt)}
            onLagret={last}
            onSlettet={async () => {
              setValgtId(null);
              await last();
            }}
          />
        )}
      </div>
    </>
  );
}

function NivaRedigering({
  orgId,
  niva,
  onKopier,
  onLagret,
  onSlettet,
}: {
  orgId: string;
  niva: Tilgangsniva;
  onKopier: () => void;
  onLagret: () => Promise<void>;
  onSlettet: () => Promise<void>;
}) {
  const [navn, setNavn] = useState(niva.navn);
  const [beskrivelse, setBeskrivelse] = useState(niva.beskrivelse ?? "");
  const [moduler, setModuler] = useState<Moduloppsett>(niva.moduler);
  const [sletter, setSletter] = useState(false);
  useEffect(() => setModuler(niva.moduler), [niva.moduler]);

  const { sender, feil, send } = useSending(onLagret);
  const endret =
    navn.trim() !== niva.navn ||
    (beskrivelse.trim() || null) !== (niva.beskrivelse ?? null) ||
    JSON.stringify(rydd(moduler)) !== JSON.stringify(rydd(niva.moduler));

  return (
    <div className="card tg-nivaredigering">
      <Feil melding={feil} />
      <div className="tg-nivahode">
        <div style={{ minWidth: 0 }}>
          {niva.standard ? (
            <b className="tg-nivanavn">{niva.navn}</b>
          ) : (
            <input
              className="input tg-nivanavn"
              value={navn}
              aria-label="Navn på tilgangsnivå"
              onChange={(e) => setNavn(e.target.value)}
            />
          )}
          <div className="tg-dempet">
            {niva.antallBrukere} {niva.antallBrukere === 1 ? "bruker har" : "brukere har"} dette nivået.
          </div>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onKopier}>
          Kopier til eget nivå
        </button>
      </div>

      {niva.standard ? (
        <div className="tg-laast">
          Standardnivå fra DriftIQ. Det kan ikke endres, men du kan kopiere det og lage en egen
          versjon for laget.
        </div>
      ) : (
        <>
          <div className="field">
            <label className="field-label" htmlFor="niva-beskrivelse">
              Beskrivelse
            </label>
            <input
              id="niva-beskrivelse"
              className="input"
              value={beskrivelse}
              onChange={(e) => setBeskrivelse(e.target.value)}
            />
          </div>
          <div className="tg-laast">
            Endringer her gjelder alle {niva.antallBrukere} som har nivået. Unntak på enkeltbrukere
            beholdes.
          </div>
        </>
      )}

      <Modultabell
        kontoadmin={niva.kontoadmin}
        grunn={moduler}
        onGrunn={setModuler}
        laast={niva.standard}
      />
      <Oppsummering tilgang={effektiv(niva.kontoadmin, moduler)} />

      {!niva.standard && (
        <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost fjern-knapp" onClick={() => setSletter(true)}>
            Slett nivået
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={sender || !endret || !navn.trim()}
            onClick={() =>
              void send(() =>
                tilgangsnivaer.endre(orgId, niva.id, {
                  navn: navn.trim(),
                  beskrivelse: beskrivelse.trim() || null,
                  moduler: rydd(moduler),
                }),
              )
            }
          >
            {sender ? "Lagrer …" : "Lagre"}
          </button>
        </div>
      )}

      {sletter && (
        <Modal tittel="Slett tilgangsnivå" onLukk={() => setSletter(false)} bredde={380}>
          <p style={{ fontSize: "var(--fs-sm)", lineHeight: 1.6 }}>
            Slette «{niva.navn}»? Nivået kan bare slettes når ingen brukere har det.
          </p>
          <Knapperad
            onAvbryt={() => setSletter(false)}
            sendEtikett="Slett"
            farlig
            onSend={() =>
              void send(async () => {
                await tilgangsnivaer.slett(orgId, niva.id);
                setSletter(false);
                await onSlettet();
              })
            }
          />
        </Modal>
      )}
    </div>
  );
}

/** Bare moduler med tilgang lagres; «ingen» er det samme som en manglende rad. */
function rydd(m: Moduloppsett): Moduloppsett {
  return Object.fromEntries(
    (Object.entries(m) as Array<[Tilgangsmodul, Modultilgang]>).filter(([, t]) => t.nivaa !== "ingen"),
  ) as Moduloppsett;
}
