# Spärrar mot för många anrop i den veckovisa recensionsprocessen

Detta läggs ovanpå den godkända planen för automatisk förbättring av Pool Score. Delar av den är redan byggda: regler, hämtning, AI-klassning och körlogg. Kvar att bygga: den skyddade adressen, schemat och testerna. Spärrarna nedan byggs in innan schemat slås på.

## Hårda tak per körning (en gång i veckan)

- Högst 25 hotell.
- Högst 1 anrop till Google och 1 till Tripadvisor per hotell. Det ger högst 50 källanrop per vecka, cirka 220 i månaden. Det ligger långt under Googles och Tripadvisors gratisgränser.
- Högst 1 AI-anrop per hotell och bara när det finns nya poolrecensioner. Det ger högst 25 AI-anrop i veckan, med korta texter (max 600 tecken per recension och max 20 recensioner).
- Ett hotell som kontrollerats de senaste 28 dagarna hoppas över. Ett och samma hotell kan alltså inte hämtas oftare än en gång i månaden.

## Månadstak (räknas från körloggen)

- Högst 250 källanrop och 100 AI-anrop per kalendermånad. Taket nås inte vid normal drift. Om det nås startar ingen ny körning förrän nästa månad, och det loggas.

## Stopp vid problem

- Om Google eller Tripadvisor svarar 429 (för många anrop) eller 403 (kvoten slut) slutar processen anropa den källan resten av körningen.
- Om AI:n svarar att krediterna är slut (402/403) avbryts körningen och pausas till nästa vecka. Den försöker inte igen.
- 3 fel i rad avbryter körningen.
- Inga automatiska omförsök av hämtningar eller AI-anrop inom samma körning.

## Skydd mot dubbla körningar och okända anrop

- Bara en körning åt gången (redan byggt med lås i databasen).
- Adressen kräver Lovable Clouds schemaläggningsnyckel. Andra anropare får 401 och kan inte starta processen.
- Utöver ett låst intervall på minst 6 dagar mellan lyckade körningar: även om schemat eller adressen anropas oftare händer ingenting.

## Synlighet

- Körloggen sparar antalet källanrop och AI-anrop per körning, så månadstaket kan räknas och du kan se förbrukningen.

## Tekniska detaljer

- Konstanter i `src/lib/review-ingest.ts`: `MAX_SOURCE_CALLS_PER_MONTH = 250`, `MAX_AI_CALLS_PER_MONTH = 100`, `MIN_DAYS_BETWEEN_RUNS = 6`, `RECHECK_DAYS = 28`, `MAX_CONSECUTIVE_ERRORS = 3`, plus en ren funktion `budgetCheck(runsThisMonth, lastSuccessAt, now)`.
- Nya kolumner `source_calls` och `ai_calls` på `review_ingest_runs` (migration).
- `src/routes/api/public/review-ingest.ts` verifierar `authenticateCronRequest` och kör `runReviewIngest`.
- Schemat skapas med den hanterade schemaläggningen: `0 3 * * 1` (måndag 03:00 UTC), 1 körning per vecka.
- Tester i `scripts/qa-review-ingest.mjs` täcker också budgetstoppet, intervallspärren, källstopp vid 429 och avbrott efter 3 fel.
