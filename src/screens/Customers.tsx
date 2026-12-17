import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, alive, put, uid, type Customer } from '../db';
import { pkr, num, customerBalance, customerLedger, billStatus, billPaid, dateText, can, nextNo, loadAll } from '../logic';
import { useApp, Head, Badge, Field, Stat, DocLink } from '../ui';

const TYPES: Customer['type'][] = ['cash', 'credit', 'advance', 'monthly'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function Customers(_: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const [q, setQ] = useState(''); const [f, setF] = useState('all');
  const d = useLiveQuery(loadAll, []);
  if (!d) return <div className="page muted">Loading…</div>;
  const t = q.trim().toLowerCase();
  const rows = d.customers.map((c) => ({ c, bal: customerBalance(c, d.sales, d.receipts, d.sreturns) }))
    .filter(({ c, bal }) => (!t || (c.code + ' ' + c.name + ' ' + (c.contact || '') + ' ' + c.phone + ' ' + c.area).toLowerCase().includes(t))
      && (f === 'all' || c.type === f || (f === 'balance' && bal > 0) || (f === 'over' && c.limit > 0 && bal > c.limit)))
    .sort((a, b) => a.c.name.localeCompare(b.c.name));
  const total = rows.reduce((a, r) => a + (r.bal > 0 ? r.bal : 0), 0);
  return (
    <div className="page">
      <Head title="Customers" sub={d.customers.length + ' customers · receivable ' + pkr(total)}>{can(user, 'manageCustomers') && <button className="btn pri" onClick={() => open({ s: 'CustomerForm' })}>+ New Customer</button>}</Head>
      <div className="card">
        <input className="inp" placeholder="Search code, name, shop, phone or area" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="row">{[['all', 'All'], ...TYPES.map((x) => [x, cap(x)]), ['balance', 'With balance'], ['over', 'Over limit']].map(([k, l]) => <button key={k} className={'chip' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{l}</button>)}</div>
      </div>
      {rows.length === 0 ? <div className="empty">No customers found.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Code</th><th>Shop / Customer</th><th>Phone</th><th>Type</th><th>Pricing</th><th className="r">Balance</th></tr></thead><tbody>
          {rows.map(({ c, bal }) => (
            <tr key={c.id} className="click" onClick={() => open({ s: 'CustomerProfile', p: { id: c.id } })}>
              <td className="mono">{c.code}</td><td><button className="link">{c.name}</button><div className="small muted">{[c.contact, c.area].filter(Boolean).join(' · ')}</div></td>
              <td>{c.phone}</td><td>{cap(c.type)}</td><td>{cap(c.pricing)}</td>
              <td className="r" style={{ fontWeight: 600, color: bal > 0 ? (c.limit && bal > c.limit ? 'var(--bad)' : 'var(--warn)') : bal < 0 ? 'var(--good)' : undefined }}>{bal > 0 ? pkr(bal) + ' due' : bal < 0 ? pkr(-bal) + ' advance' : '0'}</td>
            </tr>
          ))}
        </tbody></table></div>
      )}
    </div>
  );
}

export function CustomerForm({ p }: { p: Record<string, string> }) {
  const { open, toast, setTitle } = useApp();
  const [c, setC] = useState<Customer | null>(null); const [err, setErr] = useState('');
  useEffect(() => {
    (async () => {
      if (p.id) { const x = await db.customers.get(p.id); if (x) { setC({ ...x, contact: x.contact ?? (x.shop && x.shop !== x.name ? x.name : ''), name: x.contact === undefined && x.shop ? x.shop : x.name }); setTitle(x.name); } }
      else { setC({ id: uid(), updatedAt: 0, code: await nextNo('CUS'), name: '', shop: '', contact: '', phone: '', city: 'Lahore', area: '', type: 'credit', pricing: 'wholesale', limit: 0, opening: 0, terms: '', notes: '', active: true }); setTitle('New Customer'); }
    })();
  }, [p.id]); // eslint-disable-line
  if (!c) return <div className="page muted">Loading…</div>;
  const set = (patch: Partial<Customer>) => setC({ ...c, ...patch });
  const save = async () => {
    if (!c.name.trim()) { setErr('Shop name is required.'); return; }
    if (c.phone) { const dup = (await db.customers.where('phone').equals(c.phone).toArray()).find((x) => x.id !== c.id && !x.deleted); if (dup) { setErr('Phone already used by ' + dup.name + ' (' + dup.code + ').'); return; } }
    await put('customers', { ...c, name: c.name.trim(), shop: c.name.trim(), contact: (c.contact || '').trim() });
    toast('Customer saved'); open(p.back === 'sale' ? { s: 'NewSale', p: { customer: c.id } } : { s: 'CustomerProfile', p: { id: c.id } });
  };
  return (
    <div className="page">
      <Head title={p.id ? 'Edit Customer' : 'New Customer'} sub={c.code}><button className="btn" onClick={() => open(p.id ? { s: 'CustomerProfile', p: { id: c.id } } : { s: 'Customers' })}>Cancel</button><button className="btn pri" onClick={save}>Save</button></Head>
      {err && <div className="note bad">{err}</div>}
      <div className="card"><h2>Contact</h2><div className="grid2">
        <Field label="Shop name *"><input className="inp" value={c.name} onChange={(e) => set({ name: e.target.value })} autoFocus /></Field>
        <Field label="Customer name"><input className="inp" value={c.contact || ''} onChange={(e) => set({ contact: e.target.value })} /></Field>
        <Field label="Phone"><input className="inp" inputMode="numeric" maxLength={15} value={c.phone} onChange={(e) => set({ phone: e.target.value.replace(/\D/g, '') })} placeholder="03001234567" /></Field>
        <Field label="City"><input className="inp" value={c.city} onChange={(e) => set({ city: e.target.value })} /></Field>
        <Field label="Area"><input className="inp" value={c.area} onChange={(e) => set({ area: e.target.value })} /></Field>
        <Field label="Code" hint="Fixed · cannot be changed"><input className="inp mono" value={c.code} readOnly tabIndex={-1} style={{ background: '#F1F5F9', color: 'var(--mute)' }} /></Field>
      </div></div>
      <div className="card"><h2>Account</h2><div className="grid2">
        <Field label="Customer type"><select className="sel" value={c.type} onChange={(e) => set({ type: e.target.value as Customer['type'] })}>{TYPES.map((t) => <option key={t} value={t}>{cap(t)}</option>)}</select></Field>
        <Field label="Price list"><select className="sel" value={c.pricing} onChange={(e) => set({ pricing: e.target.value as Customer['pricing'] })}><option value="retail">Retail</option><option value="wholesale">Wholesale</option></select></Field>
        <Field label="Credit limit (PKR)" hint="0 = no limit"><input className="inp r" value={String(c.limit || '')} onChange={(e) => set({ limit: num(e.target.value) })} /></Field>
        <Field label="Payment terms"><input className="inp" value={c.terms} onChange={(e) => set({ terms: e.target.value })} placeholder="e.g. 30 days" /></Field>
        <Field label="Opening balance (PKR)" hint="Owed to us = positive. Advance = negative."><input className="inp r" value={String(c.opening || '')} onChange={(e) => set({ opening: num(e.target.value) })} /></Field>
        <Field label="Notes"><input className="inp" value={c.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </div>
      <label className="row small"><input type="checkbox" checked={c.active} onChange={(e) => set({ active: e.target.checked })} /> Active</label></div>
    </div>
  );
}

export function CustomerProfile({ p }: { p: Record<string, string> }) {
  const { open, user, setTitle } = useApp();
  const [tab, setTab] = useState('Bills');
  const d = useLiveQuery(async () => ({ c: await db.customers.get(p.id), sales: alive(await db.sales.toArray()), receipts: alive(await db.receipts.toArray()), accounts: alive(await db.accounts.toArray()), sreturns: alive(await db.sreturns.toArray()) }), [p.id]);
  useEffect(() => { if (d?.c) setTitle(d.c.name); }, [d?.c?.name]); // eslint-disable-line
  if (!d) return <div className="page muted">Loading…</div>;
  if (!d.c) return <div className="page"><div className="empty">Customer not found.</div></div>;
  const c = d.c;
  const led = customerLedger(c, d.sales, d.receipts, d.sreturns);
  const bills = d.sales.filter((s) => s.customerId === c.id && s.status !== 'quote').sort((a, b) => b.date - a.date);
  const rec = d.receipts.filter((r) => r.customerId === c.id).sort((a, b) => b.date - a.date);
  const unpaid = bills.filter((s) => s.status === 'done' && billStatus(s, d.receipts) !== 'Paid');
  const accName = (id: string) => d.accounts.find((a) => a.id === id)?.name || '?';
  return (
    <div className="page">
      <Head title={c.name} sub={[c.code, c.contact, c.phone, c.area, cap(c.type) + ' · ' + cap(c.pricing)].filter(Boolean).join(' · ')}>
        {can(user, 'manageCustomers') && <button className="btn" onClick={() => open({ s: 'CustomerForm', p: { id: c.id } })}>Edit</button>}
        {can(user, 'receive') && <button className="btn" onClick={() => open({ s: 'ReceivePayment', p: { customer: c.id } })}>Receive Payment</button>}
        <button className="btn pri" onClick={() => open({ s: 'NewSale', p: { customer: c.id } })}>New Sale</button>
      </Head>
      <div className="grid4">
        <Stat k="Balance" v={led.balance > 0 ? pkr(led.balance) + ' due' : led.balance < 0 ? pkr(-led.balance) + ' adv.' : 'PKR 0'} color={led.balance > 0 ? 'var(--warn)' : 'var(--good)'} />
        <Stat k="Credit limit" v={c.limit ? pkr(c.limit) : 'No limit'} note={c.limit && led.balance > c.limit ? 'Over limit' : c.terms} color={c.limit && led.balance > c.limit ? 'var(--bad)' : undefined} />
        <Stat k="Unpaid bills" v={String(unpaid.length)} />
        <Stat k="Total bought" v={pkr(bills.filter((s) => s.status === 'done').reduce((a, s) => a + s.total, 0))} />
      </div>
      <div className="row">{['Bills', 'Ledger', 'Payments'].map((t) => <button key={t} className={'chip' + (tab === t ? ' on' : '')} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === 'Bills' && (bills.length === 0 ? <div className="empty">No bills yet.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Bill</th><th>Date</th><th className="r">Amount</th><th className="r">Paid</th><th className="r">Balance</th><th>Status</th></tr></thead><tbody>
          {bills.map((s) => { const paid = billPaid(s, d.receipts); return (
            <tr key={s.id} className="click" onClick={() => open({ s: 'SaleView', p: { id: s.id } })}><td><button className="link">{s.no}</button></td><td>{dateText(s.date)}</td><td className="r">{pkr(s.total)}</td><td className="r">{pkr(paid)}</td><td className="r">{s.status === 'done' ? pkr(s.total - paid) : '–'}</td><td><Badge s={billStatus(s, d.receipts)} /></td></tr>); })}
        </tbody></table></div>))}
      {tab === 'Ledger' && (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Date</th><th>Details</th><th>Ref</th><th className="r">Debit</th><th className="r">Credit</th><th className="r">Balance</th></tr></thead><tbody>
          {led.rows.map((r, i) => (
            <tr key={i} style={{ background: r.pending ? 'var(--warn-bg)' : undefined }}>
              <td>{r.date ? dateText(r.date) : '–'}</td><td style={{ color: r.pending ? 'var(--warn)' : undefined }}>{r.text}</td>
              <td>{r.refId ? <button className="link" onClick={() => open({ s: r.refKind === 'receipt' ? 'ReceiptView' : 'SaleView', p: { id: r.refId! } })}>{r.ref}</button> : r.ref}</td>
              <td className="r">{r.debit ? pkr(r.debit) : ''}</td><td className="r">{r.credit ? pkr(r.credit) : ''}</td><td className="r" style={{ fontWeight: 600 }}>{pkr(r.balance)}</td>
            </tr>
          ))}
        </tbody></table></div>)}
      {tab === 'Payments' && (rec.length === 0 ? <div className="empty">No payments yet.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th className="r">Amount</th><th>Against</th></tr></thead><tbody>
          {rec.map((r) => (
            <tr key={r.id} className="click" onClick={() => open({ s: 'ReceiptView', p: { id: r.id } })}><td><button className="link">{r.no}</button></td><td>{dateText(r.date)}</td>
              <td>{r.pays.map((x) => accName(x.accId) + (x.cleared ? '' : ' (cheque pending)')).join(', ')}</td><td className="r">{pkr(r.pays.reduce((a, x) => a + x.amount, 0))}</td>
              <td>{r.alloc.length ? r.alloc.map((a, k) => <span key={k}>{k ? ', ' : ''}<DocLink kind="sale" id={a.saleId}>{d.sales.find((s) => s.id === a.saleId)?.no}</DocLink></span>) : 'On account'}</td></tr>
          ))}
        </tbody></table></div>))}
    </div>
  );
}
