import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, alive, put, putMany, uid, type SReturn, type RLine, type CashTx, type Item, type Customer, type Move, type PayLine, type Sale, type User } from '../db';
import {
  counterOnly, pkr, fmt, num, dateText, timeText, can, nextNo, loadAll, stockMap, log, billPaid, billStatus, customerBalance, clearedSum, lineNet,
  accountRows, accountBalance, vendorBalance, pDue, startOfDay,
} from '../logic';
import { useApp, Head, Badge, Field, Stat, Modal, Picker, Icon, ICONS, ItemLink, DocLink, type DocKind, type PickItem, type ScreenName } from '../ui';

type All = Awaited<ReturnType<typeof loadAll>>;
const NoPerm = () => <div className="page"><div className="note bad">You do not have permission for this screen.</div></div>;

// ---------- CSV ----------
export function toCSV(rows: (string | number)[][]): string {
  return rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n');
}
export function download(name: string, text: string, type = 'text/csv') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type })); a.download = name; a.click();
}
export function parseCSV(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; } else cur += ch;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim() !== ''));
}

// ======================= Quotations =======================
export function Quotations(_: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [f, setF] = useState('open');
  if (!d) return <div className="page muted">Loading…</div>;
  const rows = d.sales.filter((s) => s.status === 'quote' && (f === 'all' || (f === 'open' ? !s.convertedTo : !!s.convertedTo))).sort((a, b) => b.date - a.date);
  const cn = (s: Sale) => (s.customerId ? d.customers.find((c) => c.id === s.customerId)?.name : s.walkinName || 'Walk-in');
  return (
    <div className="page">
      <Head title="Quotations" sub="Price offers; no stock or money moves until converted to a sale">{can(user, 'sell') && <button className="btn pri" onClick={() => open({ s: 'NewSale', p: { mode: 'quote' } })}>+ New Quotation</button>}</Head>
      <div className="row">{[['open', 'Open'], ['converted', 'Converted'], ['all', 'All']].map(([k, l]) => <button key={k} className={'chip' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{l}</button>)}</div>
      {rows.length === 0 ? <div className="empty">No quotations.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>No.</th><th>Date</th><th>Customer</th><th className="r">Amount</th><th>Valid till</th><th>Status</th></tr></thead><tbody>
          {rows.map((s) => <tr key={s.id} className="click" onClick={() => open({ s: 'SaleView', p: { id: s.id } })}><td><button className="link">{s.no}</button></td><td>{dateText(s.date)}</td><td>{cn(s)}</td><td className="r">{pkr(s.total)}</td><td>{s.validTill || '–'}</td>
            <td>{s.convertedTo ? <Badge s={'Converted · ' + (d.sales.find((x) => x.id === s.convertedTo)?.no || '')} /> : <Badge s="Open" />}</td></tr>)}
        </tbody></table></div>)}
    </div>
  );
}

// ======================= Sales returns =======================
export function SalesReturns(_: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const d = useLiveQuery(loadAll, []);
  if (!d) return <div className="page muted">Loading…</div>;
  return (
    <div className="page">
      <Head title="Sales Returns" sub="Goods a customer brought back">{can(user, 'returns') && <button className="btn pri" onClick={() => open({ s: 'NewSalesReturn' })}>+ New Return</button>}</Head>
      {d.sreturns.length === 0 ? <div className="empty">No returns yet.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>No.</th><th>Date</th><th>Bill</th><th>Customer</th><th>Items</th><th className="r">Amount</th><th className="r">Refunded</th><th>Reason</th></tr></thead><tbody>
          {d.sreturns.map((r) => { const s = d.sales.find((x) => x.id === r.saleId); return (
            <tr key={r.id}><td className="mono">{r.no}</td><td>{dateText(r.date)}</td><td>{s ? <button className="link" onClick={() => open({ s: 'SaleView', p: { id: s.id } })}>{s.no}</button> : '–'}</td>
              <td>{r.customerId ? <DocLink kind="customer" id={r.customerId}>{d.customers.find((c) => c.id === r.customerId)?.name}</DocLink> : 'Walk-in'}</td><td className="small">{r.lines.map((l, k) => <span key={k}>{k ? ', ' : ''}<ItemLink id={l.itemId}>{l.name}</ItemLink> ×{l.qty}</span>)}</td><td className="r">{pkr(r.total)}</td><td className="r">{pkr(r.refund)}</td><td className="small">{r.reason}</td></tr>); })}
        </tbody></table></div>)}
    </div>
  );
}

