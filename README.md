# Carry Desk

**Funding and basis for crypto and tokenized stocks, with the spot leg on Solana.**

**Live: https://carry-desk-eu.onrender.com** · **Demo video (2:36): https://youtu.be/psxTxraSbX4**

![Carry Desk: the desk, with the departure board of upcoming funding payments](docs/desk.png)

Buy a token on Solana, short the same asset's perpetual future, and the price moves cancel out:
what is left is funding. Carry Desk finds where that pays, for SOL and BTC as much as for
TSLAx and NVDAx, and shows what it pays *after* Solana swap costs and perp fees, what it would have
paid over the last 7 days, and what can go wrong.

Built for the CoinGecko API × Superteam **Long Tail** hackathon, *Trading & Financial Markets* track.
Data by [CoinGecko](https://www.coingecko.com/en/api).

### In one minute

1. Open the site. The **departure board** lists the best-paying carries in the order their next funding
   payment lands; a payment minutes away shows *Boarding*.
2. Click any asset (try COIN, NVDA or SOL). The panel walks the trade in four steps: the **spot leg** on Solana,
   the **short leg** on every venue with its payment timetable, **what it pays** at your size after a real Jupiter
   quote and perp fees, and the **risk**.
3. Read the **7-day replay** under the calculator: the same position run over last week's real data, including
   the funding the venue actually settled. It is often negative, and the app says so.
4. If it still looks good, **open the Solana leg** from your own wallet, or share the Blink.

## What it does

25 assets (11 crypto, 11 stocks, 2 ETFs, gold) that have a token on Solana, across about 1,800 perp
markets on 19 major venues:

1. **Carry desk.** For each asset: Solana spot price (per share for tokenized stocks), premium over the perp
   index, market-wide funding (open-interest weighted), the best venue and **when it pays** (a 24-hour
   strip of settlement times and a countdown to the next one), with a filter for trades where both legs
   settle on Solana (Pacifica, Phoenix, Backpack, BULK, GMX on Solana). Search by asset, name or Solana
   token symbol (`nvda`, `TSLAx`).
   - **Departure board:** the seven best carries, ordered by their next payment, with a split-flap UTC clock.
     A short must be open at settlement to collect, so the board tells you what is about to pay.
   - **Leaders:** top crypto funding, top stock funding, best both-legs-on-Solana trade, widest Solana premium.
   - **Units:** venues quote funding per 1h, 4h or 8h. Switch every number between APR, % per 8h and basis
     points per 8h; the choice is remembered.
2. **Funding map.** Asset × venue heatmap of funding APR, on a diverging scale (blue: shorts are paid,
   red: shorts pay). Markets whose numbers can't be trusted are shown in italics and never ranked. Click
   any cell to plan the trade on that venue.
3. **Venue spreads.** Short where funding is highest, long where it is lowest: the cross-venue spread for
   every asset, net of four taker fills, with break-even days and a size/period calculator.
4. **Asset panel.**
   - **What the carry pays:** funding income at today's rate or the 7-day average, the real Solana round trip
     (live Jupiter buy-then-sell quote for your size), perp fees, and the net result whether the spot/perp gap
     stays or closes.
   - **The last 7 days, replayed:** the same position run hour by hour over real data. Funding the venue
     actually settled, the hedge result as the gap moved, costs, the worst dip, and the gap range.
   - **Risk:** liquidation distance of the short and the chance of touching it, 7 days of settled funding
     from the venue, size against pool liquidity and open interest, issuer risk, and **US market hours**
     (stock perps' index goes stale and tokens can gap at the open).
   - **Open the Solana leg:** buy the token from your own wallet (see *How Solana is used*).
5. **Your wallet.** Connect Phantom, Solflare or Backpack, or paste an address. Balances include Token-2022
   tokens such as xStocks, valued per share, and each holding gets a hedge plan.
6. **Method.** Every source, formula and rule, on one page in the app.
7. **CSV export** of the desk, the funding map and the spreads.

## Are the numbers right?

This track asks that question, so here is where each number comes from and what can be wrong with it.

| Number | Source | Care taken |
|---|---|---|
| Funding rate | CoinGecko `/derivatives` | Reported in percent **per the venue's own interval**, which CoinGecko does not state. A wrong interval changes the APR by up to 8×, so every venue was checked (table below). Markets whose interval or rate is not confirmed are shown but never ranked. |
| APR | computed | `rate% / 100 / intervalHours × 8760`, simple, not compounded. Tested. |
| Next payment | computed | From the confirmed interval, assuming settlements on UTC-aligned boundaries (00:00, 08:00, 16:00 for 8h). Most venues do this; the board says it is an assumption. |
| Tokenized-stock price | Solana mint + CoinGecko onchain | xStocks and Ondo tokens pay dividends by raising a Token-2022 *scaled UI amount* multiplier, so a pool prices `multiplier × share`. The desk reads each mint's multiplier (and scheduled changes) over RPC and divides. Without it, SPYx showed a +1% "premium" that was really dividends. |
| Contract size | computed | Perps quoted per 1,000 or 1,000,000 tokens (`1000BONK`, `kPEPE`) are normalized. Any perp whose index is >20% from the reference is flagged *unit mismatch*. Coin-margined markets are excluded. |
| Reference price | CoinGecko `/derivatives` | Median index price of the liquid perps (open interest ≥ $250k, recently traded). |
| Solana spot price | CoinGecko onchain `/tokens/multi?include=top_pools`, `/pools/multi` | Pool with ≥ $100k liquidity and ≥ $1k 24h volume, preferring USDC/USDT/SOL pairs. Stale pools are dropped. |
| Swap cost | Jupiter quote API | Real buy-then-sell route for your size: fees, price impact and routing included. |
| Volatility | CoinGecko onchain pool OHLCV | 168 hourly candles of the main Solana pool, daily σ of log returns. |
| Liquidation | computed | Isolated short: `(1/L − mmr) / (1 + mmr)`; touch probability by the reflection principle under driftless GBM. Ignores jumps, which is why stock gaps get their own warning. |
| 7-day funding | venue APIs (14 venues) | Settled funding, converted with the same interval. |
| 7-day replay | CoinGecko OHLCV + Binance/Hyperliquid candles + venue funding | Run by `shared/backtest.ts` (tested). When a venue has no public candles, the deepest Binance or Hyperliquid market of the same asset marks the short, and the panel says so. |

### Funding intervals, venue by venue

| Venue | Interval | How it was confirmed |
|---|---|---|
| Binance, Bybit, Bitget, KuCoin | 1h/2h/4h/8h per market | Read at runtime from the venue's API |
| Hyperliquid (incl. stock perps), Pacifica, Backpack, Phoenix, BULK, Lighter, dYdX, Kraken, GMX on Solana | 1h | CoinGecko rate compared with the venue's own settled funding |
| Gate, MEXC, Aster | per market | Interval read from the venue, but CoinGecko's rate disagreed with the venue's: flagged *rate unconfirmed*, never ranked |
| OKX and the rest | assumed 8h | Not confirmed, never ranked |

What the calculator assumes, and says so on screen: funding stays at the chosen rate (it will not); taker fees
at the base tier; the maintenance margin you enter.

| | |
|---|---|
| ![Asset panel: spot leg on Solana and every venue's funding with its payment timetable](docs/panel.png) | ![What the carry pays after Jupiter and perp fees, and the 7-day replay](docs/panel-pays.png) |
| ![Funding map: every asset on every venue](docs/map.png) | ![Cross-venue funding spreads](docs/spreads.png) |

## How CoinGecko API is used

CoinGecko data drives every screen. Endpoints (`server/coingecko.ts`):

- `GET /derivatives?coin_ids=…&rwa_ids=…&contract_type=perpetual`: all perp tickers for the universe (funding, price, index, open interest). The core of the app.
- `GET /rwas/list` and `GET /rwas/{id}?tokens=true`: each stock/ETF/gold asset and its tokenized versions, with their **Solana mint addresses** (xStocks, Ondo…). This is how a TSLA perp is matched to TSLAx on Solana.
- `GET /coins/list?include_platform=true`: Solana mints for the crypto assets.
- `GET /onchain/networks/solana/tokens/multi/{mints}?include=top_pools` and `/pools/multi/{pools}`: Solana spot price, liquidity and volume.
- `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour`: 7 days of hourly candles for volatility, charts and the replay.
- `GET /simple/price`: fallback reference price for crypto.

Works with the keyless public API (slowly), a free Demo key, or a paid key (`.env`). Responses are cached and
paced per plan, and the last good snapshot is kept on disk so a restart serves data at once.
**Show API calls** at the bottom of the page lists every upstream request with status and timing.

## How Solana is used

- **The spot leg is on Solana.** Spot price, liquidity, volatility and the replay come from Solana DEX pools.
- **Token-2022 read on chain.** Scaled-UI-amount multipliers and transfer fees of xStocks and Ondo mints (`getMultipleAccounts`).
- **Real execution on Solana.** The round trip is priced with live Jupiter routes for the exact size. **Open the Solana leg**
  builds an unsigned Jupiter swap for your wallet, simulated for that wallet first; your wallet (any Wallet Standard
  wallet: Phantom, Solflare, Backpack…) shows it, signs and sends it. The server never holds keys.
- **Solana Actions (Blinks).** `GET /actions.json` and `GET/POST /api/actions/buy/{asset}` (e.g. `/api/actions/buy/rwa%3Anvidia`)
  let any Blink client buy the Solana leg with the current best funding in the description.
- **Wallet.** Balances over Solana RPC, including Token-2022 accounts; holdings become hedge plans.
- **Solana perp venues.** Pacifica, Phoenix, Backpack, BULK and GMX on Solana are tagged; *Both legs on Solana* ranks only those.

## Run it

Needs Node.js 22.9 or newer.

```bash
git clone <this repo> && cd carry-desk
npm install
cp .env.example .env      # optional: add a CoinGecko key (a free Demo key is enough)
npm run dev               # API on :8787, app on http://localhost:5173
```

Without a key, the first load takes a few minutes (the public API allows a few calls a minute); after that,
data is served from the saved snapshot while it refreshes in the background.

Other commands:

```bash
npm test                  # 31 tests: APR, carry, contract sizes, venue intervals, matrix, backtest, Token-2022, CSV
npm run typecheck
npm run verify:funding    # compare CoinGecko funding with the venues' own APIs
npm run check:replay      # with the dev server running: 7-day replays for a few markets
npm run build && npm start   # production: one server on $PORT serving the API, the app and the Blink
```

## Project layout

```
server/   API: CoinGecko client, universe, snapshot, venues and intervals, funding history, perp candles,
          Solana RPC + Jupiter (quotes, swap transactions), Solana Actions
shared/   pure, tested logic used by server and browser: carry math, backtest, funding matrix and spreads,
          Token-2022 multiplier, market hours, CSV
web/      React app (desk, funding map, spreads, method, asset panel, wallet)
test/     node:test unit tests
scripts/  verify-funding.ts, bt-check.ts
```

## Built during the hackathon

Everything in this repository was written from 10 December 2026 onwards for this hackathon.

## Not investment advice

A research tool. The only transaction it builds is the Solana spot swap, and only your wallet can sign it.
Funding rates change every interval, tokenized stocks carry issuer risk, and the hedge has two legs on two
venues that can fail separately.
