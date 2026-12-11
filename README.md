# Carry Desk

**Funding and basis for crypto and tokenized stocks, with the spot leg on Solana.**

Buy a token on Solana, short the same asset's perpetual future, and the price moves cancel out:
what is left is funding. Carry Desk finds where that pays, for SOL and BTC as much as for
TSLAx and NVDAx, and shows what it pays *after* Solana swap costs and perp fees, and what can go wrong.

Built for the CoinGecko API × Superteam **Long Tail** hackathon, *Trading & Financial Markets* track.
Data by [CoinGecko](https://www.coingecko.com/en/api).

> Screenshots: `docs/screenshots/` (overview, asset panel, carry calculator, risk).

## What it does

For 11 crypto assets and 14 stocks, ETFs and gold that have a token on Solana:

1. **Overview.** Solana spot price, premium over the perp index, market-wide funding (open-interest weighted),
   and the best venue, with a filter for venues that settle on Solana (Pacifica, Phoenix, Backpack, BULK, GMX on Solana).
2. **Funding by venue.** Every perp market CoinGecko lists for the asset (up to 150), with its funding rate,
   funding interval, APR, basis, open interest, and why a market is or is not ranked.
3. **What the carry pays.** For a size and holding period: funding income, the real Solana round trip
   (a live Jupiter buy-then-sell quote, measured against the CoinGecko pool price), perp fees, and the net
   result whether the spot/perp gap stays or closes. Plus how many days of funding pay back the costs.
4. **Risk.** Liquidation distance of the short and the chance of touching it in the holding period
   (from the pool's realized volatility), funding stability since the server started recording,
   size against pool and open interest, tokenized-asset issuer risk, and **US market hours**: when the
   stock market is closed, stock perps' index prices go stale and tokenized stocks can gap at the open.
5. **Your wallet.** Connect Phantom, Solflare or Backpack (or paste an address). The desk reads your
   balances, including Token-2022 tokens such as xStocks, and offers a hedge plan sized to each holding.

## Are the numbers right?

This track asks that question, so here is where each number comes from and what can be wrong with it.

| Number | Source | Care taken |
|---|---|---|
| Funding rate | CoinGecko `/derivatives` | Reported in percent **per the venue's own interval**, which CoinGecko does not state. Binance intervals (1h/4h/8h) are read per market from Binance's API. Hyperliquid, Pacifica and Backpack were checked against the venues' own APIs (`npm run verify:funding`). Every other venue is shown with **"interval assumed"** and is never ranked, because a wrong interval changes the APR by up to 8×. |
| APR | computed | `rate% / 100 / intervalHours × 8760`, simple, not compounded. Tested in `test/carry.test.ts`. |
| Contract size | computed | Perps quoted per 1,000 or 1,000,000 tokens (`1000BONK`, `kPEPE`) are normalized. Any perp whose index is >20% from the reference is flagged *unit mismatch* and never ranked. |
| Reference price | CoinGecko `/derivatives` | Median index price of the liquid perps (open interest ≥ $250k, recently traded). |
| Solana spot price | CoinGecko onchain `/tokens/multi?include=top_pools` | The most-traded pool with ≥ $100k liquidity, preferring USDC/USDT/SOL pairs. Tokens priced >20% from the reference (different unit) are dropped. |
| Basis | computed | `perp price / index − 1`, computed here (not CoinGecko's `basis` field). |
| Swap cost | Jupiter quote API | Real buy-then-sell route for your size; cost includes fees, price impact and routing. |
| Volatility | CoinGecko onchain pool OHLCV | 168 hourly candles of the main Solana pool, daily σ of log returns. |
| Liquidation | computed | Isolated short: `(1/L − mmr) / (1 + mmr)`; touch probability by the reflection principle under driftless GBM. Ignores jumps, which is why stock gaps get their own warning. |
| Funding history | recorded by this server | CoinGecko serves current funding only, so the server records a snapshot every 10 minutes. |

What the calculator assumes, and says so on screen: funding stays at today's rate for the whole period
(it will not); taker fees at the base tier; the maintenance margin you enter.

## How CoinGecko API is used

CoinGecko data drives every screen. Endpoints (`server/coingecko.ts`):

- `GET /derivatives?coin_ids=…&rwa_ids=…&contract_type=perpetual` — all perp tickers for the universe: funding, price, index, open interest. The core of the app.
- `GET /rwas/list` and `GET /rwas/{id}?tokens=true` — finds each stock/ETF/gold asset and its tokenized versions, with their **Solana mint addresses** (xStocks, Ondo, Backpack…). This is how a TSLA perp is matched to TSLAx on Solana.
- `GET /coins/list?include_platform=true` — Solana mints for the crypto assets.
- `GET /onchain/networks/solana/tokens/multi/{mints}?include=top_pools` — Solana spot price and pool liquidity for every token in two calls.
- `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour` — 7 days of hourly candles for volatility and the price chart.
- `GET /simple/price` — fallback reference price for crypto.

The app works with the keyless public API (slowly), a free Demo key, or a paid key (`.env`). Responses
are cached, paced per plan, and the last good snapshot is kept on disk so a restart serves data at once.
**Show API calls** at the bottom of the page lists every upstream request with its status and timing.

## How Solana is used

- **The spot leg is on Solana.** Every asset's spot price, liquidity and volatility come from Solana DEX pools (Raydium, Orca, Meteora…).
- **Real execution cost on Solana.** The round trip is priced with live Jupiter routes for the exact size.
- **Wallet.** Connect a Solana wallet (Phantom, Solflare, Backpack) or paste an address; balances are read over Solana RPC, including **Token-2022** accounts, which is where xStocks live. Holdings become one-click hedge plans.
- **Solana perp venues.** Pacifica, Phoenix, Backpack, BULK and GMX on Solana are tagged, and *Both legs on Solana* ranks only those.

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
npm test                  # math and contract-size tests
npm run typecheck
npm run verify:funding    # compare CoinGecko funding with Hyperliquid, Pacifica, Backpack and Binance
npm run build && npm start   # production: one server on $PORT serving the API and the app
```

## Project layout

```
server/   API server: CoinGecko client, universe, market snapshot, venues, Solana RPC + Jupiter, history
shared/   pure math (carry, APR, volatility, liquidation) and market hours, used by server and browser
web/      React app
test/     node:test unit tests
scripts/  verify-funding.ts
```

## Built during the hackathon

Everything in this repository was written from 10 December 2026 onwards for this hackathon.

## Not investment advice

A research tool. It never signs or sends transactions. Funding rates change every interval, tokenized
stocks carry issuer risk, and the hedge has two legs on two venues that can fail separately.
