"use client";

import { useRef, useState, type PointerEvent } from "react";

/**
 * Grafene på Statistikk — små SVG-komponenter, ikke et grafbibliotek (BL-182: repoet hadde
 * ingen, og fem enkle grafer forsvarer ikke et nytt hundre-kilobytes-bibliotek).
 *
 * Reglene fra kortet: lilla (`--accent`) for dataserien, grønn bare for målet. Én y-akse,
 * linjer 2 px, stolper maks 24 px med avrundet topp. Bare siste verdi står på grafen; resten
 * i tooltip. Hver graf har «Vis tallene» med en tabell, så tallene kan leses uten å tolke
 * farge eller holde musen over. Fargene er tokens, så lys og mørk modus følger temaet.
 */

export type Punkt = {
  /** Aksen: «okt». */
  kort: string;
  /** Tooltip og tabell: «oktober 2026». */
  lang: string;
  verdi: number | null;
  /** Ekstra linje i tooltip/tabell, f.eks. «3 saker». */
  under?: string;
};

const B = 640;
const VENSTRE = 52;
const HOYRE = 14;
const TOPP = 18;
const BUNN = 26;

/** Pene trinn på y-aksen: 1, 2, 5 × 10ⁿ, fire-fem linjer. */
function aksetrinn(maks: number): { trinn: number; topp: number } {
  const raa = Math.max(maks, 1) / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raa)));
  const n = raa / p;
  const trinn = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  return { trinn, topp: Math.ceil(Math.max(maks, 1) / trinn) * trinn };
}

/** Indeksen til siste punkt med verdi, eller -1. (`findLastIndex` er ES2023, målet er eldre.) */
function sisteMedVerdi(punkter: Punkt[]): number {
  for (let i = punkter.length - 1; i >= 0; i--) if (punkter[i]!.verdi !== null) return i;
  return -1;
}

/** Viser hver n-te etikett på x-aksen så de ikke kolliderer. */
const visEtikett = (i: number, antall: number) => {
  const hopp = Math.ceil(antall / 8);
  return i % hopp === 0 || i === antall - 1;
};

