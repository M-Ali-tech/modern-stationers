import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put, putMany, uid, type Move } from '../db';
import { pkr, billStatus, billPaid, dateText, timeText, customerBalance, can, loadAll, clearedSum, nextNo, log, counterOnly } from '../logic';
import { useApp, Head, Badge, Modal, Field } from '../ui';
import { Bill, printBill, billText, waLink, type PrintSize } from '../print';
import { completeSale } from './NewSale';

export function Sales({ p }: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const onlyPos = counterOnly(user);
  const [q, setQ] = useState(''); const [f, setF] = useState(onlyPos ? 'pos' : p.f || 'all'); const [range, setRange] = useState('30');
  const d = useLiveQuery(loadAll, []);
  if (!d) return <div className="page muted">Loading…</div>;
  const t = q.trim().toLowerCase(); const from = range === 'all' ? 0 : Date.now() - Number(range) * 86400000;
  const name = (cid: string | null, w: string) => (cid ? d.customers.find((c) => c.id === cid)?.name || '?' : w || 'Walk-in');
  const rows = d.sales.filter((s) => s.status !== 'quote').filter((s) => {
    const stt = billStatus(s, d.receipts);
    if (onlyPos && s.kind !== 'pos') return false;
    const okF = f === 'all' || (f === 'pos' && s.kind === 'pos') || (f === 'wholesale' && s.kind !== 'pos') || (f === 'draft' && s.status === 'draft') || (f === 'order' && s.status === 'order') || (f === 'unpaid' && (stt === 'Unpaid' || stt === 'Partly paid'))
      || (f === 'walkin' && !s.customerId && s.status === 'done' && stt !== 'Paid') || (f === 'cheque' && s.status === 'done' && s.pays.some((x) => !x.cleared)) || (f === 'cancelled' && s.status === 'cancelled');
    return okF && s.date >= from && (!t || (s.no + ' ' + name(s.customerId, s.walkinName) + ' ' + s.remarks).toLowerCase().includes(t));
  }).sort((a, b) => b.date - a.date);
  const sum = rows.filter((s) => s.status === 'done').reduce((a, s) => a + s.total, 0);
  return (
    <div className="page">
      <Head title={onlyPos ? 'Counter Bills' : 'Sales List'} sub={rows.length + ' bills · ' + pkr(sum)}><button className={'btn' + (onlyPos ? ' pri' : '')} onClick={() => open({ s: 'QuickSale' })}>Quick Sale</button>{!onlyPos && <button className="btn pri" onClick={() => open({ s: 'NewSale' })}>+ New Sale</button>}</Head>
      <div className="card">
        <input className="inp" placeholder="Search bill no., customer or remarks" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="row">
          {(onlyPos ? [['pos', 'Counter bills'], ['unpaid', 'Udhaar']] : [['all', 'All'], ['wholesale', 'Wholesale'], ['pos', 'Retail counter'], ['unpaid', 'Unpaid'], ['order', 'Open orders'], ['draft', 'Drafts / approval'], ['walkin', 'Walk-in credit'], ['cheque', 'Cheques pending'], ['cancelled', 'Cancelled']]).map(([k, l]) => <button key={k} className={'chip' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{l}</button>)}
          <select className="sel" style={{ width: 140 }} value={range} onChange={(e) => setRange(e.target.value)} aria-label="Date range"><option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All time</option></select>
        </div>
      </div>
      {rows.length === 0 ? <div className="empty">No bills found.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Bill</th><th>Date</th><th>Customer</th><th className="r">Amount</th><th className="r">Paid</th><th>Status</th><th>By</th></tr></thead><tbody>
          {rows.map((s) => (
            <tr key={s.id} className="click" onClick={() => open({ s: s.status === 'draft' ? 'NewSale' : 'SaleView', p: { id: s.id } })}>
              <td><button className="link">{s.no}</button>{s.kind === 'pos' && <span className="small muted"> · POS</span>}</td><td>{dateText(s.date)} <span className="small muted">{timeText(s.date)}</span></td>
              <td>{name(s.customerId, s.walkinName)}{s.remarks && !s.customerId ? <div className="small muted">{s.remarks}</div> : null}</td>
              <td className="r">{pkr(s.total)}</td><td className="r">{s.status === 'done' ? pkr(billPaid(s, d.receipts)) : '–'}</td>
              <td><Badge s={s.needsApproval ? 'Needs approval' : billStatus(s, d.receipts)} />{s.pays.some((x) => !x.cleared) && s.status === 'done' ? <> <Badge s="Cheque pending" /></> : null}</td><td className="small">{s.by}</td>
            </tr>
          ))}
        </tbody></table></div>
      )}
    </div>
  );
}

