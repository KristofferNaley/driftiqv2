/**
 * Rettighetskartet og effektiv tilgang (BL-185). Ingen v1-forgjenger — v1 hadde tre nivåer
 * per org og en gate per endepunkt som måtte huskes.
 *
 * Tyngdepunktet er at INGEN rute kan finnes uten en navngitt rettighet: testen går gjennom
 * hver `route.ts` under `src/app/api/` og feiler hvis en handler mangler rettighet, bruker en
 * nøkkel som ikke står i kartet, eller går utenom `orgRute` uten å stå i unntakslista med
 * grunn. Resten er ren logikk (`beregnTilgang`, `tillater`) og trenger ingen database.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMINMODULER,
  DRIFTSMODULER,
  FRA_GAMMELT_NIVA,
  RETTIGHETER,
  SENSITIVE_MODULER,
  STANDARDNIVAER,
  SUPPORT_SER_SENSITIVE,
  TILGANGSMODULER,
  beregnTilgang,
  erRettighet,
  oppsummer,
  rettigheterFor,
  supportTilgang,
  tillater,
  type Nivadefinisjon,
  type Rettighetsdef,
} from "../src/lib/rettigheter";
import { ALLE_MODULER } from "../src/lib/moduler";

const API = join(process.cwd(), "src", "app", "api");

function ruteFiler(dir: string): string[] {
  return readdirSync(dir).flatMap((navn) => {
    const sti = join(dir, navn);
    if (statSync(sti).isDirectory()) return ruteFiler(sti);
    return navn === "route.ts" ? [sti] : [];
  });
}

/**
 * Rutefiler som MED VILJE går utenom `orgRute` og `plattformRute`, med grunn. En ny fil her
 * skal kunne forsvares i en kodegjennomgang — samme regel som `RlsUnntak`.
 */
const UTENOM_WRAPPER: Record<string, string> = {
  "auth/[...all]/route.ts": "Better Auth eier sine egne endepunkter",
  "health/route.ts": "helsesjekk uten data",
  "leads/route.ts": "skjemaet på markedssiden, ingen sesjon",
  "okonomi/fiken/callback/route.ts":
    "OAuth-callback med org i signert state — kaller hentTilgang/krevRettighet selv",
  "qr/[token]/route.ts": "anonym QR-kvittering, tokenet er tilgangen",
  "qr/[token]/bilder/[completionId]/route.ts": "anonym QR-kvittering, tokenet er tilgangen",
  "qr/rutine/[token]/route.ts": "anonym rutinevisning, tokenet er tilgangen",
  "skjerm/innhold/route.ts": "oppslagstavla, skjermens enhetstoken",
  "skjerm/kobling/route.ts": "oppslagstavla, kobling før skjermen tilhører en org",
  "skjerm/kobling/status/route.ts": "oppslagstavla, kobling før skjermen tilhører en org",
  "skjerm/kontakt/[kontaktId]/route.ts": "oppslagstavla, skjermens enhetstoken",
  "skjerm/logo/route.ts": "oppslagstavla, skjermens enhetstoken",
  "skjerm/side/[sideId]/route.ts": "oppslagstavla, skjermens enhetstoken",
};

const METODE = /export\s+(?:const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE)\b/g;
const ORGRUTE = /export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=\s*orgRute(?:<[^>]*>)?\(\s*"([^"]+)"/g;
const PLATTFORMRUTE = /export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=\s*plattformRute\b/g;

describe("hver rute har en navngitt rettighet", () => {
  const filer = ruteFiler(API).map((f) => ({
    sti: relative(API, f).split("\\").join("/"),
    kilde: readFileSync(f, "utf8"),
  }));

  it("finner rutene (vakt mot at testen stille leser null filer)", () => {
    expect(filer.length).toBeGreaterThan(200);
  });

  it("hver handler går gjennom orgRute med kjent rettighet, plattformRute eller står i unntakslista", () => {
    const feil: string[] = [];
    for (const { sti, kilde } of filer) {
      const metoder = [...kilde.matchAll(METODE)].map((m) => m[1]);
      const org = new Map([...kilde.matchAll(ORGRUTE)].map((m) => [m[1], m[2]]));
      const plattform = new Set([...kilde.matchAll(PLATTFORMRUTE)].map((m) => m[1]));

      for (const metode of metoder) {
        const nokkel = org.get(metode!);
        if (nokkel !== undefined) {
          if (!erRettighet(nokkel)) feil.push(`${sti} ${metode}: ukjent rettighet «${nokkel}»`);
          continue;
        }
        if (plattform.has(metode!)) {
          // Plattformruter har ingen org-kontekst. Under /organizations/ ville det betydd at
          // en kunderute var tatt ut av rettighetssystemet.
          if (sti.startsWith("organizations/") && !sti.endsWith("modules/route.ts")) {
            feil.push(`${sti} ${metode}: plattformRute under /organizations/`);
          }
          continue;
        }
        if (!(sti in UTENOM_WRAPPER)) feil.push(`${sti} ${metode}: ingen rettighet`);
      }
    }
    expect(feil).toEqual([]);
  });

  it("unntakslista inneholder bare filer som finnes", () => {
    const stier = new Set(filer.map((f) => f.sti));
    expect(Object.keys(UTENOM_WRAPPER).filter((s) => !stier.has(s))).toEqual([]);
  });
});

