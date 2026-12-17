import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put, putMany, uid, type Sale, type SaleLine, type PayLine, type Item, type Move } from '../db';
import { log, pkr, fmt, num, saleTotals, clearedSum, pendingSum, customerBalance, priceFor, stockMap, mixedQty, lineNet, can, nextNo, loadAll } from '../logic';
import { useApp, Head, Picker, Field, type PickItem } from '../ui';
import { useBreakPrompt, breakNeeds } from '../units';

export const parseQtyPrefix = (q: string) => { const m = /^\s*(\d+(?:\.\d+)?)\s*\*\s*(.*)$/.exec(q); return m ? { n: Math.max(0.001, +m[1]), t: m[2].trim() } : { n: 1, t: q.trim() }; };
export function findItems(items: Item[], text: string, limit = 8): Item[] {
  const t = text.toLowerCase(); if (!t) return [];
  const exact = items.filter((i) => i.barcode === text || i.code.toLowerCase() === t);
  if (exact.length) return exact;
  return items.filter((i) => i.active && (i.name.toLowerCase().includes(t) || i.code.toLowerCase().includes(t) || (i.barcode && i.barcode.includes(text)))).slice(0, limit);
}

/** Save a completed sale: stock out + sale record. Returns problems or null. */
export async function completeSale(s: Sale): Promise<void> {
  const moves: Move[] = s.lines.map((l) => ({ id: uid(), updatedAt: 0, itemId: l.itemId, locId: l.locId || s.locId, qty: -(l.qty * l.factor), kind: 'sale', ref: s.id, date: s.date, unit: l.unit }));
  await put('sales', { ...s, status: 'done', needsApproval: false });
  await putMany('moves', moves);
  await log(s.by, 'Sale completed', s.no + ' · ' + pkr(s.total) + (s.kind === 'pos' ? ' · POS' : ''), s.id, 'sale');
}

const emptyPay = (accId: string): PayLine => ({ accId, amount: 0, ref: '', chequeDate: '', cleared: true });