export function NewSalesReturn({ p }: { p: Record<string, string> }) {
  const { open, user, toast, settings } = useApp();
  const co = counterOnly(user);
  const d = useLiveQuery(loadAll, []);
  const [saleId, setSaleId] = useState(p.sale || ''); const [q, setQ] = useState('');
  const [qty, setQty] = useState<Record<number, string>>({}); const [refund, setRefund] = useState(''); const [acc, setAcc] = useState(''); const [reason, setReason] = useState(''); const [msg, setMsg] = useState('');
  useEffect(() => { if (d && !acc) setAcc(((co && d.accounts.find((a) => a.id === (settings.counterAccId || 'acc-counter'))) || d.accounts.find((a) => a.kind === 'cash') || d.accounts[0])?.id || ''); }, [d]); // eslint-disable-line
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'returns')) return <NoPerm />;
  const s = d.sales.find((x) => x.id === saleId && x.status === 'done');
  const res: PickItem[] = q.trim() ? d.sales.filter((x) => x.status === 'done' && (!co || x.kind === 'pos') && (x.no + ' ' + (x.customerId ? d.customers.find((c) => c.id === x.customerId)?.name : x.walkinName)).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
    .map((x) => ({ key: x.id, label: x.no, sub: (x.customerId ? d.customers.find((c) => c.id === x.customerId)?.name : 'Walk-in') + ' · ' + dateText(x.date), right: pkr(x.total) })) : [];
  const ratio = s && s.gross ? s.total / s.gross : 1;
  const done = (i: number) => (s ? d.sreturns.filter((r) => r.saleId === s.id).reduce((a, r) => a + (r.lines.find((l) => (l as RLine & { li?: number }).li === i)?.qty || 0), 0) : 0);
  const lines = s ? s.lines.map((l, i) => ({ l, i, max: l.qty - done(i), rate: Math.round((lineNet(l) / Math.max(l.qty, 0.0001)) * ratio * 100) / 100, q: num(qty[i]) })) : [];
  const total = lines.reduce((a, x) => a + x.q * x.rate, 0);
  const walkin = s && !s.customerId;
  const save = async () => {
    if (!s) { setMsg('Choose the bill.'); return; }
    const ls = lines.filter((x) => x.q > 0); if (!ls.length) { setMsg('Enter quantities returned.'); return; }
    for (const x of ls) if (x.q > x.max) { setMsg(x.l.name + ': only ' + x.max + ' can be returned.'); return; }
    if (!reason.trim()) { setMsg('Write the reason.'); return; }
    const rf = walkin ? total : Math.min(num(refund), total);
    const r: SReturn & { lines: (RLine & { li: number })[] } = {
      id: uid(), updatedAt: 0, no: await nextNo('SR'), date: Date.now(), saleId: s.id, customerId: s.customerId,
      lines: ls.map((x) => ({ itemId: x.l.itemId, name: x.l.name, unit: x.l.unit, factor: x.l.factor, qty: x.q, rate: x.rate, li: x.i })), total, refundAccId: acc, refund: rf, locId: s.locId, reason: reason.trim(), by: user.name,
    };
    await put('sreturns', r);
    await putMany('moves', ls.map((x) => ({ id: uid(), updatedAt: 0, itemId: x.l.itemId, locId: x.l.locId || s.locId, qty: x.q * x.l.factor, kind: 'sreturn' as const, ref: r.id, date: r.date, unit: x.l.unit })));
    await log(user, 'Sales return', r.no + ' · ' + s.no + ' · ' + pkr(total) + (rf ? ' · refund ' + pkr(rf) : ''), r.id, 'sreturn');
    toast('Return ' + r.no + ' saved · stock back'); open({ s: 'SalesReturns' });
  };
  return (
    <div className="page">
      <Head title="Sales Return" sub="Stock comes back; money is refunded or credited to the customer" />
      <div className="card">{s ? <div className="row"><div className="grow"><strong>{s.no}</strong> <span className="small muted">{dateText(s.date)} · {s.customerId ? d.customers.find((c) => c.id === s.customerId)?.name : 'Walk-in'} · {pkr(s.total)}</span></div><button className="btn sm" onClick={() => { setSaleId(''); setQty({}); }}>Change</button></div>
        : <Picker value={q} onChange={setQ} results={res} onPick={(k) => { setSaleId(k); setQ(''); }} placeholder="Bill no. or customer · ↑ ↓ Enter" ariaLabel="Bill" autoFocus />}</div>
      {s && <div className="cols">
        <div className="main-col"><div className="tbl-wrap"><table className="tbl"><thead><tr><th>Item</th><th>Unit</th><th className="r">Sold</th><th className="r">Can return</th><th className="r">Rate (after discounts)</th><th className="r">Return qty</th><th className="r">Amount</th></tr></thead><tbody>
          {lines.map((x) => <tr key={x.i}><td><ItemLink id={x.l.itemId}>{x.l.name}</ItemLink></td><td>{x.l.unit}</td><td className="r">{x.l.qty}</td><td className="r">{x.max}</td><td className="r">{fmt(x.rate)}</td>
            <td className="r"><input className="inp r" style={{ width: 80 }} aria-label={'Return ' + x.l.name} value={qty[x.i] || ''} disabled={x.max <= 0} onChange={(e) => setQty({ ...qty, [x.i]: e.target.value })} /></td><td className="r">{fmt(x.q * x.rate)}</td></tr>)}
        </tbody></table></div></div>
        <aside className="side-col"><div className="card">
          <div className="row"><strong className="grow">Return amount</strong><strong style={{ fontSize: 22 }}>{pkr(total)}</strong></div>
          {walkin ? <div className="note warn">Walk-in: the full amount is refunded.</div> : <Field label="Refund now (PKR)" hint="The rest is credited to the customer's account"><input className="inp r" value={refund} onChange={(e) => setRefund(e.target.value)} placeholder="0" /></Field>}
          {(walkin || num(refund) > 0) && <Field label="Refund from"><select className="sel" value={acc} onChange={(e) => setAcc(e.target.value)}>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
          {!walkin && <div className="row small"><span className="grow">Credit to customer</span><strong>{pkr(Math.max(0, total - Math.min(num(refund), total)))}</strong></div>}
          <Field label="Reason (required)"><input className="inp" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Damaged, wrong item, not needed" /></Field>
          {msg && <div className="note bad">{msg}</div>}
          <button className="btn good lg" onClick={save}>Save return</button>
        </div></aside>
      </div>}
    </div>
  );
}

// ======================= Cash & Bank =======================
interface Chq { src: 'sale' | 'receipt' | 'purchase' | 'vpay'; id: string; no: string; idx: number; p: PayLine; date: number; party: string; dir: 'in' | 'out' }
function allCheques(d: All): Chq[] {
  const out: Chq[] = [];
  const cn = (id: string | null) => (id ? d.customers.find((c) => c.id === id)?.name || '?' : 'Walk-in');
  const vn = (id: string) => d.vendors.find((v) => v.id === id)?.name || '?';
  d.sales.forEach((s) => s.status === 'done' && s.pays.forEach((p, idx) => p.chequeDate && out.push({ src: 'sale', id: s.id, no: s.no, idx, p, date: s.date, party: cn(s.customerId), dir: 'in' })));
  d.receipts.forEach((r) => r.pays.forEach((p, idx) => p.chequeDate && out.push({ src: 'receipt', id: r.id, no: r.no, idx, p, date: r.date, party: cn(r.customerId), dir: 'in' })));
  d.purchases.forEach((x) => x.status !== 'cancelled' && x.pays.forEach((p, idx) => p.chequeDate && out.push({ src: 'purchase', id: x.id, no: x.no, idx, p, date: x.date, party: vn(x.vendorId), dir: 'out' })));
  d.vpayments.forEach((x) => x.pays.forEach((p, idx) => p.chequeDate && out.push({ src: 'vpay', id: x.id, no: x.no, idx, p, date: x.date, party: vn(x.vendorId), dir: 'out' })));
  return out.sort((a, b) => a.p.chequeDate.localeCompare(b.p.chequeDate));
}
async function setCheque(c: Chq, d: All, clear: boolean, user: string) {
  const patch = clear ? { cleared: true, bounced: false } : { cleared: false, bounced: true };
  if (c.src === 'sale') { const s = d.sales.find((x) => x.id === c.id)!; await put('sales', { ...s, pays: s.pays.map((p, i) => (i === c.idx ? { ...p, ...patch } : p)) }); }
  if (c.src === 'purchase') { const s = d.purchases.find((x) => x.id === c.id)!; await put('purchases', { ...s, pays: s.pays.map((p, i) => (i === c.idx ? { ...p, ...patch } : p)) }); }
  if (c.src === 'receipt') {
    const r = d.receipts.find((x) => x.id === c.id)!; const alloc = [...r.alloc];
    if (clear) { let left = c.p.amount; for (const b of d.sales.filter((s) => s.customerId === r.customerId && s.status === 'done').sort((a, b) => a.date - b.date)) { const rest = b.total - billPaid(b, d.receipts); const a = Math.min(left, rest); if (a <= 0.5) continue; const ex = alloc.find((x) => x.saleId === b.id); if (ex) ex.amount += a; else alloc.push({ saleId: b.id, amount: a }); left -= a; if (left <= 0) break; } }
    await put('receipts', { ...r, alloc, pays: r.pays.map((p, i) => (i === c.idx ? { ...p, ...patch } : p)) });
  }
  if (c.src === 'vpay') {
    const r = d.vpayments.find((x) => x.id === c.id)!; const alloc = [...r.alloc];
    if (clear) { let left = c.p.amount; for (const b of d.purchases.filter((x) => x.vendorId === r.vendorId && (x.status === 'received' || x.status === 'partial')).sort((a, b) => a.date - b.date)) { const a = Math.min(left, pDue(b, d.vpayments, d.preturns)); if (a <= 0.5) continue; const ex = alloc.find((x) => x.purchaseId === b.id); if (ex) ex.amount += a; else alloc.push({ purchaseId: b.id, amount: a }); left -= a; if (left <= 0) break; } }
    await put('vpayments', { ...r, alloc, pays: r.pays.map((p, i) => (i === c.idx ? { ...p, ...patch } : p)) });
  }
  await log(user, clear ? 'Cheque cleared' : 'Cheque bounced', c.no + ' · ' + c.party + ' · ' + pkr(c.p.amount), c.id, c.src);
}

export function CashBank({ p }: { p: Record<string, string> }) {
  const { open, user, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [tab, setTab] = useState(p.tab || 'Accounts'); const [accId, setAccId] = useState('');
  const [form, setForm] = useState<CashTx | null>(null); const [opening, setOpening] = useState<{ id: string; v: string } | null>(null);
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'cash') && !can(user, 'clearCheque')) return <NoPerm />;
  const acc = d.accounts.find((a) => a.id === accId) || d.accounts[0];
  const rows = acc ? accountRows(acc, d).slice().reverse() : [];
  const cheques = allCheques(d); const pending = cheques.filter((c) => !c.p.cleared && !c.p.bounced);
  const today = new Date().toISOString().slice(0, 10);
  const goRef = (kind: string, id: string): { s: ScreenName; p: Record<string, string> } | null => ({ sale: { s: 'SaleView' as ScreenName, p: { id } }, receipt: { s: 'ReceiptView' as ScreenName, p: { id } }, purchase: { s: 'PurchaseView' as ScreenName, p: { id } }, vpay: { s: 'VPaymentView' as ScreenName, p: { id } } } as Record<string, { s: ScreenName; p: Record<string, string> }>)[kind] || null;
  const saveTx = async () => {
    if (!form) return;
    if (form.amount <= 0) { toast('Enter an amount'); return; }
    if (form.kind === 'transfer' && form.accId === form.toAccId) { toast('Choose two different accounts'); return; }
    const t = { ...form, no: await nextNo('CB'), date: Date.now(), by: user.name };
    await put('cashtx', t); await log(user, { expense: 'Expense', in: 'Money in', transfer: 'Account transfer' }[t.kind], t.no + ' · ' + pkr(t.amount) + (t.category ? ' · ' + t.category : ''), t.id, 'cash');
    setForm(null); toast('Saved ' + t.no);
  };
  const newTx = (kind: CashTx['kind']) => setForm({ id: uid(), updatedAt: 0, no: '', date: 0, kind, accId: acc?.id || '', toAccId: d.accounts.find((a) => a.id !== acc?.id)?.id || '', amount: 0, category: kind === 'expense' ? 'Shop expense' : kind === 'in' ? 'Owner cash' : '', note: '', by: '' });
  return (
    <div className="page">
      <Head title="Cash & Bank" sub="Money in every account, cheques, expenses">
        {can(user, 'cash') && <><button className="btn" onClick={() => newTx('expense')}>+ Expense</button><button className="btn" onClick={() => newTx('in')}>+ Money in</button><button className="btn" onClick={() => newTx('transfer')}>Transfer between accounts</button></>}
      </Head>
      <div className="grid4">{d.accounts.map((a) => <button key={a.id} className="stat" style={{ cursor: 'pointer', textAlign: 'left', borderColor: a.id === acc?.id ? 'var(--accent)' : undefined }} onClick={() => { setAccId(a.id); setTab('Accounts'); }}><span className="k">{a.name}</span><span className="v">{pkr(accountBalance(a, d))}</span><span className="small muted">{a.kind}</span></button>)}</div>
      <div className="row">{['Accounts', 'Cheques', 'Expenses'].map((t) => <button key={t} className={'chip' + (tab === t ? ' on' : '')} onClick={() => setTab(t)}>{t}{t === 'Cheques' && pending.length ? ' (' + pending.length + ' pending)' : ''}</button>)}</div>
      {tab === 'Accounts' && acc && (
        <div className="card">
          <div className="row"><h2 className="grow">{acc.name} · {pkr(accountBalance(acc, d))}</h2>{can(user, 'settings') && <button className="btn sm" onClick={() => setOpening({ id: acc.id, v: String(acc.opening || '') })}>Opening balance: {pkr(acc.opening || 0)}</button>}</div>
          {rows.length === 0 ? <div className="empty">No money movement yet.</div> : (
            <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Date</th><th>Details</th><th>Ref</th><th className="r">In</th><th className="r">Out</th><th className="r">Balance</th></tr></thead><tbody>
              {rows.slice(0, 300).map((r, i) => { const go = goRef(r.kind, r.refId); return (
                <tr key={i} style={{ background: r.pending ? 'var(--warn-bg)' : r.bounced ? 'var(--bad-bg)' : undefined }}><td>{dateText(r.date)} <span className="small muted">{timeText(r.date)}</span></td><td>{r.text}{r.pending && <> <Badge s="Pending" /></>}{r.bounced && <> <Badge s="Bounced" /></>}</td>
                  <td>{go ? <button className="link" onClick={() => open(go)}>{r.ref}</button> : r.ref}</td><td className="r" style={{ color: 'var(--good)' }}>{r.amount > 0 ? fmt(r.amount) : ''}</td><td className="r" style={{ color: 'var(--bad)' }}>{r.amount < 0 ? fmt(-r.amount) : ''}</td><td className="r" style={{ fontWeight: 600 }}>{fmt(r.balance || 0)}</td></tr>); })}
            </tbody></table></div>)}
        </div>
      )}
      {tab === 'Cheques' && (cheques.length === 0 ? <div className="empty">No cheques.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Cheque date</th><th>From / to</th><th>Ref</th><th>Cheque no.</th><th>Account</th><th className="r">Amount</th><th>Status</th><th /></tr></thead><tbody>
          {cheques.map((c, i) => { const go = goRef(c.src, c.id)!; const st = c.p.cleared ? 'Cleared' : c.p.bounced ? 'Bounced' : 'Pending'; return (
            <tr key={i}><td style={{ color: !c.p.cleared && !c.p.bounced && c.p.chequeDate <= today ? 'var(--bad)' : undefined, fontWeight: 600 }}>{c.p.chequeDate}</td><td>{c.dir === 'in' ? '← ' : '→ '}{c.party}</td><td><button className="link" onClick={() => open(go)}>{c.no}</button></td><td>{c.p.ref}</td>
              <td>{d.accounts.find((a) => a.id === c.p.accId)?.name}</td><td className="r">{pkr(c.p.amount)}</td><td><Badge s={st} /></td>
              <td>{st === 'Pending' && can(user, 'clearCheque') && <div className="row" style={{ flexWrap: 'nowrap' }}><button className="btn sm" onClick={async () => { await setCheque(c, d, true, user.name); toast('Cleared'); }}>Cleared</button><button className="btn sm danger" onClick={async () => { await setCheque(c, d, false, user.name); toast('Bounced: the bill is unpaid again'); }}>Bounced</button></div>}</td></tr>); })}
        </tbody></table></div>))}
      {tab === 'Expenses' && (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>No.</th><th>Date</th><th>Type</th><th>Account</th><th>Category</th><th>Note</th><th className="r">Amount</th></tr></thead><tbody>
          {d.cashtx.map((t) => <tr key={t.id}><td className="mono">{t.no}</td><td>{dateText(t.date)}</td><td>{{ expense: 'Expense', in: 'Money in', transfer: 'Transfer' }[t.kind]}</td><td>{d.accounts.find((a) => a.id === t.accId)?.name}{t.kind === 'transfer' ? ' → ' + d.accounts.find((a) => a.id === t.toAccId)?.name : ''}</td><td>{t.category}</td><td className="small">{t.note}</td><td className="r">{pkr(t.amount)}</td></tr>)}
        </tbody></table></div>)}
      {form && <Modal title={{ expense: 'New expense', in: 'Money in', transfer: 'Transfer between accounts' }[form.kind]} onClose={() => setForm(null)}>
        <Field label={form.kind === 'transfer' ? 'From account' : 'Account'}><select className="sel" value={form.accId} onChange={(e) => setForm({ ...form, accId: e.target.value })}>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        {form.kind === 'transfer' && <Field label="To account"><select className="sel" value={form.toAccId} onChange={(e) => setForm({ ...form, toAccId: e.target.value })}>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
        <Field label="Amount (PKR)"><input className="inp r" value={form.amount ? String(form.amount) : ''} onChange={(e) => setForm({ ...form, amount: num(e.target.value) })} autoFocus /></Field>
        {form.kind !== 'transfer' && <Field label="Category"><input className="inp" list="cbcats" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /><datalist id="cbcats">{['Shop expense', 'Salary', 'Rent', 'Electricity', 'Tea / food', 'Fuel', 'Repair', 'Owner cash', 'Owner withdrawal'].map((c) => <option key={c} value={c} />)}</datalist></Field>}
        <Field label="Note"><input className="inp" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
        <div className="row"><span className="grow" /><button className="btn" onClick={() => setForm(null)}>Cancel</button><button className="btn pri" onClick={saveTx}>Save</button></div>
      </Modal>}
      {opening && <Modal title="Opening balance" onClose={() => setOpening(null)}>
        <Field label="Money in this account on the start day (PKR)"><input className="inp r" value={opening.v} onChange={(e) => setOpening({ ...opening, v: e.target.value })} autoFocus /></Field>
        <div className="row"><span className="grow" /><button className="btn pri" onClick={async () => { const a = d.accounts.find((x) => x.id === opening.id)!; await put('accounts', { ...a, opening: num(opening.v) }); await log(user, 'Opening balance set', a.name + ' · ' + pkr(num(opening.v))); setOpening(null); }}>Save</button></div>
      </Modal>}
    </div>
  );
}

