import { useRef, useState, type RefObject } from 'react';
import type { Account, Item, PayLine } from './db';
import { pkr, num, clearedSum, pendingSum, mixedQty } from './logic';
import { Picker, type PickItem } from './ui';
import { findItems, parseQtyPrefix } from './screens/NewSale';

export const emptyPay = (accId: string): PayLine => ({ accId, amount: 0, ref: '', chequeDate: '', cleared: true });

/** Payment lines: account, amount, TID/cheque no., cheque date (a cheque stays pending until cleared). */
export function PayLinesEditor({ pays, setPays, accounts, total, label = 'Payment' }: { pays: PayLine[]; setPays: (p: PayLine[]) => void; accounts: Account[]; total?: number; label?: string }) {
  const act = accounts.filter((a) => a.active);
  const setPay = (i: number, patch: Partial<PayLine>) => setPays(pays.map((x, j) => (j === i ? { ...x, ...patch, cleared: (patch.chequeDate ?? x.chequeDate) ? false : true } : x)));
  const pending = pendingSum(pays);
  return (
    <>
      <span className="lbl">{label}</span>
      {pays.map((x, i) => (
        <div key={i} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <select className="sel" value={x.accId} onChange={(e) => setPay(i, { accId: e.target.value })} aria-label="Account">{act.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            <input className="inp r" style={{ width: 120, fontWeight: 700 }} value={x.amount ? String(x.amount) : ''} onChange={(e) => setPay(i, { amount: num(e.target.value) })} placeholder="Amount" aria-label="Amount" />
            {pays.length > 1 && <button className="btn danger sm" onClick={() => setPays(pays.filter((_, j) => j !== i))} aria-label="Remove payment">×</button>}
          </div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="inp" value={x.ref} onChange={(e) => setPay(i, { ref: e.target.value })} placeholder="TID / cheque no." aria-label="Reference" />
            <input className="inp" type="date" style={{ width: 150 }} value={x.chequeDate} onChange={(e) => setPay(i, { chequeDate: e.target.value })} aria-label="Cheque date" title="Only for a cheque: it stays pending until cleared" />
          </div>
        </div>
      ))}
      <div className="row">
        <button className="btn sm" onClick={() => setPays([...pays, emptyPay(act[0]?.id || '')])}>+ Add payment</button>
        {total !== undefined && <button className="btn sm" onClick={() => { const last = pays.length - 1; const others = pays.reduce((a, x, j) => a + (j === last ? 0 : x.amount), 0); setPay(last, { amount: Math.max(0, Math.round(total - others)) }); }}>Pay the rest</button>}
      </div>
      {pending > 0 && <div className="note warn">Cheque {pkr(pending)} pending: not counted until cleared.</div>}
      <div className="row small"><span className="grow">Cleared now</span><strong>{pkr(clearedSum(pays))}</strong></div>
    </>
  );
}

/** Item search box: ↑ ↓, Enter adds, Tab adds and asks the parent to focus its qty, 5* = qty 5. */
export function ItemAdder({ items, onAdd, stock, priceOf, inputRef, placeholder }: {
  items: Item[]; onAdd: (it: Item, qty: number, viaTab: boolean) => void; stock?: Map<string, number>; priceOf?: (it: Item) => string;
  inputRef?: RefObject<HTMLInputElement | null>; placeholder?: string;
}) {
  const [q, setQ] = useState(''); const own = useRef<HTMLInputElement>(null); const ref = inputRef || own;
  const pq = parseQtyPrefix(q);
  const res: PickItem[] = findItems(items, pq.t).map((i) => ({ key: i.id, label: i.name, sub: i.code + (stock ? ' · stock ' + mixedQty(i, stock.get(i.id) || 0) : ''), right: priceOf ? priceOf(i) : '' }));
  return (
    <>
      <Picker inputRef={ref} value={q} onChange={setQ} results={res} big ariaLabel="Item search"
        placeholder={placeholder || 'Scan barcode or type item · ↑ ↓ · Enter add · 5* = qty 5'}
        onPick={(k, tab) => { const it = items.find((x) => x.id === k); if (it) { onAdd(it, pq.n, tab); setQ(''); } }} />
      {q.trim() && !res.length && <div className="note warn">No item found for “{pq.t}”.</div>}
    </>
  );
}
