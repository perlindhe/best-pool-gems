# Steg 1: rätta poolklassificeringen

Endast steg 1 i den uppladdade specifikationen. Steg 2–5 påbörjas inte.

## Vad jag hittade

- Det finns redan regler för detta, men de är uppdelade på två ställen och används olika: betyget och profilsidan kräver bara att ett poolord finns i texten, medan den nya veckovisa hämtningen dessutom avvisar recensioner där poolen bara räknas upp i en lista.
- De fyra exempeltexterna i specifikationen klassas redan rätt av de striktare reglerna (två "not_pool_specific", en "pool_specific", en "too_generic").
- Av 1 644 sparade recensioner räknas 312 i dag. Med den striktare regeln skulle 268 fortsatt räknas, 43 bli "too_generic" och 1 bli "not_pool_specific". Det är en förhandsräkning; inget har ändrats.
- De två exemplen från Cap Vermell och Bvlgari är i databasen inledningen på längre recensioner. Längre ner beskriver båda poolen konkret (Cap Vermell: "The pool area is beautiful, although ... on the smaller side ... plenty of loungers"; Bvlgari: "the pool is truly the best we've seen in London"). De ser generella ut på sajten eftersom profilsidan visar recensionens första 420 tecken i stället för stycket om poolen.

## Beslut

Hela recensionstexten bedöms. De fullständiga Cap Vermell- och Bvlgari-recensionerna fortsätter därför räknas, eftersom de beskriver poolen längre ner. De korta utdragen i specifikationen (utan poolstycket) ger `not_pool_specific` och testas så. Att profilsidan visar poolstycket i stället för inledningen hör till steg 5.

## Ändringar

1. En central funktion `classifyPoolSpecificity(reviewText)` som returnerar `pool_specific`, `too_generic` eller `not_pool_specific`.
   - Läser bara recensionstexten, aldrig hotellnamn, beskrivning eller metadata.
   - `not_pool_specific`: inget poolord i texten.
   - `too_generic`: poolord finns, men ingen mening som nämner poolen beskriver den (storlek, temperatur, uppvärmning, renlighet, trängsel, poolområde, solstolar, utsikt, service eller en tydlig upplevelse). Beröm som gäller en hel uppräkning ("the gym, pool and sauna exceed...", "the facilities, including the pool and gym, were good") räknas inte som beskrivning av poolen.
   - `pool_specific`: minst en mening beskriver poolen.
   - Originaltexten ändras aldrig.
2. Betygsberäkningen och den veckovisa hämtningen använder samma funktion, så att bara `pool_specific` kan få positivt, blandat eller kritiskt omdöme framöver.
3. Sparade betyg och sparade recensioner lämnas orörda i detta steg. Omklassning och omräkning görs i steg 2, och då byter även profilsidans urval till samma funktion så att visade kommentarer och betyg fortsätter stämma överens.

## Tester

Nya testfall i den befintliga testfilen för recensionsregler:

- Cap Vermell-texten från specifikationen ger `not_pool_specific`.
- Bvlgari-texten om service ger `not_pool_specific`.
- "The pool is proper length, not a token one, and it was rarely busy." ger `pool_specific`.
- "The amenities such as the gym, pool and sauna exceed any hotel offering." ger `too_generic`.
- "The hotel has a gym, spa and pool." och "The facilities, including the pool and gym, were good." ger `too_generic`.
- "The staff were friendly, our room was beautiful and the hotel offered excellent value." ger `not_pool_specific`.
- Hotellnamn eller metadata som innehåller "pool" påverkar inte resultatet.
- Antalet rader och texterna i recensionstabellen är oförändrade efter steget.

Befintliga testgrupper körs också.

## Rapport efter steget

Ändrade filer och funktioner, körda tester och resultat, antal påverkade hotell och recensioner (väntat: 0 ändrade i databasen, plus förhandsräkningen inför steg 2) och kvarstående problem.

## Tekniska detaljer

- `classifyPoolSpecificity` läggs i `src/lib/evidence-score.ts` bredvid `POOL_TERMS`; aspektorden och meningsuppdelningen flyttas dit från `src/lib/review-ingest.ts`.
- `isPoolSpecific` behålls som poolordskontroll; `poolContentReason` i `review-ingest.ts` blir en tunn omslagning av den nya funktionen.
- `summarizeComments` hoppar över allt som inte är `pool_specific`. Sparade betyg i `public_hotels_view.pool_score_0_10` räknas inte om förrän steg 2.
- `relevantSentiment` i `src/server/hotel-detail.server.ts` byts i steg 2, inte nu.
- Listregeln skärps: en mening där poolordet står i en uppräkning med andra faciliteter räknas som beskrivande bara om beskrivningen står intill poolordet, inte om den gäller hela listan.
- Tester i `scripts/qa-review-ingest.mjs`; inga migreringar.
