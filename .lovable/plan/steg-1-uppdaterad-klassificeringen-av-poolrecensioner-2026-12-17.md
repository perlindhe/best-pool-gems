# Steg 1 (uppdaterad): klassificeringen av poolrecensioner

Endast klassificeringsfunktionen och dess tester. Ingen sparad data, inget betyg och ingen publik sida ändras.

## Nuläge

- `classifyPoolSpecificity(reviewText)` finns sedan förra steget och används redan av betygsberäkningen och den veckovisa hämtningen.
- Alla sex obligatoriska testtexter i den nya specifikationen, och de tre exemplen under "Pool-specific", ger redan rätt svar med dagens funktion.
- Funktionen saknar svaret `uncertain`. En text som nämner poolen utan att beskriva den, och som inte är en uppräkning (t.ex. "The pool!"), blir i dag `too_generic`.
- Ett äldre filter finns kvar på ett ställe: urvalet av kommentarer under "What guests say" på hotellprofilen kräver bara att ett poolord finns.

## Ändringar

1. Lägg till `uncertain` som fjärde svar:
   - `not_pool_specific`: inget poolord i texten.
   - `pool_specific`: minst en mening som nämner poolen beskriver den konkret.
   - `too_generic`: poolen nämns bara som en punkt i en uppräkning av faciliteter.
   - `uncertain`: poolen nämns utanför en uppräkning, men ingen konkret beskrivning hittas.
2. Normalisera texten inne i funktionen före bedömningen: gemener, extra mellanslag bort, typografiska citationstecken till vanliga. Den lagrade texten rörs inte.
3. Komplettera de beskrivande orden så att alla aspekter i specifikationen täcks: inomhus/utomhus, skugga, barnregler och öppettider.
4. `uncertain` behandlas som exkluderad: räknas inte i betyget och skickas inte vidare till AI-bedömningen av omdöme i veckoprocessen. Omdöme (positivt, blandat, kritiskt, neutralt) sätts bara efter `pool_specific`.
5. Profilsidans äldre filter lämnas orört i detta steg, eftersom ingen publik sida får ändras. Det byts i engångsstädningen och redovisas i rapporten.

## Tester

I den befintliga testfilen för recensionsregler, ett testfall per text:

- Cap Vermell (generell) ger `not_pool_specific`.
- Bvlgari (generell) ger `not_pool_specific`.
- Bvlgari (facilitetslista) ger `too_generic`.
- Bvlgari ("The pool is a proper length...") ger `pool_specific`.
- Negativ ("overcrowded, the water was cold...") ger `pool_specific`.
- Blandad ("infinity pool has a beautiful sea view, but...") ger `pool_specific`.
- Övriga exempel i specifikationen: två `pool_specific`, två `too_generic`, ett `not_pool_specific`.
- "The pool!" ger `uncertain`, och en `uncertain`-recension räknas inte i betyget.
- Versaler, dubbla mellanslag och typografiska citationstecken ger samma svar som ren text.
- Den lagrade texten är oförändrad efter anropet; antal rader och räknade recensioner i databasen är samma före och efter.

Övriga testgrupper körs också.

## Rapport

Ändrad funktion, ändrade filer, resultat per obligatoriskt testfall, om allt passerar och var ett äldre poolfilter fortfarande används.

## Tekniska detaljer

- `src/lib/evidence-score.ts`: `PoolSpecificity` får `"uncertain"`; `classifyPoolSpecificity` normaliserar, och skiljer `too_generic` (alla poolmeningar är rena listor enligt `LIST_RE`) från `uncertain` (någon poolmening utanför lista utan träff i `ASPECT_RE`).
- `src/lib/review-ingest.ts`: `poolContentReason` och `RejectReason` får `uncertain`; sådana recensioner sparas som exkluderade med skälet `uncertain`, utan AI-anrop.
- `summarizeComments` räknar redan bara `pool_specific`; sparade värden i `public_hotels_view.pool_score_0_10` räknas inte om.
- `relevantSentiment` i `src/server/hotel-detail.server.ts` (använder `isPoolSpecific`) ändras inte nu.
- Tester i `scripts/qa-review-ingest.mjs`; ingen migrering.
