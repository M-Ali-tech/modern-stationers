import { useEffect, useRef, useState, type ReactNode, type KeyboardEvent, type RefObject } from 'react';
import type { Item } from './db';
import { fmt, num } from './logic';
import { Picker, ItemLink, type PickItem } from './ui';
import { findItems, parseQtyPrefix } from './screens/NewSale';

/*
  inFlow-style line grid used by New Sale and New Purchase.
  - Last (blank) row: type code, name or barcode → Enter/Tab adds the item and the cursor goes to the next blank row.
  - "5*pen" adds 5.
  - Arrow keys move between cells (↑ ↓ rows, ← → columns at the start/end of the text).
  - Tab on the blank row with nothing typed leaves the grid (to payment).
*/

export interface GridLine { itemId: string; name: string; unit: string; factor: number; qty: number; rate: number; disc?: number; discType?: 'Rs' | '%' }
type Col = 'unit' | 'qty' | 'rate' | 'disc' | 'dtype';

export function LineGrid<L extends GridLine>({ lines, setLines, items, readOnly, withDisc, rateFor, makeLine, lineTotal, stockText, priceHint, newRef, onTabOut, onQtyCommit, rowNote, rateWarn }: {
  lines: L[]; setLines: (ls: L[]) => void; items: Item[]; readOnly?: boolean; withDisc?: boolean;
  rateFor: (it: Item, unit: string, factor: number) => number;
  makeLine: (it: Item, qty: number) => L;
  lineTotal: (l: L) => number;
  stockText: (it: Item) => string;
  priceHint: (it: Item) => string;
  newRef: RefObject<HTMLInputElement | null>;
  onTabOut: () => void;
  onQtyCommit?: (i: number, ls: L[]) => void;
  rowNote?: (i: number) => ReactNode;
  rateWarn?: (l: L, it: Item | undefined) => string;
}) {
  const [q, setQ] = useState(''); const [focus, setFocus] = useState(-1);
  const cells = useRef<Record<string, HTMLInputElement | HTMLSelectElement | null>>({});
  const cols: Col[] = withDisc ? ['unit', 'qty', 'rate', 'disc', 'dtype'] : ['unit', 'qty', 'rate'];
  const pq = parseQtyPrefix(q);
  const results: PickItem[] = findItems(items, pq.t, 8).map((i) => ({ key: i.id, label: i.code + ' · ' + i.name, sub: 'Stock ' + stockText(i), right: priceHint(i) }));
  const go = (r: number, c: Col) => {
    if (r >= lines.length) { newRef.current?.focus(); return; }
    const el = cells.current[r + ':' + c]; if (el) { el.focus(); if (el instanceof HTMLInputElement) el.select(); }
  };
  const nav = (e: KeyboardEvent<HTMLInputElement | HTMLSelectElement>, r: number, c: Col) => {
    const el = e.currentTarget; const ci = cols.indexOf(c);
    const atStart = !(el instanceof HTMLInputElement) || (el.selectionStart === 0 && el.selectionEnd === 0) || (el.selectionStart === 0 && el.selectionEnd === el.value.length);
    const atEnd = !(el instanceof HTMLInputElement) || el.selectionEnd === el.value.length;
    if (e.key === 'ArrowUp' && r > 0) { e.preventDefault(); go(r - 1, c); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); go(r + 1, c); }
    else if (e.key === 'ArrowLeft' && ci > 0 && atStart) { e.preventDefault(); go(r, cols[ci - 1]); }
    else if (e.key === 'ArrowRight' && ci < cols.length - 1 && atEnd) { e.preventDefault(); go(r, cols[ci + 1]); }
    else if (e.key === 'Enter') { e.preventDefault(); if (c === 'qty') onQtyCommit?.(r, lines); newRef.current?.focus(); }
  };
  const set = (i: number, patch: Partial<L>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const add = (id: string) => {
    const it = items.find((x) => x.id === id); if (!it) return;
    const u = it.units[0]; const at = lines.findIndex((l) => l.itemId === id && l.unit === u.name);
    const ls = at >= 0 ? lines.map((l, j) => (j === at ? { ...l, qty: l.qty + pq.n } : l)) : [...lines, makeLine(it, pq.n)];
    setLines(ls); setQ(''); onQtyCommit?.(at >= 0 ? at : ls.length - 1, ls);
    setTimeout(() => newRef.current?.focus(), 20);
  };
  const scrollRef = useRef<HTMLDivElement>(null);
  const n = useRef(lines.length);
  useEffect(() => { if (lines.length > n.current && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; n.current = lines.length; }, [lines.length]);
  const ref = (r: number, c: Col) => (el: HTMLInputElement | HTMLSelectElement | null) => { cells.current[r + ':' + c] = el; };
  return (
    <div className="grid-wrap">
      <div className="grid-scroll" ref={scrollRef}>
      <table className="tbl grid-tbl">
        <thead><tr><th style={{ width: 36 }}>#</th><th style={{ width: 120 }}>Item code</th><th>Description</th><th style={{ width: 110 }}>Unit</th><th className="r" style={{ width: 90 }}>Quantity</th><th className="r" style={{ width: 110 }}>Unit price</th>{withDisc && <th className="r" style={{ width: 130 }}>Discount</th>}<th className="r" style={{ width: 120 }}>Sub-total</th>{!readOnly && <th style={{ width: 40 }} />}</tr></thead>
        <tbody>
          {lines.map((l, i) => {
            const it = items.find((x) => x.id === l.itemId); const warn = rateWarn?.(l, it);
            return [
              <tr key={'l' + i} className={focus === i ? 'focus' : ''}>
                <td className="muted">{i + 1}</td>
                <td className="mono small">{it ? <ItemLink id={it.id}>{it.code}</ItemLink> : ''}</td>
                <td>{it ? <ItemLink id={it.id}>{l.name}</ItemLink> : l.name}</td>
                <td>{readOnly ? l.unit : <select ref={ref(i, 'unit')} className="sel cell" value={l.unit} aria-label={'Unit line ' + (i + 1)} onFocus={() => setFocus(i)} onKeyDown={(e) => nav(e, i, 'unit')}
                  onChange={(e) => { const u = it!.units.find((x) => x.name === e.target.value)!; const ls = lines.map((x, j) => (j === i ? { ...x, unit: u.name, factor: u.factor, rate: rateFor(it!, u.name, u.factor) } : x)); setLines(ls); onQtyCommit?.(i, ls); }}>{it?.units.map((u) => <option key={u.name}>{u.name}</option>)}</select>}</td>
                <td className="r" style={{ position: 'relative' }}>{readOnly ? fmt(l.qty) : <input ref={ref(i, 'qty')} className="inp r cell" style={{ fontWeight: 700 }} value={String(l.qty)} aria-label={'Quantity line ' + (i + 1)}
                  onFocus={() => setFocus(i)} onBlur={() => onQtyCommit?.(i, lines)} onKeyDown={(e) => nav(e, i, 'qty')} onChange={(e) => set(i, { qty: num(e.target.value) } as Partial<L>)} />}
                  {focus === i && it && !readOnly && <div className="stock-tip">Stock: {stockText(it)}</div>}</td>
                <td className="r">{readOnly ? fmt(l.rate) : <input ref={ref(i, 'rate')} className="inp r cell" value={String(l.rate)} aria-label={'Unit price line ' + (i + 1)} onFocus={() => setFocus(i)} onKeyDown={(e) => nav(e, i, 'rate')} onChange={(e) => set(i, { rate: num(e.target.value) } as Partial<L>)} style={{ borderColor: warn ? 'var(--warn)' : undefined }} title={warn || ''} />}
                  {warn && <div className="small" style={{ color: 'var(--warn)' }}>{warn}</div>}</td>
                {withDisc && <td className="r">{readOnly ? (l.disc ? l.disc + (l.discType === '%' ? '%' : '') : '') : (
                  <div className="row" style={{ flexWrap: 'nowrap', gap: 4, justifyContent: 'flex-end' }}>
                    <input ref={ref(i, 'disc')} className="inp r cell" style={{ width: 64 }} value={l.disc ? String(l.disc) : ''} placeholder="0" aria-label={'Discount line ' + (i + 1)} onFocus={() => setFocus(i)} onKeyDown={(e) => nav(e, i, 'disc')} onChange={(e) => set(i, { disc: num(e.target.value) } as Partial<L>)} />
                    <select ref={ref(i, 'dtype')} className="sel cell" style={{ width: 56, padding: '0 4px' }} value={l.discType || 'Rs'} aria-label={'Discount type line ' + (i + 1)} onFocus={() => setFocus(i)} onKeyDown={(e) => nav(e, i, 'dtype')} onChange={(e) => set(i, { discType: e.target.value as 'Rs' | '%' } as Partial<L>)}><option>Rs</option><option>%</option></select>
                  </div>)}</td>}
                <td className="r" style={{ fontWeight: 700 }}>{fmt(lineTotal(l))}</td>
                {!readOnly && <td><button type="button" tabIndex={-1} className="btn danger sm" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={'Remove line ' + (i + 1)}>×</button></td>}
              </tr>,
              rowNote?.(i) ? <tr key={'n' + i}><td /><td colSpan={withDisc ? 8 : 7}>{rowNote(i)}</td></tr> : null,
            ];
          })}
        </tbody>
      </table>
      </div>
      {!readOnly && (
        <div className="new-row-bar">
              <span className="muted">✱</span>
              <div style={{ flex: '0 1 520px', minWidth: 260 }}>
                <Picker inputRef={newRef} value={q} onChange={setQ} results={results} onPick={(k) => add(k)} ariaLabel="Add item: code, name or barcode"
                  placeholder="Item code, name or barcode · 5* = qty 5 · Tab on empty → payment"
                  onTabEmpty={() => { onTabOut(); return true; }} onUpEmpty={() => { if (lines.length) go(lines.length - 1, 'qty'); }}
                  onEnterEmpty={() => onTabOut()} />
                {q.trim() && !results.length && <div className="small" style={{ color: 'var(--bad)' }}>No item found for “{pq.t}”.</div>}
              </div>
              <span className="small muted">↑ ↓ ← → move between cells · Enter in Qty = next item</span>
        </div>
      )}
    </div>
  );
}
