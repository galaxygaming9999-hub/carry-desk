import { useEffect, useState } from 'react';
import { api, type CallLogEntry } from './api.ts';
import { ago } from './format.ts';

/** Recent upstream calls made by the server, so every number can be traced to its request. */
export function CallLog() {
  const [calls, setCalls] = useState<CallLogEntry[]>([]);
  useEffect(() => {
    const load = () => api.calls().then(setCalls).catch(() => {});
    load();
    const id = setInterval(load, 10_000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="tablewrap calls">
      <table className="grid compact">
        <thead><tr><th>When</th><th>Source</th><th>Request</th><th className="r">Status</th><th className="r">Time</th></tr></thead>
        <tbody>
          {calls.map((c, i) => (
            <tr key={i}>
              <td className="muted">{ago(c.at)}</td>
              <td>{c.source}</td>
              <td className="mono">{c.path}</td>
              <td className={`r ${c.status === 200 ? '' : 'neg'}`}>{c.status}</td>
              <td className="r muted">{c.ms} ms</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
