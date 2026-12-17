import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { uid, type Sale, type SaleLine } from '../db';
import { pkr, fmt, num, saleTotals, priceFor, stockMap, mixedQty, lineNet, nextNo, loadAll } from '../logic';
import { useApp, Picker, type PickItem } from '../ui';
import { completeSale, findItems, parseQtyPrefix } from './NewSale';
import { printBill } from '../print';

interface Held { lines: SaleLine[]; disc: string; label: string; total: number }

export default function QuickSale(_: { p: Record<string, string> }) {
  const { user, settings, open } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [q, setQ] = useState(''); const [lines, setLines] = useState<SaleLine[]>([]); const [sel, setSel] = useState(-1);
  const [disc, setDisc] = useState(''); const [cash, setCash] = useState(''); const [split, setSplit] = useState(false);
  const [acc2, setAcc2] = useState(''); const [amt2, setAmt2] = useState(''); const [tid, setTid] = useState('');
  const [held, setHeld] = useState<Held[]>([]); const [flash, setFlash] = useState<{ t: string; bad?: boolean } | null>(null);
  const [last, setLast] = useState<Sale | null>(null); const [autoPrint, setAutoPrint] = useState(true);
  const scanRef = useRef<HTMLInputElement>(null); const cashRef = useRef<HTMLInputElement>(null); const discRef = useRef<HTMLInputElement>(null);
  const qtyRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const locId = useMemo(() => (d ? (d.locations.find((l) => l.isDefault) || d.locations[0])?.id : ''), [d]);
  const st = useMemo(() => (d ? stockMap(d.moves.filter((m) => m.locId === locId)) : new Map<string, number>()), [d, locId]);
  useEffect(() => { setTimeout(() => scanRef.current?.focus(), 60); }, []);
  const cashAcc = d?.accounts.find((a) => a.kind === 'cash') || d?.accounts[0];
  useEffect(() => { if (d && !acc2) setAcc2((d.accounts.find((a) => a.kind !== 'cash') || d.accounts[0])?.id || ''); }, [d]); // eslint-disable-line
  const tot = saleTotals(lines, disc.trim().endsWith('%') ? num(disc) : num(disc), disc.trim().endsWith('%') ? '%' : 'Rs');
  const paid = num(cash) + (split ? num(amt2) : 0);
  const rest = paid - tot.total;

  const reset = () => { setLines([]); setQ(''); setDisc(''); setCash(''); setSplit(false); setAmt2(''); setTid(''); setSel(-1); };
  const complete = async () => {
    if (!d || !cashAcc) return;
    if (!lines.length) { setFlash({ t: 'Add an item first.', bad: true }); return; }
    if (rest < -0.5) { setFlash({ t: 'Short ' + pkr(-rest) + '. Take full payment, or use New Sale for credit.', bad: true }); cashRef.current?.focus(); return; }
    const pays = [{ accId: cashAcc.id, amount: Math.max(0, tot.total - (split ? num(amt2) : 0)), ref: '', chequeDate: '', cleared: true }];
    if (split && num(amt2) > 0) pays.push({ accId: acc2, amount: num(amt2), ref: tid, chequeDate: '', cleared: true });
    const s: Sale = { id: uid(), updatedAt: 0, no: await nextNo('INV'), date: Date.now(), customerId: null, walkinName: '', walkinPhone: '', lines, billDisc: tot.billDiscAmt, billDiscType: 'Rs', gross: tot.gross, total: tot.total, pays: pays.filter((x) => x.amount > 0), remarks: rest > 0.5 ? 'Cash ' + fmt(paid) + ', change ' + fmt(rest) : '', status: 'draft', locId, by: user.name, kind: 'pos' };
    await completeSale(s);
    setLast({ ...s, status: 'done' }); setFlash({ t: s.no + ' saved' + (rest > 0.5 ? ' · give change ' + pkr(rest) : ''), bad: false });
    if (autoPrint) printBill({ sale: { ...s, status: 'done' }, customer: null, accounts: d.accounts, settings, prevBalance: null }, '80mm');
    reset(); setTimeout(() => scanRef.current?.focus(), 50);
  };
  const hold = () => { if (!lines.length) return; setHeld([...held, { lines, disc, label: lines.length + ' items · ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), total: tot.total }]); reset(); setFlash({ t: 'Bill on hold' }); scanRef.current?.focus(); };
  const resume = (i: number) => { const h = held[i]; const others = held.filter((_, j) => j !== i); setHeld(lines.length ? [...others, { lines, disc, label: lines.length + ' items', total: tot.total }] : others); setLines(h.lines); setDisc(h.disc); setCash(''); scanRef.current?.focus(); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const vis = scanRef.current && scanRef.current.offsetParent !== null; if (!vis) return;
      if (e.key === 'F2') { e.preventDefault(); scanRef.current?.focus(); }
      else if (e.key === 'F8') { e.preventDefault(); discRef.current?.focus(); }
      else if (e.key === 'F10') { e.preventDefault(); cashRef.current?.focus(); cashRef.current?.select(); }
      else if (e.key === 'F12') { e.preventDefault(); void complete(); }
      else if (e.key === 'Escape' && document.activeElement === scanRef.current && !q && lines.length) {
        e.preventDefault(); const i = sel >= 0 && sel < lines.length ? sel : lines.length - 1; setFlash({ t: lines[i].name + ' removed' }); setLines(lines.filter((_, j) => j !== i)); setSel(-1);
      }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });
  if (!d) return <div className="page muted">Loading…</div>;
  const pq = parseQtyPrefix(q);
  const results: PickItem[] = findItems(d.items, pq.t, 6).map((i) => ({ key: i.id, label: i.name, sub: i.code + ' · ' + mixedQty(i, st.get(i.id) || 0), right: pkr(priceFor(i, i.units[0].name, 'retail')) }));
  const add = (id: string, n = pq.n, toQty = false) => {
    const it = d.items.find((x) => x.id === id); if (!it) return; const u = it.units[0];
    const at = lines.findIndex((l) => l.itemId === id && l.unit === u.name);
    const ls = at >= 0 ? lines.map((l, j) => (j === at ? { ...l, qty: l.qty + n } : l)) : [...lines, { itemId: id, name: it.name, unit: u.name, factor: u.factor, qty: n, rate: u.retail, disc: 0, discType: 'Rs' as const }];
    const idx = at >= 0 ? at : ls.length - 1;
    setLines(ls); setSel(idx); setQ(''); setFlash({ t: it.name + (at >= 0 ? ' · qty ' + ls[at].qty : ' added') });
    setTimeout(() => { if (toQty) { qtyRefs.current[idx]?.focus(); qtyRefs.current[idx]?.select(); } else scanRef.current?.focus(); }, 30);
  };
  const quick = d.items.filter((i) => i.quick && i.active).slice(0, 18);
  return (
    <div className="page">
      <div className="cols">
        <div className="main-col">
          {last && <div className="note good row"><span className="grow">✓ {last.no} · {pkr(last.total)}</span><button className="btn sm" onClick={() => printBill({ sale: last, customer: null, accounts: d.accounts, settings, prevBalance: null, copy: true }, '80mm')}>Reprint last bill</button><button className="btn sm" onClick={() => open({ s: 'SaleView', p: { id: last.id } })}>Open</button></div>}
          <div className="card">
            <Picker inputRef={scanRef} value={q} onChange={setQ} results={results} onPick={(k, tab) => add(k, pq.n, tab)} big ariaLabel="Scan or search item"
              placeholder="Scan barcode or type item · 5* then scan = 5" onEnterEmpty={() => { if (lines.length) { cashRef.current?.focus(); cashRef.current?.select(); } }}
              onTabEmpty={() => { if (!lines.length) return false; qtyRefs.current[lines.length - 1]?.focus(); return true; }} />
            {q.trim() && !results.length && <div className="note warn">Not found: {pq.t}</div>}
            {flash && <div className="small" style={{ fontWeight: 600, color: flash.bad ? 'var(--bad)' : 'var(--good)' }}>{flash.t}</div>}
            <div className="row small">{[['F2', 'Item'], ['F8', 'Discount'], ['F10', 'Cash'], ['F12', 'Complete & Print'], ['Esc', 'Remove line'], ['5*', 'Quantity']].map(([k, t]) => <span key={k} className="badge"><b>{k}</b> {t}</span>)}</div>
            {lines.length === 0 ? <div className="empty">Scan an item or tap a quick item.</div> : (
              <div className="tbl-wrap"><table className="tbl"><thead><tr><th>#</th><th>Item</th><th className="r">Qty</th><th>Unit</th><th className="r">Rate</th><th className="r">Amount</th><th /></tr></thead><tbody>
                {lines.map((l, i) => { const it = d.items.find((x) => x.id === l.itemId); return (
                  <tr key={i} style={{ background: i === sel ? '#EFF6FF' : undefined }}>
                    <td className="muted">{i + 1}</td><td><strong>{l.name}</strong></td>
                    <td className="r"><input ref={(el) => { qtyRefs.current[i] = el; }} className="inp r" style={{ width: 66, fontWeight: 700 }} value={String(l.qty)} aria-label="Quantity" onFocus={() => setSel(i)}
                      onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: num(e.target.value) } : x)))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); scanRef.current?.focus(); } }} /></td>
                    <td><select className="sel" style={{ width: 96 }} value={l.unit} aria-label="Unit" onChange={(e) => { const u = it!.units.find((x) => x.name === e.target.value)!; setLines(lines.map((x, j) => (j === i ? { ...x, unit: u.name, factor: u.factor, rate: u.retail } : x))); }}>{it?.units.map((u) => <option key={u.name}>{u.name}</option>)}</select></td>
                    <td className="r">{fmt(l.rate)}</td><td className="r" style={{ fontWeight: 700 }}>{fmt(lineNet(l))}</td>
                    <td><button className="btn danger sm" aria-label="Remove line" onClick={() => setLines(lines.filter((_, j) => j !== i))}>×</button></td>
                  </tr>); })}
              </tbody></table></div>
            )}
          </div>
          {quick.length > 0 && (
            <div className="card"><h2>Quick items</h2>
              <div className="grid4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
                {quick.map((i) => <button key={i.id} className="btn" style={{ height: 'auto', minHeight: 60, flexDirection: 'column', whiteSpace: 'normal', padding: 6 }} onClick={() => add(i.id, 1)}><span>{i.name}</span><span className="small" style={{ color: 'var(--accent)' }}>{pkr(i.units[0].retail)}</span></button>)}
              </div>
            </div>
          )}
          <div className="row"><button className="btn" onClick={() => open({ s: 'NewSale' })}>Credit customer? Use New Sale ›</button><label className="row small"><input type="checkbox" checked={autoPrint} onChange={(e) => setAutoPrint(e.target.checked)} /> Print 80mm bill automatically</label></div>
        </div>
        <aside className="side-col">
          <div className="card" style={{ background: '#0F172A', color: '#fff', borderColor: '#0F172A', gap: 2 }}>
            <span className="small" style={{ color: '#CBD5E1' }}>Total · {lines.length} items</span>
            <span style={{ fontSize: 42, fontWeight: 700, lineHeight: 1.1 }}>{pkr(tot.total)}</span>
            {tot.billDiscAmt > 0 && <span className="small" style={{ color: '#CBD5E1' }}>Before discount {pkr(tot.gross)} · −{pkr(tot.billDiscAmt)}</span>}
          </div>
          <div className="card">
            <label className="row small" style={{ fontWeight: 600, flexWrap: 'nowrap' }}><span className="grow">Bill discount · F8</span><input ref={discRef} className="inp r" style={{ width: 120 }} value={disc} onChange={(e) => setDisc(e.target.value)} placeholder="Rs or %" /></label>
            <label className="row" style={{ fontWeight: 700, flexWrap: 'nowrap' }}><span className="grow">Cash received · F10</span><input ref={cashRef} className="inp r" style={{ width: 150, height: 46, fontSize: 20, fontWeight: 700 }} value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void complete(); } }} /></label>
            <div className="grid4">{[500, 1000, 5000, -1].map((v) => <button key={v} className="btn" onClick={() => { setCash(String(v < 0 ? Math.max(0, tot.total - (split ? num(amt2) : 0)) : num(cash) + v)); cashRef.current?.focus(); }}>{v < 0 ? 'Exact' : fmt(v)}</button>)}</div>
            {!split ? <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setSplit(true)}>+ Split payment (cash + online)</button> : (
              <div style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="row" style={{ flexWrap: 'nowrap' }}><select className="sel" value={acc2} onChange={(e) => setAcc2(e.target.value)} aria-label="Online account">{d.accounts.filter((a) => a.id !== cashAcc?.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                  <input className="inp r" style={{ width: 110 }} value={amt2} onChange={(e) => setAmt2(e.target.value)} placeholder="Amount" aria-label="Online amount" /><button className="btn danger sm" onClick={() => { setSplit(false); setAmt2(''); }} aria-label="Remove">×</button></div>
                <input className="inp" value={tid} onChange={(e) => setTid(e.target.value)} placeholder="TID / reference" />
              </div>
            )}
            <div className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 8, color: !lines.length || rest >= -0.5 ? 'var(--good)' : 'var(--bad)', fontWeight: 700 }}>
              <span className="grow">{!lines.length ? 'Change' : rest >= -0.5 ? 'Change to give' : 'Still to pay'}</span><span style={{ fontSize: 28 }}>{pkr(lines.length ? Math.abs(rest) : 0)}</span></div>
            <button className="btn good lg" onClick={() => void complete()} disabled={!lines.length}>Complete & Print · F12</button>
          </div>
          <div className="card">
            <div className="row"><h2 className="grow">Held bills</h2><button className="btn sm" onClick={hold} disabled={!lines.length}>Hold this bill</button></div>
            {held.length === 0 ? <span className="small muted">No bills on hold.</span> : held.map((h, i) => <button key={i} className="btn" style={{ justifyContent: 'space-between' }} onClick={() => resume(i)}><span>Resume · {h.label}</span><strong>{pkr(h.total)}</strong></button>)}
          </div>
        </aside>
      </div>
    </div>
  );
}
