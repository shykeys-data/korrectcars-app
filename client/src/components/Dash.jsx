// Shared pieces for the three dashboards (staff overview, seller dashboard, buyer account): figures with their change
// against the previous period, day-by-day bars, ranked bar lists and to-do lists. Data from server/lib/dashboards.js.
// Charts follow one rule set: one measure per chart (no two scales on one chart), one hue, hover or tap shows the value,
// and every chart has a table behind "Show as a table".
import React, { useState } from 'react';
import { naira } from '../lib/core.jsx';

export const dayName = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' });
export const fmt = (n) => Number(n || 0).toLocaleString('en-NG');
export const shortNaira = (n) => { const v = Number(n) || 0; return v >= 1e9 ? '₦' + (v / 1e9).toFixed(1).replace(/\.0$/, '') + 'bn' : v >= 1e6 ? '₦' + (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'm' : naira(v); };

// Period picker: 7, 30 or 90 days
export function Period({ days, onChange, label = 'Period' }) {
  return <select aria-label={label} className="dash-period" value={days} onChange={(e) => onChange(Number(e.target.value))}>{[7, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}</select>;
}

// A figure with its change against the previous period of the same length
export function Kpi({ label, k, value, sub, onClick, days }) {
  const v = value != null ? value : k ? fmt(k.now) : '–';
  const ch = k ? k.change : undefined;
  const up = ch > 0; const down = ch < 0;
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={'box kpi' + (onClick ? ' kpi-btn' : '')} onClick={onClick} type={onClick ? 'button' : undefined}>
      <div className="small muted">{label}</div>
      <div className="v">{v}</div>
      {k && <div className={'small kpi-ch ' + (up ? 'up' : down ? 'down' : '')}>
        {ch === null ? 'new this period' : ch === 0 ? 'same as before' : <><span aria-hidden="true">{up ? '▲' : '▼'}</span> {Math.abs(ch)}% vs previous {days || ''} days</>}
        <span className="muted"> ({fmt(k.before)} before)</span></div>}
      {sub && <div className="small muted">{sub}</div>}
    </Tag>
  );
}

// One measure, day by day: bars with hover/tap value and a table view
export function DayBars({ title, days, values, unit = 'views', note }) {
  const [hover, setHover] = useState(null);
  if (!days || !days.length) return null;
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const i = hover != null ? hover : days.length - 1;
  const one = unit.replace(/s$/, '');
  return (
    <div className="daybars">
      <div className="row" style={{ alignItems: 'baseline', border: 0, padding: 0 }}><h4 style={{ margin: 0 }}>{title}</h4><span className="small muted">{fmt(total)} in total</span></div>
      {note && <p className="small muted" style={{ margin: '2px 0 0' }}>{note}</p>}
      <div className="small" aria-live="polite" style={{ minHeight: 22 }}><b>{dayName(days[i])}</b>: {fmt(values[i])} {values[i] === 1 ? one : unit}</div>
      <div className="vbars vbars-sm" role="img" aria-label={`${title} per day. Highest: ${fmt(max)}. Total: ${fmt(total)}.`} onMouseLeave={() => setHover(null)}>
        {days.map((d, j) => (
          <button type="button" key={d} className={'vbar' + (hover === j ? ' on' : '')} onMouseEnter={() => setHover(j)} onFocus={() => setHover(j)} onClick={() => setHover(j)} aria-label={`${dayName(d)}: ${values[j]} ${unit}`}>
            <span style={{ height: values[j] ? `${Math.max(4, (values[j] / max) * 100)}%` : 0 }} />
          </button>))}
      </div>
      <div className="vbars-axis small muted"><span>{dayName(days[0])}</span><span>Today</span></div>
      <details style={{ marginTop: 6 }}><summary className="small">Show as a table</summary>
        <table className="tbl" style={{ marginTop: 8 }}><thead><tr><th>Day</th><th className="num">{unit[0].toUpperCase() + unit.slice(1)}</th></tr></thead>
          <tbody>{days.slice().reverse().map((d, j) => <tr key={d}><td>{dayName(d)}</td><td className="num">{fmt(values[days.length - 1 - j])}</td></tr>)}</tbody></table></details>
    </div>
  );
}

// Ranked horizontal bars: [{ name, n, hint? }]
export function BarList({ rows, empty = 'Nothing yet.', money = false, max: maxIn }) {
  if (!rows || !rows.length || !rows.some((r) => r.n)) return <p className="small muted">{empty}</p>;
  const max = maxIn || Math.max(1, ...rows.map((r) => r.n));
  return (
    <ul className="barlist">{rows.map((r) => (
      <li key={r.name} title={`${r.name}: ${money ? naira(r.n) : fmt(r.n)}`}>
        <div className="bl-top"><span className="bl-name">{r.name}{r.hint && <span className="muted"> · {r.hint}</span>}</span><b>{money ? shortNaira(r.n) : fmt(r.n)}</b></div>
        <div className="bl-track"><span style={{ width: r.n ? `${Math.max(2, (r.n / max) * 100)}%` : 0 }} /></div>
      </li>))}
    </ul>
  );
}

// What needs doing: [{ key, n, text, urgent?, onClick? }]
export function Todo({ items, empty = 'Nothing waiting. Well done.' }) {
  if (!items || !items.length) return <p className="okmsg" style={{ margin: 0 }}>{empty}</p>;
  return (
    <ul className="todo">{items.map((t) => (
      <li key={t.key} className={t.urgent ? 'urgent' : ''}>
        <span className="todo-n">{fmt(t.n)}</span>
        <span className="todo-t">{t.text}{t.urgent && <span className="tag tag-bad" style={{ marginLeft: 8 }}>Urgent</span>}</span>
        {t.onClick && <button type="button" className="btn btn-line btn-sm" onClick={t.onClick}>Open</button>}
      </li>))}
    </ul>
  );
}