function Talltabell({ punkter, format, enhet }: { punkter: Punkt[]; format: (n: number) => string; enhet: string }) {
  return (
    <details className="pf-st-tall">
      <summary>Vis tallene</summary>
      <table>
        <thead>
          <tr>
            <th>Måned</th>
            <th className="tall">{enhet}</th>
          </tr>
        </thead>
        <tbody>
          {punkter.map((p) => (
            <tr key={p.lang}>
              <td>{p.lang}</td>
              <td className="tall">
                {p.verdi === null ? "Ingen data" : format(p.verdi)}
                {p.under && <span className="pf-dempet"> ({p.under})</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Felles hover: hvilket punkt pekeren står over, regnet fra x i SVG-koordinater. */
function useHover(antall: number, xFor: (i: number) => number) {
  const svg = useRef<SVGSVGElement>(null);
  const [aktiv, setAktiv] = useState<number | null>(null);
  const flytt = (e: PointerEvent<SVGRectElement>) => {
    const r = svg.current?.getBoundingClientRect();
    if (!r || antall === 0) return;
    const x = ((e.clientX - r.left) / r.width) * B;
    let beste = 0;
    for (let i = 1; i < antall; i++) if (Math.abs(xFor(i) - x) < Math.abs(xFor(beste) - x)) beste = i;
    setAktiv(beste);
  };
  return { svg, aktiv, flytt, slipp: () => setAktiv(null) };
}

function Tooltip({ x, y, hoyde, punkt, format }: { x: number; y: number; hoyde: number; punkt: Punkt; format: (n: number) => string }) {
  return (
    <div
      className="pf-st-tooltip"
      style={{ left: `${(x / B) * 100}%`, top: `${(y / hoyde) * 100}%` }}
      role="status"
    >
      <b>{punkt.verdi === null ? "Ingen data" : format(punkt.verdi)}</b>
      <span>{punkt.lang}</span>
      {punkt.under && <span>{punkt.under}</span>}
    </div>
  );
}

/**
 * Linjegraf med én serie. Valgfri mållinje (grønn) — den eneste andre fargen grafen får.
 * Punkter med `verdi: null` hopper over linja i stedet for å late som de er 0.
 */
export function Linjegraf({
  punkter,
  format,
  akseformat = format,
  tittel,
  enhet,
  hoyde = 220,
}: {
  punkter: Punkt[];
  format: (n: number) => string;
  akseformat?: (n: number) => string;
  tittel: string;
  enhet: string;
  hoyde?: number;
}) {
  const verdier = punkter.map((p) => p.verdi ?? 0);
  const { trinn, topp } = aksetrinn(Math.max(...verdier, 0));
  const steg = (B - VENSTRE - HOYRE) / Math.max(punkter.length - 1, 1);
  const x = (i: number) => VENSTRE + i * steg;
  const y = (v: number) => TOPP + (hoyde - TOPP - BUNN) * (1 - v / topp);
  const { svg, aktiv, flytt, slipp } = useHover(punkter.length, x);

  const linjer: string[] = [];
  let del: string[] = [];
  punkter.forEach((p, i) => {
    if (p.verdi === null) {
      if (del.length) linjer.push(del.join(" "));
      del = [];
    } else del.push(`${x(i)},${y(p.verdi)}`);
  });
  if (del.length) linjer.push(del.join(" "));

  const sisteI = sisteMedVerdi(punkter);
  const siste = sisteI >= 0 ? punkter[sisteI]! : null;

  return (
    <div className="pf-st-graf">
      <svg ref={svg} viewBox={`0 0 ${B} ${hoyde}`} role="img" aria-label={`${tittel}. Siste verdi: ${siste?.verdi != null ? format(siste.verdi) : "ingen data"}.`}>
        {Array.from({ length: Math.round(topp / trinn) + 1 }, (_, k) => k * trinn).map((v) => (
          <g key={v}>
            <line x1={VENSTRE} x2={B - HOYRE} y1={y(v)} y2={y(v)} className="pf-st-rutenett" />
            <text x={VENSTRE - 8} y={y(v) + 4} textAnchor="end" className="pf-st-akse">
              {akseformat(v)}
            </text>
          </g>
        ))}
        {punkter.map((p, i) =>
          visEtikett(i, punkter.length) ? (
            <text key={p.lang} x={x(i)} y={hoyde - 8} textAnchor="middle" className="pf-st-akse">
              {p.kort}
            </text>
          ) : null,
        )}
        {linjer.map((pts) => (
          <polyline key={pts} points={pts} className="pf-st-linje" />
        ))}
        {siste && sisteI >= 0 && (
          <>
            <circle cx={x(sisteI)} cy={y(siste.verdi!)} r={4.5} className="pf-st-prikk" />
            <text x={x(sisteI) - 8} y={y(siste.verdi!) - 10} textAnchor="end" className="pf-st-sisteverdi">
              {format(siste.verdi!)}
            </text>
          </>
        )}
        {aktiv !== null && (
          <>
            <line x1={x(aktiv)} x2={x(aktiv)} y1={TOPP} y2={hoyde - BUNN} className="pf-st-sikte" />
            {punkter[aktiv]!.verdi !== null && (
              <circle cx={x(aktiv)} cy={y(punkter[aktiv]!.verdi!)} r={4.5} className="pf-st-prikk" />
            )}
          </>
        )}
        <rect
          x={VENSTRE - steg / 2}
          y={TOPP}
          width={B - VENSTRE - HOYRE + steg}
          height={hoyde - TOPP - BUNN}
          fill="transparent"
          onPointerMove={flytt}
          onPointerLeave={slipp}
        />
      </svg>
      {aktiv !== null && (
        <Tooltip x={x(aktiv)} y={y(punkter[aktiv]!.verdi ?? 0)} hoyde={hoyde} punkt={punkter[aktiv]!} format={format} />
      )}
      <Talltabell punkter={punkter} format={format} enhet={enhet} />
    </div>
  );
}

/**
 * Stolpegraf, én serie, valgfri mållinje. `farge` per stolpe lar Support farge stolper over
 * målet gule — status, ikke pynt.
 */
export function Stolpegraf({
  punkter,
  format,
  tittel,
  enhet,
  mal,
  overMal,
  hoyde = 190,
}: {
  punkter: Punkt[];
  format: (n: number) => string;
  tittel: string;
  enhet: string;
  mal?: { verdi: number; etikett: string };
  /** Stolper over målet vises som varsel. */
  overMal?: boolean;
  hoyde?: number;
}) {
  const maks = Math.max(...punkter.map((p) => p.verdi ?? 0), mal?.verdi ?? 0);
  const { trinn, topp } = aksetrinn(maks);
  const kolonne = (B - VENSTRE - HOYRE) / Math.max(punkter.length, 1);
  const bredde = Math.min(24, kolonne * 0.6);
  const x = (i: number) => VENSTRE + (i + 0.5) * kolonne;
  const y = (v: number) => TOPP + (hoyde - TOPP - BUNN) * (1 - v / topp);
  const { svg, aktiv, flytt, slipp } = useHover(punkter.length, x);
  const sisteI = sisteMedVerdi(punkter);

  return (
    <div className="pf-st-graf">
      <svg ref={svg} viewBox={`0 0 ${B} ${hoyde}`} role="img" aria-label={tittel}>
        {Array.from({ length: Math.round(topp / trinn) + 1 }, (_, k) => k * trinn).map((v) => (
          <g key={v}>
            <line x1={VENSTRE} x2={B - HOYRE} y1={y(v)} y2={y(v)} className="pf-st-rutenett" />
            <text x={VENSTRE - 8} y={y(v) + 4} textAnchor="end" className="pf-st-akse">
              {format(v)}
            </text>
          </g>
        ))}
        {punkter.map((p, i) => {
          if (p.verdi === null || p.verdi <= 0) return null;
          const h = y(0) - y(p.verdi);
          const r = Math.min(4, h, bredde / 2);
          const v = x(i) - bredde / 2;
          const over = overMal && mal && p.verdi > mal.verdi;
          return (
            <path
              key={p.lang}
              d={`M${v},${y(0)} V${y(p.verdi) + r} q0,-${r} ${r},-${r} H${v + bredde - r} q${r},0 ${r},${r} V${y(0)} Z`}
              className={over ? "pf-st-stolpe over" : "pf-st-stolpe"}
              opacity={aktiv === null || aktiv === i ? 1 : 0.55}
            />
          );
        })}
        {punkter.map((p, i) =>
          visEtikett(i, punkter.length) ? (
            <text key={p.lang} x={x(i)} y={hoyde - 8} textAnchor="middle" className="pf-st-akse">
              {p.kort}
            </text>
          ) : null,
        )}
        {mal && (
          <>
            <line x1={VENSTRE} x2={B - HOYRE} y1={y(mal.verdi)} y2={y(mal.verdi)} className="pf-st-mal" />
            <text x={B - HOYRE} y={y(mal.verdi) - 5} textAnchor="end" className="pf-st-akse">
              {mal.etikett}
            </text>
          </>
        )}
        {sisteI >= 0 && (
          <text x={x(sisteI)} y={y(punkter[sisteI]!.verdi!) - 6} textAnchor="middle" className="pf-st-sisteverdi">
            {format(punkter[sisteI]!.verdi!)}
          </text>
        )}
        <rect
          x={VENSTRE}
          y={TOPP}
          width={B - VENSTRE - HOYRE}
          height={hoyde - TOPP - BUNN}
          fill="transparent"
          onPointerMove={flytt}
          onPointerLeave={slipp}
        />
      </svg>
      {aktiv !== null && (
        <Tooltip x={x(aktiv)} y={y(punkter[aktiv]!.verdi ?? 0)} hoyde={hoyde} punkt={punkter[aktiv]!} format={format} />
      )}
      <Talltabell punkter={punkter} format={format} enhet={enhet} />
    </div>
  );
}

/**
 * Sparklinje i helsetabellen. Uten akser; verdiene står i `title`, så de kan leses ved å
 * holde over, og som tekst for skjermleser.
 */
export function Sparklinje({ punkter }: { punkter: Punkt[] }) {
  const v = punkter.map((p) => p.verdi ?? 0);
  if (v.every((n) => n === 0)) return <span className="pf-dempet">Ingen registreringer</span>;
  const b = 96;
  const h = 24;
  const maks = Math.max(...v, 1);
  const pts = v.map((n, i) => [(i / Math.max(v.length - 1, 1)) * (b - 4) + 2, h - 3 - (n / maks) * (h - 7)] as const);
  const tekst = punkter.map((p) => `${p.kort}: ${p.verdi ?? 0}`).join(", ");
  const siste = pts[pts.length - 1]!;
  return (
    <svg width={b} height={h} viewBox={`0 0 ${b} ${h}`} role="img" aria-label={`Registreringer per måned: ${tekst}`}>
      <title>{tekst}</title>
      <polyline points={pts.map((p) => p.join(",")).join(" ")} className="pf-st-spark" />
      <circle cx={siste[0]} cy={siste[1]} r={2.5} className="pf-st-prikk" />
    </svg>
  );
}
