# Etapp 3: Early score och sortering efter underlagets styrka

Bara denna etapp. Faktorer, vikter, maxpoäng och själva betygen rörs inte. Ingen ny design, inga nya rutor.

## Nuläge (kontrollerat i databasen i dag)

- 75 hotell har ett Pool Score. Alla ligger på nivån Preliminary, ingen på Medium eller High.
- 59 av dem bygger på 1–2 poolrecensioner, 16 på 3–7.
- Rankingen sorteras i dag på Pool Score först. Nivån avgör bara vid lika betyg. Därför ligger Cap Vermell (8.5, 1 recension) överst.
- 42 hotell visas i den numrerade rankingen (övriga med betyg stoppas av publiceringsgrinden, som inte ändras).

## Vad som ändras

### 1. Ny nivå: Early score

| Nivå | Poolrecensioner | Faktorer |
|---|---|---|
| Early score | 1–2 | minst 3 av 5 (som i dag) |
| Preliminary score | minst 3 | minst 3 av 5 |
| Medium confidence | minst 8 | minst 4 av 5 |
| High confidence | minst 15 | 5 av 5 |
| Not yet scored | inget giltigt betyg | – |

Bara recensioner märkta `pool_specific` räknas, precis som efter etapp 1 och 2. Kravet för att alls få ett betyg är oförändrat.

### 2. Ny rankingordning

Nivå först: High, Medium, Preliminary, Early, Not yet scored. Inom varje nivå: högst Pool Score, därefter flest poolrecensioner, därefter namn. Samma ordning på rankingsidan, destinationssidor, guider och startsidan, eftersom alla använder samma sorteringsregel.

Early-hotell behåller en numrerad plats, men alltid efter alla Preliminary, Medium och High. Antalet rankade hotell ändras inte.

### 3. Presentation

- Hotellkort och hotellsidor visar samma nivåtext bredvid betyget: "Early score", "Preliminary score", "Medium confidence" eller "High confidence".
- Rankingens befintliga confidence-filter får valet "Early scores".
- "Not yet scored" visas utan siffra, som i dag.
- Raden under rubriken på rankingsidan justeras till den nya ordningen (en mening, ingen ny ruta).

### 4. Metodsidan

Den befintliga punktlistan på About-sidan får den efterfrågade meningen ordagrant:

> Hotels are grouped by evidence level before being ordered by Pool Score. This prevents hotels with very limited guest feedback from ranking above hotels supported by stronger evidence.

samt gränserna för Early, Preliminary, Medium och High. Den gamla raden "Confidence only breaks ties" tas bort.

### 5. Kontroller

- Tester för: 1–2 recensioner ger Early, 3 ger Preliminary, Early hamnar aldrig före Preliminary/Medium/High oavsett betyg, antalet rankade är oförändrat (42), betygen är identiska före och efter.
- Webbläsarkontroll: rankingsidans ordning, filtret "Early scores", samma nivå på kort och hotellsida för Cap Vermell, Bvlgari och Daios Cove.
- Befintliga testgrupper ska vara gröna.

### 6. Rapport

Antal hotell per nivå, ny topp 20, Cap Vermells och Bvlgaris placering och nivå, hotell som visas som Not yet scored, och bekräftelse att inga vikter ändrades. Därefter stopp.

## Förväntat resultat

- Av de 75 hotellen med betyg: 16 Preliminary, 59 Early, 0 Medium, 0 High. Fördelningen bland de 42 rankade rapporteras efter körningen.
- Ny etta blir sannolikt Daios Cove (8.0, 3 recensioner), följt av bland andra Grecotel Creta Palace (7.5) och Avra Imperial (7.4).
- Cap Vermell (8.5, 1 recension) blir Early score och hamnar först bland Early-hotellen, efter alla Preliminary.
- Bvlgari (7.5, 2 recensioner) blir Early score.

## Tekniska detaljer

- `src/lib/evidence-score.ts`: `ConfidenceLevel` får `"early"`; ny konstant `MIN_PRELIMINARY_COMMENTS = 3`; `calculateConfidence` returnerar `early` för 1–2 recensioner; `hasNumberedPlace` inkluderar `early`; `CONFIDENCE_ORDER` blir high 0, medium 1, limited 2, early 3, pending 4. `isRankedConfidence` (indexering) lämnas orörd.
- `src/lib/hotel-status.ts`: `compareRanked` jämför nivå före betyg; `CONFIDENCE_LABEL.early = "Early score"`; `primaryStatusLabel` returnerar "Early score" för early; `qualityStatus` får "Early".
- `src/components/HotelPoolCard.tsx` och `src/components/EvidenceScorePanel.tsx`: nivåtexten hämtas från den centrala etiketten (i dag står "Limited confidence" hårdkodat i panelen).
- `src/routes/rankings.tsx`, `src/lib/rankings.functions.ts`, `src/server/canonical-hotels.server.ts`: filtervärdet `early` läggs till.
- `src/routes/about.tsx`: metodtexten.
- `src/routes/admin.pool-quality.tsx`, `src/lib/pool-quality.functions.ts`, `src/lib/review-ingest.ts`: känner igen den nya nivån (Early prioriteras som Preliminary i recensionshämtningen).
- Migrering: kontrollregeln på `pool_scores_evidence.confidence_level` tillåter även `early`. Därefter körs befintliga `scripts/recompute-pool-scores.mjs` så att den sparade nivån uppdateras; betygen ska bli identiska, vilket skriptet rapporterar.
- Tester i `scripts/qa-pool-score-v3.mjs` och `scripts/qa-evidence-score.mjs`; projektminnet och regeln i AGENTS.md om rankingordningen uppdateras.

## Att känna till

- Hotellsidan visar i dag "Pool facts verified" / "Fully verified" i stället för "Medium/High confidence" för de två högsta nivåerna, medan rankingkorten visar confidence-texten. Inget hotell ligger där ännu. För att kort och hotellsida alltid ska visa samma nivå byter jag hotellsidans text till confidence-nivån även för dessa.
