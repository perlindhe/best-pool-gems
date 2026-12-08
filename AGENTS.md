
- Pool Score criteria, weights, max points and version live only in src/lib/pool-score-config.ts; the per-hotel value comes only from public_hotels_view.pool_score_0_10 (approved evidence score) — why: one model, one value on every page.
- Per-fact source labels use src/lib/fact-citation.ts and require field-specific evidence; generic hotel sources never imply a fact was verified — why: attribution must not invent verification.
- Every booking CTA URL comes from src/lib/booking-url.ts (stored affiliate/booking link, else Booking.com search by name + city) — why: one rule, CTA never missing.
- Public hotel lists pass through canDisplayHotel (src/lib/hotel-status.ts) via onlyDisplayable in canonical-hotels.server.ts; Pool Score/confidence come only from calculatePoolScore — why: one gate, one score function on every page.
- The one visitor-facing status label comes from primaryStatusLabel, and card/key facts come from cardFacts/keyFacts (src/lib/hotel-status.ts); conflicting fact types (conflictingFactKeys) are hidden, never shown — why: one label per hotel, no contradictory facts.
- Public pages hide unknown values instead of printing "Not verified"; unknowns are listed only inside the collapsed "Missing or unverified information" section — why: clean main info.
- Home and ranking hotel cards both render src/components/HotelPoolCard.tsx (compact/ranking modes); uncertain fields are hidden via getHotelDisplayWarnings in hotel-status.ts — why: one card, same facts on every page.
- Guest comments count toward Pool Score and appear on profiles only when isPoolSpecific (src/lib/evidence-score.ts) finds a pool term in the review text — why: reviews that never mention the pool must not affect the score.
- /admin/pool-quality is read-only and derives every value from listCanonicalHotels + calculatePoolScore/qualityStatus/poolQualityNextAction (hotel-status.ts) — why: admin numbers must match public pages exactly.