export default function NewSale({ p }: { p: Record<string, string> }) {
  const { open, user, settings, toast, setTitle } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [custId, setCustId] = useState<string | null>(p.customer || null);
  const [walkin, setWalkin] = useState(false);
  const [cq, setCq] = useState(''); const [iq, setIq] = useState('');
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [billDisc, setBillDisc] = useState(''); const [billDiscType, setBillDiscType] = useState<'Rs' | '%'>('Rs');
  const [pays, setPays] = useState<PayLine[]>([]);
  const [split, setSplit] = useState(false);
  const [remarks, setRemarks] = useState(''); const [wName, setWName] = useState(''); const [wPhone, setWPhone] = useState('');
  const [locId, setLocId] = useState(''); const [size, setSize] = useState<'A4' | 'A5' | '80mm'>('A5');
  const [draftId, setDraftId] = useState<string>(''); const [draftNo, setDraftNo] = useState('');
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const custRef = useRef<HTMLInputElement>(null); const itemRef = useRef<HTMLInputElement>(null);
  const qtyRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const brk = useBreakPrompt(user, d?.locations || []);

  useEffect(() => {
    if (!d) return;
    if (!locId) setLocId((d.locations.find((l) => l.isDefault) || d.locations[0])?.id || '');
    if (!pays.length && d.accounts.length) setPays([emptyPay(d.accounts[0].id)]);
  }, [d]); // eslint-disable-line
  const isQuote = p.mode === 'quote';
  const [fromQuote, setFromQuote] = useState(''); const [validTill, setValidTill] = useState(new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
  useEffect(() => { // convert a quotation
    if (!p.from) return;
    db.sales.get(p.from).then((q) => { if (!q) return; setFromQuote(q.id); setCustId(q.customerId); setWalkin(!q.customerId); setLines(q.lines); setBillDisc(q.billDisc ? String(q.billDisc) : ''); setBillDiscType(q.billDiscType); setWName(q.walkinName); setWPhone(q.walkinPhone); setRemarks(q.remarks); setTitle('Sale from ' + q.no); });
  }, [p.from]); // eslint-disable-line
  useEffect(() => { // edit a draft
    if (!p.id) return;
    db.sales.get(p.id).then((s) => {
      if (!s) return;
      setDraftId(s.id); setDraftNo(s.no); setCustId(s.customerId); setWalkin(!s.customerId); setLines(s.lines);
      setBillDisc(s.billDisc ? String(s.billDisc) : ''); setBillDiscType(s.billDiscType); setPays(s.pays.length ? s.pays : []); setSplit(s.pays.length > 1);
      setRemarks(s.remarks); setWName(s.walkinName); setWPhone(s.walkinPhone); setLocId(s.locId); setTitle('Draft ' + s.no);
    });
  }, [p.id]); // eslint-disable-line
  useEffect(() => { setTimeout(() => (walkin ? itemRef : custRef).current?.focus(), 50); }, []); // eslint-disable-line

  const cust = d?.customers.find((c) => c.id === custId) || null;
  const pricing = cust ? cust.pricing : 'retail';
  const prev = d && cust ? customerBalance(cust, d.sales.filter((s) => s.id !== draftId), d.receipts, d.sreturns) : 0;
  const tot = saleTotals(lines, num(billDisc), billDiscType);
  const paid = clearedSum(pays); const pending = pendingSum(pays);
  const due = tot.total - paid;
  const newBal = prev + due;
  const st = useMemo(() => (d ? stockMap(d.moves.filter((m) => m.locId === locId)) : new Map<string, number>()), [d, locId]);
  if (!d) return <div className="page muted">Loading…</div>;

  const custResults: PickItem[] = cq.trim() ? d.customers.filter((c) => c.active && (c.name + ' ' + (c.contact || '') + ' ' + c.code + ' ' + c.phone).toLowerCase().includes(cq.trim().toLowerCase())).slice(0, 8)
    .map((c) => ({ key: c.id, label: c.name + (c.contact ? ' · ' + c.contact : ''), sub: c.code + ' · ' + c.phone, right: (() => { const b = customerBalance(c, d.sales, d.receipts, d.sreturns); return b > 0 ? pkr(b) + ' due' : ''; })() })) : [];
  const pq = parseQtyPrefix(iq);
  const itemResults: PickItem[] = findItems(d.items, pq.t).map((i) => ({ key: i.id, label: i.name, sub: i.code + ' · stock ' + mixedQty(i, st.get(i.id) || 0), right: pkr(priceFor(i, i.units[0].name, pricing)) }));

  const pickCust = (id: string) => { setCustId(id); setWalkin(false); setCq(''); setTimeout(() => itemRef.current?.focus(), 30); };
  const addItem = (id: string, toQty: boolean) => {
    const it = d.items.find((x) => x.id === id); if (!it) return;
    const u = it.units[0]; const at = lines.findIndex((l) => l.itemId === id && l.unit === u.name);
    let idx: number; let ls: SaleLine[];
    if (at >= 0) { ls = lines.map((l, j) => (j === at ? { ...l, qty: l.qty + pq.n } : l)); idx = at; }
    else { ls = [...lines, { itemId: id, name: it.name, unit: u.name, factor: u.factor, qty: pq.n, rate: priceFor(it, u.name, pricing), disc: 0, discType: 'Rs' }]; idx = ls.length - 1; }
    setLines(ls); setIq(''); setMsg('');
    setTimeout(() => { if (toQty) { const el = qtyRefs.current[idx]; el?.focus(); el?.select(); } else itemRef.current?.focus(); }, 30);
  };
  const setLine = (i: number, patch: Partial<SaleLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const setUnit = (i: number, unitName: string) => { const l = lines[i]; const it = d.items.find((x) => x.id === l.itemId)!; const u = it.units.find((x) => x.name === unitName)!; setLine(i, { unit: u.name, factor: u.factor, rate: priceFor(it, u.name, pricing) }); };
  const setPay = (i: number, patch: Partial<PayLine>) => setPays(pays.map((x, j) => (j === i ? { ...x, ...patch, cleared: (patch.chequeDate ?? x.chequeDate) ? false : true } : x)));

  // checks
  const belowMin = lines.filter((l) => { const it = d.items.find((x) => x.id === l.itemId); const u = it?.units.find((x) => x.name === l.unit); return u && u.min > 0 && lineNet(l) / Math.max(l.qty, 0.0001) < u.min; });
  const short = lines.filter((l) => (st.get(l.itemId) || 0) < l.qty * l.factor);
  const overLimit = !isQuote && !!cust && cust.limit > 0 && newBal > cust.limit;
  const walkinCredit = walkin && due > 0.5 && !isQuote;
  const problems: string[] = [];
  if (!lines.length) problems.push('Add at least one item.');
  if (!walkin && !cust) problems.push('Choose a customer or press Walk-in.');
  if (belowMin.length && !can(user, 'belowMin')) problems.push('Price below minimum for ' + belowMin.map((l) => l.name).join(', ') + '. Manager needed.');
  if (short.length && settings.negativeStock === 'block') problems.push('Not enough stock: ' + short.map((l) => l.name).join(', '));
  if (walkinCredit && !remarks.trim()) problems.push('Walk-in not fully paid: write Remarks (who owes and why).');
  const needApproval = overLimit && !can(user, 'overLimit');

  const build = async (status: Sale['status']): Promise<Sale> => ({
    id: draftId || uid(), updatedAt: 0, no: status === 'quote' ? await nextNo('QT') : draftNo && status === 'draft' ? draftNo : (status === 'done' ? await nextNo('INV') : (draftNo || await nextNo('DRF'))),
    date: Date.now(), customerId: walkin ? null : custId, walkinName: walkin ? wName.trim() : '', walkinPhone: walkin ? wPhone.trim() : '',
    lines, billDisc: num(billDisc), billDiscType, gross: tot.gross, total: tot.total, pays: pays.filter((x) => x.amount > 0), remarks: remarks.trim(),
    status, locId, by: user.name, kind: 'sale', needsApproval: status === 'draft' && needApproval,
    ...(status === 'quote' ? { pays: [], validTill } : {}), ...(fromQuote && status === 'done' ? { quoteOf: fromQuote } : {}),
  });
  const complete = async () => {
    if (problems.length) { setMsg(problems[0]); return; }
    if (needApproval) { setMsg('Over credit limit. Use "Send for approval" — a Manager must complete it.'); return; }
    if (!(await brk.ask(breakNeeds(lines, d.items, d.moves, (l) => l.locId || locId)))) return;
    setBusy(true);
    const s = await build('done'); await completeSale(s);
    if (fromQuote) { const q = await db.sales.get(fromQuote); if (q) await put('sales', { ...q, convertedTo: s.id }); }
    toast('Bill ' + s.no + ' saved'); open({ s: 'SaleView', p: { id: s.id, print: size } });
  };
  const saveDraft = async () => {
    if (!lines.length) { setMsg('Add at least one item.'); return; }
    setBusy(true); const s = await build('draft'); await put('sales', s);
    toast((s.needsApproval ? 'Sent for approval · ' : 'Draft saved · ') + s.no); open({ s: 'Sales', p: { f: 'draft' } });
  };
  const saveQuote = async () => {
    if (!lines.length) { setMsg('Add at least one item.'); return; }
    if (!walkin && !cust) { setMsg('Choose a customer or press Walk-in.'); return; }
    setBusy(true); const s = await build('quote'); await put('sales', s); await log(user, 'Quotation made', s.no + ' · ' + pkr(s.total), s.id, 'sale');
    toast('Quotation ' + s.no + ' saved'); open({ s: 'SaleView', p: { id: s.id, print: size } });
  };
  const accName = (id: string) => d.accounts.find((a) => a.id === id)?.name || '?';
  return (
    <div className="page">{brk.ui}
      <Head title={isQuote ? 'New Quotation' : fromQuote ? 'Sale from quotation' : draftId ? 'Draft ' + draftNo : 'New Sale'} sub={'Rates: ' + (pricing === 'wholesale' ? 'Wholesale' : 'Retail') + ' · ' + user.name}>
        <select className="sel" style={{ width: 160 }} value={locId} onChange={(e) => setLocId(e.target.value)} aria-label="Sell from">{d.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      </Head>
      <div className="cols">
        <div className="main-col">
          <div className="card">
            {cust ? (
              <div className="row">
                <div className="grow"><strong style={{ fontSize: 17 }}>{cust.name}</strong> <span className="small muted">{cust.code} · {cust.phone} · {cust.type}{cust.limit ? ' · limit ' + pkr(cust.limit) : ''}</span>
                  <div className="small" style={{ color: prev > 0 ? 'var(--warn)' : 'var(--good)', fontWeight: 600 }}>Previous balance: {prev > 0 ? pkr(prev) + ' due' : prev < 0 ? pkr(-prev) + ' advance' : 'PKR 0'}</div></div>
                <button className="btn sm" onClick={() => { setCustId(null); setTimeout(() => custRef.current?.focus(), 30); }}>Change</button>
              </div>
            ) : walkin ? (
              <div className="row"><strong className="grow">Walk-in Customer</strong><button className="btn sm" onClick={() => { setWalkin(false); setTimeout(() => custRef.current?.focus(), 30); }}>Choose customer</button></div>
            ) : (
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <div className="grow"><Picker inputRef={custRef} value={cq} onChange={setCq} results={custResults} onPick={(k) => pickCust(k)} placeholder="Customer: shop name, code or phone · ↑ ↓ choose · Enter/Tab pick" ariaLabel="Customer" /></div>
                <button className="btn" onClick={() => { setWalkin(true); setTimeout(() => itemRef.current?.focus(), 30); }}>Walk-in</button>
                {can(user, 'manageCustomers') && <button className="btn ghost" onClick={() => open({ s: 'CustomerForm', p: { back: 'sale' } })}>+ New</button>}
              </div>
            )}
          </div>
          <div className="card">
            <Picker inputRef={itemRef} value={iq} onChange={setIq} results={itemResults} onPick={addItem} big
              placeholder="Scan barcode or type item · ↑ ↓ · Enter add · Tab → quantity · 5* = qty 5" ariaLabel="Item search"
              onTabEmpty={() => { if (!lines.length) return false; const el = qtyRefs.current[lines.length - 1]; el?.focus(); el?.select(); return true; }} />
            {iq.trim() && !itemResults.length && <div className="note warn">No item found for “{pq.t}”.</div>}
            {lines.length === 0 ? <div className="empty">Scan a barcode or type an item name above.</div> : (
              <div className="tbl-wrap"><table className="tbl"><thead><tr><th>#</th><th>Item</th><th>Unit</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Disc.</th><th className="r">Amount</th><th /></tr></thead><tbody>
                {lines.map((l, i) => {
                  const it = d.items.find((x) => x.id === l.itemId); const have = st.get(l.itemId) || 0; const low = have < l.qty * l.factor;
                  const bm = belowMin.includes(l);
                  return (
                    <tr key={i}>
                      <td className="muted">{i + 1}</td>
                      <td><strong>{l.name}</strong><div className="small" style={{ color: low ? 'var(--bad)' : 'var(--mute)' }}>Stock {it ? mixedQty(it, have) : '–'}{low ? ' · not enough' : ''}</div></td>
                      <td><select className="sel" style={{ width: 100 }} value={l.unit} onChange={(e) => setUnit(i, e.target.value)} aria-label="Unit">{it?.units.map((u) => <option key={u.name}>{u.name}</option>)}</select></td>
                      <td className="r"><input ref={(el) => { qtyRefs.current[i] = el; }} className="inp r" style={{ width: 70, fontWeight: 700 }} value={String(l.qty)} aria-label="Quantity"
                        onChange={(e) => setLine(i, { qty: num(e.target.value) })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); itemRef.current?.focus(); } }} /></td>
                      <td className="r"><input className="inp r" style={{ width: 90, borderColor: bm ? 'var(--bad)' : undefined }} value={String(l.rate)} onChange={(e) => setLine(i, { rate: num(e.target.value) })} aria-label="Rate" /></td>
                      <td className="r"><div className="row" style={{ flexWrap: 'nowrap', gap: 4, justifyContent: 'flex-end' }}><input className="inp r" style={{ width: 64 }} value={l.disc ? String(l.disc) : ''} onChange={(e) => setLine(i, { disc: num(e.target.value) })} aria-label="Discount" placeholder="0" /><select className="sel" style={{ width: 58, padding: '0 4px' }} value={l.discType} onChange={(e) => setLine(i, { discType: e.target.value as 'Rs' | '%' })} aria-label="Discount type"><option>Rs</option><option>%</option></select></div></td>
                      <td className="r" style={{ fontWeight: 700 }}>{fmt(lineNet(l))}</td>
                      <td><button className="btn danger sm" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove line">×</button></td>
                    </tr>
                  );
                })}
              </tbody></table></div>
            )}
            <div className="row"><span className="small" style={{ fontWeight: 600 }}>Bill discount</span><input className="inp r" style={{ width: 110 }} value={billDisc} onChange={(e) => setBillDisc(e.target.value)} placeholder="0" aria-label="Bill discount" />
              <select className="sel" style={{ width: 64 }} value={billDiscType} onChange={(e) => setBillDiscType(e.target.value as 'Rs' | '%')} aria-label="Bill discount type"><option>Rs</option><option>%</option></select></div>
          </div>
          {walkin && (
            <div className="card"><h2>Walk-in details {walkinCredit ? '(required for credit)' : '(optional)'}</h2>
              <div className="grid2"><Field label="Name"><input className="inp" value={wName} onChange={(e) => setWName(e.target.value)} /></Field><Field label="Phone"><input className="inp" value={wPhone} onChange={(e) => setWPhone(e.target.value)} /></Field></div>
            </div>
          )}
        </div>
        <aside className="side-col">
          <div className="card">
            <div className="row small"><span className="grow">Items ({lines.length})</span><span>{pkr(tot.gross)}</span></div>
            {tot.billDiscAmt > 0 && <div className="row small" style={{ color: 'var(--good)' }}><span className="grow">Bill discount</span><span>−{pkr(tot.billDiscAmt)}</span></div>}
            <div className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}><strong className="grow">Bill total</strong><strong style={{ fontSize: 26 }}>{pkr(tot.total)}</strong></div>
            {isQuote ? <Field label="Valid till"><input className="inp" type="date" value={validTill} onChange={(e) => setValidTill(e.target.value)} /></Field> : !split ? (
              <>
                <span className="lbl">Received</span>
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <select className="sel" value={pays[0]?.accId || ''} onChange={(e) => setPay(0, { accId: e.target.value })} aria-label="Account">{d.accounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                  <input className="inp r" style={{ width: 130, fontWeight: 700 }} value={pays[0]?.amount ? String(pays[0].amount) : ''} onChange={(e) => setPay(0, { amount: num(e.target.value) })} placeholder="0" aria-label="Amount received" />
                </div>
                <div className="row"><button className="link" onClick={() => setPay(0, { amount: tot.total })}>Full amount</button><span className="grow" /><button className="link" onClick={() => { setSplit(true); if (pays.length < 2) setPays([...pays, emptyPay(d.accounts[1]?.id || d.accounts[0].id)]); }}>+ Split payment (cash + online, cheque)</button></div>
              </>
            ) : (
              <>
                <div className="row"><span className="lbl grow">Received · split</span><button className="link" onClick={() => { setSplit(false); setPays([{ ...pays[0], amount: paid + pending }]); }}>Single payment</button></div>
                {pays.map((x, i) => (
                  <div key={i} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <select className="sel" value={x.accId} onChange={(e) => setPay(i, { accId: e.target.value })} aria-label="Account">{d.accounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                      <input className="inp r" style={{ width: 110, fontWeight: 700 }} value={x.amount ? String(x.amount) : ''} onChange={(e) => setPay(i, { amount: num(e.target.value) })} placeholder="Amount" aria-label="Amount" />
                      <button className="btn danger sm" onClick={() => setPays(pays.length > 1 ? pays.filter((_, j) => j !== i) : [emptyPay(x.accId)])} aria-label="Remove payment">×</button>
                    </div>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <input className="inp" value={x.ref} onChange={(e) => setPay(i, { ref: e.target.value })} placeholder="TID / cheque no." aria-label="Reference" />
                      <input className="inp" type="date" style={{ width: 150 }} value={x.chequeDate} onChange={(e) => setPay(i, { chequeDate: e.target.value })} aria-label="Cheque date" title="Fill only for a cheque: it stays pending until cleared" />
                    </div>
                  </div>
                ))}
                <div className="row"><button className="btn sm" onClick={() => setPays([...pays, emptyPay(d.accounts[0].id)])}>+ Add payment</button><button className="btn sm" onClick={() => { const last = pays.length - 1; const others = pays.reduce((a, x, j) => a + (j === last ? 0 : x.amount), 0); setPay(last, { amount: Math.max(0, tot.total - others) }); }}>Put the rest here</button></div>
                {pending > 0 && <div className="note warn">Cheque {pkr(pending)} is pending. It is not counted as paid until cleared.</div>}
              </>
            )}
            {!isQuote && <div className="row" style={{ fontWeight: 700, color: due > 0.5 ? 'var(--bad)' : 'var(--good)' }}><span className="grow">{due > 0.5 ? 'Balance due' : due < -0.5 ? 'Change to give' : 'Fully paid'}</span><span style={{ fontSize: 20 }}>{pkr(Math.abs(due))}</span></div>}
            {cust && !isQuote && (
              <div style={{ background: newBal > 0 ? 'var(--warn-bg)' : 'var(--good-bg)', borderRadius: 8, padding: 10 }}>
                <div className="row small"><span className="grow">Previous balance</span><span>{pkr(prev)}</span></div>
                <div className="row small"><span className="grow">This bill (unpaid part)</span><span>{pkr(Math.max(0, due))}</span></div>
                <div className="row" style={{ fontWeight: 700 }}><span className="grow">New total balance</span><span style={{ fontSize: 20 }}>{pkr(newBal)}</span></div>
                {overLimit && <div className="small" style={{ color: 'var(--bad)', fontWeight: 600 }}>Over credit limit by {pkr(newBal - cust.limit)}{needApproval ? ' · needs Manager approval' : ''}</div>}
              </div>
            )}
            <Field label={'Remarks' + (walkinCredit ? ' (required)' : '')}><textarea className="inp" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={walkinCredit ? 'Who owes the money and when they will pay' : 'Optional note on the bill'} /></Field>
            {short.length > 0 && settings.negativeStock === 'warn' && <div className="note warn">Low stock: {short.map((l) => l.name).join(', ')}. Bill can still be saved.</div>}
            {msg && <div className="note bad">{msg}</div>}
            <div className="row small"><span className="grow muted">Print size</span>{(['A4', 'A5', '80mm'] as const).map((z) => <button key={z} className={'chip' + (size === z ? ' on' : '')} onClick={() => setSize(z)}>{z}</button>)}</div>
            {isQuote ? <button className="btn pri lg" disabled={busy} onClick={saveQuote}>Save quotation & Print · {size}</button> : needApproval
              ? <button className="btn pri lg" disabled={busy} onClick={saveDraft}>Send for approval</button>
              : <button className="btn good lg" disabled={busy} onClick={complete}>Complete & Print · {size}</button>}
            {!isQuote && <button className="btn" disabled={busy} onClick={saveDraft}>Save as draft</button>}
            {pays.length > 1 && <span className="small muted">{pays.filter((x) => x.amount > 0).map((x) => accName(x.accId) + ' ' + fmt(x.amount)).join(' · ')}</span>}
          </div>
        </aside>
      </div>
    </div>
  );
}
