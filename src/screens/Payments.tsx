import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put, uid, type PayLine, type Receipt, type Alloc } from '../db';
import { log, pkr, num, billPaid, billStatus, customerBalance, clearedSum, pendingSum, dateText, nextNo, loadAll, can } from '../logic';
import { useApp, Head, Picker, Badge, Field, type PickItem } from '../ui';
import { receiptText, waLink } from '../print';

const emptyPay = (accId: string): PayLine => ({ accId, amount: 0, ref: '', chequeDate: '', cleared: true });

export function ReceivePayment({ p }: { p: Record<string, string> }) {
  const { open, user, settings, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [custId, setCustId] = useState(p.customer || ''); const [cq, setCq] = useState('');
  const [pays, setPays] = useState<PayLine[]>([]); const [manual, setManual] = useState<Record<string, string> | null>(null);
  const [note, setNote] = useState(''); const [showPaid, setShowPaid] = useState(false); const [msg, setMsg] = useState('');
  const custRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (d && !pays.length) setPays([emptyPay(d.accounts[0]?.id || '')]); }, [d]); // eslint-disable-line
  useEffect(() => { if (!custId) setTimeout(() => custRef.current?.focus(), 50); }, [custId]);
  const c = d?.customers.find((x) => x.id === custId);
  const bills = useMemo(() => (d && c ? d.sales.filter((s) => s.customerId === c.id && s.status === 'done').sort((a, b) => a.date - b.date) : []), [d, c]);
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'receive')) return <div className="page"><div className="note bad">You do not have permission to receive payments.</div></div>;
  const cleared = clearedSum(pays); const pending = pendingSum(pays);
  const open_ = bills.map((s) => ({ s, rest: s.total - billPaid(s, d.receipts) })).filter((x) => x.rest > 0.5);
  // auto: oldest first, cleared money only
  let left = cleared;
  const auto: Record<string, number> = {};
  for (const b of open_) { const a = Math.min(left, b.rest); if (a > 0) { auto[b.s.id] = a; left -= a; } }
  const alloc: Record<string, number> = manual ? Object.fromEntries(Object.entries(manual).map(([k, v]) => [k, num(v)])) : auto;
  const applied = Object.values(alloc).reduce((a, b) => a + b, 0);
  const onAccount = cleared - applied;
  const prev = c ? customerBalance(c, d.sales, d.receipts, d.sreturns) : 0;
  const shown = showPaid ? bills : open_.map((x) => x.s);
  const custResults: PickItem[] = cq.trim() ? d.customers.filter((x) => (x.name + ' ' + (x.contact || '') + ' ' + x.code + ' ' + x.phone).toLowerCase().includes(cq.trim().toLowerCase())).slice(0, 8)
    .map((x) => { const b = customerBalance(x, d.sales, d.receipts, d.sreturns); return { key: x.id, label: x.name, sub: x.code + ' · ' + x.phone, right: b > 0 ? pkr(b) + ' due' : '' }; }) : [];
  const setPay = (i: number, patch: Partial<PayLine>) => setPays(pays.map((x, j) => (j === i ? { ...x, ...patch, cleared: (patch.chequeDate ?? x.chequeDate) ? false : true } : x)));
  const save = async () => {
    if (!c) { setMsg('Choose a customer.'); return; }
    const ps = pays.filter((x) => x.amount > 0); if (!ps.length) { setMsg('Enter the amount received.'); return; }
    if (applied > cleared + 0.5) { setMsg('Applied to bills is more than the cleared money.'); return; }
    for (const b of open_) if ((alloc[b.s.id] || 0) > b.rest + 0.5) { setMsg('Too much applied to ' + b.s.no); return; }
    const al: Alloc[] = Object.entries(alloc).filter(([, v]) => v > 0).map(([saleId, amount]) => ({ saleId, amount }));
    const r: Receipt = { id: uid(), updatedAt: 0, no: await nextNo('RCP'), date: Date.now(), customerId: c.id, pays: ps, alloc: al, note: note.trim(), by: user.name };
    await put('receipts', r); await log(user, 'Payment received', r.no + ' · ' + c.name + ' · ' + pkr(ps.reduce((a, x) => a + x.amount, 0)), r.id, 'receipt'); toast('Payment ' + r.no + ' saved'); open({ s: 'ReceiptView', p: { id: r.id } });
  };
  return (
    <div className="page">
      <Head title="Receive Payment" sub="Customer pays money; it clears their bills, oldest first" />
      <div className="card">
        {c ? <div className="row"><div className="grow"><strong style={{ fontSize: 17 }}>{c.name}</strong> <span className="small muted">{c.code} · {c.phone}</span><div className="small" style={{ fontWeight: 600, color: prev > 0 ? 'var(--warn)' : 'var(--good)' }}>Balance now: {pkr(prev)}</div></div><button className="btn sm" onClick={() => { setCustId(''); setManual(null); }}>Change</button></div>
          : <Picker inputRef={custRef} value={cq} onChange={setCq} results={custResults} onPick={(k) => { setCustId(k); setCq(''); setManual(null); }} placeholder="Customer: name, code or phone · ↑ ↓ Enter" ariaLabel="Customer" />}
      </div>
      {c && (
        <div className="cols">
          <div className="main-col">
            <div className="card">
              <div className="row"><h2 className="grow">Apply to bills</h2><label className="row small"><input type="checkbox" checked={showPaid} onChange={(e) => setShowPaid(e.target.checked)} /> Show paid bills</label>
                <button className="btn sm" onClick={() => setManual(null)}>Oldest first</button><button className="btn sm" onClick={() => setManual({})}>Clear</button></div>
              {shown.length === 0 ? <div className="empty">No unpaid bills. Money will stay as advance (on account).</div> : (
                <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Bill</th><th>Date</th><th className="r">Amount</th><th className="r">Remaining</th><th className="r">Apply now</th><th>After</th></tr></thead><tbody>
                  {shown.map((s) => { const rest = s.total - billPaid(s, d.receipts); const a = alloc[s.id] || 0; const after = rest - a; return (
                    <tr key={s.id}><td><button className="link" onClick={() => open({ s: 'SaleView', p: { id: s.id } })}>{s.no}</button></td><td>{dateText(s.date)}</td><td className="r">{pkr(s.total)}</td><td className="r">{pkr(Math.max(0, rest))}</td>
                      <td className="r">{rest > 0.5 ? <input className="inp r" style={{ width: 110 }} value={manual ? (manual[s.id] ?? '') : (a ? String(a) : '')} aria-label={'Apply to ' + s.no}
                        onChange={(e) => setManual({ ...(manual ?? Object.fromEntries(Object.entries(auto).map(([k, v]) => [k, String(v)]))), [s.id]: e.target.value })} /> : '–'}</td>
                      <td>{rest <= 0.5 ? <Badge s={billStatus(s, d.receipts)} /> : <Badge s={after <= 0.5 ? 'Paid' : a > 0 ? 'Partly paid' : 'Unpaid'} />}</td></tr>); })}
                </tbody></table></div>
              )}
            </div>
          </div>
          <aside className="side-col">
            <div className="card">
              <h2>Money received</h2>
              {pays.map((x, i) => (
                <div key={i} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="row" style={{ flexWrap: 'nowrap' }}><select className="sel" value={x.accId} onChange={(e) => setPay(i, { accId: e.target.value })} aria-label="Account">{d.accounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                    <input className="inp r" style={{ width: 120, fontWeight: 700 }} value={x.amount ? String(x.amount) : ''} onChange={(e) => setPay(i, { amount: num(e.target.value) })} placeholder="Amount" aria-label="Amount" autoFocus={i === 0} />
                    {pays.length > 1 && <button className="btn danger sm" onClick={() => setPays(pays.filter((_, j) => j !== i))} aria-label="Remove">×</button>}</div>
                  <div className="row" style={{ flexWrap: 'nowrap' }}><input className="inp" value={x.ref} onChange={(e) => setPay(i, { ref: e.target.value })} placeholder="TID / cheque no." aria-label="Reference" />
                    <input className="inp" type="date" style={{ width: 150 }} value={x.chequeDate} onChange={(e) => setPay(i, { chequeDate: e.target.value })} aria-label="Cheque date" title="Only for a cheque" /></div>
                </div>
              ))}
              <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setPays([...pays, emptyPay(d.accounts[0].id)])}>+ Add payment</button>
              <div className="row small"><span className="grow">Cleared now</span><strong>{pkr(cleared)}</strong></div>
              {pending > 0 && <div className="note warn">Cheque {pkr(pending)} pending: not applied until cleared.</div>}
              <div className="row small"><span className="grow">Applied to bills</span><strong>{pkr(applied)}</strong></div>
              <div className="row small"><span className="grow">On account / advance</span><strong>{pkr(Math.max(0, onAccount))}</strong></div>
              <div className="row" style={{ fontWeight: 700, borderTop: '1px solid var(--line)', paddingTop: 8 }}><span className="grow">New balance</span><span style={{ fontSize: 20 }}>{pkr(prev - cleared)}</span></div>
              <Field label="Note"><input className="inp" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              {msg && <div className="note bad">{msg}</div>}
              <button className="btn good lg" onClick={save}>Save payment</button>
              <span className="small muted">{settings.company}</span>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

export function ReceiptView({ p }: { p: Record<string, string> }) {
  const { open, user, settings, toast, setTitle } = useApp();
  const d = useLiveQuery(async () => { const r = await db.receipts.get(p.id); const all = await loadAll(); return { r, ...all }; }, [p.id]);
  useEffect(() => { if (d?.r) setTitle('Receipt ' + d.r.no); }, [d?.r?.no]); // eslint-disable-line
  if (!d) return <div className="page muted">Loading…</div>;
  if (!d.r) return <div className="page"><div className="empty">Receipt not found.</div></div>;
  const r = d.r; const c = d.customers.find((x) => x.id === r.customerId);
  const bal = c ? customerBalance(c, d.sales, d.receipts, d.sreturns) : 0;
  const saleNo = (id: string) => d.sales.find((s) => s.id === id)?.no || '?';
  const clear = async (i: number) => {
    const pays = r.pays.map((x, j) => (j === i ? { ...x, cleared: true } : x));
    // apply newly cleared money to oldest open bills
    let left = r.pays[i].amount; const alloc = [...r.alloc];
    const openBills = d.sales.filter((s) => s.customerId === r.customerId && s.status === 'done').sort((a, b) => a.date - b.date).map((s) => ({ s, rest: s.total - billPaid(s, d.receipts) })).filter((x) => x.rest > 0.5);
    for (const b of openBills) { const a = Math.min(left, b.rest); if (a <= 0) break; const ex = alloc.find((x) => x.saleId === b.s.id); if (ex) ex.amount += a; else alloc.push({ saleId: b.s.id, amount: a }); left -= a; }
    await put('receipts', { ...r, pays, alloc }); toast('Cheque cleared and applied');
  };
  return (
    <div className="page">
      <Head title={'Receipt ' + r.no} sub={dateText(r.date) + ' · by ' + r.by}>
        {c && <button className="btn" onClick={() => open({ s: 'CustomerProfile', p: { id: c.id } })}>Customer</button>}
        {c && <a className="btn" target="_blank" rel="noreferrer" href={waLink(c.phone, receiptText(r, c, settings, bal, saleNo))}>WhatsApp</a>}
      </Head>
      <div className="card">
        <div className="row"><span className="grow">Customer</span><strong>{c?.name}</strong></div>
        {r.pays.map((x, i) => <div key={i} className="row"><span className="grow">{d.accounts.find((a) => a.id === x.accId)?.name}{x.ref ? ' · ' + x.ref : ''}{x.chequeDate ? ' · cheque ' + x.chequeDate : ''}</span><strong>{pkr(x.amount)}</strong>{!x.cleared && <><Badge s="Pending" />{can(user, 'clearCheque') && <button className="btn sm" onClick={() => clear(i)}>Mark cleared</button>}</>}</div>)}
        <div className="hr" />
        <h2>Applied to</h2>
        {r.alloc.length === 0 ? <span className="small muted">On account (advance)</span> : r.alloc.map((a) => <div key={a.saleId} className="row"><button className="link grow" style={{ textAlign: 'left' }} onClick={() => open({ s: 'SaleView', p: { id: a.saleId } })}>{saleNo(a.saleId)}</button><span>{pkr(a.amount)}</span></div>)}
        {r.note && <div className="small">Note: {r.note}</div>}
        <div className="row" style={{ fontWeight: 700 }}><span className="grow">Customer balance now</span><span>{pkr(bal)}</span></div>
      </div>
    </div>
  );
}
