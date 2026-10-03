"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Sidebar from "./Sidebar";
import { useOkt } from "./OktProvider";
import ProfilModal from "./ProfilModal";
import SokModal from "./SokModal";
import { MeldFeil } from "./MeldFeil";
import { navtall } from "@/lib/klient";
import { menynokkelForSti } from "@/lib/moduler";

const erMobil = () =>
  typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches;

/**
 * App-skallet. Port av v1s `Layout.jsx`.
 *
 * `aside` er en valgfri høyremeny for sidekontekst. Under 1100px stables den under
 * innholdet, og da overtar `.app-body.has-aside` scrollingen.
 *
 * `subnav` er navigasjon innad i en modul. Den ligger utenfor `.app-body` og blir dermed
 * stående øverst også når høyremenyen stables over innholdet.
 *
 * Samme ☰-knapp styrer to ting: på mobil åpner den menyen som skuff, på desktop slår den
 * den sammen til bare ikoner. Valget på desktop huskes mellom besøk.
 */
/**
 * Lenke til panelet fra kunde-appen.
 *
 * Absolutt til panelverten når vertene er delt — `/plattform` er en 404 på kundeverten.
 * `adminVert` kommer fra `/meg`, altså fra serveren ved kjøretid.
 */
function panelLenke(adminVert: string | null, orgId: string): string {
  const sti = `/plattform/kunder/${orgId}`;
  return adminVert ? `https://${adminVert}${sti}` : sti;
}

