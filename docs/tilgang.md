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

## RLS

`withOrg(orgId, fn, { brukerId })` setter `app.user_id` i tillegg til `app.org_id`, og
policyene på modulenes tabeller blir `<tenant> AND rls_les('<modul>') [AND (NOT sensitive
OR rls_sensitiv('<modul>'))]` (`src/db/rls/tilgang.ts`):

- `MODULTABELLER` sier hvilken modul hver tabell tilhører; `DELTE_TABELLER` er de som med
  vilje ikke gates (leverandørnavn og enheter vises i alle moduler).
- `rls_modultilgang(modul)` regner nivå → unntak → sluttdato i SQL (SECURITY DEFINER, STABLE)
  og er bundet til `beregnTilgang` av en test. Policyene kaller den som skalar underspørring,
  så Postgres evaluerer den én gang per spørring (initPlan), ikke per rad.
- Uten `app.user_id` (jobber, skjerm, webhooks) er begge sanne: bare org-isolasjonen gjelder.
- Plattformadmin i support-modus: Redigere overalt, sensitive bare hvis
  `SUPPORT_SER_SENSITIVE` (nå `false`) — samme konstant som tilgangsgaten.
- Barnetabeller arver forelderens synlighet: de med EXISTS i `BARNETABELLER` automatisk, de
  med egen `org_id` gjennom `SENSITIVE_BARN`.
- `WITH CHECK` krever tenant og sensitiv, ikke modul (en utkvittering skriver avvik på vegne
  av Oppgaver). Men `INSERT … RETURNING` sjekkes mot lesepolicyen.
- `rls_skjulte_sensitive(tabell)` gir antallet sensitive saker brukeren ikke ser, bare tallet.

Sensitive saker forsvinner dermed også fra søk, AI-rådgiveren, dashbordtall og eksport, som
alle kjører i brukerens kontekst. Varsler (`mottakere(…, rettighet)`) går bare til dem med
tilgang til modulen, og en sensitiv kontrakt nevnes bare for den som ser den — aldri i
lagets webhook-kanal. Statistikk i plattformpanelet teller rader uten tittel og innhold.

## Sensitive saker

Merkes med `PUT …/<sak>/sensitiv` (`lib/sensitiv.ts`), som krever `<modul>.sensitiv_merk`
(Redigere + Ser sensitive). Kolonnene `sensitive`, `sensitive_set_by` (navn),
`sensitive_set_by_user_id` og `sensitive_set_at`. Hendelsesloggen får sakstype og nummer,
ikke tittel. `GET …/sensitive/<modul>` gir antallet skjulte.

| Modul | Tabeller |
|---|---|
| Avvik | `deviations` |
| Driftslogg | `log_entries` |
| Internkontroll | `hazards`, `safety_rounds`, `hms_evaluations` |
| Kontrakter | `contracts` |
| Dokumentarkiv | `documents` |
| Økonomi | `supplier_invoices` |

Eierregisteret (`unit_owners`) og parkeringens leietakere/venteliste er personopplysninger
i hele tabellen, ikke per sak, og har derfor ikke merkingen. De skjules sammen med modulen.

## Grensesnittet

- `/api/meg` gir per org `tilgangsniva` (navn), `tilgang` (effektiv) og `rettigheter`.
  Klienten spør `kan("avvik.journal")` fra `useOkt()` — aldri nivåverdier. Feltet `nivaa`
  er fjernet fra svaret, så kompilatoren fant alle de gamle sammenligningene.
- Menyen (`menyFor(…, synlig)`) skjuler moduler med Ingen; Brukere vises bare for
  Kontoadmin; Innstillinger for Kontoadmin og for den som kan endre avvikskategorier eller
  bygningsinfo (fanene der gates hver for seg). Direkte URL til en skjult modul gir en
  forklaring i Layout (`menynokkelForSti`), ikke en tom side. Dashbordet er alltid synlig;
  kort fra moduler uten tilgang hentes ikke og vises ikke.
- **Brukere:** kolonnen Tilgangsnivå med «+ N unntak» og sluttdato. Brukermodalen åpner på
  fanen Tilgang: nivåkort (Standard/Eget), tabell per modul (`Modultabell` i
  `components/Tilgangsoppsett.tsx`) med Ingen/Lese/Redigere, «Ser sensitive», «Unntak» med
  «nullstill», rettighetene i klartekst ved klikk på modulnavnet, sluttdato, oppsummering og
  menyen brukeren får. Tittelen foreslår et nivå (`TITTEL_FORSLAG`).
- **Innstillinger › Tilgangsnivåer:** «Standard fra DriftIQ» (låst, «Kopier til eget nivå»)
  og «Lagets egne» (merket Eget, «+ Legg til eget»), med antall brukere per nivå.
- **Sensitive saker:** `SensitivBryter` (vises bare med `<modul>.sensitiv_merk`) i avviks-
  detaljen, kontraktmodalen, dokumentdetaljen, fakturadetaljen, risikoskuffen, vernerunden og
  på manuelle logglinjer. `SkjulteSensitive` viser «N saker er skjult fordi de er sensitive»
  i listene for Avvik, Driftslogg, Kontrakter, Dokumentarkiv, Økonomi og Internkontroll.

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
