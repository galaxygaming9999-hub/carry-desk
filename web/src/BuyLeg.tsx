import { useState } from 'react';
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import { api, type SwapTx } from './api.ts';
import { usd } from './format.ts';

// Buy the Solana leg through the user's own wallet (Wallet Standard: Phantom, Solflare, Backpack…).
// The server builds an unsigned Jupiter transaction; the wallet shows it, signs it and sends it.
// Carry Desk never holds keys or funds. The perp short is opened by the user on the venue.

const CHAIN = 'solana:mainnet';
type SignAndSend = {
  signAndSendTransaction: (...inputs: { account: WalletAccount; chain: string; transaction: Uint8Array }[]) => Promise<{ signature: Uint8Array }[]>;
};
type Connect = { connect: () => Promise<{ accounts: readonly WalletAccount[] }> };

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(bytes: Uint8Array): string {
  const digits = [0];
  for (const b of bytes) {
    let carry = b;
    for (let i = 0; i < digits.length; i++) { carry += digits[i] << 8; digits[i] = carry % 58; carry = (carry / 58) | 0; }
    while (carry) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let out = '';
  for (const b of bytes) { if (b === 0) out += '1'; else break; }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}

function solanaWallets(): Wallet[] {
  return getWallets().get().filter((w) => w.chains.some((c) => c.startsWith('solana:')) && 'solana:signAndSendTransaction' in w.features);
}

type Stage =
  | { k: 'idle' } | { k: 'building' } | { k: 'review'; tx: SwapTx; account: WalletAccount; wallet: Wallet }
  | { k: 'signing' } | { k: 'sent'; sig: string; status: string } | { k: 'error'; msg: string };

export function BuyLeg(props: { mint: string; symbol: string; sizeUsd: number }) {
  const { mint, symbol, sizeUsd } = props;
  const [stage, setStage] = useState<Stage>({ k: 'idle' });
  const [amount, setAmount] = useState(Math.min(Math.max(Math.round(sizeUsd), 5), 50_000));
  const wallets = solanaWallets();

  async function prepare(wallet: Wallet) {
    setStage({ k: 'building' });
    try {
      const { accounts } = await (wallet.features['standard:connect'] as Connect).connect();
      const account = accounts.find((a) => a.chains.some((c) => c.startsWith('solana:'))) ?? accounts[0];
      if (!account) throw new Error('The wallet shared no account');
      const tx = await api.swapTx(mint, amount, account.address);
      setStage({ k: 'review', tx, account, wallet });
    } catch (e) {
      setStage({ k: 'error', msg: (e as Error).message || 'Cancelled' });
    }
  }

  async function sign(s: Extract<Stage, { k: 'review' }>) {
    setStage({ k: 'signing' });
    try {
      const bytes = Uint8Array.from(atob(s.tx.transaction), (c) => c.charCodeAt(0));
      const f = s.wallet.features['solana:signAndSendTransaction'] as SignAndSend;
      const [out] = await f.signAndSendTransaction({ account: s.account, chain: CHAIN, transaction: bytes });
      const sig = base58(out.signature);
      setStage({ k: 'sent', sig, status: 'pending' });
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const st = await api.txStatus(sig).catch(() => ({ status: 'pending' as const }));
        setStage({ k: 'sent', sig, status: st.status });
        if (st.status !== 'pending') break;
      }
    } catch (e) {
      setStage({ k: 'error', msg: (e as Error).message || 'Rejected in the wallet' });
    }
  }

  return (
    <div className="buyleg">
      <h4>Open the Solana leg</h4>
      {stage.k === 'idle' || stage.k === 'error' ? (
        <>
          <div className="buyleg-row">
            <label className="small">USDC
              <input type="number" min={5} max={50000} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
            </label>
            {wallets.length ? wallets.map((w) => (
              <button key={w.name} className="primary" disabled={!(amount >= 5 && amount <= 50_000)} onClick={() => prepare(w)}>
                <img src={w.icon} alt="" width={16} height={16} /> Buy {symbol} with {w.name}
              </button>
            )) : <span className="muted small">No Solana wallet found in this browser. Install Phantom, Solflare or Backpack to buy here.</span>}
          </div>
          {stage.k === 'error' && <p className="neg small">{stage.msg}</p>}
        </>
      ) : stage.k === 'building' ? (
        <p className="muted small">Connecting and asking Jupiter for a route…</p>
      ) : stage.k === 'review' ? (
        <>
          <p className="small">
            Swap <strong>{usd(stage.tx.inUsd)}</strong> USDC for {symbol} via {stage.tx.route.join(', ')}, from{' '}
            <span className="addr">{stage.account.address.slice(0, 4)}…{stage.account.address.slice(-4)}</span>.
            Slippage limit 0.5%, priority fee up to {(stage.tx.priorityFeeLamports / 1e9).toFixed(6)} SOL.
          </p>
          {stage.tx.simulationError
            ? <p className="neg small">Jupiter simulated this swap for your wallet and it would fail: {stage.tx.simulationError}. Nothing was sent.</p>
            : <p className="muted small">Simulated for your wallet without errors. Your wallet will show the transaction before you approve it. Quotes expire in about a minute.</p>}
          <div className="buyleg-row">
            <button className="primary" disabled={!!stage.tx.simulationError} onClick={() => sign(stage)}>Review in {stage.wallet.name}</button>
            <button className="ghost" onClick={() => setStage({ k: 'idle' })}>Cancel</button>
          </div>
        </>
      ) : stage.k === 'signing' ? (
        <p className="muted small">Waiting for your wallet…</p>
      ) : (
        <p className="small">
          {stage.status === 'failed' ? <strong className="neg">The swap failed on chain.</strong>
            : stage.status === 'pending' ? 'Sent, waiting for confirmation…' : <strong className="pos">Confirmed.</strong>}{' '}
          <a href={`https://solscan.io/tx/${stage.sig}`} target="_blank" rel="noreferrer">View on Solscan</a>.
          {stage.status !== 'failed' && ' Now open the short on the perp venue for the same number of shares or tokens.'}
        </p>
      )}
    </div>
  );
}
