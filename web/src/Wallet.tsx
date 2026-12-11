import { useState } from 'react';
import type { WalletHolding } from '../../shared/types.ts';
import { api } from './api.ts';
import { usd } from './format.ts';

export interface Wallet { address: string; holdings: WalletHolding[]; otherTokens: number; connected: boolean }

interface InjectedProvider {
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: { toString(): string } } | void>;
  disconnect?: () => Promise<void>;
  publicKey?: { toString(): string } | null;
}

function findProvider(): InjectedProvider | undefined {
  const w = window as unknown as Record<string, any>;
  return w.phantom?.solana ?? w.solflare ?? w.backpack ?? w.solana;
}

export function WalletBar(props: { wallet?: Wallet; onWallet: (w?: Wallet) => void; onPlan: (key: string, sizeUsd: number, mint: string) => void }) {
  const { wallet, onWallet, onPlan } = props;
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function load(address: string, connected: boolean) {
    setBusy(true); setErr('');
    try {
      const r = await api.wallet(address);
      onWallet({ address, holdings: r.holdings, otherTokens: r.otherTokens, connected });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    const p = findProvider();
    if (!p) { setErr('No Solana wallet found. Install Phantom, Solflare or Backpack, or paste an address.'); return; }
    try {
      const res = await p.connect();
      const pk = (res && 'publicKey' in res ? res.publicKey : p.publicKey)?.toString();
      if (pk) await load(pk, true);
    } catch (e) {
      setErr((e as Error).message || 'Connection rejected');
    }
  }

  async function disconnect() {
    try { await findProvider()?.disconnect?.(); } catch { /* ignore */ }
    onWallet(undefined);
  }

  if (wallet) {
    return (
      <div className="wallet">
        <div className="wallet-head">
          <span className="addr" title={wallet.address}>{wallet.address.slice(0, 4)}…{wallet.address.slice(-4)}</span>
          <button className="ghost" onClick={disconnect}>{wallet.connected ? 'Disconnect' : 'Clear'}</button>
        </div>
        {wallet.holdings.length ? (
          <div className="holdings">
            {wallet.holdings.map((h) => (
              <button key={h.mint} className="holding" onClick={() => onPlan(h.assetKey!, Math.max(10, Math.round(h.valueUsd ?? 0)), h.mint)}
                title="Plan a hedge for this holding">
                <strong>{h.symbol}</strong> {usd(h.valueUsd ?? NaN, { compact: true })} <span className="muted">Plan hedge</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="muted small">No tokens this desk covers{wallet.otherTokens ? ` (${wallet.otherTokens} other tokens)` : ''}.</p>
        )}
      </div>
    );
  }

  return (
    <div className="wallet">
      <div className="wallet-head">
        <button className="primary" onClick={connect} disabled={busy}>Connect wallet</button>
        <form onSubmit={(e) => { e.preventDefault(); if (input.trim()) load(input.trim(), false); }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="or paste a Solana address" aria-label="Solana address" spellCheck={false} />
        </form>
      </div>
      {busy && <p className="muted small">Reading balances from Solana…</p>}
      {err && <p className="neg small">{err}</p>}
    </div>
  );
}