export function SaleView({ p }: { p: Record<string, string> }) {
  const { open, user, settings, toast, setTitle } = useApp();
  const [size, setSize] = useState<PrintSize>((p.print as PrintSize) || 'A5');
  const [cancel, setCancel] = useState(false); const [reason, setReason] = useState('');
  const d = useLiveQuery(async () => {
    const s = await db.sales.get(p.id); if (!s) return { s: null };
    const all = await loadAll();
    return { s, ...all, c: s.customerId ? all.customers.find((x) => x.id === s.customerId) || null : null };
  }, [p.id]);
  useEffect(() => { if (d?.s) setTitle('Bill ' + d.s.no); }, [d?.s?.no]); // eslint-disable-line
  const [printed, setPrinted] = useState(false);
  const data = d && d.s ? { sale: d.s, customer: d.c ?? null, accounts: d.accounts!, settings, prevBalance: d.c ? customerBalance(d.c, d.sales!.filter((x) => x.id !== d.s!.id && x.date <= d.s!.date), d.receipts!.filter((r) => r.date <= d.s!.date && r.id !== d.s!.extraReceipt), d.sreturns!.filter((r) => r.date <= d.s!.date)) : null, extra: d.s.extraReceipt ? clearedSum(d.receipts!.find((r) => r.id === d.s!.extraReceipt)?.pays || []) : 0 } : null;
  useEffect(() => { if (p.print && data && !printed) { setPrinted(true); setTimeout(() => printBill(data, size), 300); } }, [data, p.print]); // eslint-disable-line
  if (!d) return <div className="page muted">Loading…</div>;
  if (!d.s || !data) return <div className="page"><div className="empty">Bill not found.</div></div>;
  const s = d.s; const status = billStatus(s, d.receipts!); const paid = billPaid(s, d.receipts!);
  const allocs = d.receipts!.filter((r) => r.alloc.some((a) => a.saleId === s.id));
  const doCancel = async () => {
    if (!reason.trim()) return;
    const back: Move[] = s.lines.map((l) => ({ id: uid(), updatedAt: 0, itemId: l.itemId, locId: l.locId || s.locId, qty: l.qty * l.factor, kind: 'cancel', ref: s.id, date: Date.now(), unit: l.unit }));
    await put('sales', { ...s, status: 'cancelled', cancelReason: reason.trim() + ' · by ' + user.name }); await putMany('moves', back); await log(user, 'Bill cancelled', s.no + ' · ' + reason.trim(), s.id, 'sale');
    setCancel(false); toast('Bill cancelled, stock returned');
  };
  const clearCheque = async (i: number) => { await put('sales', { ...s, pays: s.pays.map((x, j) => (j === i ? { ...x, cleared: true } : x)) }); await log(user, 'Cheque cleared', s.no, s.id, 'sale'); toast('Cheque marked cleared'); };
  const rets = d.sreturns!.filter((r) => r.saleId === s.id);
  const phone = d.c?.phone || s.walkinPhone;
  return (
    <div className="page">
      <Head title={'Bill ' + s.no} sub={dateText(s.date) + ' ' + timeText(s.date) + ' · ' + (d.c ? d.c.name : s.walkinName || 'Walk-in') + ' · by ' + s.by}>
        <Badge s={status} />
        {d.c && <button className="btn" onClick={() => open({ s: 'CustomerProfile', p: { id: d.c!.id } })}>Customer</button>}
        {d.c && s.status === 'done' && status !== 'Paid' && can(user, 'receive') && <button className="btn" onClick={() => open({ s: 'ReceivePayment', p: { customer: d.c!.id } })}>Receive Payment</button>}
        <button className="btn pri" onClick={() => open({ s: 'NewSale' })}>+ New Sale</button>
      </Head>
      {s.status === 'cancelled' && <div className="note bad">Cancelled: {s.cancelReason}</div>}
      <div className="cols">
        <div className="main-col">
          <div className="card" style={{ overflowX: 'auto', background: '#E2E8F0' }}><Bill {...data} size={size} /></div>
        </div>
        <aside className="side-col">
          <div className="card">
            <h2>Print / Send</h2>
            <div className="row">{(['A4', 'A5', '80mm'] as const).map((z) => <button key={z} className={'chip' + (size === z ? ' on' : '')} onClick={() => setSize(z)}>{z}</button>)}</div>
            <button className="btn pri" onClick={() => printBill(data, size)}>Print · {size}</button>
            <button className="btn" onClick={() => printBill({ ...data, copy: true }, size)}>Print duplicate copy</button>
            <button className="btn" onClick={() => printBill(data, size)} title="Choose “Save as PDF” in the print window">Save as PDF</button>
            <a className="btn" href={waLink(phone || '', billText(data))} target="_blank" rel="noreferrer">WhatsApp (text){phone ? '' : ' · no phone'}</a>
          </div>
          {s.status === 'quote' && (s.convertedTo
            ? <div className="note good">Converted to bill <button className="link" onClick={() => open({ s: 'SaleView', p: { id: s.convertedTo! } })}>{d.sales!.find((x) => x.id === s.convertedTo)?.no}</button></div>
            : can(user, 'sell') && <button className="btn good lg" onClick={() => open({ s: 'NewSale', p: { from: s.id } })}>Convert to sale</button>)}
          {s.status !== 'quote' && <div className="card">
            <h2>Payment</h2>
            <div className="row"><span className="grow">Bill total</span><strong>{pkr(s.total)}</strong></div>
            <div className="row"><span className="grow">Paid</span><strong style={{ color: 'var(--good)' }}>{pkr(paid)}</strong></div>
            {s.status === 'done' && <div className="row"><span className="grow">Balance of bill</span><strong style={{ color: s.total - paid > 0.5 ? 'var(--bad)' : undefined }}>{pkr(Math.max(0, s.total - paid))}</strong></div>}
            {s.pays.map((x, i) => (
              <div key={i} className="row small"><span className="grow">{d.accounts!.find((a) => a.id === x.accId)?.name}{x.ref ? ' · ' + x.ref : ''}{x.chequeDate ? ' · cheque ' + x.chequeDate : ''}</span><span>{pkr(x.amount)}</span>
                {!x.cleared && <><Badge s="Pending" />{can(user, 'clearCheque') && s.status === 'done' && <button className="btn sm" onClick={() => clearCheque(i)}>Mark cleared</button>}</>}</div>
            ))}
            {allocs.map((r) => <div key={r.id} className="row small"><span className="grow">Payment <button className="link" onClick={() => open({ s: 'ReceiptView', p: { id: r.id } })}>{r.no}</button> · {dateText(r.date)}</span><span>{pkr(r.alloc.filter((a) => a.saleId === s.id).reduce((a, x) => a + x.amount, 0))}</span></div>)}
            {clearedSum(s.pays) === 0 && !allocs.length && s.status === 'done' && <span className="small muted">Nothing paid yet.</span>}
            {rets.map((r) => <div key={r.id} className="row small"><span className="grow">Return {r.no} · {dateText(r.date)}</span><span>−{pkr(r.total)}{r.refund ? ' (refund ' + pkr(r.refund) + ')' : ''}</span></div>)}
          </div>}
          {s.status === 'done' && can(user, 'returns') && <button className="btn" onClick={() => open({ s: 'NewSalesReturn', p: { sale: s.id } })}>Return items</button>}
          {s.status === 'done' && can(user, 'cancelSale') && <button className="btn danger" onClick={() => setCancel(true)}>Cancel bill</button>}
          {(s.status === 'draft' || s.status === 'order' || s.status === 'done') && <button className="btn" onClick={() => open({ s: 'NewSale', p: { id: s.id } })}>{s.status === 'order' ? 'Open order (stages)' : s.status === 'done' ? 'Open in sales screen' : 'Open draft'}</button>}
          {s.status === 'draft' && s.needsApproval && can(user, 'overLimit') && <button className="btn good" onClick={async () => { const no = await nextNo(s.kind === 'pos' ? 'RT' : 'INV'); await completeSale({ ...s, no, date: Date.now() }); toast('Approved · ' + no); }}>Approve & complete</button>}
        </aside>
      </div>
      {cancel && (
        <Modal title={'Cancel bill ' + s.no} onClose={() => setCancel(false)}>
          <p className="small" style={{ margin: 0 }}>Stock goes back to {d.locations!.find((l) => l.id === s.locId)?.name}. The bill stays in the list as Cancelled. This shows in the Admin's checks.</p>
          <Field label="Reason (required)"><input className="inp" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
          <div className="row"><span className="grow" /><button className="btn" onClick={() => setCancel(false)}>Keep bill</button><button className="btn danger" disabled={!reason.trim()} onClick={doCancel}>Cancel bill</button></div>
        </Modal>
      )}
    </div>
  );
}
