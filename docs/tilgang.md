# Tilgangsstyring per bruker og modul (BL-185)

*Bygget 03.10.2026. Erstatter de tre faste nivåene (Kontoadmin/Redigering/Visning) og
designutkastet i `docs/modultilgang.md`. Beslutningen står i `docs/beslutninger.md`.*

## Modellen

| Ord | Betyr | I koden |
|---|---|---|
| Rettighet | Én handling, `domene.handling`. Brukeren ser dem aldri | `RETTIGHETER` i `lib/rettigheter.ts` |
| Nivå per modul | Ingen, Lese eller Redigere | `MODULNIVAER`, enum `modulnivaenum` |
| Tilgangsnivå | Navngitt sett med nivå per modul | `access_levels` + `access_level_modules` |
| Standardnivå | Fra DriftIQ (`org_id` NULL, id `std-<nøkkel>`), kan bare kopieres | `STANDARDNIVAER` |
| Eget nivå | Laget av kunden | `access_levels.org_id` |
| Unntak | Avvik fra nivået for én modul på én bruker | `membership_overrides` |
| Ser sensitive | Innsyn i saker merket sensitive, per modul | `sees_sensitive` |

**Effektiv tilgang** = tilgangsnivå → unntak → sluttdato (`valid_until`, inklusiv). Ren
utregning i `beregnTilgang` (importfri, brukes også i klienten). Serveren leser den med
`hentTilgang`; RLS regner den samme regelen i SQL (se under).

Krav på en rettighet: `medlem` (alle), `lese`/`redigere` (i rettighetens modul) eller
`kontoadmin`. Det siste gjelder administrasjonsmodulene (Brukere, Innstillinger,
Fakturering) og handlinger INNE i driftsmoduler som krevde Kontoadmin før BL-185:

- Økonomi: godkjenne/avvise fakturaer, budsjett, eiere, satser, kjøringer, regnskapskobling
- Oppslagstavle: skjermer, kontakter, utseende
- Parkering: ladeanlegg og prisplaner (Easee)
- Leverandører: digitale nøkler (Unloc)
- AI-rådgiver: forbruket

Uten dette ville migreringen Redigering → Styremedlem gitt mer enn før.

## Regler

- Administrasjonsmodulene følger bare standardnivået Kontoadmin (`is_admin`). De kan ikke
  settes i egne nivåer eller som unntak (400 ved skriving, ignoreres ved utregning). Kopi
  av Kontoadmin gir et eget nivå UTEN administrasjon.
- **Laget må ha minst én kontoadmin som ikke er agent, er aktiv og ikke har sluttdato.**
  `medKontoadminVakt` kjører endringen i en SAVEPOINT og ruller tilbake hvis den tok laget
  fra én til null. Sluttdato teller som «ikke kontoadmin», fordi utløp ellers ville brutt
  regelen uten en handling å avvise. Agentmerking i panelet sjekkes før skriving
  (`erSisteKontoadmin`). Et lag som allerede står uten, sperres ikke for andre endringer.
- Ingen kan endre sin egen tilgang (nivå, unntak, sluttdato) — som før med nivået.
- Ser sensitive krever minst Lese, og bare i moduler som har sensitive saker.
- Endring i et eget nivå gjelder alle som har det; unntak beholdes. Bytte av nivå på en
  bruker fjerner unntakene, med mindre kallet sender nye.
- Et eget nivå i bruk kan ikke slettes.
- Alt logges i hendelsesloggen med fra → til (`beskrivEndring`).
- `user_org_memberships.role` holdes i takt (`gammeltNiva`) til alle lesere er over, og
  fjernes da i en egen migrasjon. Den styrer ingenting.

## Migreringen

`drizzle/0072_tilgangsnivaer.sql` legger til tabellene, enumene, `access_level_id` og
`valid_until` på medlemskapet og sensitiv-kolonnene. Oppstartssteget
`lib/tilgangsmigrering.ts` seeder standardnivåene og fyller `access_level_id`:
orgadmin → Kontoadmin, redigering → Styremedlem, visning → Varamedlem. Ingen saker merkes
sensitive. Uten `access_level_id` regnes nivået fra `role`, så en rad oppstarten ennå ikke
har nådd oppfører seg likt.

### Sammenligning før og etter

`scripts/tilgang-sammenligning.ts` regner, for hvert medlemskap og hver av de 311
handlerne, gammelt nivå mot gammelt rutekrav (snapshot `scripts/tilgang-bl185-ruter.json`
fra commit 6f8beab) og ny effektiv tilgang mot ny rettighet. Feiler ved uventet gevinst
eller tap for Kontoadmin.

Kjørt 03.10.2026 på en kopi av testbasen (pg_dump inn i en lokal Postgres 18, 0072 rullet
tilbake, oppstarten kjørt på nytt) med 14 syntetiske medlemskap lagt til i kopien, fordi
testbasen bare har Kontoadmins:

```
Medlemskap: 19 (orgadmin: 7, redigering: 6, visning: 6)   Agentkontoer: 2
Uten tilgangsnivå etter migreringen: 0                     Ruter: 311
FÅTT tilgang (uventet): ingen
FÅTT avvik.meld / oppgaver.kvitter (forventet for Visning): 0 / 0
MISTET tilgang: kun redigering → enhetsregisteret (5 ruter) og GET /brreg/styre
```

Visning hadde allerede både å melde avvik og QR-kvittering (QR-flyten er anonym), så
ingen fikk dem nye. Tapet er villet: enhetsregisteret og Brreg-oppslaget ligger under
Innstillinger/Brukere og følger Kontoadmin.

Kjør mot prod etter deploy (leser bare):

```bash
docker compose exec app npx tsx scripts/tilgang-sammenligning.ts
```
