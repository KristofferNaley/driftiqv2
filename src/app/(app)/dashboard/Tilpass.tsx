"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowDown, ArrowUp, GripVertical, X } from "lucide-react";
import {
  BREDDER,
  BREDDE_ETIKETT,
  KORTTYPE_ETIKETT,
  WIDGETS,
  flytt,
  flyttTil,
  leggTil,
  settBredde,
  skjul,
  type Kortvalg,
} from "@/lib/dashbordwidgets";

/**
 * Tilpasning av dashbordet (BL-184): en liste over kortene, ikke dra og slipp i rutenettet.
 *
 * Samme komponent tegner panelet til høyre på PC og arket nederfra på mobil. Forskjellen er
 * bevisst: på mobil har rutenettet to kolonner, så `halv` og `full` ser like ut, og bredde
 * velges derfor bare på PC. Dra skjer bare fra håndtaket, med pointer-hendelser, så det
 * virker likt med mus, penn og finger; pilene gjør det samme for tastatur og der dra er
 * upraktisk.
 */

export type Endre = (endring: (forrige: Kortvalg[]) => Kortvalg[], markert?: string) => void;

export function Tilpass({
  oppsett,
  vises,
  mobil,
  endre,
  tilbakestill,
  lukk,
  melding,
}: {
  oppsett: Kortvalg[];
  /** Kort brukeren kan se: synlige, og modulen er på. Kort for avslåtte moduler vises ikke i lista. */
  vises: (k: Kortvalg) => boolean;
  mobil: boolean;
  endre: Endre;
  tilbakestill: () => void;
  /** `ferdig` = brukeren trykket «Ferdig», ikke bare lukket. */
  lukk: (ferdig: boolean) => void;
  melding: (tekst: string) => void;
}) {
  const [bekreft, setBekreft] = useState(false);
  const [drar, setDrar] = useState<{ nokkel: string; dy: number } | null>(null);
  const listeRef = useRef<HTMLDivElement>(null);
  /** Stopper autoscrollen hvis panelet lukkes (Esc) midt i et drag. */
  const stoppDra = useRef<() => void>(() => {});
  useEffect(() => () => stoppDra.current(), []);
  const rotRef = useRef<HTMLDivElement>(null);

  /**
   * Knappen som skal ha fokus etter neste tegning. React flytter DOM-noder når lista
   * sorteres om, og en node som flyttes, mister fokus. Derfor settes det tilbake eksplisitt.
   * Er knappen deaktivert (kortet havnet øverst), går fokus til den andre pila.
   */
  const fokusEtter = useRef<string | null>(null);
  /**
   * Om siste handling kom fra tastaturet. Med finger eller mus skal fokus ikke scrolle lista:
   * slår man av et kort på mobil, flytter raden ned til Skjulte kort, og lista hoppet etter.
   */
  const tastatur = useRef(false);
  useLayoutEffect(() => {
    const id = fokusEtter.current;
    if (!id) return;
    fokusEtter.current = null;
    const rot = rotRef.current;
    const finn = (s: string) => rot?.querySelector<HTMLButtonElement | HTMLInputElement>(`[data-fokus="${s}"]`);
    let el = finn(id);
    if (el?.disabled) {
      const [nokkel, hva] = id.split("|");
      el = finn(`${nokkel}|${hva === "opp" ? "ned" : "opp"}`);
    }
    el?.focus({ preventScroll: !tastatur.current });
  });

  // Esc lukker, som i Modal og Skuff.
  useEffect(() => {
    const paEsc = (e: KeyboardEvent) => e.key === "Escape" && lukk(false);
    window.addEventListener("keydown", paEsc);
    return () => window.removeEventListener("keydown", paEsc);
  }, [lukk]);

  const viste = oppsett.filter(vises);
  // Skjulte kort for moduler som er av, hører ikke hjemme her heller.
  const skjulte = oppsett.filter((k) => !k.synlig && vises({ ...k, synlig: true }));

  function gjor(endring: (o: Kortvalg[]) => Kortvalg[], nokkel: string, fokus?: string) {
    if (fokus) fokusEtter.current = `${nokkel}|${fokus}`;
    endre(endring, nokkel);
  }

  const navn = (k: Kortvalg) => WIDGETS[k.nokkel]!.navn;
  const type = (k: Kortvalg) => KORTTYPE_ETIKETT[WIDGETS[k.nokkel]!.type];

  // --- Dra fra håndtaket ------------------------------------------------------------------

  function startDra(e: ReactPointerEvent<HTMLButtonElement>, nokkel: string) {
    if (e.button !== 0) return;
    e.preventDefault();
    const handtak = e.currentTarget;
    handtak.setPointerCapture(e.pointerId);
    // Lista er ofte høyere enn panelet. Nær kanten scroller den av seg selv, så et kort kan
    // dras forbi det som er synlig; raden følger pekeren også mens lista scroller.
    const rulle = rotRef.current?.querySelector<HTMLElement>(".dt-liste") ?? null;
    const startY = e.clientY;
    const startScroll = rulle?.scrollTop ?? 0;
    let pekerY = e.clientY;
    let ramme = 0;
    const tegn = () =>
      setDrar({ nokkel, dy: pekerY - startY + ((rulle?.scrollTop ?? 0) - startScroll) });
    const autoscroll = () => {
      if (rulle) {
        const b = rulle.getBoundingClientRect();
        const kant = 48;
        const fart = pekerY < b.top + kant ? -(b.top + kant - pekerY) : pekerY > b.bottom - kant ? pekerY - (b.bottom - kant) : 0;
        if (fart !== 0) {
          rulle.scrollTop += Math.max(-20, Math.min(20, fart / 3));
          tegn();
        }
      }
      ramme = window.requestAnimationFrame(autoscroll);
    };
    ramme = window.requestAnimationFrame(autoscroll);
    stoppDra.current = () => window.cancelAnimationFrame(ramme);
    setDrar({ nokkel, dy: 0 });

    const flyttPeker = (ev: PointerEvent) => {
      pekerY = ev.clientY;
      tegn();
    };
    const slipp = (ev: PointerEvent) => {
      window.cancelAnimationFrame(ramme);
      handtak.removeEventListener("pointermove", flyttPeker);
      handtak.removeEventListener("pointerup", slipp);
      handtak.removeEventListener("pointercancel", slipp);
      setDrar(null);
      if (ev.type === "pointercancel") return;
      // Ny plass = antall andre rader hvis midtpunkt ligger over pekeren.
      const rader = [...(listeRef.current?.querySelectorAll<HTMLElement>("[data-rad]") ?? [])];
      const andre = rader.filter((r) => r.dataset.rad !== nokkel);
      const til = andre.filter((r) => {
        const b = r.getBoundingClientRect();
        return b.top + b.height / 2 < ev.clientY;
      }).length;
      gjor((o) => flyttTil(o, nokkel, til, vises), nokkel, "dra");
    };
    handtak.addEventListener("pointermove", flyttPeker);
    handtak.addEventListener("pointerup", slipp);
    handtak.addEventListener("pointercancel", slipp);
  }

  // --- Tegning ----------------------------------------------------------------------------

  const fot = (
    <div className="dt-fot">
      {bekreft ? (
        <div className="dt-bekreft" role="group" aria-label="Bekreft tilbakestilling">
          <span>Tilbakestille til standard?</span>
          <button
            className="btn btn-danger"
            onClick={() => {
              setBekreft(false);
              tilbakestill();
            }}
          >
            Ja, tilbakestill
          </button>
          <button className="btn btn-ghost" onClick={() => setBekreft(false)} autoFocus>
            Avbryt
          </button>
        </div>
      ) : (
        <>
          <button className="btn btn-ghost" onClick={() => setBekreft(true)}>
            Tilbakestill
          </button>
          <button className="btn btn-primary" onClick={() => lukk(true)}>
            Ferdig
          </button>
        </>
      )}
    </div>
  );

  const pil = (k: Kortvalg, i: number, retning: "opp" | "ned") => {
    const Ikon = retning === "opp" ? ArrowUp : ArrowDown;
    return (
      <button
        className="dt-ikon"
        data-fokus={`${k.nokkel}|${retning}`}
        disabled={retning === "opp" ? i === 0 : i === viste.length - 1}
        aria-label={`Flytt ${navn(k)} ${retning}`}
        title={retning === "opp" ? "Flytt opp" : "Flytt ned"}
        onClick={() => gjor((o) => flytt(o, k.nokkel, retning === "opp" ? -1 : 1, vises), k.nokkel, retning)}
      >
        <Ikon size={16} strokeWidth={2} aria-hidden />
      </button>
    );
  };

  const bryter = (k: Kortvalg, pa: boolean) => (
    <input
      type="checkbox"
      role="switch"
      className="dt-bryter"
      checked={pa}
      data-fokus={`${k.nokkel}|bryter`}
      aria-label={`Vis ${navn(k)}`}
      onChange={() =>
        gjor((o) => (pa ? skjul(o, k.nokkel) : leggTil(o, k.nokkel, vises)), k.nokkel, "bryter")
      }
    />
  );

  const liste = (
    <div className="dt-liste">
      <div className="dt-seksjon">Vises ({viste.length})</div>
      <div ref={listeRef}>
        {viste.map((k, i) => (
          <div
            key={k.nokkel}
            data-rad={k.nokkel}
            className={`dt-rad${mobil ? " dt-rad-mobil" : ""}${drar?.nokkel === k.nokkel ? " dt-drar" : ""}`}
            style={drar?.nokkel === k.nokkel ? { transform: `translateY(${drar.dy}px)` } : undefined}
          >
            {!mobil && (
              <button
                className="dt-handtak"
                data-fokus={`${k.nokkel}|dra`}
                aria-label={`Dra for å flytte ${navn(k)}`}
                title="Dra for å flytte"
                onPointerDown={(e) => startDra(e, k.nokkel)}
                onKeyDown={(e) => {
                  // Tastaturet får samme flytting som pilene, så håndtaket ikke er en blindvei.
                  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                  e.preventDefault();
                  gjor((o) => flytt(o, k.nokkel, e.key === "ArrowUp" ? -1 : 1, vises), k.nokkel, "dra");
                }}
              >
                <GripVertical size={16} strokeWidth={2} aria-hidden />
              </button>
            )}
            <div className="dt-navn">
              {navn(k)}
              <small>{type(k)}</small>
            </div>
            <div className="dt-knapper">
              {pil(k, i, "opp")}
              {pil(k, i, "ned")}
              {mobil ? (
                bryter(k, true)
              ) : (
                <button
                  className="dt-ikon dt-skjul"
                  aria-label={`Skjul ${navn(k)}`}
                  title="Skjul"
                  onClick={() => {
                    gjor((o) => skjul(o, k.nokkel), k.nokkel, "legg-til");
                    melding(`${navn(k)} er skjult. Du finner det under Skjulte kort.`);
                  }}
                >
                  <X size={16} strokeWidth={2} aria-hidden />
                </button>
              )}
            </div>
            {!mobil && (
              <div className="dt-bredde">
                <span aria-hidden>Bredde</span>
                <div className="dt-segment" role="group" aria-label={`Bredde for ${navn(k)}`}>
                  {BREDDER.map((b) => (
                    <button
                      key={b}
                      aria-pressed={k.bredde === b}
                      data-fokus={`${k.nokkel}|${b}`}
                      onClick={() => gjor((o) => settBredde(o, k.nokkel, b), k.nokkel, b)}
                    >
                      {BREDDE_ETIKETT[b]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
        {viste.length === 0 && <div className="dt-tom">Ingen kort vises.</div>}
      </div>

      {skjulte.length > 0 && (
        <>
          <div className="dt-seksjon">Skjulte kort ({skjulte.length})</div>
          {skjulte.map((k) => (
            <div key={k.nokkel} className={`dt-rad dt-rad-skjult${mobil ? " dt-rad-mobil" : ""}`}>
              <div className="dt-navn">
                {navn(k)}
                <small>{type(k)}</small>
              </div>
              <div className="dt-knapper">
                {mobil ? (
                  bryter(k, false)
                ) : (
                  <button
                    className="dt-legg-til"
                    data-fokus={`${k.nokkel}|legg-til`}
                    aria-label={`Legg til ${navn(k)}`}
                    onClick={() => gjor((o) => leggTil(o, k.nokkel, vises), k.nokkel, "opp")}
                  >
                    + Legg til
                  </button>
                )}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );

  if (mobil) {
    return (
      // Trykk på bakgrunnen lukker; trykk inne i arket stoppes av sjekken på target.
      <div
        className="dt-ark-bakgrunn"
        onClick={(e) => e.target === e.currentTarget && lukk(false)}
      >
        <div
          className="dt-ark"
          ref={rotRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="dt-tittel"
          onKeyDown={() => (tastatur.current = true)}
          onPointerDown={() => (tastatur.current = false)}
        >
          <div className="dt-grep" aria-hidden />
          <div className="dt-hode">
            <h2 id="dt-tittel">Tilpass dashboard</h2>
            <p>Velg hva du vil se og i hvilken rekkefølge. Bredde velges på PC.</p>
          </div>
          {liste}
          {fot}
        </div>
      </div>
    );
  }

  return (
    <aside
      className="dt-panel"
      ref={rotRef}
      aria-labelledby="dt-tittel"
      onKeyDown={() => (tastatur.current = true)}
      onPointerDown={() => (tastatur.current = false)}
    >
      <div className="dt-hode">
        <h2 id="dt-tittel">Tilpass dashboard</h2>
        <p>Gjelder bare deg, i dette laget.</p>
      </div>
      {liste}
      {fot}
    </aside>
  );
}
