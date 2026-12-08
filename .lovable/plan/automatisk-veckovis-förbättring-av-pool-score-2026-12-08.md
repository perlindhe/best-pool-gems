# Automatisk veckovis förbättring av Pool Score

En serverbaserad process hämtar nya poolrecensioner varje måndag 03:00 UTC för befintliga publicerade hotell, klassar dem och räknar om Pool Score med den befintliga scoringfunktionen. Scoringfaktorer, vikter, poolfakta och design ändras inte.

## Nuläge (kontrollerat)

- Recensioner hämtas redan via Google Places och Tripadvisors officiella API:er (nycklar finns som server-secrets). Ingen HTML-skrapning.
- Alla 261 publicerade hotell har en extern identifierare (Google place ID och/eller Tripadvisor location ID).
- Klassning sker med AI (Gemini Flash), vilket du har valt. AI:n ger också ett säkerhetsvärde, och värden under 0,80 räknas inte.
- Alla schemalagda jobb togs bort tidigare för att spara krediter, och automatiseringen är pausad. Den här planen öppnar automatiseringen igen, men bara för recensioner.
- Begränsning: Googles och Tripadvisors API:er ger högst cirka 5 recensioner per hotell och anrop. "Max 20 per hotell" blir alltså ett tak som sällan nås.

## Vad som byggs

1. **Schema:** ett pg_cron-jobb varje måndag 03:00 UTC (en körning per vecka). Det anropar en skyddad serverväg med en hemlig token. En körning startar inte om en tidigare körning fortfarande pågår.
2. **Urval:** endast publicerade hotell, högst 25 per körning. Prioritet: pending, sedan preliminary, sedan nära Medium (flest recensioner först), sedan övriga.
3. **Matchning:** endast via sparat Google place ID eller Tripadvisor location ID. Hotell utan ID hoppas över, och ingen matchning sker på namn.
4. **Validering:** extern ID eller URL, datum, text på minst 20 tecken och högst 36 månader gammal. Framtida datum, för gamla recensioner och dubbletter avvisas.
5. **Poolfilter:** den befintliga `isPoolSpecific` utökas med fraser (bland annat poolside, pool deck, sunbeds by the pool och water temperature) och med vanliga uttryck på spanska, tyska, franska, italienska och svenska. En ny kontroll `isTooGeneric` sorterar bort uppräkningar som "gym, spa and pool" när ingen aspekt av poolen beskrivs.
6. **Sentiment:** positive, mixed, critical eller neutral. Bara poolavsnittet bedöms. Resultat under 0,80 i säkerhet får status uncertain och räknas inte.
7. **Dubbletter:** kontroll via extern ID, URL, normaliserad text, samt hotell och datum.
8. **Omräkning:** befintliga `saveEvidenceReport` och `calculatePoolScore` räknar om review count, betyg, confidence, status och rankingplats. Ingen ny scoringfunktion.
9. **Felsäkerhet:** ingenting raderas eller nollställs. Fel loggas och processen fortsätter med nästa hotell. Poolfakta, namn, destination och publicering rörs aldrig.
10. **Logg:** en rad per körning med started_at, finished_at, hotels_checked, reviews_fetched/accepted/rejected, scores_updated, errors_count och status. Inga nycklar loggas.

## Tekniska detaljer

- Migration: tabellen `review_ingest_runs` (endast service_role), nya kolumner på `pool_comments` (`external_review_id`, `published_at` om den saknas, `classification_confidence`, `status` med not_pool_specific/too_generic/uncertain/duplicate) samt ett unikt index på (source, external_review_id).
- Räkningen (`summarizeComments`, `pool_review_count` i vyn) räknar bara positive/mixed/critical med godkänd status.
- Ny route `src/routes/api/public/review-ingest.ts` med token-verifiering och lås (`locked_until`), tillsammans med `src/server/review-ingest.server.ts`.
- Undantag i `automation-pause.ts` gäller bara recensionsprocessen. Övrig automation förblir pausad.
- Tester i `scripts/qa-review-ingest.mjs` för spec-punkterna 1–15, med mockade API-svar. Punkten "API-fel raderar ingen data" körs mot en kopia av raderna i minnet.

## Kostnad

Per vecka: högst 25 hotell × 2 API-anrop och en kort AI-batch per hotell med nya recensioner, uppskattningsvis ett par krediter per vecka. Hotell utan nya recensioner anropar inte AI:n. Ett krediteller policyfel (402/403) pausar processen till nästa vecka i stället för att försöka igen.