describe("kartet", () => {
  it("hver rettighet har modul når kravet ikke er medlem, og omvendt", () => {
    for (const [nokkel, d] of Object.entries(RETTIGHETER) as Array<[string, Rettighetsdef]>) {
      expect(d.modul === null, nokkel).toBe(d.krav === "medlem");
      if (d.modul) expect(TILGANGSMODULER, nokkel).toContain(d.modul);
      expect(nokkel, nokkel).toMatch(/^[a-z_]+\.[a-z_]+$/);
    }
  });

  it("administrasjonsmodulene har bare Kontoadmin-rettigheter", () => {
    for (const m of ADMINMODULER) {
      for (const r of rettigheterFor(m)) expect(r.krav, r.nokkel).toBe("kontoadmin");
    }
  });

  it("sensitiv-merking finnes bare i moduler med sensitive saker", () => {
    for (const [nokkel, d] of Object.entries(RETTIGHETER) as Array<[string, Rettighetsdef]>) {
      if (d.sensitiv) expect(SENSITIVE_MODULER.has(d.modul!), nokkel).toBe(true);
    }
  });

  it("tilgangsmodulene er modulnøklene pluss Innstillinger og Fakturering", () => {
    const utenom = TILGANGSMODULER.filter((m) => !(ALLE_MODULER as readonly string[]).includes(m));
    expect(utenom.sort()).toEqual(["fakturering", "innstillinger"]);
    // Dashbordet er alltid synlig og har ingen tilgang å sette.
    expect(TILGANGSMODULER).not.toContain("dashboard");
  });
});

// ---------------------------------------------------------------------------------------
// Effektiv tilgang
// ---------------------------------------------------------------------------------------

const IDAG = "2026-10-03";
const std = (n: string): Nivadefinisjon => STANDARDNIVAER.find((s) => s.nokkel === n)!.def;
const tilgang = (n: string, ekstra: Partial<Parameters<typeof beregnTilgang>[0]> = {}) =>
  beregnTilgang({ niva: std(n), iDag: IDAG, ...ekstra })!;