export default function Layout({
  tittel,
  handlinger,
  subnav,
  aside,
  children,
}: {
  tittel: string;
  handlinger?: ReactNode;
  subnav?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const { bruker, aktivOrg, versjon, laster, synlig } = useOkt();
  const [apen, setApen] = useState(false);
  const [sammenslatt, setSammenslatt] = useState(false);
  const sti = usePathname();
  const [profil, setProfil] = useState(false);
  const [soker, setSoker] = useState(false);
  /**
   * Tallene i sidemenyen. `null` til de er hentet — da tegnes ingen merker, i stedet for at
   * de blinker fra 0 til riktig verdi ved hver navigasjon.
   */
  const [navtallene, setNavtallene] = useState<{ forsinkedeOppgaver: number; apneAvvik: number } | null>(null);

  /**
   * Cmd+K / Ctrl+K åpner det globale søket fra hvor som helst i appen. Lytteren bor HER
   * fordi Layout renderes på hver appside — søket skal ikke avhenge av hvilken modul man
   * står i.
   */
  useEffect(() => {
    const paaTast = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSoker((s) => !s);
      }
    };
    window.addEventListener("keydown", paaTast);
    return () => window.removeEventListener("keydown", paaTast);
  }, []);

  useEffect(() => {
    if (!aktivOrg) return;
    let avbrutt = false;
    navtall
      .hent(aktivOrg.id)
      .then((t) => !avbrutt && setNavtallene(t))
      .catch(() => {});
    return () => {
      avbrutt = true;
    };
    // Nye tall ved orgbytte OG ved hver sidenavigasjon: kvitterer du ut en oppgave, skal
    // merket falle med én uten at du må laste siden på nytt.
  }, [aktivOrg, sti]);

  // Leses etter montering, ikke i initialverdien: `localStorage` finnes ikke på serveren,
  // og en initialverdi som avviker mellom server og klient gir hydreringsfeil.
  useEffect(() => {
    setSammenslatt(localStorage.getItem("sidebarSammenslatt") === "true");
  }, []);

  const vekslMeny = () => {
    if (erMobil()) {
      setApen((v) => !v);
    } else {
      setSammenslatt((v) => {
        localStorage.setItem("sidebarSammenslatt", String(!v));
        return !v;
      });
    }
  };

  // Direkte URL til en modul uten tilgang: forklaring, ikke en tom side (BL-185). API-et
  // svarer 403 uansett; dette er bare at brukeren får vite hvorfor. Vurderes først når
  // økten er hentet, ellers blinker meldingen før tilgangen er kjent.
  const menynokkel = menynokkelForSti(sti);
  const ingenTilgang = !laster && !!aktivOrg && menynokkel !== null && !synlig(menynokkel);

  return (
    <div className="app-shell">
      {apen && <div className="sidebar-backdrop" onClick={() => setApen(false)} />}
      {/* Under navnet står VERVET, ikke tilgangsnivået: «Styreleder» er det personen kjenner
          seg igjen som, og det er kunden selv som har fylt det ut. Nivået er en
          tillatelseskonstruksjon og brukes bare som reserve når vervet ikke er satt — da
          vises etiketten («Kontoadmin»), aldri råverdien `orgadmin`. Samme rekkefølge som v1.

          Support-modus overstyrer begge: da er det en TILSTAND som må være synlig for den
          som utfører innsynet, ikke en identitet. */}
      <Sidebar
        apen={apen}
        sammenslatt={sammenslatt}
        aktiverteModuler={aktivOrg?.enabledModules ?? null}
        oktKjent={!laster}
        tall={navtallene}
        bruker={
          bruker
            ? {
                navn: bruker.name,
                tittel:
                  aktivOrg && bruker.supportOrger?.includes(aktivOrg.id)
                    ? "Support-modus"
                    : aktivOrg
                      ? (aktivOrg.tittel?.trim() || aktivOrg.tilgangsniva || null)
                      : null,
              }
            : null
        }
        onLukk={() => setApen(false)}
        onProfil={() => setProfil(true)}
        onSok={() => {
          setApen(false);
          setSoker(true);
        }}
      />

      <div className="app-main">
        <div className="topbar">
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
            <button
              className="menu-btn"
              onClick={vekslMeny}
              aria-label={sammenslatt ? "Vis sidemeny" : "Skjul sidemeny"}
            >
              ☰
            </button>
            <div className="page-title">{tittel}</div>
            {/* Kontekst for HELE skjermbildet — derfor til venstre, ved tittelen. */}
          </div>
          <div className="topbar-right">
            {handlinger}
            {/* Alltid tilgjengelig, på hver eneste side. En feil meldes der den oppdages —
                må man lete etter knappen, blir den ikke meldt. */}
            <MeldFeil versjon={versjon} />
          </div>
        </div>

        {/* Support-modus MÅ være synlig mens du er inne. Uten dette ser sidemenyen og
            tilgangsnivået ut som om du er et vanlig styremedlem — og et innsyn som er
            usynlig for den som utfører det, er den verste varianten. */}
        {aktivOrg && bruker?.supportOrger?.includes(aktivOrg.id) && (
          <div className="support-stripe">
            <span>
              <b>Support-modus.</b> Du ser {aktivOrg.name} sine data på et logget innsyn.
            </span>
            <a href={panelLenke(bruker?.adminVert ?? null, aktivOrg.id)}>Avslutt i plattformpanelet →</a>
          </div>
        )}

        {subnav && <div className="app-subnav">{subnav}</div>}

        <div className={`app-body${aside ? " has-aside" : ""}`}>
          {ingenTilgang ? (
            <div className="page-content">
              <div className="card tg-ingen-tilgang" role="alert">
                <h2>Du har ikke tilgang til denne delen</h2>
                <p>
                  Tilgangsnivået ditt i {aktivOrg?.name ?? "laget"} gir ikke tilgang hit. Trenger du
                  det, kan en kontoadmin i laget endre tilgangen din under Brukere.
                </p>
              </div>
            </div>
          ) : (
            <>
              {children}
              {aside && <aside className="app-aside">{aside}</aside>}
            </>
          )}
        </div>
      </div>

      {soker && <SokModal orgId={aktivOrg?.id ?? null} onLukk={() => setSoker(false)} />}
      {profil && (
        <ProfilModal
          orgId={aktivOrg?.id ?? null}
          onLukk={() => setProfil(false)}
          // Navnet står i profilblokken i sidemenyen, så en endring må hentes på nytt.
          onLagret={() => window.location.reload()}
        />
      )}
    </div>
  );
}
