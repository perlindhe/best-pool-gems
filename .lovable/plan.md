# Etapp 1: rensa befintliga poolrecensioner

Endast etapp 1. Betyg, antal poolrecensioner och ranking räknas inte om förrän etapp 2 är godkänd.

## Nuläge (kontrollerat mot databasen)

- 1 644 recensioner är sparade. 312 av dem ingår i dag i poängunderlaget.
- Med den godkända klassningen från steg 1 skulle 264 av de 312 vara kvar och 48 lämna underlaget: 26 där poolen bara räknas upp bland faciliteter, 21 där poolen nämns utan något konkret, 1 utan poolord.
- Hotel Cap Vermell Grand har 1 räknad recension. Den börjar med personal, rum, utsikt och prisvärdhet, men innehåller längre ner ett stycke om poolen ("The pool area is beautiful, although ... on the smaller side ... plenty of loungers"). Enligt ditt tidigare val bedöms hela texten, så den är kvar som poolspecifik. Hotellets övriga generella recensioner räknas inte.
- Bvlgari Hotel London har 3 räknade recensioner. Den som bara räknar upp "gym, pool and sauna" tas bort ur underlaget; 2 blir kvar, båda med konkret poolbeskrivning.
- Profilsidan visar recensionens första rader i stället för stycket om poolen. Det är därför Cap Vermell-recensionen ser generell ut på sajten.
- Varje hotells antal poolrecensioner och betyg är sparade värden och ändras inte av märkningen.

## Ändringar

1. Varje sparad recension får en märkning med klassningens svar: `pool_specific`, `too_generic`, `not_pool_specific` eller `uncertain`. Originaltext, källa, författare och datum rörs inte, och inget raderas.
2. De 48 recensioner som i dag räknas men inte är poolspecifika markeras som exkluderade med klassningens svar som skäl. Bara `pool_specific` kan därefter ingå i poängunderlaget.
3. Körningen görs en gång, utan AI-anrop och utan krediter. Den kan köras igen utan att något ändras en andra gång. Recensioner som en redaktör har bedömt manuellt skrivs inte över (det finns inga sådana i dag).
4. Profilsidans urval under "What guests say" byter till samma klassning, så att inget äldre poolfilter finns kvar.
5. Kommentarerna på profilsidan visar meningarna om poolen i stället för recensionens inledning. Den lagrade texten ändras inte. Detta är den enda synliga ändringen, och den gör att Cap Vermell- och Bvlgari-kommentarerna visar sitt poolinnehåll.

## Följd som syns före etapp 2

De 48 exkluderade recensionerna försvinner direkt från profilsidornas kommentarslistor, medan betyget och antalet poolrecensioner står kvar tills etapp 2 räknar om dem. 40 hotell berörs, varav 11 då saknar räknade poolrecensioner.

## Tester och kontroller

- Antal rader och recensionstexterna är identiska före och efter.
- Efter körningen räknas bara recensioner märkta `pool_specific`; förväntat 264.
- En andra körning ändrar 0 rader.
- Cap Vermell: ingen recension utan poolbeskrivning räknas; den visade kommentaren är stycket om poolen.
- Bvlgari: facilitetslistan räknas inte; 2 poolspecifika kvar.
- Sparade betyg, antal poolrecensioner och rankingordning är oförändrade.
- Befintliga testgrupper körs.

## Rapport

Antal recensioner före kontrollen, antal godkända poolspecifika, antal borttagna ur poängunderlaget, resultat för Cap Vermell och Bvlgari. Därefter stopp.

## Tekniska detaljer

- Migrering: ny nullable kolumn `pool_comments.pool_specificity` med check på de fyra värdena.
- Engångsskript `scripts/classify-stored-reviews.mjs` läser `id, raw_text`, kör `classifyPoolSpecificity` och skriver `pool_specificity` för alla rader. För rader med `relevance = 'pool'`, sentiment positive/mixed/negative, `excluded_reason IS NULL` och utan `editor_relevance`/`editor_sentiment` sätts `excluded_reason` till klassningens svar när det inte är `pool_specific`.
- `relevantSentiment` i `src/server/hotel-detail.server.ts` använder `classifyPoolSpecificity`; `excerpt` bygger utdraget från `poolSentences` (max 420 tecken som i dag).
- `review-ingest.server.ts` skriver `pool_specificity` för nya recensioner.
- `saveEvidenceReport` anropas inte; `pool_review_count`, `pool_score_0_10` och `rank_position` rörs inte.
- AGENTS.md: regeln om `isPoolSpecific` ersätts av regeln om `classifyPoolSpecificity`.