// ======================= Reports =======================
export function Reports(_: { p: Record<string, string> }) {
  const { user, open } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [rep, setRep] = useState('Sales by day'); const [from, setFrom] = useState(new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10)); const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'reports')) return <NoPerm />;
  const t0 = startOfDay(Date.parse(from)); const t1 = startOfDay(Date.parse(to)) + 864e5;
  const sales = d.sales.filter((s) => s.status === 'done' && s.date >= t0 && s.date < t1);
  const rets = d.sreturns.filter((r) => r.date >= t0 && r.date < t1);
  const costOf = (itemId: string) => d.items.find((i) => i.id === itemId)?.cost || 0;
  const seeCost = can(user, 'seeCost');
  let cols: string[] = []; let rows: (string | number)[][] = []; let foot: (string | number)[] | null = null; let note = '';
  const REPS = ['Sales by day', 'Retail vs Wholesale', 'Sales by item', 'Sales by customer', 'Sales by user', 'Customer balances (aging)', 'Vendor balances', 'Stock value', ...(seeCost ? ['Profit'] : []), 'Expenses'];
  if (rep === 'Sales by day') {
    const m = new Map<string, { n: number; t: number; w: number; r: number; cash: number }>();
    for (const s of sales) { const k = new Date(s.date).toISOString().slice(0, 10); const x = m.get(k) || { n: 0, t: 0, w: 0, r: 0, cash: 0 }; x.n++; x.t += s.total; if (s.kind === 'pos') x.r += s.total; else x.w += s.total; x.cash += clearedSum(s.pays); m.set(k, x); }
    const sum = (f: (s: typeof sales[number]) => number) => fmt(sales.reduce((a, s) => a + f(s), 0));
    cols = ['Date', 'Bills', 'Wholesale (PKR)', 'Retail counter (PKR)', 'Total sales (PKR)', 'Received at sale (PKR)']; rows = [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([k, x]) => [k, x.n, fmt(x.w), fmt(x.r), fmt(x.t), fmt(x.cash)]);
    foot = ['Total', sales.length, sum((s) => (s.kind === 'pos' ? 0 : s.total)), sum((s) => (s.kind === 'pos' ? s.total : 0)), sum((s) => s.total), sum((s) => clearedSum(s.pays))];
  } else if (rep === 'Retail vs Wholesale') {
    const part = (pos: boolean) => {
      const ss = sales.filter((s) => (s.kind === 'pos') === pos); const rr = rets.filter((r) => (d.sales.find((s) => s.id === r.saleId)?.kind === 'pos') === pos);
      const rev = ss.reduce((a, s) => a + s.total, 0) - rr.reduce((a, r) => a + r.total, 0);
      const cogs = ss.reduce((a, s) => a + s.lines.reduce((b, l) => b + l.qty * l.factor * costOf(l.itemId), 0), 0) - rr.reduce((a, r) => a + r.lines.reduce((b, l) => b + l.qty * l.factor * costOf(l.itemId), 0), 0);
      const credit = ss.reduce((a, s) => a + Math.max(0, s.total - clearedSum(s.pays)), 0);
      return { n: ss.length, rev, cogs, credit };
    };
    const w = part(false), r = part(true);
    const row = (k: string, x: typeof w) => [k, x.n, fmt(x.rev), fmt(x.credit), ...(seeCost ? [fmt(x.rev - x.cogs)] : [])];
    cols = ['Side', 'Bills', 'Sales less returns (PKR)', 'Credit / udhaar (PKR)', ...(seeCost ? ['Gross profit (PKR)'] : [])];
    rows = [row('Wholesale', w), row('Retail counter', r)];
    foot = row('Total', { n: w.n + r.n, rev: w.rev + r.rev, cogs: w.cogs + r.cogs, credit: w.credit + r.credit });
    if (seeCost) note = 'Profit is an estimate: it uses each item\'s current cost. Check with your accountant before using it for tax.';
  } else if (rep === 'Sales by item') {
    const m = new Map<string, { name: string; q: number; t: number; c: number }>();
    for (const s of sales) { const ratio = s.gross ? s.total / s.gross : 1; for (const l of s.lines) { const x = m.get(l.itemId) || { name: l.name, q: 0, t: 0, c: 0 }; x.q += l.qty * l.factor; x.t += lineNet(l) * ratio; x.c += l.qty * l.factor * costOf(l.itemId); m.set(l.itemId, x); } }
    cols = ['Item', 'Qty (smallest)', 'Sales (PKR)', ...(seeCost ? ['Cost (PKR)', 'Profit (PKR)'] : [])];
    rows = [...m.values()].sort((a, b) => b.t - a.t).map((x) => [x.name, fmt(x.q), fmt(x.t), ...(seeCost ? [fmt(x.c), fmt(x.t - x.c)] : [])]);
  } else if (rep === 'Sales by customer') {
    const m = new Map<string, { n: number; t: number }>();
    for (const s of sales) { const k = s.customerId ? d.customers.find((c) => c.id === s.customerId)?.name || '?' : 'Walk-in'; const x = m.get(k) || { n: 0, t: 0 }; x.n++; x.t += s.total; m.set(k, x); }
    cols = ['Customer', 'Bills', 'Sales (PKR)']; rows = [...m.entries()].sort((a, b) => b[1].t - a[1].t).map(([k, x]) => [k, x.n, fmt(x.t)]);
  } else if (rep === 'Sales by user') {
    const m = new Map<string, { n: number; t: number }>();
    for (const s of sales) { const x = m.get(s.by) || { n: 0, t: 0 }; x.n++; x.t += s.total; m.set(s.by, x); }
    cols = ['User', 'Bills', 'Sales (PKR)']; rows = [...m.entries()].sort((a, b) => b[1].t - a[1].t).map(([k, x]) => [k, x.n, fmt(x.t)]);
  } else if (rep === 'Customer balances (aging)') {
    const now = Date.now();
    cols = ['Customer', 'Phone', 'Balance', '0–30 days', '31–60', '61–90', 'Over 90'];
    const sum = [0, 0, 0, 0, 0];
    rows = d.customers.map((c) => {
      const bal = customerBalance(c, d.sales, d.receipts, d.sreturns); if (bal <= 0.5) return null;
      const b = [0, 0, 0, 0];
      for (const s of d.sales.filter((x) => x.customerId === c.id && x.status === 'done')) { const rest = s.total - billPaid(s, d.receipts); if (rest <= 0.5) continue; const age = (now - s.date) / 864e5; b[age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3] += rest; }
      sum[0] += bal; b.forEach((x, i) => (sum[i + 1] += x));
      return [c.name, c.phone, fmt(bal), fmt(b[0]), fmt(b[1]), fmt(b[2]), fmt(b[3])];
    }).filter(Boolean) as (string | number)[][];
    foot = ['Total', '', ...sum.map(fmt)]; note = 'Aging uses unpaid bills. Opening balances and advances appear only in the Balance column.';
  } else if (rep === 'Vendor balances') {
    cols = ['Vendor', 'Phone', 'Payable (PKR)'];
    rows = d.vendors.map((v) => [v.name, v.phone, vendorBalance(v, d.purchases, d.vpayments, d.preturns)] as [string, string, number]).filter((r) => Math.abs(r[2]) > 0.5).map((r) => [r[0], r[1], fmt(r[2])]);
  } else if (rep === 'Stock value') {
    const st = stockMap(d.moves); const m = new Map<string, { n: number; q: number; v: number }>();
    for (const i of d.items) { const q = st.get(i.id) || 0; const x = m.get(i.category || 'No category') || { n: 0, q: 0, v: 0 }; x.n++; x.q += q; x.v += q * i.cost; m.set(i.category || 'No category', x); }
    cols = ['Category', 'Items', ...(seeCost ? ['Stock value at cost (PKR)'] : [])]; rows = [...m.entries()].map(([k, x]) => [k, x.n, ...(seeCost ? [fmt(x.v)] : [])]);
    if (seeCost) foot = ['Total', d.items.length, fmt([...m.values()].reduce((a, x) => a + x.v, 0))];
  } else if (rep === 'Profit') {
    const rev = sales.reduce((a, s) => a + s.total, 0) - rets.reduce((a, r) => a + r.total, 0);
    const cogs = sales.reduce((a, s) => a + s.lines.reduce((b, l) => b + l.qty * l.factor * costOf(l.itemId), 0), 0) - rets.reduce((a, r) => a + r.lines.reduce((b, l) => b + l.qty * l.factor * costOf(l.itemId), 0), 0);
    const exp = d.cashtx.filter((x) => x.kind === 'expense' && x.date >= t0 && x.date < t1).reduce((a, x) => a + x.amount, 0);
    cols = ['Line', 'PKR']; rows = [['Sales less returns', fmt(rev)], ['Cost of goods sold (current item cost)', fmt(cogs)], ['Gross profit', fmt(rev - cogs)], ['Expenses', fmt(exp)]]; foot = ['Net profit (estimate)', fmt(rev - cogs - exp)];
    note = 'Estimate: cost uses each item\'s current cost, not the cost on the day of sale. Check with your accountant before using it for tax.';
  } else if (rep === 'Expenses') {
    const ex = d.cashtx.filter((x) => x.kind === 'expense' && x.date >= t0 && x.date < t1); const m = new Map<string, number>();
    ex.forEach((x) => m.set(x.category || 'Other', (m.get(x.category || 'Other') || 0) + x.amount));
    cols = ['Category', 'Amount (PKR)']; rows = [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, fmt(v)]); foot = ['Total', fmt(ex.reduce((a, x) => a + x.amount, 0))];
  }
  const dated = rep.startsWith('Sales') || rep === 'Profit' || rep === 'Expenses';
  return (
    <div className="page">
      <Head title="Reports" sub={rep + (dated ? ' · ' + from + ' to ' + to : '')}>
        <button className="btn" onClick={() => download(rep.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.csv', toCSV([cols, ...rows, ...(foot ? [foot] : [])]))}>Export CSV</button>
        <button className="btn" onClick={() => window.print()}>Print</button>
      </Head>
      <div className="row">{REPS.map((r) => <button key={r} className={'chip' + (rep === r ? ' on' : '')} onClick={() => setRep(r)}>{r}</button>)}</div>
      {dated && <div className="row"><Field label="From"><input className="inp" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To"><input className="inp" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></div>}
      {rows.length === 0 ? <div className="empty">Nothing for this report.</div> : (
        <div className="tbl-wrap print-area"><table className="tbl"><thead><tr>{cols.map((c, i) => <th key={i} className={i > 0 ? 'r' : ''}>{c}</th>)}</tr></thead><tbody>
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j > 0 ? 'r' : ''}>{c}</td>)}</tr>)}
          {foot && <tr style={{ fontWeight: 700, background: '#F8FAFC' }}>{foot.map((c, j) => <td key={j} className={j > 0 ? 'r' : ''}>{c}</td>)}</tr>}
        </tbody></table></div>)}
      {note && <span className="small muted">{note}</span>}
      {rep === 'Customer balances (aging)' && <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => open({ s: 'Customers' })}>Open customers</button>}
    </div>
  );
}

