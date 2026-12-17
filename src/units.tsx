import { useRef, useState } from 'react';
import { putMany, uid, type Item, type Move, type SaleLine, type User, type Location } from './db';
import { levelBuckets, levelText, fmt, num, log } from './logic';
import { Modal, Field } from './ui';

/*
  Opening units (Carton → Packet → Piece)
  Stock is counted in the smallest unit, but the app also knows how it is kept:
  cartons still packed, packets, loose pieces. When a bill needs more loose pieces
  than there are, it asks how many packets (or cartons) to open, once.
*/

export interface BreakNeed {
  key: string; item: Item; locId: string; unit: string; factor: number;
  need: number; have: number;          // in the smallest unit
  from: string; fromFactor: number; fromHave: number; // the bigger unit to open, and how many of it are packed
  suggest: number;                     // how many to open
}

/** Lines that need a bigger unit opened. lineLoc gives the location each line sells from. */
export function breakNeeds(lines: SaleLine[], items: Item[], moves: Move[], lineLoc: (l: SaleLine) => string): BreakNeed[] {
  const want = new Map<string, { it: Item; loc: string; unit: string; factor: number; need: number }>();
  for (const l of lines) {
    const it = items.find((x) => x.id === l.itemId); if (!it || it.units.length < 2) continue;
    const loc = lineLoc(l); const k = it.id + '|' + loc + '|' + l.unit;
    const w = want.get(k) || { it, loc, unit: l.unit, factor: l.factor, need: 0 }; w.need += l.qty * l.factor; want.set(k, w);
  }
  const out: BreakNeed[] = [];
  for (const [k, w] of want) {
    const b = levelBuckets(w.it, moves, w.loc); const have = b.get(w.unit) || 0;
    if (have >= w.need - 1e-9) continue;
    const short = w.need - Math.max(0, have);
    const bigger = [...w.it.units].filter((u) => u.factor > w.factor).sort((a, x) => a.factor - x.factor);
    const from = bigger.find((u) => Math.floor((b.get(u.name) || 0) / u.factor + 1e-9) >= 1); if (!from) continue;
    const fromHave = Math.floor((b.get(from.name) || 0) / from.factor + 1e-9);
    out.push({ key: k, item: w.it, locId: w.loc, unit: w.unit, factor: w.factor, need: w.need, have, from: from.name, fromFactor: from.factor, fromHave, suggest: Math.min(fromHave, Math.ceil(short / from.factor - 1e-9)) });
  }
  return out;
}

/** Open n of a bigger unit into a smaller one. Total stock stays the same. */
export function openMoves(it: Item, locId: string, from: string, to: string, n: number, ref: string): Move[] {
  const fu = it.units.find((u) => u.name === from)!; const tu = it.units.find((u) => u.name === to)!;
  const base = n * fu.factor; const date = Date.now();
  const into = Math.floor(base / tu.factor + 1e-9) * tu.factor; const rest = base - into;
  const smallest = [...it.units].sort((a, b) => a.factor - b.factor)[0];
  const mv: Move[] = [
    { id: uid(), updatedAt: 0, itemId: it.id, locId, qty: -base, kind: 'convert', ref, date, unit: from },
    { id: uid(), updatedAt: 0, itemId: it.id, locId, qty: into, kind: 'convert', ref, date, unit: to },
  ];
  if (rest > 1e-9) mv.push({ id: uid(), updatedAt: 0, itemId: it.id, locId, qty: rest, kind: 'convert', ref, date, unit: smallest.name });
  return mv;
}

