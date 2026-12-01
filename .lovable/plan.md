# Förenkla och stabilisera Pool Score och hotellistor

Liten, försiktig uppdatering. Hotell, adresser, design, de fem faktorerna, källor och kommentarer behålls. Inga nya tabeller, ingen ny AI-insamling – omräkningen använder data som redan finns och kostar inga AI-credits.

## Vad som ändras för besökaren
- **Betyget** räknas på samma sätt överallt: poäng för bekräftade faktorer delat med maxpoängen för just de faktorerna, gånger 10, en decimal.
- **Saknat ≠ noll:** okänd uppvärmning räknas inte; bekräftat "ej uppvärmd" ger 0 av 15.
- **Gästkommentarer:** positiv 1, blandad 0,5, kritisk 0, neutral räknas inte. Utjämning (positiva + 7) / (antal + 10) × 40. Under 3 kommentarer → inget betyg.
- **Krav för betyg:** minst 3 av 5 faktorer, kommentarer bland dem, minst 3 kommentarer, minst en bekräftad pool. Annars "Pool Score pending – More pool-specific information is needed." Aldrig "0.0/10", "N/A" eller "—/10".
- **Säkerhetsnivåer:** High (5 faktorer + 15 kommentarer), Medium (4 + 8), Limited (3 + 3). Texten visar t.ex. "Medium confidence – Based on 4 of 5 factors and 12 pool-specific reviews".
- **Rankingen:** High/Medium får numrerad plats. Limited visas i en egen sektion "Preliminary Pool Scores" utan nummer. Pending får varken betyg eller plats.
- **Hotellkort visas bara när de är kompletta:** namn, destination, fungerande bild (nästa godkända bild provas om första är trasig), poolbeskrivning 30–180 tecken utan upprepade ord ("view view", "pool pool", dubbla kommatecken/mellanslag), minst en bekräftad gemensam pool, minst två poolfakta, och betyg eller tydlig pending-status. Gäller startsida, destinationssidor, ranking och andra listor. Hotellprofilerna ligger kvar på sina adresser.
- **Inga tomma rader:** fält, tabellrader och rubriker visas bara när det finns ett riktigt värde.
- **Metodsidan** beskriver exakt denna modell; äldre modellbeskrivningar tas bort.
- **Intern lista** i admin över hotell som döljs och vad som saknas (t.ex. bild, poolbeskrivning).

## Viktigt att veta
- De nya reglerna ändrar betygen. Utjämningen blir försiktigare och vissa hotell flyttas från huvudrankingen till "Preliminary". Hotell med bara två bekräftade faktorer blir pending.
- Hotell som idag saknar en giltig poolbeskrivning eller bild försvinner ur listorna tills de rättas. Jag rapporterar hur många det gäller innan publicering.

## Ordning
1. Inventera nuvarande betygsfält.
2. Ny central `calculatePoolScore` + tester.
3. `canDisplayHotel` + bild- och textkontroller.
4. Villkorlig visning av fält och sektioner.
5. Rankingsidan: huvudranking + Preliminary.
6. Räkna om alla hotell från sparade underlag (ingen AI).
7. Metodsidan.
8. Kontroll av hotellkort på mobil och dator.
9. Publicering först när alla tester passerar och du har sett rapporten.

## Tekniska detaljer
- `calculatePoolScore(hotel)` i `src/lib/hotel-status.ts` returnerar `{ score, status, confidence, factorsUsed, availableMaximumPoints, earnedPoints, reviewCount }`; byggs på `evidence-score.ts` (ny `scoreGuestSentiment` med mixed 0,5 och +7/+10, ny `calculateTotal` med min 3 faktorer, ny `calculateConfidence` enligt räknetrösklar). `REQUIRED_FACTORS` blir bara sentiment; poolkravet blir separat kontroll. Konfiguration stannar i `pool-score-config.ts`, version höjs till `evidence-v3`.
- Saknade värden: `null`, `undefined`, `""`, `"unknown"`, `"not verified"`.
- `canDisplayHotel(hotel)` → `{ canDisplay, missingFields }`, används i listladdning och i `HotelCard`. Bildfallback i kortet, trasiga bilder loggas till konsolen och admin-listan.
- Omräkning: skript som läser lagrade kommentarsklassningar och faktorer i `pool_scores_evidence`, skriver nya värden och uppdaterar `public_hotels_view`; inga raderingar. Lägger bara till kolumner om motsvarande saknas (troligen inga).
- 15 tester i `scripts/qa-evidence-score.mjs` enligt specifikationens lista; befintliga QA-skript ska fortsatt passera.