// ======================= Activity log =======================
export function ActivityLog(_: { p: Record<string, string> }) {
  const { user } = useApp();
  const logs = useLiveQuery(async () => alive(await db.logs.toArray()).sort((a, b) => b.date - a.date), []);
  const [q, setQ] = useState(''); const [who, setWho] = useState('');
  if (!logs) return <div className="page muted">Loading…</div>;
  if (!can(user, 'logs')) return <NoPerm />;
  const users = [...new Set(logs.map((l) => l.user))].sort();
  const t = q.trim().toLowerCase();
  const rows = logs.filter((l) => (!who || l.user === who) && (!t || (l.action + ' ' + l.text).toLowerCase().includes(t))).slice(0, 500);
  return (
    <div className="page">
      <Head title="Activity Log" sub="Who did what, on every device (Admin only)"><button className="btn" onClick={() => download('activity-log.csv', toCSV([['Date', 'Time', 'User', 'Action', 'Details'], ...rows.map((l) => [dateText(l.date), timeText(l.date), l.user, l.action, l.text])]))}>Export CSV</button></Head>
      <div className="card"><div className="row"><input className="inp grow" style={{ width: 'auto' }} placeholder="Search action or details" value={q} onChange={(e) => setQ(e.target.value)} /><select className="sel" style={{ width: 180 }} value={who} onChange={(e) => setWho(e.target.value)} aria-label="User"><option value="">All users</option>{users.map((u) => <option key={u}>{u}</option>)}</select></div></div>
      {rows.length === 0 ? <div className="empty">No activity yet.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>When</th><th>User</th><th>Action</th><th>Details</th></tr></thead><tbody>
          {rows.map((l) => <tr key={l.id}><td className="small">{dateText(l.date)} {timeText(l.date)}</td><td>{l.user}</td><td><Badge s={l.action} /></td><td className="small">{l.ref && LOG_KIND[l.refKind] ? <DocLink kind={LOG_KIND[l.refKind]!} id={l.ref}>{l.text}</DocLink> : l.text}</td></tr>)}
        </tbody></table></div>)}
    </div>
  );
}

