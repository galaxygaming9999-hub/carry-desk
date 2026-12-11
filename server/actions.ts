// Solana Actions (Blinks): "buy the Solana leg of this carry trade" from any Blink client.
// Spec: @solana/actions-spec 2.4 (GET -> ActionGetResponse, POST {account} -> {transaction}).
// The transaction is the same unsigned Jupiter swap the web app builds; the user's wallet signs it.
import type express from 'express';
import { snapshot } from './markets.ts';
import { buildBuyTx, isAddress } from './solana.ts';
import { statusFor } from '../shared/market-hours.ts';

const HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids',
  'Access-Control-Expose-Headers': 'X-Action-Version, X-Blockchain-Ids',
  'X-Action-Version': '2.4',
  'X-Blockchain-Ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
};

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#191919"/>
<path d="M96 336 208 224l80 80 128-128" fill="none" stroke="#efefef" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M96 176 208 288l80-80 128 128" fill="none" stroke="#338ced" stroke-width="40" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/></svg>`;

const origin = (req: express.Request) => `${req.headers['x-forwarded-proto'] ?? req.protocol}://${req.get('host')}`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function registerActions(app: express.Express) {
  app.use(['/actions.json', '/api/actions'], (req, res, next) => {
    res.set(HEADERS);
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  app.get('/actions.json', (_req, res) => {
    res.json({ rules: [{ pathPattern: '/api/actions/**', apiPath: '/api/actions/**' }] });
  });

  app.get('/icon.svg', (_req, res) => res.type('image/svg+xml').set('Access-Control-Allow-Origin', '*').send(ICON));

  app.get('/api/actions/buy/:key', async (req, res) => {
    try {
      const s = await snapshot();
      const row = s.rows.find((r) => r.key === req.params.key);
      const leg = row?.spot[0];
      if (!row || !leg) return res.status(404).json({ message: 'Unknown asset or no Solana spot token for it' });
      const best = row.bestSolana ?? row.best;
      const market = statusFor(row.kind);
      const href = `/api/actions/buy/${encodeURIComponent(row.key)}`;
      res.json({
        type: 'action',
        icon: `${origin(req)}/icon.svg`,
        title: `Carry Desk: buy ${leg.symbol}, the Solana leg of a ${row.symbol} carry`,
        description:
          `Buy ${leg.symbol} with USDC through Jupiter. Then short ${row.symbol} on a perp venue to collect funding` +
          (best ? `: ${best.market} pays shorts ${pct(best.apr)} APR right now.` : '.') +
          (row.kind !== 'crypto' && market.session !== 'open' ? ` The US market is closed (${market.label}); token prices can gap at the open.` : '') +
          ' Funding changes every interval. Not investment advice.',
        label: `Buy ${leg.symbol}`,
        links: {
          actions: [
            { type: 'transaction', label: '$50', href: `${href}?usd=50` },
            { type: 'transaction', label: '$250', href: `${href}?usd=250` },
            { type: 'transaction', label: `Buy ${leg.symbol}`, href: `${href}?usd={usd}`,
              parameters: [{ name: 'usd', label: 'USDC amount', type: 'number', required: true, min: 5, max: 50_000 }] },
          ],
        },
      });
    } catch (e) {
      res.status(502).json({ message: (e as Error).message });
    }
  });

  app.post('/api/actions/buy/:key', async (req, res) => {
    try {
      const account = String(req.body?.account ?? '');
      if (!isAddress(account)) return res.status(400).json({ message: 'Missing or invalid account' });
      const usd = Number(req.query.usd ?? req.body?.data?.usd);
      if (!(usd >= 5 && usd <= 50_000)) return res.status(400).json({ message: 'Amount must be between $5 and $50,000' });
      const s = await snapshot();
      const leg = s.rows.find((r) => r.key === req.params.key)?.spot[0];
      if (!leg) return res.status(404).json({ message: 'Unknown asset' });
      const tx = await buildBuyTx(leg.mint, usd, account);
      if (tx.simulationError) return res.status(400).json({ message: `This swap would fail: ${tx.simulationError}` });
      res.json({ type: 'transaction', transaction: tx.transaction, message: `Buying about $${usd} of ${leg.symbol} via ${tx.route.join(', ')}.` });
    } catch (e) {
      res.status(502).json({ message: (e as Error).message });
    }
  });
}
