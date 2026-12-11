# Carry Desk design system: the departure board

Funding is a timetable: each venue pays every 1h, 4h or 8h, and reading the interval wrong is the classic 8x error.
So the desk reads like a station departure board.

## Palette (tokens in web/src/styles.css)
- Paper `--bg #fff`, secondary plane `--plane #f2f5f9`, ink `--ink #0b1a2e`, muted `--muted #4b5b6e` (6.9:1), faint `--faint #6c7a8b` (4.6:1).
- Platform navy rail `--rail #0a2650` carries brand, pages, wallet and the panel header.
- Departure-board yellow `--sign #ffc72c`: "now", the next payment, the active page, the logo plate. Never used for data meaning.
- Signal red `--neg` only when shorts pay or something failed; green `--pos` for gains.
- Funding colour is diverging: blue pole (shorts paid) / red pole (shorts pay) around a neutral grey, always beside a printed value.
- Night board (dark theme) is designed separately: navy-black paper, the same rail, yellow primary actions.

## Type
- Overpass Variable (signage grotesk) for the interface; Overpass Mono Variable for tickers, figures, times. Both self-hosted via @fontsource.
- Table heads: 11.5px uppercase, 0.04em tracking. Figures: tabular numerals, right aligned.

## Structure
- Rules, not cards: a 2px ink rule opens each board (table, departures strip, method sections, footer); hairlines divide rows.
- 4px radius plates; step plates (1-4) only where the order is the trade's real sequence (spot leg, short leg, payout, risk).

## Signature: the schedule strip (`Schedule` in web/src/ui.tsx)
One tick per funding payment over the next 24h, yellow "now" cursor at the left, the next payment drawn taller,
plus "every 8h / next in 2h 39m". UTC-aligned assumption is stated in the tooltip and on the Method page.

## Motion
150-220ms ease-out for hover, tab underline, panel slide; reduced-motion disables all of it.