// ======================= Import / Export =======================
const ITEM_HEAD = ['code', 'name', 'barcode', 'category', 'unit', 'size', 'retail', 'wholesale', 'min', 'cost', 'reorder', 'opening_stock'];
const CUST_HEAD = ['code', 'shop', 'name', 'phone', 'city', 'area', 'type', 'pricing', 'limit', 'opening', 'terms'];
export function ImportExport(_: { p: Record<string, string> }) {
  const { user, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [report, setReport] = useState('');
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'settings')) return <NoPerm />;
  const st = stockMap(d.moves);
  const exportItems = () => download('items.csv', toCSV([ITEM_HEAD, ...d.items.flatMap((i) => i.units.map((u, k) => [i.code, i.name, i.barcode, i.category, u.name, u.factor, u.retail, u.wholesale, u.min, k === 0 ? i.cost : '', k === 0 ? i.reorder : '', k === 0 ? st.get(i.id) || 0 : '']))]));
  const exportCust = () => download('customers.csv', toCSV([[...CUST_HEAD, 'balance'], ...d.customers.map((c) => [c.code, c.name, c.contact || '', c.phone, c.city, c.area, c.type, c.pricing, c.limit, c.opening, c.terms, customerBalance(c, d.sales, d.receipts, d.sreturns)])]));
  const exportVend = () => download('vendors.csv', toCSV([['code', 'name', 'contact', 'phone', 'city', 'balance'], ...d.vendors.map((v) => [v.code, v.name, v.contact, v.phone, v.city, vendorBalance(v, d.purchases, d.vpayments, d.preturns)])]));
  const exportSales = () => download('sales-lines.csv', toCSV([['bill', 'date', 'customer', 'status', 'item', 'unit', 'qty', 'rate', 'line_amount', 'bill_total', 'paid', 'bill_status', 'by'], ...d.sales.flatMap((s) => s.lines.map((l) => [s.no, new Date(s.date).toISOString().slice(0, 10), s.customerId ? d.customers.find((c) => c.id === s.customerId)?.name || '' : s.walkinName || 'Walk-in', s.status, l.name, l.unit, l.qty, l.rate, lineNet(l), s.total, billPaid(s, d.receipts), billStatus(s, d.receipts), s.by]))]));
  const importItems = async (f: File) => {
    const rows = parseCSV(await f.text()); const head = rows[0]?.map((h) => h.trim().toLowerCase()) || [];
    const ix = (k: string) => head.indexOf(k); if (ix('name') < 0 || ix('unit') < 0) { setReport('Items file needs at least the columns name and unit. Download the template.'); return; }
    const loc = d.locations[0]; const byKey = new Map<string, Item>(); const opening = new Map<string, number>(); let lineNo = 1; const errs: string[] = [];
    for (const r of rows.slice(1)) {
      lineNo++; const g = (k: string) => (ix(k) >= 0 ? (r[ix(k)] || '').trim() : '');
      const name = g('name'); if (!name) { errs.push('Row ' + lineNo + ': no name'); continue; }
      const key = (g('code') || name).toLowerCase();
      let it = byKey.get(key) || d.items.find((x) => (g('code') && x.code === g('code')) || x.name.toLowerCase() === name.toLowerCase());
      if (it && !byKey.has(key)) it = { ...it, units: [] };
      if (!it) it = { id: uid(), updatedAt: 0, code: g('code') || await nextNo('ITM') + '-' + lineNo, name, barcode: g('barcode'), category: g('category'), units: [], cost: num(g('cost')), reorder: num(g('reorder')), shelf: '', active: true };
      it.units.push({ name: g('unit') || 'Piece', factor: num(g('size')) || 1, retail: num(g('retail')), wholesale: num(g('wholesale')), min: num(g('min')) });
      if (g('cost')) it.cost = num(g('cost')); if (g('reorder')) it.reorder = num(g('reorder')); if (g('barcode')) it.barcode = g('barcode'); if (g('category')) it.category = g('category');
      if (g('opening_stock') && !d.items.some((x) => x.id === it!.id)) opening.set(it.id, num(g('opening_stock')));
      byKey.set(key, it);
    }
    const its = [...byKey.values()].map((i) => (i.units.some((u) => u.factor === 1) ? i : { ...i, units: [{ ...i.units[0], factor: 1 }, ...i.units.slice(1)] }));
    await putMany('items', its);
    const mv: Move[] = [...opening.entries()].filter(([, q]) => q > 0).map(([itemId, qty]) => ({ id: uid(), updatedAt: 0, itemId, locId: loc.id, qty, kind: 'open', ref: 'Opening stock (import)', date: Date.now() }));
    await putMany('moves', mv); await log(user, 'Items imported', its.length + ' items, ' + mv.length + ' opening stock lines');
    setReport(its.length + ' items imported or updated. ' + mv.length + ' opening stock lines added to ' + loc.name + '.' + (errs.length ? ' Skipped: ' + errs.join('; ') : '')); toast('Import done');
  };
  const importCust = async (f: File) => {
    const rows = parseCSV(await f.text()); const head = rows[0]?.map((h) => h.trim().toLowerCase()) || []; const ix = (k: string) => head.indexOf(k);
    if (ix('shop') < 0 && ix('name') < 0) { setReport('Customers file needs a shop column. Download the template.'); return; }
    const out: Customer[] = []; let n = 0;
    for (const r of rows.slice(1)) {
      const g = (k: string) => (ix(k) >= 0 ? (r[ix(k)] || '').trim() : ''); const name = g('shop') || g('name'); if (!name) continue; const contact = g('shop') ? g('name') : '';
      const ex = d.customers.find((c) => (g('phone') && c.phone === g('phone')) || (g('code') && c.code === g('code')));
      const type = (['cash', 'credit', 'advance', 'monthly'].includes(g('type').toLowerCase()) ? g('type').toLowerCase() : 'credit') as Customer['type'];
      n++; out.push({ ...(ex || { id: uid(), updatedAt: 0, notes: '', active: true }), code: g('code') || ex?.code || 'CUS-I' + String(n).padStart(4, '0'), name, shop: name, contact, phone: g('phone').replace(/\D/g, ''), city: g('city') || 'Lahore', area: g('area'), type, pricing: g('pricing').toLowerCase() === 'retail' ? 'retail' : 'wholesale', limit: num(g('limit')), opening: num(g('opening')), terms: g('terms') } as Customer);
    }
    await putMany('customers', out); await log(user, 'Customers imported', out.length + ' customers'); setReport(out.length + ' customers imported or updated (matched by phone or code).'); toast('Import done');
  };
  return (
    <div className="page">
      <Head title="Import / Export" sub="Move data in and out with Excel (CSV files)" />
      <div className="card"><h2>Export</h2><div className="row"><button className="btn" onClick={exportItems}>Items</button><button className="btn" onClick={exportCust}>Customers</button><button className="btn" onClick={exportVend}>Vendors</button><button className="btn" onClick={exportSales}>Sales (one row per item)</button></div>
        <span className="small muted">Files open in Excel. They hold customer and money data: keep them safe.</span></div>
      <div className="card"><h2>Import items</h2>
        <span className="small">One row per unit. Rows with the same code (or name) become one item with several units. The first row's size should be 1. Opening stock (smallest unit) goes to {d.locations[0]?.name} for new items only.</span>
        <div className="row"><button className="btn sm" onClick={() => download('items-template.csv', toCSV([ITEM_HEAD, ['ITM-9001', 'Ball Pen Red', '8961014199001', 'Pens', 'Piece', 1, 20, 18, 17, 14, 100, 500], ['ITM-9001', 'Ball Pen Red', '', 'Pens', 'Dabbi', 10, 180, 165, 160, '', '', '']]))}>Download template</button>
          <label className="btn pri">Choose items CSV<input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importItems(f); e.target.value = ''; }} /></label></div></div>
      <div className="card"><h2>Import customers</h2>
        <span className="small">Matched by phone or code: an existing customer is updated, a new one is added. Type: cash, credit, advance or monthly. Pricing: retail or wholesale.</span>
        <div className="row"><button className="btn sm" onClick={() => download('customers-template.csv', toCSV([CUST_HEAD, ['CUS-9001', 'Example Book Depot', 'Example Person', '03000000999', 'Lahore', 'Urdu Bazar', 'credit', 'wholesale', 100000, 0, '30 days']]))}>Download template</button>
          <label className="btn pri">Choose customers CSV<input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importCust(f); e.target.value = ''; }} /></label></div></div>
      {report && <div className="note good">{report}</div>}
    </div>
  );
}

