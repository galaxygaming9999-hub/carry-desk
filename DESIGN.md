# Carry Desk design system: the night departure board

Funding is a timetable: each venue pays every 1h, 4h or 8h, and a short must be open at the settlement moment to collect.
So the desk is a station departure board, read at night. Research basis (Dec 2026): Hyperliquid funding comparison,
Loris Tools, Pendle Boros, Coinglass, Velo, Ethena. The category is dark, dense and tabular; none of them shows *when* the
next payment lands. That gap is our signature.

## Themes
- Night (default): board-black `#080b10` ground, `#0b0f15` tables, `#19212b` hairlines, ink `#e9edf3`, muted `#9ba7b6` (8.4:1), faint `#7c8898` (5.3:1).
- Day: white timetable paper under the same black rail. Chosen with the toggle; the departure board stays a board in both.
- Theme is applied by an inline script before first paint (no flash). Dark unless the visitor picks light.

## Colour roles
- Rail and board `#0c1118`. Departure-board yellow `--sign #ffc940`: now, next payment, active page, primary action (night), step plates, logo.
- Long leg / gains `--pos`, short leg / shorts paying `--neg`; never decorative.
- Funding heat is diverging (blue = shorts paid, red = shorts pay) around a neutral midpoint, always beside the printed value.

## Type
- Overpass Variable for the interface, Overpass Mono Variable for figures, tickers and times (self-hosted, @fontsource).
- Hero statement 30-46px / 800 / -0.03em. Table heads 11px uppercase 0.07em. Figures tabular and right aligned.

## Signature components
- **Departures board** (`web/src/Departures.tsx`): the 7 best-paying carries ordered by next payment time, split-flap tiles that flip
  (staggered 28ms per tile) when a value changes, UTC flap clock, "Boarding" when a payment is under 10 minutes away.
- **Schedule strip** (`Schedule` in `web/src/ui.tsx`): ticks for every payment in the next 24h, yellow now-cursor, countdown.
- UTC-aligned settlement is an assumption, stated in tooltips, the board footer and the Method page.

## Functions
- Unit toggle APR / 8h % / 8h bp (`web/src/units.tsx`), persisted, applied to desk, leaders, board and funding map.
- Symbol/name/token search with an empty state; asset logos from CoinGecko with monogram fallback; hover "Plan" affordance per row.

## Structure and motion
- Rules over cards: leaders are a ruled 2x2 list; tables sit in one 12px-radius frame; panel sections divided by hairlines.
- 150-320ms ease-out; reduced motion removes all animation including flaps and the boarding blink.
