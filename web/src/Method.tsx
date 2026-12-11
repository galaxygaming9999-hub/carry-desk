/** How every number on the desk is made, and what it cannot tell you. */
export function Method() {
  return (
    <section className="page method">
      <h2>Method</h2>
      <p className="muted">Every number on this desk, where it comes from, how it is computed, and where it can be wrong.</p>

      <h3>The trades</h3>
      <dl className="defs">
        <dt>Spot carry</dt>
        <dd>Buy the token on Solana (SOL, cbBTC, TSLAx, NVDAx…) and short the same asset's perpetual future. A price move changes both legs
          by the same amount, so what is left is funding: when funding is positive, longs pay shorts every interval.</dd>
        <dt>Venue spread</dt>
        <dd>Short the perp on the venue with the highest funding and long it on the venue with the lowest. No spot leg, two venues.</dd>
      </dl>

      <h3>Data</h3>
      <table className="grid compact">
        <thead><tr><th>Data</th><th>Source</th></tr></thead>
        <tbody>
          <tr><td>Perp prices, index prices, funding rates, open interest</td><td>CoinGecko <code>/derivatives</code></td></tr>
          <tr><td>Stocks, ETFs and gold, and their tokens' Solana mints</td><td>CoinGecko <code>/rwas/list</code>, <code>/rwas/&#123;id&#125;?tokens=true</code></td></tr>
          <tr><td>Crypto assets' Solana mints</td><td>CoinGecko <code>/coins/list?include_platform=true</code></td></tr>
          <tr><td>Solana spot price, pool liquidity and volume</td><td>CoinGecko onchain <code>/networks/solana/tokens/multi</code>, <code>/pools/multi</code></td></tr>
          <tr><td>Hourly price history of the Solana pool</td><td>CoinGecko onchain <code>/pools/&#123;pool&#125;/ohlcv/hour</code></td></tr>
          <tr><td>Funding intervals per market</td><td>The venue's own public API where one exists (see below)</td></tr>
          <tr><td>Settled funding of the last 7 days</td><td>The venue's own public API (Hyperliquid, Binance, Pacifica, Backpack…)</td></tr>
          <tr><td>Swap cost on Solana</td><td>Jupiter quote API: a real buy-then-sell route for your size</td></tr>
          <tr><td>Wallet balances</td><td>Solana RPC, SPL Token and Token-2022 accounts</td></tr>
        </tbody>
      </table>

      <h3>Formulas</h3>
      <dl className="defs">
        <dt>Payment schedule</dt>
        <dd>The strip beside each venue draws one tick per funding payment in the next 24 hours, from the market's interval. The countdown
          assumes payments fall on UTC-aligned boundaries (00:00, 08:00 and 16:00 UTC for 8-hour venues), which is how most venues settle;
          a venue with an offset schedule pays at the same rhythm but at different times.</dd>
        <dt>Funding APR</dt>
        <dd><code>rate% ÷ 100 ÷ interval hours × 8,760</code>. Simple, not compounded, the way venues quote it.</dd>
        <dt>Basis</dt>
        <dd><code>perp price ÷ index price − 1</code>, computed here.</dd>
        <dt>Reference price</dt>
        <dd>Median index price of the liquid perps (open interest at least $250k, traded in the last 2 hours).</dd>
        <dt>Premium</dt>
        <dd><code>Solana pool price ÷ reference − 1</code>.</dd>
        <dt>Net carry</dt>
        <dd><code>funding − Solana round trip − 2 × perp taker fee ± change in the spot/perp gap</code>, shown both if the gap stays and if it closes.</dd>
        <dt>Liquidation of the short</dt>
        <dd>Isolated margin at leverage L and maintenance margin m: a rise of <code>(1/L − m) ÷ (1 + m)</code>.</dd>
        <dt>Chance of touching it</dt>
        <dd><code>2 × (1 − N(ln(1 + move) ÷ (σ√days)))</code>, the reflection principle for a driftless random walk, with σ the daily volatility
          of the Solana pool's hourly log returns over 7 days. It ignores jumps, such as a stock gapping at the open.</dd>
      </dl>

      <h3>The funding interval problem</h3>
      <p>CoinGecko reports each funding rate in percent per the venue's own funding interval and does not say what the interval is.
        A wrong interval makes the APR wrong by up to 8×. So each market carries where its interval came from:</p>
      <ul>
        <li><span className="chip src-venue-api">from venue API</span> read per market from the venue's public API at runtime.</li>
        <li><span className="chip src-checked">checked vs venue</span> CoinGecko's rate compared with the venue's own; units and interval match.</li>
        <li><span className="chip src-assumed">assumed</span> not confirmed. Shown, never ranked, never used for "best" or for spreads.</li>
      </ul>
      <table className="grid compact">
        <thead><tr><th>Venue</th><th>Interval</th><th>How it was confirmed</th></tr></thead>
        <tbody>
          <tr><td>Binance, Bybit, Bitget, KuCoin</td><td>1h, 2h, 4h or 8h per market</td><td>Read at runtime from each venue's contract or funding-info API</td></tr>
          <tr><td>Hyperliquid (including stock perps), Pacifica, Backpack, Phoenix, BULK, Lighter, dYdX, Kraken, GMX on Solana</td><td>1h</td><td>CoinGecko's rate compared with the venue's own settled funding</td></tr>
          <tr><td>Gate, MEXC, Aster</td><td>per market</td><td>Interval read from the venue, but CoinGecko's rate did not match the venue's own, so these are flagged <em>rate unconfirmed</em> and never ranked</td></tr>
          <tr><td>OKX and others</td><td>assumed 8h</td><td>Not confirmed; never ranked</td></tr>
        </tbody>
      </table>

      <h3>Tokenized stocks pay dividends by changing a multiplier</h3>
      <p>xStocks and Ondo tokens are Token-2022 mints with a <em>scaled UI amount</em> extension. When the stock pays a dividend, the token is not
        airdropped more shares; its multiplier rises, so one raw token is worth <code>multiplier</code> shares. A DEX pool prices the raw token, so its
        price is <code>multiplier × share price</code>. The desk reads each mint's multiplier (and any scheduled change) from Solana and divides,
        so the premium, the calculator and the wallet value are per share. Without this, SPYx showed a premium of about 1% that was really
        two years of dividends.</p>

      <h3>The 7-day replay</h3>
      <p>The asset panel replays your position over the last 7 days, hour by hour: the Solana pool's hourly closes (per share), the perp's
        hourly mark price (Binance mark-price klines or Hyperliquid candles; for venues without public candles, the deepest Binance or
        Hyperliquid market of the same asset is used and named as a proxy), and the funding each venue actually settled. Funding is paid on
        the short's notional at each settlement. The result separates funding, the hedge (the spot/perp gap moving) and costs.
        It is run in your browser by the same tested function as <code>npm test</code>.</p>

      <h3>Which markets are ranked</h3>
      <p>A market is ranked only if it has open interest of at least $250k, traded in the last 2 hours, trades within 5% of its index, has a confirmed
        funding interval, its contract size matches one token (perps quoted per 1,000 tokens are converted; any market more than 20% from the reference
        is flagged as a unit mismatch), and it is not coin-margined.</p>

      <h3>Stocks and market hours</h3>
      <p>Tokenized stocks and stock perps trade around the clock, but the stock does not. Outside NYSE regular hours (9:30 to 16:00 New York time,
        holidays and early closes included), index prices can be stale and the token's price can drift from them and gap at the open.
        The desk marks the session on every stock and warns in the asset panel.</p>

      <h3>What this desk does not do</h3>
      <ul>
        <li>It does not predict funding. Rates reset every interval; today's rate and the 7-day average are both just references.</li>
        <li>It does not see your fee tier, borrow costs, or the venue's exact margin rules.</li>
        <li>It does not move money. The only transaction it builds is the Jupiter swap for the Solana leg, simulated for your wallet first,
          which your wallet shows and you sign. The perp short is opened by you on the venue.</li>
      </ul>
      <p className="muted small">Not investment advice. <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko</a>.</p>
    </section>
  );
}
