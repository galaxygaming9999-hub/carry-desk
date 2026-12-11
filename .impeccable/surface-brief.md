# Surface brief: Carry Desk web app (web/src)

Scope: every page (desk, asset panel, funding map, venue spreads, method). Mode: Operate.
Audience: crypto and tokenized-stock traders weighing a funding carry; hackathon judges on laptops.
Job: find where a short collects funding, check it survives Solana swap costs and fees, see the risks.
Constraints: keep all data, features, copy facts and accessibility; standard web controls; light and dark.

## Direction contract

- THESIS: Funding is a timetable. Each venue pays on a schedule (every 1h, 4h, 8h), and getting the interval wrong is the
  classic 8x error. The desk reads like a station departure board, not a generic grey crypto dashboard with one accent.
- OWN-WORLD: White timetable paper and cool grey secondary plane; a full-width platform-navy rail carries brand and pages;
  departure-board yellow marks "now", the next payment and the active page; signal red only for shorts paying or failures;
  blue pole for shorts paid. Overpass (signage grotesk) for UI, Overpass Mono for tickers and figures. Square-ish 4px plates,
  hairline rules instead of cards, platform-number badges for the trade's ordered steps.
- STORY: The visitor scans the board, sees the best paying venue per asset and when it next pays, opens an asset, follows
  the steps (spot leg, short leg, what it pays, risk) and leaves knowing the net carry and what can break it.
- FIRST VIEWPORT: Navy rail (brand, pages, wallet, theme). Under it one line stating the trade, a hairline-divided strip of
  four top departures, the filter toolbar, then the board table whose last column is a 24h payment schedule strip with a
  countdown. Primary action: open a row.
- FORM: Departure board / railway timetable. seed: none (pinned) "Departure board (Recommended)", chosen by the user.
- FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

Signature move: the payment schedule strip (ticks for every payment in the next 24h, UTC-aligned, yellow "now" cursor,
"every 8h · next in 3h 23m"), on the desk and in the panel's venue table.
