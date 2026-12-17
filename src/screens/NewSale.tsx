import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put, putMany, uid, local, type Sale, type SaleLine, type PayLine, type Item, type Move, type User } from '../db';
import { log, pkr, fmt, num, saleTotals, clearedSum, pendingSum, customerBalance, priceFor, lineNet, can, nextNo, loadAll, billStatus, billPaid, levelBuckets, levelText, dateText, timeText } from '../logic';
import { useApp, Picker, Field, Badge, DocLink, type PickItem } from '../ui';
import { useBreakPrompt, breakNeeds, openMoves, type BreakNeed } from '../units';
import { LineGrid } from '../grid';
import { printBill, printDoc, type PrintSize } from '../print';

export const parseQtyPrefix = (q: string) => { const m = /^\s*(\d+(?:\.\d+)?)\s*\*\s*(.*)$/.exec(q); return m ? { n: Math.max(0.001, +m[1]), t: m[2].trim() } : { n: 1, t: q.trim() }; };
export function findItems(items: Item[], text: string, limit = 8): Item[] {
  const t = text.toLowerCase(); if (!t) return [];
  const exact = items.filter((i) => i.barcode === text || i.code.toLowerCase() === t);
  if (exact.length) return exact;
  return items.filter((i) => i.active && (i.name.toLowerCase().includes(t) || i.code.toLowerCase().includes(t) || (i.barcode && i.barcode.includes(text)))).slice(0, limit);
}

/** Save a completed sale: stock out (unless it was already picked) + sale record. */
export async function completeSale(s: Sale): Promise<void> {
  const moves: Move[] = s.stage?.pick ? [] : s.lines.map((l) => ({ id: uid(), updatedAt: 0, itemId: l.itemId, locId: l.locId || s.locId, qty: -(l.qty * l.factor), kind: 'sale', ref: s.id, date: s.date, unit: l.unit }));
  await put('sales', { ...s, status: 'done', needsApproval: false });
  await putMany('moves', moves);
  await log(s.by, 'Sale completed', s.no + ' · ' + pkr(s.total) + (s.kind === 'pos' ? ' · POS' : ''), s.id, 'sale');
}

const locked0 = (x?: Sale) => !!x && (x.status === 'done' || x.status === 'cancelled');
const emptyPay = (accId: string): PayLine => ({ accId, amount: 0, ref: '', chequeDate: '', cleared: true });
type Stage = 'Order' | 'Pick' | 'Delivery Note' | 'Delivered' | 'Invoice' | 'Return' | 'Restock';
const STAGES: Stage[] = ['Order', 'Pick', 'Delivery Note', 'Delivered', 'Invoice', 'Return', 'Restock'];

