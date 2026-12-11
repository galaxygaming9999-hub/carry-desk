// Token-2022 mint extensions that change what one token is worth or costs to move.
//
// xStocks and Ondo Global Markets tokens pass dividends on by raising a ScaledUiAmount multiplier:
// one token comes to stand for `multiplier` shares. DEX pools and Jupiter work in raw token units,
// so a pool's price is per raw token = multiplier x share price. Comparing it with a stock price
// without dividing by the multiplier shows a fake premium that grows with every dividend.

export interface ScaledUiAmountState {
  multiplier: string;
  newMultiplier: string;
  /** Unix seconds; 0 when no change is scheduled. */
  newMultiplierEffectiveTimestamp: number;
}

export interface TransferFeeState {
  newerTransferFee?: { epoch: number; transferFeeBasisPoints: number; maximumFee: number };
  olderTransferFee?: { epoch: number; transferFeeBasisPoints: number; maximumFee: number };
}

export interface MintFacts {
  /** Shares (or units of the underlying) one token stands for right now. 1 when the mint has no multiplier. */
  multiplier: number;
  /** A scheduled change that has not taken effect yet. */
  pending?: { multiplier: number; at: number };
  /** Transfer fee in basis points charged on every transfer, 0 if none. */
  transferFeeBps: number;
  token2022: boolean;
}

/** The multiplier in force at `nowSec`: the new one once its effective time has passed. */
export function effectiveMultiplier(s: ScaledUiAmountState, nowSec: number): { multiplier: number; pending?: { multiplier: number; at: number } } {
  const cur = Number(s.multiplier);
  const next = Number(s.newMultiplier);
  const at = Number(s.newMultiplierEffectiveTimestamp) || 0;
  if (!(cur > 0)) return { multiplier: 1 };
  if (at > 0 && next > 0 && nowSec >= at) return { multiplier: next };
  if (at > 0 && next > 0 && next !== cur) return { multiplier: cur, pending: { multiplier: next, at } };
  return { multiplier: cur };
}

/** Facts from a jsonParsed mint account (getAccountInfo / getMultipleAccounts). */
export function mintFacts(parsedInfo: { extensions?: { extension: string; state: unknown }[] } | undefined, owner: string, nowSec: number): MintFacts {
  const ext = parsedInfo?.extensions ?? [];
  const scaled = ext.find((e) => e.extension === 'scaledUiAmountConfig')?.state as ScaledUiAmountState | undefined;
  const fee = ext.find((e) => e.extension === 'transferFeeConfig')?.state as TransferFeeState | undefined;
  const m = scaled ? effectiveMultiplier(scaled, nowSec) : { multiplier: 1 };
  const feeBps = fee?.newerTransferFee?.transferFeeBasisPoints ?? fee?.olderTransferFee?.transferFeeBasisPoints ?? 0;
  return { ...m, transferFeeBps: feeBps, token2022: owner.startsWith('Tokenz') };
}
