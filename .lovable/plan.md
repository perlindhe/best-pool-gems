# Snabba visuella förbättringar

Mål: renare, mer konsekventa och trovärdigare hotellprofiler och rankingsidor. Inga ändringar av Pool Score-beräkningen, databasen, färger, typsnitt, adresser, navigeringens struktur på dator, källor eller bilder.

## Vad besökaren märker

1. **En statusetikett per hotell**: "Fully verified" bara vid hög säkerhet och 5 av 5 faktorer. Medium visar "Pool facts verified", limited visar "Preliminary score" och pending visar "Score pending". Etiketten visas en gång på kortet och direkt under Pool Score.
2. **"Limited confidence" byter namn till "Preliminary score"** i alla publika texter.
3. **Enklare rankingkort**: bild, namn, destination, betyg med status, en kort poolbeskrivning (högst 140 tecken, vanlig skrift, utan dubbla ord), högst fyra poolfakta i den angivna ordningen och en knapp, "View pool review". "Official website" och "Check availability" blir små textlänkar. Listan över varje enskild pool tas bort från korten.
4. **Tomma och osäkra värden döljs**: rader med "Not verified", "N/A", "—" och liknande visas inte i huvudinformationen. De samlas i en hopfälld ruta, "Missing or unverified information".
5. **Motstridiga uppgifter döljs**, till exempel både uppvärmd och ouppvärmd. Inget av värdena visas för besökaren, och adminläget får en varning. Ingen uppgift raderas.
6. **Bort från profilen**: "Included in rankings", "Score version" och de upprepade poolsammanfattningarna. Kvar blir en mening, till exempel "1 shared pool and 3 private pool categories".
7. **Pool Score blir tydligast**: ett stort block med betyg, status och underlag. Hotellbetyget visas mindre: "Hotel rating: 91/100 · Google 4.6 · Tripadvisor 4.5".
8. **Ny ordning på profilen**: bild och namn, Pool Score, Key pool facts (högst sex, bara riktiga värden, ingen tom ruta), gästkommentarer, foton, källor och metod, bokning. Detaljsektionerna är hopfällda från början.
9. **Galleriet**: sex bilder visas direkt, sedan "View all photos" som öppnar resten i en ruta. Trasiga bilder hoppas över.
10. **Färre versaler** i längre texter. Versaler blir kvar bara i små etiketter.
11. **Rankingfiltrens siffror** räknas från samma lista som visas, så de stämmer med antalet hotell du ser.
12. **Startsidan**: fem snabbfilter plus "View all filters", och filter utan träffar döljs. Introt byts till den nya texten som fungerar för alla destinationer.
13. **Mobilmenyn**: Home, Rankings, Destinations och About, med destinationerna i en meny. På dator flyttas destinationer som inte får plats till "More destinations".
14. **Ett datumformat** överallt: "16 September 2026".

## Teknisk sektion

- `src/lib/hotel-status.ts`: ny `primaryStatusLabel(hotel)` som utgår från konfidens och antal faktorer. `CONFIDENCE_LABEL.limited` blir "Preliminary score". Ny `conflictingFacts(hotel)` som jämför fält och pool-rader (barnpolicy, antal pooler, säsong, uppvärmning). Ny `cardFacts(hotel, max=4)` och `keyFacts(hotel, max=6)` med prioriteringsordningen. `cardPoolSummary` får gränsen 140 tecken, versaler blir vanlig skrift och dubbletter tvättas bort. Inget i `calculatePoolScore` eller `evidence-score.ts` ändras.
- `VerificationBadge.tsx` använder den nya etiketten. `HotelCard.tsx` och korten i `rankings.tsx` förenklas.
- `hotels.$slug.tsx` får ny sektionsordning, raden "Included in rankings" tas bort och `<details>` används för hopfällda delar. `EvidenceScorePanel.tsx` tappar "Score version" och får den nya hierarkin. `ScoreBreakdown.tsx` blir det mindre hotellbetyget.
- Galleriet visar sex bilder med en dialog för resten och `onError` som hoppar vidare till nästa bild.
- `rankings.tsx`: filtersiffrorna räknas från listan efter `onlyDisplayable`.
- `index.tsx`: nya filter och nytt intro. Filter med 0 träffar döljs utifrån räknade siffror.
- `SiteHeader.tsx`: mobilmeny och "More destinations".
- Datum: all publik formatering går via `formatScoreDate` / den gemensamma datumhjälpen.
- Adminläget i QA får visa motstridiga uppgifter som varning.
- Kontroll: befintliga QA-skript plus nya tester för statusetikett, konflikter och korttexter. Playwright körs på startsidan, rankingsidan och en profil per konfidensnivå, på mobil och dator. Huvudrankingen saknar i dag hotell med hög och medium säkerhet, så de profilerna kontrolleras bara om sådana finns.