/** Ask once before a bill is saved. ask() resolves true to go on, false to stop. */
export function useBreakPrompt(user: User, locs: Location[]) {
  const [needs, setNeeds] = useState<BreakNeed[] | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const done = useRef<(ok: boolean) => void>(() => {});
  const ask = (ns: BreakNeed[]) => new Promise<boolean>((res) => {
    if (!ns.length) { res(true); return; }
    setCounts(Object.fromEntries(ns.map((n) => [n.key, String(n.suggest)]))); setNeeds(ns); done.current = res;
  });
  const finish = async (open: boolean) => {
    if (open && needs) {
      const mv: Move[] = [];
      for (const n of needs) {
        const c = Math.min(n.fromHave, Math.max(0, Math.floor(num(counts[n.key])))); if (!c) continue;
        mv.push(...openMoves(n.item, n.locId, n.from, n.unit, c, 'Opened ' + c + ' ' + n.from + ' for sale'));
        await log(user, 'Units opened', n.item.name + ' · ' + c + ' ' + n.from + ' → ' + n.unit, n.item.id, 'item');
      }
      await putMany('moves', mv);
    }
    const r = done.current; setNeeds(null); r(true);
  };
  const cancel = () => { const r = done.current; setNeeds(null); r(false); };
  const ui = needs && (
    <Modal title="Open packed units?" onClose={cancel}>
      <span className="small muted">Not enough loose stock for these lines. Open bigger units, then the bill is saved.</span>
      {needs.map((n) => (
        <div key={n.key} className="card" style={{ padding: 10, gap: 6 }}>
          <strong>{n.item.name}</strong>
          <span className="small">Bill needs <b>{fmt(n.need / n.factor)} {n.unit}</b> · loose {n.unit}: <b>{fmt(Math.max(0, n.have) / n.factor)}</b> · {locs.find((l) => l.id === n.locId)?.name}</span>
          <Field label={'How many ' + n.from + ' to open? (1 ' + n.from + ' = ' + fmt(n.fromFactor / n.factor) + ' ' + n.unit + ' · packed: ' + n.fromHave + ')'}>
            <input className="inp r" style={{ width: 120 }} value={counts[n.key] || ''} onChange={(e) => setCounts({ ...counts, [n.key]: e.target.value.replace(/[^0-9]/g, '') })} aria-label={'Open ' + n.from} autoFocus={n === needs[0]}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void finish(true); } }} />
          </Field>
          {num(counts[n.key]) > n.fromHave && <span className="small" style={{ color: 'var(--bad)' }}>Only {n.fromHave} {n.from} packed.</span>}
        </div>
      ))}
      <div className="row"><button className="btn" onClick={cancel}>Back to bill</button><span className="grow" /><button className="btn" onClick={() => void finish(false)}>Sell without opening</button><button className="btn pri" onClick={() => void finish(true)}>Open and save bill</button></div>
    </Modal>
  );
  return { ui, ask };
}

/** Manual: open cartons into packets, packets into pieces (or pack back). */
export function ConvertUnits({ it, moves, locs, user, onClose, onDone }: { it: Item; moves: Move[]; locs: Location[]; user: User; onClose: () => void; onDone: (t: string) => void }) {
  const us = [...it.units].sort((a, b) => b.factor - a.factor);
  const [loc, setLoc] = useState(locs[0]?.id || ''); const [from, setFrom] = useState(us[0]?.name || ''); const [to, setTo] = useState(us[1]?.name || ''); const [n, setN] = useState('1');
  const b = levelBuckets(it, moves, loc);
  const fu = it.units.find((u) => u.name === from); const tu = it.units.find((u) => u.name === to);
  const have = fu ? Math.floor((b.get(from) || 0) / fu.factor + 1e-9) : 0;
  const q = Math.floor(num(n));
  const err = !fu || !tu || from === to ? 'Choose two different units.' : q < 1 ? 'Write how many.' : q > have ? 'Only ' + have + ' ' + from + ' here.' : fu.factor < tu.factor && (q * fu.factor) % tu.factor ? 'Not a full ' + to + '.' : '';
  const save = async () => {
    if (err || !fu || !tu) return;
    await putMany('moves', openMoves(it, loc, from, to, q, (fu.factor > tu.factor ? 'Opened ' : 'Packed ') + q + ' ' + from + ' into ' + to + ' · by ' + user.name));
    await log(user, 'Units converted', it.name + ' · ' + q + ' ' + from + ' → ' + to, it.id, 'item');
    onDone(q + ' ' + from + ' → ' + fmt(q * fu.factor / tu.factor) + ' ' + to);
  };
  return (
    <Modal title={'Convert units · ' + it.name} onClose={onClose}>
      <Field label="Location"><select className="sel" value={loc} onChange={(e) => setLoc(e.target.value)}>{locs.map((l) => <option key={l.id} value={l.id}>{l.name} · {levelText(it, levelBuckets(it, moves, l.id))}</option>)}</select></Field>
      <div className="grid3">
        <Field label="How many"><input className="inp r" value={n} onChange={(e) => setN(e.target.value.replace(/[^0-9]/g, ''))} autoFocus /></Field>
        <Field label="From"><select className="sel" value={from} onChange={(e) => setFrom(e.target.value)}>{us.map((u) => <option key={u.name} value={u.name}>{u.name} ({Math.floor((b.get(u.name) || 0) / u.factor + 1e-9)})</option>)}</select></Field>
        <Field label="Into"><select className="sel" value={to} onChange={(e) => setTo(e.target.value)}>{us.map((u) => <option key={u.name} value={u.name}>{u.name}</option>)}</select></Field>
      </div>
      {!err && fu && tu && <div className="note good">{q} {from} = <b>{fmt(q * fu.factor / tu.factor)} {to}</b>. Total stock stays the same; cost per piece does not change.</div>}
      {err && <div className="small" style={{ color: 'var(--bad)' }}>{err}</div>}
      <div className="row"><span className="grow" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn pri" disabled={!!err} onClick={() => void save()}>Convert</button></div>
    </Modal>
  );
}
