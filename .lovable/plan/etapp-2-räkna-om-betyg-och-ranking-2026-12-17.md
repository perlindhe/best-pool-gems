# Etapp 2: räkna om betyg och ranking

Endast etapp 2. Ingen ändring av design, viktning, nivåkrav, hotellfakta, adresser, filter eller navigering.

## Förutsättning (kontrollerad)

- Rensningen är genomförd: alla 1 644 recensioner är märkta, och bara de 264 som är märkta `pool_specific` räknas.
- En avvikelse mot instruktionen: Cap Vermells recension är inte bortklassad. Den börjar med personal, rum, utsikt och prisvärdhet men har ett stycke om poolen, och enligt ditt tidigare val bedöms hela texten. Den räknas därför fortfarande, och Cap Vermell behåller 8.5 med 1 poolrecension. Om du vill att den ska avvisas, avslå planen och säg det, så ändrar jag regeln innan omräkningen.

## Vad omräkningen ger (simulerad utan att spara)

- 261 hotell räknas om. Inga fel i simuleringen.
- Hotell med giltigt Pool Score: 80 före, 75 efter.
- 5 hotell förlorar sitt betyg eftersom ingen poolspecifik recension finns kvar: The Beverly Hills Hotel, Hôtel Brach Paris, Hotel Bel-Air, The Standard Downtown LA och Monument Hotel.
- 36 hotell till får ändrat antal poolrecensioner; 23 av dem får ett något ändrat betyg (som mest 0,3). Inget hotell som behåller sitt betyg ändras med 0,5 eller mer.
- Bvlgari Hotel London: 7.6 blir 7.5, 3 poolrecensioner blir 2.
- Alla 75 betyg ligger kvar på nuvarande lägsta säkerhetsnivå (Preliminary); inget hotell når Medium eller High.

## Ändringar

1. Räkna om alla 261 hotell med den befintliga modellen: antal poolrecensioner, positiv andel, faktorpoäng, antal faktorer med underlag, Pool Score och säkerhetsnivå.
2. Hotell som inte längre uppfyller minimikraven förlorar sitt betyg och sitt godkännande. Det gamla betyget sparas inte kvar någonstans.
3. Rankingen byggs av sidorna direkt från de omräknade värdena med nuvarande ordningsregel, så den uppdateras i samma stund. Hotell utan betyg listas efter de rankade, utan nummer, som i dag.
4. Texten för hotell utan betyg ändras från "Pool Score pending" till "Not yet scored" på alla ställen där den visas. Utseendet ändras inte.
5. Körningen görs utan AI-anrop och utan krediter, och hämtar inga nya recensioner.

## Kontroller efter körningen

- Cap Vermell: betyg och antal enligt ovan.
- Bvlgari: bara de 2 poolspecifika recensionerna räknas.
- Antalet poolrecensioner är samma på hotellkort och hotellsida för de berörda hotellen (kontrolleras i webbläsaren på Bvlgari, Cap Vermell och ett hotell som förlorat betyget).
- Antalet rankade hotell är samma på startsidan och rankingsidan.
- Inget av de 5 hotellen visar ett gammalt betyg på kort, profil eller jämförelsesida.
- En andra körning ändrar inga värden.
- Befintliga testgrupper körs, och texten i dem uppdateras till "Not yet scored".

## Rapport

Antal omräknade hotell, antal med giltigt Pool Score, antal som blev "Not yet scored", topp 10, Cap Vermell, Bvlgari, hotell med ändring på minst 0,5 och eventuella fel. Därefter stopp.

## Tekniska detaljer

- Nytt engångsskript `scripts/recompute-pool-scores.mjs` som för varje rad i `pool_scores_evidence` anropar befintliga `saveEvidenceReport` (ingen `ingestPoolComments`, ingen AI). `--dry-run` skriver bara jämförelsen. Före- och eftervärden skrivs till en rapportfil under `/tmp`.
- `saveEvidenceReport` drar redan tillbaka systemets godkännande när underlaget inte räcker; `public_hotels_view.pool_score_0_10` blir då NULL, och `pool_review_count` läses från de sparade indata.
- Rankingordningen kommer från `compareRanked` i `src/lib/hotel-status.ts` vid sidladdning; `hotels.rank_position` används inte för den och rörs inte.
- Etiketten ändras i de centrala konstanterna i `src/lib/hotel-status.ts` och `src/lib/evidence-score.ts`, samt de hårdkodade texterna i `rankings.tsx`, `compare.$pair.tsx`, `about.tsx` och `EvidenceScorePanel.tsx`.
- Sidorna har ingen egen cache för betyg; bara sitemap cachas en timme.
- Projektminnet uppdateras med den nya texten "Not yet scored".
