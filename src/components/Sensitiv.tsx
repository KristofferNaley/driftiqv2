"use client";

import { useEffect, useState } from "react";
import { useOkt } from "./OktProvider";
import { sensitiv } from "@/lib/klient";
import type { Rettighet, Tilgangsmodul } from "@/lib/rettigheter";

/**
 * «Sensitiv sak» (BL-185). Bryteren vises bare for den som har `<modul>.sensitiv_merk`,
 * altså Redigere og «Ser sensitive» i modulen. En sak man ikke ser, får man heller aldri
 * opp her — RLS har allerede skjult den.
 *
 * `sti` er sakens sti under org-en (`deviations/<id>`); ruta er `<sti>/sensitiv`.
 */
export function SensitivBryter({
  orgId,
  sti,
  modul,
  verdi,
  onEndret,
}: {
  orgId: string;
  sti: string;
  modul: Tilgangsmodul;
  verdi: boolean;
  onEndret?: (ny: boolean) => void;
}) {
  const { kan } = useOkt();
  const [paa, setPaa] = useState(verdi);
  const [sender, setSender] = useState(false);
  const [feil, setFeil] = useState<string | null>(null);
  useEffect(() => setPaa(verdi), [verdi]);

  if (!kan(`${modul}.sensitiv_merk` as Rettighet)) {
    return paa ? <span className="tg-sensitiv-merke">🔒 Sensitiv sak</span> : null;
  }

  return (
    <label className="tg-sensitiv-bryter">
      <input
        type="checkbox"
        checked={paa}
        disabled={sender}
        onChange={async (e) => {
          const ny = e.target.checked;
          setSender(true);
          setFeil(null);
          try {
            await sensitiv.sett(orgId, sti, ny);
            setPaa(ny);
            onEndret?.(ny);
          } catch (err) {
            setFeil(err instanceof Error ? err.message : "Kunne ikke endre");
          } finally {
            setSender(false);
          }
        }}
      />
      <span>
        <b>Sensitiv sak</b>
        <br />
        <span className="tg-dempet">
          Bare brukere som ser sensitive saker i modulen, ser denne. Endringen logges.
        </span>
        {feil && (
          <>
            <br />
            <span style={{ color: "var(--danger)" }}>{feil}</span>
          </>
        )}
      </span>
    </label>
  );
}

/**
 * «N saker er skjult fordi de er sensitive» — bare for den som ikke ser dem, uten titler.
 * Tallet kommer fra RLS-funksjonen og er 0 for den som har tilgang.
 */
export function SkjulteSensitive({
  orgId,
  modul,
  oppfrisk,
}: {
  orgId: string | null | undefined;
  modul: Tilgangsmodul;
  /** Endres den, hentes tallet på nytt — typisk lista selv, etter omlasting. */
  oppfrisk?: unknown;
}) {
  const [antall, setAntall] = useState(0);
  useEffect(() => {
    if (!orgId) return;
    let avbrutt = false;
    sensitiv
      .skjulte(orgId, modul)
      .then((r) => !avbrutt && setAntall(r.skjulte))
      .catch(() => {});
    return () => {
      avbrutt = true;
    };
  }, [orgId, modul, oppfrisk]);
  if (antall === 0) return null;
  return (
    <div className="tg-skjulte">
      {antall === 1 ? "1 sak er skjult" : `${antall} saker er skjult`} fordi de er sensitive.
    </div>
  );
}
