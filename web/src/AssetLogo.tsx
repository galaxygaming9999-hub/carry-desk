import { useState } from 'react';
import type { AssetRow } from '../../shared/types.ts';

/** CoinGecko's asset image, with a monogram when there is none or it fails to load. Decorative: the symbol is always printed beside it. */
export function AssetLogo(props: { row: Pick<AssetRow, 'image' | 'symbol'>; size?: number }) {
  const { row, size = 24 } = props;
  const [failed, setFailed] = useState(false);
  if (!row.image || failed) {
    return <span className="alogo mono-logo" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden>{row.symbol.slice(0, 2)}</span>;
  }
  return <img className="alogo" src={row.image} width={size} height={size} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}