describe("beregnTilgang", () => {
  it("Lese i Oppgaver kan kvittere med QR, men ikke manuelt", () => {
    const t = tilgang("varamedlem");
    expect(tillater(t, "oppgaver.se")).toBe(true);
    expect(tillater(t, "oppgaver.kvitter")).toBe(true);
    expect(tillater(t, "oppgaver.kvitter_manuelt")).toBe(false);
    expect(tillater(t, "oppgaver.endre")).toBe(false);
  });

  it("Lese i Avvik kan melde, men ikke skrive i journalen", () => {
    const t = tilgang("varamedlem");
    expect(tillater(t, "avvik.meld")).toBe(true);
    expect(tillater(t, "avvik.journal")).toBe(false);
    expect(tillater(t, "avvik.behandle")).toBe(false);
  });

  it("unntak overstyrer nivået for én modul og bare den", () => {
    const t = tilgang("varamedlem", { unntak: { avvik: { nivaa: "redigere", serSensitive: false } } });
    expect(tillater(t, "avvik.journal")).toBe(true);
    expect(tillater(t, "oppgaver.endre")).toBe(false);
  });

  it("unntak kan også ta bort tilgang", () => {
    const t = tilgang("styremedlem", { unntak: { okonomi: { nivaa: "ingen", serSensitive: true } } });
    expect(tillater(t, "okonomi.se")).toBe(false);
    expect(t.moduler.okonomi.serSensitive).toBe(false);
  });

  it("unntak på administrasjonsmodulene ignoreres", () => {
    const t = tilgang("styremedlem", { unntak: { brukere: { nivaa: "redigere", serSensitive: false } } });
    expect(tillater(t, "brukere.endre")).toBe(false);
    expect(t.moduler.brukere.nivaa).toBe("ingen");
  });

  it("sluttdatoen er inklusiv, og dagen etter er alt borte", () => {
    expect(beregnTilgang({ niva: std("revisor"), gyldigTil: IDAG, iDag: IDAG })).not.toBeNull();
    expect(beregnTilgang({ niva: std("revisor"), gyldigTil: "2026-10-02", iDag: IDAG })).toBeNull();
  });

  it("Ser sensitive krever minst Lese, og bare i moduler som har sensitive saker", () => {
    const t = tilgang("varamedlem", {
      unntak: {
        avvik: { nivaa: "ingen", serSensitive: true },
        tasks: { nivaa: "lese", serSensitive: true },
      },
    });
    expect(t.moduler.avvik.serSensitive).toBe(false);
    expect(t.moduler.tasks.serSensitive).toBe(false);
  });

  it("en sensitiv sak krever Ser sensitive i tillegg til rettigheten", () => {
    const vara = tilgang("varamedlem");
    const styre = tilgang("styremedlem");
    expect(tillater(vara, "avvik.se", { sensitiv: true })).toBe(false);
    expect(tillater(vara, "avvik.se", { sensitiv: false })).toBe(true);
    expect(tillater(styre, "avvik.se", { sensitiv: true })).toBe(true);
    expect(tillater(styre, "avvik.sensitiv_merk")).toBe(true);
    expect(tillater(vara, "avvik.sensitiv_merk")).toBe(false);
  });

  it("Kontoadmin-rettigheter i driftsmoduler følger bare Kontoadmin", () => {
    // Godkjenning av fakturaer krevde orgadmin før BL-185. Styremedlem (fra Redigering) skal
    // ikke ha fått den med migreringen.
    expect(tillater(tilgang("styremedlem"), "okonomi.administrer")).toBe(false);
    expect(tillater(tilgang("styremedlem"), "okonomi.endre")).toBe(true);
    expect(tillater(tilgang("kontoadmin"), "okonomi.administrer")).toBe(true);
  });

  it("support-modus gir alt unntatt sensitive saker", () => {
    const t = supportTilgang();
    expect(tillater(t, "brukere.endre")).toBe(true);
    expect(tillater(t, "avvik.se", { sensitiv: true })).toBe(SUPPORT_SER_SENSITIVE);
  });
});

describe("standardnivåene", () => {
  it("følger tabellen i BL-185", () => {
    const kort = (n: string) =>
      Object.fromEntries(
        TILGANGSMODULER.map((m) => [m, tilgang(n).moduler[m]])
          .filter(([, t]) => (t as { nivaa: string }).nivaa !== "ingen")
          .map(([m, t]) => {
            const x = t as { nivaa: string; serSensitive: boolean };
            return [m, x.nivaa + (x.serSensitive ? "+s" : "")];
          }),
      );

    expect(kort("vaktmester")).toEqual({
      tasks: "redigere", avvik: "redigere", driftslogg: "redigere", vedlikehold: "redigere",
      rutiner: "lese", arshjul: "lese", leverandorer: "lese",
    });
    expect(kort("forretningsforer")).toEqual({
      kontrakter: "lese", dokumentarkiv: "lese", leverandorer: "lese", okonomi: "lese+s",
      avvik: "lese", driftslogg: "lese",
    });
    expect(kort("revisor")).toEqual({ okonomi: "lese+s", dokumentarkiv: "lese", kontrakter: "lese" });

    const styre = oppsummer(tilgang("styremedlem"));
    expect(styre.redigerer).toBe(DRIFTSMODULER.length);
    expect(styre.sensitive.sort()).toEqual([...SENSITIVE_MODULER].sort());
    expect(oppsummer(tilgang("varamedlem")).sensitive).toEqual([]);
    expect(tilgang("kontoadmin").moduler.innstillinger.nivaa).toBe("redigere");
    expect(tilgang("styremedlem").moduler.innstillinger.nivaa).toBe("ingen");
  });

  it("migreringen dekker alle de gamle nivåene", () => {
    expect(Object.keys(FRA_GAMMELT_NIVA).sort()).toEqual(["orgadmin", "redigering", "visning"]);
  });
});