// ======================= All modules =======================
const LOG_KIND: Record<string, DocKind | undefined> = { sale: 'sale', purchase: 'purchase', receipt: 'receipt', vpay: 'vpay', customer: 'customer', vendor: 'vendor', item: 'item' };
export function moduleGroups(user: User) {
  const co = counterOnly(user);
  const groups: [string, string, [ScreenName, string, boolean, Record<string, string>?][]][] = [
    ['Sales', ICONS.plus, [['NewSale', 'New Sale', can(user, 'sell')], ['Sales', 'Sales List', !co], ['Quotations', 'Quotations', can(user, 'sell')], ['SalesReturns', 'Sales Returns', can(user, 'returns') && !co], ['ReceivePayment', 'Receive Payment', can(user, 'receive')], ['Sales', 'Walk-in Credit', !co, { f: 'walkin' }]]],
    ['Retail Counter', ICONS.bolt, [['QuickSale', 'Quick Sale', can(user, 'counter')], ['Sales', 'Counter Bills', can(user, 'counter'), { f: 'pos' }], ['NewSalesReturn', 'Return / Exchange', can(user, 'counter') && can(user, 'returns')], ['DayClose', 'Day Close', can(user, 'counter')]]],
    ['Customers', ICONS.users, [['Customers', 'Customer List', !co], ['CustomerForm', 'New Customer', can(user, 'manageCustomers')]]],
    ['Vendors', ICONS.users, [['Vendors', 'Vendor List', can(user, 'purchase') || can(user, 'payVendor')], ['VendorForm', 'New Vendor', can(user, 'purchase')], ['PayVendor', 'Pay Vendor', can(user, 'payVendor')]]],
    ['Purchase', ICONS.doc, [['NewPurchase', 'New Purchase', can(user, 'purchase')], ['Purchases', 'Purchases & Orders', can(user, 'purchase') || can(user, 'payVendor')], ['Purchases', 'Waiting Approval', can(user, 'approvePO'), { f: 'waiting' }], ['PurchaseReturns', 'Purchase Returns', can(user, 'purchase')]]],
    ['Inventory', ICONS.box, [['Items', 'Items', true], ['ItemForm', 'New Item', can(user, 'manageItems')], ['NewTransfer', 'Transfer Stock', can(user, 'stock')], ['Transfers', 'Transfers', can(user, 'stock')], ['StockCount', 'Stock Count', can(user, 'stock')], ['Reorder', 'Reorder List', !co], ['BulkPrice', 'Bulk Price Update', can(user, 'manageItems') && can(user, 'cancelSale')], ['WorkOrders', 'Work Orders', can(user, 'stock')]]],
    ['Money', ICONS.list, [['CashBank', 'Cash & Bank', can(user, 'cash') || can(user, 'clearCheque')], ['CashBank', 'Cheques', can(user, 'clearCheque'), { tab: 'Cheques' }]]],
    ['Reports', ICONS.list, [['Reports', 'Reports', can(user, 'reports')], ['ActivityLog', 'Activity Log', can(user, 'logs')]]],
    ['Admin', ICONS.home, [['Settings', 'Settings', can(user, 'settings')], ['Users', 'Users & Roles', can(user, 'users')], ['ImportExport', 'Import / Export', can(user, 'settings')], ['MyAccount', 'My Account', true]]],
  ];
  return groups;
}
export function Modules(_: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const groups = moduleGroups(user);
  return (
    <div className="page">
      <Head title="All Modules" sub="Everything you can open with your roles" />
      <div className="grid3">
        {groups.map(([g, ic, links]) => { const ok = links.filter((l) => l[2]); if (!ok.length) return null; return (
          <div key={g} className="card"><div className="row"><Icon d={ic} color="var(--accent)" /><h2>{g}</h2></div>
            {ok.map(([s, t, , pp], i) => <button key={i} className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => open({ s, p: pp })}>{t}</button>)}</div>); })}
      </div>
    </div>
  );
}
export const _keep = { Stat, accountBalance };