export default function NewSale({ p }: { p: Record<string, string> }) {
  const { open, openNew, user, settings, toast, setTitle } = useApp();
  const d = useLiveQuery(loadAll, []);
  const users = useLiveQuery(async () => (await db.users.toArray()).filter((u) => u.active && !u.deleted), []) as User[] | undefined;
  const [custId, setCustId] = useState<string | null>(p.customer || null);
  const [walkin, setWalkin] = useState(false);
  const [cq, setCq] = useState('');
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [billDisc, setBillDisc] = useState(''); const [billDiscType, setBillDiscType] = useState<'Rs' | '%'>('Rs');
  const [pays, setPays] = useState<PayLine[]>([]); const [refOpen, setRefOpen] = useState<Record<number, boolean>>({});
  const [delivery, setDelivery] = useState(''); const [tax, setTax] = useState('');
  const [remarks, setRemarks] = useState(''); const [wName, setWName] = useState(''); const [wPhone, setWPhone] = useState('');
  const [locId, setLocIdRaw] = useState(''); const [rep, setRep] = useState(user.name); const [pricingSel, setPricingSel] = useState<'' | 'retail' | 'wholesale'>('');
  const [size, setSize] = useState<PrintSize>((local.get('printSize', 'A5') as PrintSize));
  const [saleId, setSaleId] = useState<string>(p.id || ''); const [mode, setMode] = useState<'sales' | 'advanced'>('sales'); const [stage, setStage] = useState<Stage>('Order');
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<BreakNeed | null>(null); const [askN, setAskN] = useState(''); const [skipped, setSkipped] = useState<Record<string, boolean>>({});
  const [driver, setDriver] = useState(''); const [receiver, setReceiver] = useState('');
  const custRef = useRef<HTMLInputElement>(null); const newRef = useRef<HTMLInputElement>(null); const payRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLDivElement>(null); const askRef = useRef<HTMLInputElement>(null); const printRef = useRef<HTMLButtonElement>(null);
  const brk = useBreakPrompt(user, d?.locations || []);
  const isQuote = p.mode === 'quote';
  const [fromQuote, setFromQuote] = useState(''); const [validTill, setValidTill] = useState(new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
  const setLocId = (id: string) => { setLocIdRaw(id); local.set('loc.' + user.id, id); };

  useEffect(() => {
    if (!d) return;
    if (!locId) { const mine = local.get('loc.' + user.id); setLocIdRaw((d.locations.find((l) => l.id === mine) || d.locations.find((l) => l.isDefault) || d.locations[0])?.id || ''); }
    if (!pays.length && d.accounts.length) setPays([emptyPay((d.accounts.find((a) => a.kind === 'cash' && a.id !== 'acc-counter') || d.accounts[0]).id)]);
  }, [d]); // eslint-disable-line
  useEffect(() => { // convert a quotation
    if (!p.from) return;
    db.sales.get(p.from).then((q) => { if (!q) return; setFromQuote(q.id); setCustId(q.customerId); setWalkin(!q.customerId); setLines(q.lines); setBillDisc(q.billDisc ? String(q.billDisc) : ''); setBillDiscType(q.billDiscType); setWName(q.walkinName); setWPhone(q.walkinPhone); setRemarks(q.remarks); setTitle('Sale from ' + q.no); });
  }, [p.from]); // eslint-disable-line
  useEffect(() => { // open a draft, an order or a finished bill
    if (!p.id) return;
    db.sales.get(p.id).then((s) => {
      if (!s) return;
      setSaleId(s.id); setCustId(s.customerId); setWalkin(!s.customerId); setLines(s.lines);
      setBillDisc(s.billDisc ? String(s.billDisc) : ''); setBillDiscType(s.billDiscType); if (s.pays.length) setPays(s.pays);
      setDelivery(s.delivery ? String(s.delivery) : ''); setTax(s.tax ? String(s.tax) : '');
      setRemarks(s.remarks); setWName(s.walkinName); setWPhone(s.walkinPhone); setLocIdRaw(s.locId); setRep(s.rep || s.by);
      if (s.status === 'order') { setMode('advanced'); setStage(s.stage?.delivered ? 'Invoice' : s.stage?.note ? 'Delivered' : s.stage?.pick ? 'Delivery Note' : 'Pick'); setDriver(s.stage?.note?.name || ''); }
      if (s.stage?.order && s.status === 'done') { setMode('advanced'); setStage('Invoice'); }
      setTitle((s.status === 'order' ? 'Order ' : s.status === 'draft' ? 'Draft ' : 'Bill ') + s.no);
      if (p.done) setTimeout(() => doneRef.current?.focus(), 200);
    });
  }, [p.id]); // eslint-disable-line
  useEffect(() => { if (!p.id) setTimeout(() => custRef.current?.focus(), 60); }, []); // eslint-disable-line

  const saved = d?.sales.find((x) => x.id === saleId);
  const locked = !!saved && (saved.status === 'done' || saved.status === 'cancelled');
  const picked = !!saved?.stage?.pick;
  const linesLocked = locked || picked;
  const cust = d?.customers.find((c) => c.id === custId) || null;
  const pricing: 'retail' | 'wholesale' = pricingSel || (cust ? cust.pricing : 'retail');
  const prev = d && cust ? customerBalance(cust, d.sales.filter((s) => s.id !== saleId), d.receipts, d.sreturns) : 0;
  const tot0 = saleTotals(lines, num(billDisc), billDiscType);
  const tot = { ...tot0, total: tot0.total + num(delivery) + num(tax) };
  const paidNow = clearedSum(pays); const pending = pendingSum(pays);
  const extraR = saved?.extraReceipt ? d?.receipts.find((r) => r.id === saved.extraReceipt) : undefined;
  const paid = saved?.status === 'done' && d ? billPaid(saved, d.receipts) + (extraR ? clearedSum(extraR.pays) : 0) : paidNow;
  const due = tot.total - paid;
  const prevShown = locked0(saved) && extraR ? prev + clearedSum(extraR.pays) : prev;
  const after = prevShown + tot.total - paid;
  const st = useMemo(() => { const m = new Map<string, number>(); for (const mv of d?.moves || []) if (mv.locId === locId) m.set(mv.itemId, (m.get(mv.itemId) || 0) + mv.qty); return m; }, [d, locId]);
  if (!d || !users) return <div className="page muted">Loading…</div>;

  const custResults: PickItem[] = cq.trim() ? d.customers.filter((c) => c.active && (c.name + ' ' + (c.contact || '') + ' ' + c.code + ' ' + c.phone).toLowerCase().includes(cq.trim().toLowerCase())).slice(0, 8)
    .map((c) => ({ key: c.id, label: c.name + (c.contact ? ' · ' + c.contact : ''), sub: c.code + ' · ' + c.phone, right: (() => { const b = customerBalance(c, d.sales, d.receipts, d.sreturns); return b > 0 ? pkr(b) + ' due' : ''; })() })) : [];
  const pickCust = (id: string) => { setCustId(id); setWalkin(false); setCq(''); setPricingSel(''); setTimeout(() => newRef.current?.focus(), 30); };
  const stockText = (it: Item) => { const b = levelBuckets(it, d.moves, locId); return levelText(it, b) + ' · ' + (d.locations.find((l) => l.id === locId)?.name || ''); };

  // ask to open a packet right on the line
  const checkLine = (i: number, ls: SaleLine[]) => {
    if (isQuote || linesLocked) return;
    const l = ls[i]; if (!l) return;
    const ns = breakNeeds(ls.filter((x) => x.itemId === l.itemId && x.unit === l.unit), d.items, d.moves, () => locId);
    const n = ns[0]; if (!n || skipped[n.key + ':' + n.need]) { if (ask && ask.key === n?.key) setAsk(null); return; }
    setAsk(n); setAskN(String(n.suggest)); setTimeout(() => { askRef.current?.focus(); askRef.current?.select(); }, 80);
  };
  const doOpen = async () => {
    if (!ask) return; const c = Math.min(ask.fromHave, Math.floor(num(askN)));
    if (c > 0) { await putMany('moves', openMoves(ask.item, ask.locId, ask.from, ask.unit, c, 'Opened ' + c + ' ' + ask.from + ' for sale')); await log(user, 'Units opened', ask.item.name + ' · ' + c + ' ' + ask.from + ' → ' + ask.unit, ask.item.id, 'item'); toast(c + ' ' + ask.from + ' opened'); }
    setAsk(null); setTimeout(() => newRef.current?.focus(), 30);
  };
  const askLine = ask ? lines.findIndex((l) => l.itemId === ask.item.id && l.unit === ask.unit) : -1;

  // checks
  const belowMin = lines.filter((l) => { const it = d.items.find((x) => x.id === l.itemId); const u = it?.units.find((x) => x.name === l.unit); return u && u.min > 0 && lineNet(l) / Math.max(l.qty, 0.0001) < u.min; });
  const short = lines.filter((l) => (st.get(l.itemId) || 0) < l.qty * l.factor);
  const overLimit = !isQuote && !!cust && cust.limit > 0 && after > cust.limit;
  const walkinCredit = walkin && due > 0.5 && !isQuote;
  const problems: string[] = [];
  if (!lines.length) problems.push('Add at least one item.');
  if (lines.some((l) => l.qty <= 0)) problems.push('Every line needs a quantity.');
  if (!walkin && !cust) problems.push('Choose a customer or press Walk-in.');
  if (belowMin.length && !can(user, 'belowMin')) problems.push('Price below minimum for ' + belowMin.map((l) => l.name).join(', ') + '. Manager needed.');
  if (!picked && short.length && settings.negativeStock === 'block') problems.push('Not enough stock: ' + short.map((l) => l.name).join(', '));
  if (walkinCredit && !remarks.trim()) problems.push('Walk-in not fully paid: write Remarks (who owes and why).');
  const needApproval = overLimit && !can(user, 'overLimit');

  const build = (status: Sale['status'], no: string, extra: Partial<Sale> = {}): Sale => ({
    ...(saved || {}), id: saleId || uid(), updatedAt: 0, no, date: saved && status !== 'done' ? saved.date : Date.now(),
    customerId: walkin ? null : custId, walkinName: walkin ? wName.trim() : '', walkinPhone: walkin ? wPhone.trim() : '',
    lines, billDisc: num(billDisc), billDiscType, gross: tot.gross, total: tot.total, delivery: num(delivery) || undefined, tax: num(tax) || undefined, pays: pays.filter((x) => x.amount > 0), remarks: remarks.trim(),
    status, locId, by: saved?.by || user.name, rep, kind: 'sale', needsApproval: status === 'draft' && needApproval,
    ...(status === 'quote' ? { pays: [], validTill } : {}), ...(fromQuote && status === 'done' ? { quoteOf: fromQuote } : {}), ...extra,
  } as Sale);
  const afterDone = (s: Sale) => { setMsg(''); open({ s: 'NewSale', p: { id: s.id, done: '1' } }); };

  const complete = async () => {
    if (problems.length) { setMsg(problems[0]); return; }
    if (needApproval) { setMsg('Over credit limit. Use "Send for approval": a Manager must complete it.'); return; }
    if (!picked && !(await brk.ask(breakNeeds(lines, d.items, d.moves, () => locId)))) return;
    setBusy(true);
    let s = build('done', await nextNo('INV'), saved?.status === 'order' ? { orderNo: saved.no } : {});
    // a customer paying more than today's bill: the extra clears old bills (oldest first) as a receipt
    const excess = cust ? clearedSum(s.pays) - s.total : 0;
    if (cust && excess > 0.5) {
      let left = s.total; const onBill: PayLine[] = []; const rest: PayLine[] = [];
      for (const x of s.pays) { if (!x.cleared) { onBill.push(x); continue; } const a = Math.min(x.amount, Math.max(0, left)); if (a > 0) onBill.push({ ...x, amount: a }); if (x.amount - a > 0) rest.push({ ...x, amount: x.amount - a }); left -= a; }
      const open_ = d.sales.filter((x) => x.customerId === cust.id && x.status === 'done' && x.id !== s.id).sort((a, b) => a.date - b.date).map((x) => ({ x, r: x.total - billPaid(x, d.receipts) })).filter((o) => o.r > 0.5);
      let ex = excess; const alloc: { saleId: string; amount: number }[] = [];
      for (const o of open_) { const a = Math.min(ex, o.r); if (a <= 0) break; alloc.push({ saleId: o.x.id, amount: a }); ex -= a; }
      const rid = uid();
      await put('receipts', { id: rid, updatedAt: 0, no: await nextNo('RCP'), date: Date.now(), customerId: cust.id, pays: rest, alloc, note: 'Paid with bill ' + s.no, by: user.name });
      s = { ...s, pays: onBill, extraReceipt: rid };
    }
    await completeSale(s);
    if (fromQuote) { const q = await db.sales.get(fromQuote); if (q) await put('sales', { ...q, convertedTo: s.id }); }
    toast('Bill ' + s.no + ' saved · ' + (due <= 0.5 ? 'Paid' : 'Invoiced, balance ' + pkr(due))); setBusy(false); afterDone(s);
  };
  const saveDraft = async () => {
    if (!lines.length) { setMsg('Add at least one item.'); return; }
    setBusy(true); const s = build('draft', saved?.status === 'draft' ? saved.no : await nextNo('DRF')); await put('sales', s); setBusy(false);
    toast((s.needsApproval ? 'Sent for approval · ' : 'Draft saved · ') + s.no); open({ s: 'Sales', p: { f: 'draft' } });
  };
  const saveQuote = async () => {
    if (!lines.length) { setMsg('Add at least one item.'); return; }
    if (!walkin && !cust) { setMsg('Choose a customer or press Walk-in.'); return; }
    setBusy(true); const s = build('quote', await nextNo('QT')); await put('sales', s); await log(user, 'Quotation made', s.no + ' · ' + pkr(s.total), s.id, 'sale');
    toast('Quotation ' + s.no + ' saved'); open({ s: 'SaleView', p: { id: s.id, print: size } });
  };
  // ----- advanced stages -----
  const mark = { at: Date.now(), by: user.name };
  const saveOrder = async () => {
    if (!lines.length || (!walkin && !cust)) { setMsg(!lines.length ? 'Add at least one item.' : 'Choose a customer or press Walk-in.'); return; }
    setBusy(true);
    const s = build('order', saved?.status === 'order' ? saved.no : await nextNo('SO'), { pays: [], stage: { ...(saved?.stage || {}), order: saved?.stage?.order || mark } });
    await put('sales', s); if (!saved) await log(user, 'Sales order made', s.no + ' · ' + pkr(s.total), s.id, 'sale');
    setBusy(false); setMsg(''); toast('Order ' + s.no + ' saved'); if (!saved) open({ s: 'NewSale', p: { id: s.id } }); else setStage('Pick');
  };
  const doPick = async () => {
    if (!saved || saved.status !== 'order') return;
    if (!(await brk.ask(breakNeeds(lines, d.items, d.moves, () => locId)))) return;
    const mv: Move[] = lines.map((l) => ({ id: uid(), updatedAt: 0, itemId: l.itemId, locId, qty: -(l.qty * l.factor), kind: 'sale', ref: saved.id, date: Date.now(), unit: l.unit }));
    await put('sales', { ...build('order', saved.no), stage: { ...saved.stage, pick: mark } }); await putMany('moves', mv);
    await log(user, 'Order picked', saved.no + ' · stock out from ' + (d.locations.find((l) => l.id === locId)?.name || ''), saved.id, 'sale'); toast('Picked · stock taken out'); setStage('Delivery Note');
  };
  const undoPick = async () => {
    if (!saved?.stage?.pick || saved.status !== 'order') return;
    const back: Move[] = saved.lines.map((l) => ({ id: uid(), updatedAt: 0, itemId: l.itemId, locId: saved.locId, qty: l.qty * l.factor, kind: 'cancel', ref: saved.id, date: Date.now(), unit: l.unit }));
    await putMany('moves', back); await put('sales', { ...saved, stage: { order: saved.stage.order } }); await log(user, 'Pick undone', saved.no, saved.id, 'sale'); toast('Pick undone · stock back'); setStage('Pick');
  };
  const doNote = async () => { if (!saved) return; await put('sales', { ...saved, stage: { ...saved.stage, note: { ...mark, name: driver.trim() } } }); await log(user, 'Delivery note', saved.no + (driver ? ' · ' + driver : ''), saved.id, 'sale'); printNote(); setStage('Delivered'); };
  const doDelivered = async () => { if (!saved) return; await put('sales', { ...saved, stage: { ...saved.stage, delivered: { ...mark, name: receiver.trim() } } }); await log(user, 'Delivered', saved.no + (receiver ? ' · received by ' + receiver : ''), saved.id, 'sale'); toast('Marked delivered'); setStage('Invoice'); };
  const cancelOrder = async () => {
    if (!saved || saved.status !== 'order' || !window.confirm('Cancel order ' + saved.no + '?' + (picked ? ' Picked stock goes back.' : ''))) return;
    if (picked) await putMany('moves', saved.lines.map((l) => ({ id: uid(), updatedAt: 0, itemId: l.itemId, locId: saved.locId, qty: l.qty * l.factor, kind: 'cancel' as const, ref: saved.id, date: Date.now(), unit: l.unit })));
    await put('sales', { ...saved, status: 'cancelled', cancelReason: 'Order cancelled · by ' + user.name }); await log(user, 'Order cancelled', saved.no, saved.id, 'sale'); toast('Order cancelled');
  };
  // ----- print -----
  const prevForPrint = saved && cust ? customerBalance(cust, d.sales.filter((x) => x.id !== saved.id && x.date <= saved.date), d.receipts.filter((r) => r.date <= saved.date && r.id !== saved.extraReceipt), d.sreturns.filter((r) => r.date <= saved.date)) : null;
  const print = () => { if (!saved) return; printBill({ sale: saved, customer: cust, accounts: d.accounts, settings, prevBalance: prevForPrint, extra: extraR ? clearedSum(extraR.pays) : 0 }, size); };
  const party = cust ? cust.name : wName || 'Walk-in';
  const printPick = () => saved && printDoc({ title: 'Pick list', no: saved.no, date: Date.now(), settings, party, partyLines: ['From: ' + (d.locations.find((l) => l.id === locId)?.name || '')],
    cols: ['#', 'Code', 'Item', 'Unit', 'Qty', 'Shelf'], rows: lines.map((l, i) => { const it = d.items.find((x) => x.id === l.itemId); return [i + 1, it?.code || '', l.name, l.unit, l.qty, it?.shelf || '']; }) }, size);
  const printNote = () => saved && printDoc({ title: 'Delivery note', no: saved.no, date: Date.now(), settings, party, partyLines: [cust?.phone || wPhone, cust ? [cust.area, cust.city].filter(Boolean).join(', ') : '', driver ? 'Delivered by: ' + driver : ''].filter(Boolean),
    cols: ['#', 'Code', 'Item', 'Unit', 'Qty'], rows: lines.map((l, i) => [i + 1, d.items.find((x) => x.id === l.itemId)?.code || '', l.name, l.unit, l.qty]), notes: ['Goods received in good condition.'] }, size);

  const setPay = (i: number, patch: Partial<PayLine>) => setPays(pays.map((x, j) => (j === i ? { ...x, ...patch, cleared: (patch.chequeDate ?? x.chequeDate) ? false : true } : x)));
  const acts = d.accounts.filter((a) => a.active);
  const rets = saved ? d.sreturns.filter((r) => r.saleId === saved.id) : [];
  const status = saved ? (saved.status === 'done' ? (billStatus(saved, d.receipts) === 'Paid' ? 'Paid' : 'Invoiced · ' + billStatus(saved, d.receipts)) : saved.status === 'order' ? 'Open order' : saved.status === 'draft' ? 'Draft' : saved.status === 'cancelled' ? 'Cancelled' : 'Quotation') : 'New';
  const stageDone: Record<Stage, boolean> = { Order: !!saved?.stage?.order || saved?.status === 'done', Pick: picked || (saved?.status === 'done' && !saved.stage?.order), 'Delivery Note': !!saved?.stage?.note, Delivered: !!saved?.stage?.delivered, Invoice: saved?.status === 'done', Return: rets.length > 0, Restock: rets.length > 0 };
  const showPay = !isQuote && (mode === 'sales' || stage === 'Invoice');

  const payBox = (
    <div className="pay-box">
      {pays.map((x, i) => (
        <div key={i} className="pay-line">
          <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
            <span className="small" style={{ width: 44, fontWeight: 600 }}>{i === 0 ? 'Paid' : 'Split'}</span>
            <select className="sel" value={x.accId} disabled={locked} onChange={(e) => setPay(i, { accId: e.target.value })} aria-label={'Account ' + (i + 1)}>{acts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            <input ref={i === 0 ? payRef : undefined} className="inp r" style={{ width: 120, fontWeight: 700 }} disabled={locked} value={x.amount ? String(x.amount) : ''} onChange={(e) => setPay(i, { amount: num(e.target.value) })} placeholder="0" aria-label={'Amount ' + (i + 1)} />
            {!locked && <button type="button" tabIndex={-1} className="btn sm ghost" title="TID / cheque no. / cheque date" aria-label={'Show TID or cheque for payment ' + (i + 1)} onClick={() => setRefOpen({ ...refOpen, [i]: !refOpen[i] })}>{refOpen[i] || x.ref || x.chequeDate ? '▾' : '⋯'}</button>}
            {!locked && i > 0 && <button type="button" className="btn danger sm" tabIndex={-1} onClick={() => setPays(pays.filter((_, j) => j !== i))} aria-label={'Remove payment ' + (i + 1)}>×</button>}
          </div>
          {(refOpen[i] || ((x.ref || x.chequeDate) && locked)) && (
            <div className="row" style={{ flexWrap: 'nowrap', gap: 6, paddingLeft: 50 }}>
              <input className="inp" disabled={locked} value={x.ref} onChange={(e) => setPay(i, { ref: e.target.value })} placeholder="TID / cheque no." aria-label={'Reference ' + (i + 1)} />
              <input className="inp" type="date" disabled={locked} style={{ width: 150 }} value={x.chequeDate} onChange={(e) => setPay(i, { chequeDate: e.target.value })} aria-label={'Cheque date ' + (i + 1)} title="Only for a cheque: it stays pending until cleared" />
            </div>
          )}
        </div>
      ))}
      {pending > 0 && <div className="note warn">Cheque {pkr(pending)} is pending. It is not counted as paid until cleared.</div>}
    </div>
  );

  return (
    <div className="page so">{brk.ui}
      <div className="card so-head">
        <div className="so-col">
          <label className="so-f"><span>Customer *</span>
            {cust ? <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}><DocLink kind="customer" id={cust.id}><strong>{cust.name}</strong></DocLink><span className="small muted">{cust.code}</span><span className="grow" />{!locked && !picked && <button className="btn sm" onClick={() => { setCustId(null); setTimeout(() => custRef.current?.focus(), 30); }}>Change</button>}</div>
              : walkin ? <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}><strong className="grow">Walk-in customer</strong>{!locked && <button className="btn sm" onClick={() => { setWalkin(false); setTimeout(() => custRef.current?.focus(), 30); }}>Choose</button>}</div>
              : <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}><div className="grow"><Picker inputRef={custRef} value={cq} onChange={setCq} results={custResults} onPick={(k) => pickCust(k)} placeholder="Name, code or phone · Enter" ariaLabel="Customer" /></div>
                <button className="btn sm" onClick={() => { setWalkin(true); setTimeout(() => newRef.current?.focus(), 30); }}>Walk-in</button>
                {can(user, 'manageCustomers') && <button className="btn sm ghost" onClick={() => open({ s: 'CustomerForm', p: { back: 'sale' } })}>+ New</button>}</div>}
          </label>
          {walkin ? <>
            <label className="so-f"><span>Name</span><input className="inp" disabled={locked} value={wName} onChange={(e) => setWName(e.target.value)} placeholder={walkinCredit ? 'Required for credit' : 'Optional'} /></label>
            <label className="so-f"><span>Phone</span><input className="inp" disabled={locked} inputMode="numeric" value={wPhone} onChange={(e) => setWPhone(e.target.value.replace(/\D/g, ''))} /></label>
          </> : <>
            <label className="so-f"><span>Contact</span><input className="inp" readOnly tabIndex={-1} value={cust?.contact || ''} /></label>
            <label className="so-f"><span>Phone</span><input className="inp" readOnly tabIndex={-1} value={cust?.phone || ''} /></label>
            <label className="so-f"><span>Address</span><input className="inp" readOnly tabIndex={-1} value={cust ? [cust.area, cust.city].filter(Boolean).join(', ') : ''} /></label>
          </>}
        </div>
        <div className="so-col">
          <label className="so-f"><span>Sales rep</span><select className="sel" tabIndex={-1} disabled={locked} value={rep} onChange={(e) => setRep(e.target.value)}>{[...new Set([rep, ...users.map((u) => u.name)])].map((n) => <option key={n}>{n}</option>)}</select></label>
          <label className="so-f"><span>Location</span><select className="sel" tabIndex={-1} disabled={linesLocked} value={locId} onChange={(e) => setLocId(e.target.value)}>{d.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <label className="so-f"><span>Price list</span><select className="sel" tabIndex={-1} disabled={linesLocked} value={pricing} onChange={(e) => { const pr = e.target.value as 'retail' | 'wholesale'; setPricingSel(pr); setLines(lines.map((l) => { const it = d.items.find((x) => x.id === l.itemId); return it ? { ...l, rate: priceFor(it, l.unit, pr) } : l; })); }}><option value="retail">Retail price</option><option value="wholesale">Wholesale price</option></select></label>
        </div>
        <div className={'credit-box' + (!cust ? ' off' : overLimit ? ' bad' : '')}>
          {!cust ? <span className="small muted">{walkin ? 'Walk-in: no credit account' : 'Choose a customer to see the credit limit'}</span> : <>
            <div className="row"><span className="k">Credit limit</span><b>{cust.limit ? pkr(cust.limit) : 'No limit'}</b></div>
            <div className="row"><span>Previous balance</span><span>{pkr(prevShown)}</span></div>
            <div className="row"><span>With this bill</span><span>{pkr(after)}</span></div>
            {cust.limit > 0 && <div className="cbar"><i style={{ width: Math.min(100, Math.max(0, after / cust.limit * 100)) + '%' }} /></div>}
            {cust.limit > 0 && <div className="row" style={{ fontWeight: 700 }}><span>{overLimit ? 'Over limit by' : 'Can still give'}</span><span>{pkr(Math.abs(cust.limit - after))}</span></div>}
          </>}
        </div>
        <div className="so-box">
          <div className="row"><span className="k">{isQuote ? 'Quote #' : saved?.status === 'order' ? 'Order #' : 'Bill #'}</span><strong className="mono">{saved ? saved.no : 'New'}</strong></div>
          {saved?.orderNo && <div className="row"><span className="k">Order #</span><span className="mono">{saved.orderNo}</span></div>}
          <div className="row"><span className="k">Date</span><span>{dateText(saved?.date || Date.now())}</span></div>
          <div className="row"><span className="k">Status</span><Badge s={status} /></div>
        </div>
      </div>

      <div className="card">
        <LineGrid lines={lines} setLines={(ls) => { setLines(ls); setMsg(''); }} items={d.items} readOnly={linesLocked} withDisc
          rateFor={(it, u) => priceFor(it, u, pricing)}
          makeLine={(it, n) => ({ itemId: it.id, code: it.code, name: it.name, unit: it.units[0].name, factor: it.units[0].factor, qty: n, rate: priceFor(it, it.units[0].name, pricing), disc: 0, discType: 'Rs' })}
          lineTotal={lineNet} stockText={stockText} priceHint={(it) => pkr(priceFor(it, it.units[0].name, pricing))}
          newRef={newRef} onTabOut={() => { if (showPay) { payRef.current?.focus(); payRef.current?.select(); } else (document.querySelector('.so-actions button') as HTMLButtonElement | null)?.focus(); }}
          onQtyCommit={checkLine}
          rowNote={(i) => (i === askLine && ask ? (
            <div className="row note warn" style={{ margin: 0 }}>
              <span className="grow">Loose {ask.unit}: <b>{fmt(Math.max(0, ask.have) / ask.factor)}</b>, bill needs <b>{fmt(ask.need / ask.factor)}</b>. How many <b>{ask.from}</b> to open? (1 {ask.from} = {fmt(ask.fromFactor / ask.factor)} {ask.unit} · packed {ask.fromHave})</span>
              <input ref={askRef} className="inp r" style={{ width: 70 }} value={askN} aria-label={'Open how many ' + ask.from} onChange={(e) => setAskN(e.target.value.replace(/[^0-9]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void doOpen(); } if (e.key === 'Escape') { setSkipped({ ...skipped, [ask.key + ':' + ask.need]: true }); setAsk(null); } }} />
              <button className="btn pri sm" onClick={() => void doOpen()}>Open</button>
              <button className="btn sm" onClick={() => { setSkipped({ ...skipped, [ask.key + ':' + ask.need]: true }); setAsk(null); newRef.current?.focus(); }}>Not now</button>
            </div>) : null)} />
        {short.length > 0 && !picked && !locked && settings.negativeStock === 'warn' && <div className="small" style={{ color: 'var(--warn)' }}>Low stock at this location: {short.map((l) => l.name).join(', ')}.</div>}
      </div>

      <div className="card so-foot">
        <div className="so-col">
          <Field label={'Remarks' + (walkinCredit ? ' (required)' : '')}><textarea className="inp" disabled={locked} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={walkinCredit ? 'Who owes the money and when they will pay' : 'Note on the bill'} /></Field>
          {isQuote && <Field label="Valid till"><input className="inp" type="date" value={validTill} onChange={(e) => setValidTill(e.target.value)} /></Field>}
          {!isQuote && <div className="mode-tabs top">
            <button className={'mode-tab' + (mode === 'sales' ? ' on' : '')} disabled={saved?.status === 'order' || !!saved?.stage?.order} onClick={() => setMode('sales')}>Sales</button>
            <button className={'mode-tab' + (mode === 'advanced' ? ' on' : '')} onClick={() => { setMode('advanced'); if (locked) setStage('Return'); }}>Advanced</button>
          </div>}
        </div>
        <div className="so-tot">
          <div className="row small"><span className="grow">Sub-total ({lines.length} items)</span><span>{pkr(tot.gross)}</span></div>
          <div className="row small"><span className="grow">Discount</span>
            {locked ? <span>{tot.billDiscAmt ? '−' + pkr(tot.billDiscAmt) : '–'}</span> : <><input className="inp r mini" value={billDisc} onChange={(e) => setBillDisc(e.target.value)} placeholder="0" aria-label="Bill discount" tabIndex={-1} />
              <select className="sel mini" style={{ width: 52 }} tabIndex={-1} value={billDiscType} onChange={(e) => setBillDiscType(e.target.value as 'Rs' | '%')} aria-label="Bill discount type"><option>Rs</option><option>%</option></select></>}</div>
          <div className="row small"><span className="grow">Delivery charges</span>{locked ? <span>{num(delivery) ? pkr(num(delivery)) : '–'}</span> : <input className="inp r mini" value={delivery} onChange={(e) => setDelivery(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" aria-label="Delivery charges" tabIndex={-1} />}</div>
          <div className="row small"><span className="grow">Tax</span>{locked ? <span>{num(tax) ? pkr(num(tax)) : '–'}</span> : <input className="inp r mini" value={tax} onChange={(e) => setTax(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" aria-label="Tax" tabIndex={-1} />}</div>
          <div className="row sep"><strong className="grow">Today's bill</strong><strong className="big">{pkr(tot.total)}</strong></div>
          {cust && !isQuote && <div className="row small"><span className="grow">Previous balance</span><span>{pkr(prevShown)}</span></div>}
          {cust && !isQuote && <div className="row sep"><strong className="grow">Total due</strong><strong className="big" style={{ color: 'var(--warn)' }}>{pkr(prevShown + tot.total)}</strong></div>}
        </div>
        <div className="so-tot">
          {showPay && (
            <div className="paybox-wrap">
              {payBox}
              {!locked && <div className="row small" style={{ justifyContent: 'space-between' }}>
                <button type="button" tabIndex={-1} className="link" onClick={() => setPay(pays.length - 1, { amount: Math.max(0, tot.total - pays.slice(0, -1).reduce((a, y) => a + y.amount, 0)) })}>Pay today's bill</button>
                {cust && prevShown > 0 && <button type="button" tabIndex={-1} className="link" onClick={() => setPay(pays.length - 1, { amount: Math.max(0, prevShown + tot.total - pays.slice(0, -1).reduce((a, y) => a + y.amount, 0)) })}>Pay total due</button>}
                <button type="button" tabIndex={-1} className="link" onClick={() => { setPays([...pays, emptyPay((acts.find((a) => a.kind !== 'cash') || acts[0]).id)]); setRefOpen({ ...refOpen, [pays.length]: true }); }}>+ Split</button>
              </div>}
            </div>
          )}
          {!isQuote && (showPay || locked) && (cust
            ? <div className="row" style={{ fontWeight: 700, color: after > 0.5 ? 'var(--bad)' : 'var(--good)' }}><span className="grow">{after > 0.5 ? 'Balance after payment' : after < -0.5 ? 'Advance (in credit)' : 'Account clear'}</span><span style={{ fontSize: 18 }}>{pkr(Math.abs(after))}</span></div>
            : <div className="row" style={{ fontWeight: 700, color: due > 0.5 ? 'var(--bad)' : 'var(--good)' }}><span className="grow">{due > 0.5 ? 'Balance' : due < -0.5 ? 'Change to give' : 'Fully paid'}</span><span style={{ fontSize: 18 }}>{pkr(Math.abs(due))}</span></div>)}
          {overLimit && <div className="note bad" style={{ margin: 0 }}>Over credit limit by {pkr(after - cust!.limit)}{needApproval ? ' · a Manager must approve' : ''}</div>}
          {msg && <div className="note bad">{msg}</div>}
          <div className="so-actions">
            {locked ? (
              <>
                <div ref={doneRef} tabIndex={0} className={'note ' + (saved!.status === 'cancelled' ? 'bad' : due > 0.5 ? 'warn' : 'good')} style={{ outline: 'none' }}>
                  {saved!.status === 'cancelled' ? 'Cancelled' : due > 0.5 ? 'Saved · Invoiced · balance ' + pkr(due) + ' on the customer’s account' : 'Saved · Paid'} · Tab → Print</div>
                <div className="row">{(['A4', 'A5', '80mm'] as const).map((z) => <button key={z} tabIndex={-1} className={'chip' + (size === z ? ' on' : '')} onClick={() => { setSize(z); local.set('printSize', z); }}>{z}</button>)}</div>
                <button ref={printRef} className="btn pri lg" onClick={print}>Print · {size}</button>
                <div className="row">
                  <button className="btn" onClick={() => openNew({ s: 'SaleView', p: { id: saved!.id } })}>Bill details</button>
                  {cust && due > 0.5 && can(user, 'receive') && <button className="btn" onClick={() => open({ s: 'ReceivePayment', p: { customer: cust.id } })}>Receive payment</button>}
                  <span className="grow" /><button className="btn good" onClick={() => open({ s: 'NewSale', p: { n: String(Date.now()) } })}>+ New</button>
                </div>
              </>
            ) : isQuote ? (
              <button className="btn pri lg" disabled={busy} onClick={saveQuote}>Save quotation</button>
            ) : mode === 'sales' ? (
              <>
                {needApproval ? <button className="btn pri lg" disabled={busy} onClick={saveDraft}>Send for approval</button> : <button className="btn good lg" disabled={busy} onClick={complete}>Complete</button>}
                <div className="row"><button className="btn" tabIndex={-1} disabled={busy} onClick={saveDraft}>Save as draft</button><span className="grow" /><button className="btn" tabIndex={-1} onClick={() => open({ s: 'NewSale', p: { n: String(Date.now()) } })}>+ New</button></div>
              </>
            ) : stage === 'Invoice' ? (
              needApproval ? <button className="btn pri lg" disabled={busy} onClick={saveDraft}>Send for approval</button> : <button className="btn good lg" disabled={busy || saved?.status !== 'order'} onClick={complete}>{saved?.status === 'order' ? 'Invoice · Complete' : 'Save the order first'}</button>
            ) : null}
          </div>
        </div>
      </div>

      {!isQuote && mode === 'advanced' && (
        <div className="card so-stages">
          {(
            <>
              <div className="stage-tabs" role="tablist">
                {STAGES.map((s) => <button key={s} role="tab" aria-selected={stage === s} className={'stage-tab' + (stage === s ? ' on' : '')} onClick={() => setStage(s)}><span className={'dot ' + (stageDone[s] ? 'ok' : 'todo')} />{s}</button>)}
              </div>
              <div className="stage-body">
                {stage === 'Order' && <div className="row"><span className="grow small">Write the order. No stock moves until <b>Pick</b>. {saved?.stage?.order && 'Saved ' + dateText(saved.stage.order.at) + ' ' + timeText(saved.stage.order.at) + ' by ' + saved.stage.order.by}</span>
                  {!locked && !picked && <button className="btn pri" disabled={busy} onClick={saveOrder}>{saved?.status === 'order' ? 'Save changes' : 'Save order'}</button>}
                  {saved?.status === 'order' && <button className="btn danger" onClick={cancelOrder}>Cancel order</button>}</div>}
                {stage === 'Pick' && (picked ? <div className="row"><span className="grow small">Picked {dateText(saved!.stage!.pick!.at)} {timeText(saved!.stage!.pick!.at)} by {saved!.stage!.pick!.by} · stock taken out of {d.locations.find((l) => l.id === saved!.locId)?.name}.</span><button className="btn" onClick={printPick}>Print pick list</button>{saved!.status === 'order' && can(user, 'cancelSale') && <button className="btn" onClick={undoPick}>Undo pick</button>}</div>
                  : <div className="row"><span className="grow small">Take the goods out of <b>{d.locations.find((l) => l.id === locId)?.name}</b>. Stock goes down here.</span><button className="btn" disabled={!saved} onClick={printPick}>Print pick list</button><button className="btn pri" disabled={!saved || saved.status !== 'order'} onClick={doPick}>{saved ? 'Pick · stock out' : 'Save the order first'}</button></div>)}
                {stage === 'Delivery Note' && <div className="row"><Field label="Delivered by (driver / rider)"><input className="inp" value={driver} onChange={(e) => setDriver(e.target.value)} placeholder="Name, vehicle no." /></Field><span className="grow small">{saved?.stage?.note ? 'Made ' + dateText(saved.stage.note.at) + ' by ' + saved.stage.note.by : 'Prints without amounts.'}</span>
                  <button className="btn pri" disabled={!picked || saved?.status !== 'order'} onClick={doNote}>{picked ? 'Make delivery note & print' : 'Pick first'}</button>{saved?.stage?.note && <button className="btn" onClick={printNote}>Print again</button>}</div>}
                {stage === 'Delivered' && <div className="row"><Field label="Received by"><input className="inp" value={receiver} onChange={(e) => setReceiver(e.target.value)} placeholder="Name at customer's shop" /></Field><span className="grow small">{saved?.stage?.delivered ? 'Delivered ' + dateText(saved.stage.delivered.at) + ' ' + timeText(saved.stage.delivered.at) + (saved.stage.delivered.name ? ' · ' + saved.stage.delivered.name : '') : ''}</span>
                  <button className="btn pri" disabled={!picked || !!saved?.stage?.delivered || saved?.status !== 'order'} onClick={doDelivered}>Mark delivered</button></div>}
                {stage === 'Invoice' && <span className="small">Take payment on the right and press <b>Invoice · Complete</b>. Full payment = Paid; otherwise the balance goes to the customer’s account (Invoiced).</span>}
                {(stage === 'Return' || stage === 'Restock') && (
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <div className="grow small">
                      {rets.length === 0 ? 'No returns on this bill.' : rets.map((r) => <div key={r.id}><DocLink kind="sreturn" id={r.id}>{r.no}</DocLink> · {dateText(r.date)} · {r.lines.map((l) => l.name + ' ×' + l.qty + ' ' + l.unit).join(', ')} · {pkr(r.total)}{stage === 'Restock' ? ' · back in ' + (d.locations.find((l) => l.id === r.locId)?.name || '') : ''}</div>)}
                    </div>
                    {stage === 'Return' && saved?.status === 'done' && can(user, 'returns') && <button className="btn pri" onClick={() => open({ s: 'NewSalesReturn', p: { sale: saved.id } })}>Return items</button>}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
