import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put, putMany, uid, local, type Vendor, type VendType, type Purchase, type PLine, type PayLine, type Move, type VPayment, type VAlloc, type PReturn, type RLine, type Item, type User } from '../db';
import {
  pkr, fmt, num, dateText, can, nextNo, loadAll, clearedSum, pendingSum, stockMap, log, levelBuckets, levelText,
  pGoods, pBilled, pOrderTotal, pPaid, pPayStatus, pDue, landedPerBase, vendorBalance, vendorLedger,
} from '../logic';
import { useApp, Head, Badge, Field, Stat, Modal, Picker, DocLink, ItemLink, type PickItem } from '../ui';
import { LineGrid } from '../grid';
import { PayLinesEditor, ItemAdder, emptyPay } from '../parts';
import { printDoc } from '../print';

type All = Awaited<ReturnType<typeof loadAll>>;

/** Stock in for received quantities + item cost update (average or last). */
async function receiveInto(p: Purchase, deltas: number[], d: All, method: 'average' | 'last', user: User) {
  const landed = landedPerBase(p, false);
  const moves: Move[] = []; const st = stockMap(d.moves); const changed = new Map<string, Item>();
  p.lines.forEach((l, i) => {
    const q = deltas[i]; if (!q || q <= 0) return;
    const base = q * l.factor;
    moves.push({ id: uid(), updatedAt: 0, itemId: l.itemId, locId: p.locId, qty: base, kind: 'purchase', ref: p.id, date: Date.now(), unit: l.unit });
    const it = changed.get(l.itemId) || d.items.find((x) => x.id === l.itemId); if (!it) return;
    const have = Math.max(0, (st.get(it.id) || 0)); st.set(it.id, have + base);
    const cost = method === 'last' || have === 0 ? landed[i] : (have * it.cost + base * landed[i]) / (have + base);
    changed.set(it.id, { ...it, cost: Math.round(cost * 100) / 100 });
  });
  await putMany('moves', moves);
  await putMany('items', [...changed.values()]);
  await log(user, 'Stock received', p.no + ' · ' + moves.length + ' lines', p.id, 'purchase');
}

// ======================= Vendors =======================
export function Vendors(_: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const [q, setQ] = useState(''); const [f, setF] = useState('all');
  const d = useLiveQuery(loadAll, []);
  if (!d) return <div className="page muted">Loading…</div>;
  const t = q.trim().toLowerCase();
  const rows = d.vendors.map((v) => ({ v, bal: vendorBalance(v, d.purchases, d.vpayments, d.preturns) }))
    .filter(({ v, bal }) => (!t || (v.code + ' ' + v.name + ' ' + v.contact + ' ' + v.phone + ' ' + v.city + ' ' + v.address).toLowerCase().includes(t))
      && (f === 'all' || (v.type || 'credit') === f || (f === 'payable' && bal > 0) || (f === 'advance-bal' && bal < 0) || (f === 'over' && !!v.limit && bal > v.limit)))
    .sort((a, b) => a.v.name.localeCompare(b.v.name));
  const total = rows.reduce((a, r) => a + (r.bal > 0 ? r.bal : 0), 0);
  return (
    <div className="page">
      <Head title="Vendors" sub={d.vendors.length + ' vendors · payable ' + pkr(total)}>
        {can(user, 'payVendor') && <button className="btn" onClick={() => open({ s: 'PayVendor' })}>Pay Vendor</button>}
        {can(user, 'purchase') && <button className="btn pri" onClick={() => open({ s: 'VendorForm' })}>+ New Vendor</button>}
      </Head>
      <div className="card">
        <input className="inp" placeholder="Search code, company, contact person, phone or city" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="row">{[['all', 'All'], ...VTYPES.map((x) => [x, VTYPE_LABEL[x]]), ['payable', 'We owe them'], ['advance-bal', 'Advance given'], ['over', 'Over credit limit']].map(([k, l]) => <button key={k} className={'chip' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{l}</button>)}</div>
      </div>
      {rows.length === 0 ? <div className="empty">No vendors yet.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Code</th><th>Company / Contact</th><th>Phone</th><th>City</th><th>Type</th><th className="r">Balance</th></tr></thead><tbody>
          {rows.map(({ v, bal }) => (
            <tr key={v.id} className="click" onClick={() => open({ s: 'VendorProfile', p: { id: v.id } })}>
              <td className="mono">{v.code}</td><td><button className="link">{v.name}</button>{v.contact && <div className="small muted">{v.contact}</div>}</td><td>{v.phone}</td><td>{v.city}</td><td>{VTYPE_LABEL[v.type || 'credit']}</td>
              <td className="r" style={{ fontWeight: 600, color: bal > 0 ? (v.limit && bal > v.limit ? 'var(--bad)' : 'var(--warn)') : bal < 0 ? 'var(--good)' : undefined }}>{bal > 0 ? pkr(bal) + ' payable' : bal < 0 ? pkr(-bal) + ' advance' : '0'}</td>
            </tr>
          ))}
        </tbody></table></div>
      )}
    </div>
  );
}

export function VendorForm({ p }: { p: Record<string, string> }) {
  const { open, toast, setTitle, user } = useApp();
  const [v, setV] = useState<Vendor | null>(null); const [err, setErr] = useState('');
  useEffect(() => {
    (async () => {
      if (p.id) { const x = await db.vendors.get(p.id); if (x) { setV(x); setTitle(x.name); } }
      else { setV({ id: uid(), updatedAt: 0, code: await nextNo('VEN'), name: '', contact: '', phone: '', city: 'Lahore', address: '', opening: 0, terms: '', notes: '', active: true, type: 'credit', limit: 0 }); setTitle('New Vendor'); }
    })();
  }, [p.id]); // eslint-disable-line
  if (!v) return <div className="page muted">Loading…</div>;
  const set = (x: Partial<Vendor>) => setV({ ...v, ...x });
  const save = async () => {
    if (!v.name.trim()) { setErr('Company name is required.'); return; }
    if (v.phone) { const dup = (await db.vendors.where('phone').equals(v.phone).toArray()).find((x) => x.id !== v.id && !x.deleted); if (dup) { setErr('Phone already used by ' + dup.name + ' (' + dup.code + ').'); return; } }
    await put('vendors', { ...v, name: v.name.trim(), contact: v.contact.trim() }); await log(user, p.id ? 'Vendor edited' : 'Vendor added', v.name, v.id, 'vendor');
    toast('Vendor saved'); open(p.back === 'purchase' ? { s: 'NewPurchase', p: { vendor: v.id } } : { s: 'VendorProfile', p: { id: v.id } });
  };
  return (
    <div className="page">
      <Head title={p.id ? 'Edit Vendor' : 'New Vendor'} sub={v.code}><button className="btn" onClick={() => open(p.id ? { s: 'VendorProfile', p: { id: v.id } } : { s: 'Vendors' })}>Cancel</button><button className="btn pri" onClick={save}>Save</button></Head>
      {err && <div className="note bad">{err}</div>}
      <div className="card"><h2>Contact</h2><div className="grid2">
        <Field label="Company name *"><input className="inp" value={v.name} onChange={(e) => set({ name: e.target.value })} autoFocus /></Field>
        <Field label="Contact person"><input className="inp" value={v.contact} onChange={(e) => set({ contact: e.target.value })} /></Field>
        <Field label="Phone"><input className="inp" inputMode="numeric" maxLength={15} value={v.phone} onChange={(e) => set({ phone: e.target.value.replace(/\D/g, '') })} placeholder="03001234567" /></Field>
        <Field label="City"><input className="inp" value={v.city} onChange={(e) => set({ city: e.target.value })} /></Field>
        <Field label="Address / market"><input className="inp" value={v.address} onChange={(e) => set({ address: e.target.value })} /></Field>
        <Field label="Code" hint="Fixed · cannot be changed"><input className="inp mono" value={v.code} readOnly tabIndex={-1} style={{ background: '#F1F5F9', color: 'var(--mute)' }} /></Field>
      </div></div>
      <div className="card"><h2>Account</h2><div className="grid2">
        <Field label="Vendor type"><select className="sel" value={v.type || 'credit'} onChange={(e) => set({ type: e.target.value as VendType })}>{VTYPES.map((t) => <option key={t} value={t}>{VTYPE_LABEL[t]}</option>)}</select></Field>
        <Field label="Credit limit they give us (PKR)" hint="0 = no limit"><input className="inp r" value={String(v.limit || '')} onChange={(e) => set({ limit: num(e.target.value) })} /></Field>
        <Field label="Payment terms"><input className="inp" value={v.terms} onChange={(e) => set({ terms: e.target.value })} placeholder="e.g. 15 days" /></Field>
        <Field label="Opening balance (PKR)" hint="We owe them = positive. Advance given = negative."><input className="inp r" value={String(v.opening || '')} onChange={(e) => set({ opening: num(e.target.value) })} /></Field>
        <Field label="Notes (schemes, claims)"><input className="inp" value={v.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </div><label className="row small"><input type="checkbox" checked={v.active} onChange={(e) => set({ active: e.target.checked })} /> Active</label></div>
    </div>
  );
}

export function VendorProfile({ p }: { p: Record<string, string> }) {
  const { open, user, setTitle } = useApp();
  const [tab, setTab] = useState('Purchases');
  const d = useLiveQuery(loadAll, []);
  const v = d?.vendors.find((x) => x.id === p.id);
  useEffect(() => { if (v) setTitle(v.name); }, [v?.name]); // eslint-disable-line
  if (!d) return <div className="page muted">Loading…</div>;
  if (!v) return <div className="page"><div className="empty">Vendor not found.</div></div>;
  const led = vendorLedger(v, d.purchases, d.vpayments, d.preturns);
  const ps = d.purchases.filter((x) => x.vendorId === v.id);
  const vps = d.vpayments.filter((x) => x.vendorId === v.id);
  const prs = d.preturns.filter((x) => x.vendorId === v.id);
  const unpaid = ps.filter((x) => pDue(x, d.vpayments, d.preturns) > 0.5);
  return (
    <div className="page">
      <Head title={v.name} sub={[v.code, v.contact, v.phone, v.city, VTYPE_LABEL[v.type || 'credit'], v.terms].filter(Boolean).join(' · ')}>
        {can(user, 'purchase') && <button className="btn" onClick={() => open({ s: 'VendorForm', p: { id: v.id } })}>Edit</button>}
        {can(user, 'payVendor') && <button className="btn" onClick={() => open({ s: 'PayVendor', p: { vendor: v.id } })}>Pay Vendor</button>}
        {can(user, 'purchase') && <button className="btn pri" onClick={() => open({ s: 'NewPurchase', p: { vendor: v.id } })}>New Purchase</button>}
      </Head>
      <div className="grid4">
        <Stat k="Balance" v={led.balance > 0 ? pkr(led.balance) + ' payable' : led.balance < 0 ? pkr(-led.balance) + ' adv.' : 'PKR 0'} color={led.balance > 0 ? 'var(--warn)' : 'var(--good)'} />
        <Stat k="Credit limit" v={v.limit ? pkr(v.limit) : 'No limit'} note={v.limit && led.balance > v.limit ? 'Over limit' : v.terms} color={v.limit && led.balance > v.limit ? 'var(--bad)' : undefined} />
        <Stat k="Unpaid bills" v={String(unpaid.length)} />
        <Stat k="Open orders" v={String(ps.filter((x) => x.status === 'waiting' || x.status === 'ordered' || x.status === 'partial').length)} />
        <Stat k="Total purchased" v={pkr(ps.reduce((a, x) => a + pBilled(x), 0))} />
      </div>
      {v.notes && <div className="note warn">{v.notes}</div>}
      <div className="row">{['Purchases', 'Ledger', 'Payments', 'Returns', 'Items'].map((t) => <button key={t} className={'chip' + (tab === t ? ' on' : '')} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === 'Purchases' && <PurchaseTable rows={ps} d={d} />}
      {tab === 'Ledger' && (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Date</th><th>Details</th><th>Ref</th><th className="r">Paid / returned</th><th className="r">Bill</th><th className="r">Balance</th></tr></thead><tbody>
          {led.rows.map((r, i) => (
            <tr key={i} style={{ background: r.pending ? 'var(--warn-bg)' : undefined }}>
              <td>{r.date ? dateText(r.date) : '–'}</td><td style={{ color: r.pending ? 'var(--warn)' : undefined }}>{r.text}</td>
              <td>{r.refId ? <button className="link" onClick={() => open(r.kind === 'vpay' ? { s: 'VPaymentView', p: { id: r.refId! } } : r.kind === 'preturn' ? { s: 'PurchaseReturns' } : { s: 'PurchaseView', p: { id: r.refId! } })}>{r.ref}</button> : r.ref}</td>
              <td className="r">{r.debit ? pkr(r.debit) : ''}</td><td className="r">{r.credit ? pkr(r.credit) : ''}</td><td className="r" style={{ fontWeight: 600 }}>{pkr(r.balance)}</td>
            </tr>
          ))}
        </tbody></table></div>
      )}
      {tab === 'Payments' && (vps.length === 0 ? <div className="empty">No payments yet.</div> : <VPayTable rows={vps} d={d} />)}
      {tab === 'Returns' && (prs.length === 0 ? <div className="empty">No returns.</div> : <PReturnTable rows={prs} d={d} />)}
      {tab === 'Items' && <VendorItems ps={ps} />}
    </div>
  );
}

const VTYPES: VendType[] = ['cash', 'credit', 'advance'];
const VTYPE_LABEL: Record<VendType, string> = { cash: 'Cash', credit: 'Credit', advance: 'Advance' };

/** Items bought from one vendor: last rate, total qty, last date */
function VendorItems({ ps }: { ps: Purchase[] }) {
  const { open } = useApp();
  const m = new Map<string, { id: string; name: string; unit: string; rate: number; qty: number; date: number; no: string; pid: string }>();
  ps.filter((x) => x.status !== 'cancelled').sort((a, b) => a.date - b.date).forEach((x) => x.lines.forEach((l) => {
    const r = m.get(l.itemId) || { id: l.itemId, name: l.name, unit: l.unit, rate: 0, qty: 0, date: 0, no: '', pid: '' };
    r.qty += (x.kind === 'po' ? l.recv : l.qty) * l.factor; r.rate = l.rate; r.unit = l.unit; r.date = x.date; r.no = x.no; r.pid = x.id; m.set(l.itemId, r);
  }));
  const rows = [...m.values()].sort((a, b) => b.date - a.date);
  if (!rows.length) return <div className="empty">No items bought from this vendor yet.</div>;
  return (
    <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Item</th><th className="r">Last rate</th><th>Unit</th><th className="r">Total received (base)</th><th>Last bought</th><th>Bill</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.id} className="click" onClick={() => open({ s: 'ItemProfile', p: { id: r.id } })}><td><button className="link">{r.name}</button></td><td className="r">{pkr(r.rate)}</td><td>{r.unit}</td><td className="r">{fmt(r.qty)}</td><td>{dateText(r.date)}</td><td><DocLink kind="purchase" id={r.pid}>{r.no}</DocLink></td></tr>)}
    </tbody></table></div>
  );
}

function PurchaseTable({ rows, d }: { rows: Purchase[]; d: All }) {
  const { open } = useApp();
  if (!rows.length) return <div className="empty">No purchases found.</div>;
  return (
    <div className="tbl-wrap"><table className="tbl"><thead><tr><th>No.</th><th>Date</th><th>Vendor</th><th>Vendor bill</th><th className="r">Amount</th><th className="r">Paid</th><th>Status</th></tr></thead><tbody>
      {rows.map((x) => {
        const st = pPayStatus(x, d.vpayments, d.preturns);
        const rcv = x.status === 'partial' ? 'Partly received' : x.status === 'received' && x.kind === 'po' ? 'Received' : '';
        return (
          <tr key={x.id} className="click" onClick={() => open({ s: 'PurchaseView', p: { id: x.id } })}>
            <td><button className="link">{x.no}</button></td><td>{dateText(x.date)}</td><td>{d.vendors.find((v) => v.id === x.vendorId)?.name}</td><td>{x.vendorBillNo}</td>
            <td className="r">{pkr(x.status === 'received' || x.status === 'partial' ? pBilled(x) : pOrderTotal(x))}</td><td className="r">{pkr(pPaid(x, d.vpayments))}</td>
            <td><Badge s={st} />{rcv && <> <Badge s={rcv} /></>}</td>
          </tr>
        );
      })}
    </tbody></table></div>
  );
}
function VPayTable({ rows, d }: { rows: VPayment[]; d: All }) {
  const { open } = useApp();
  return (
    <div className="tbl-wrap"><table className="tbl"><thead><tr><th>No.</th><th>Date</th><th>Vendor</th><th>Method</th><th className="r">Amount</th><th>Against</th></tr></thead><tbody>
      {rows.map((x) => (
        <tr key={x.id} className="click" onClick={() => open({ s: 'VPaymentView', p: { id: x.id } })}>
          <td><button className="link">{x.no}</button></td><td>{dateText(x.date)}</td><td>{d.vendors.find((v) => v.id === x.vendorId)?.name}</td>
          <td>{x.pays.map((y) => (d.accounts.find((a) => a.id === y.accId)?.name || '?') + (y.cleared ? '' : y.bounced ? ' (bounced)' : ' (pending)')).join(', ')}</td>
          <td className="r">{pkr(x.pays.reduce((a, y) => a + y.amount, 0))}</td><td>{x.alloc.length ? x.alloc.map((a, k) => <span key={k}>{k ? ', ' : ''}<DocLink kind="purchase" id={a.purchaseId}>{d.purchases.find((p) => p.id === a.purchaseId)?.no}</DocLink></span>) : 'On account'}</td>
        </tr>
      ))}
    </tbody></table></div>
  );
}
function PReturnTable({ rows, d }: { rows: PReturn[]; d: All }) {
  return (
    <div className="tbl-wrap"><table className="tbl"><thead><tr><th>No.</th><th>Date</th><th>Vendor</th><th>Against</th><th>Items</th><th className="r">Amount</th><th>Reason</th></tr></thead><tbody>
      {rows.map((x) => (
        <tr key={x.id}><td className="mono">{x.no}</td><td>{dateText(x.date)}</td><td><DocLink kind="vendor" id={x.vendorId}>{d.vendors.find((v) => v.id === x.vendorId)?.name}</DocLink></td><td>{x.purchaseId ? <DocLink kind="purchase" id={x.purchaseId}>{d.purchases.find((p) => p.id === x.purchaseId)?.no}</DocLink> : '–'}</td>
          <td className="small">{x.lines.map((l, k) => <span key={k}>{k ? ', ' : ''}<ItemLink id={l.itemId}>{l.name}</ItemLink> ×{l.qty} {l.unit}</span>)}</td><td className="r">{pkr(x.total)}</td><td className="small">{x.reason}</td></tr>
      ))}
    </tbody></table></div>
  );
}

// ======================= New Purchase / Purchase Order =======================
export function NewPurchase({ p }: { p: Record<string, string> }) {
  const { open, user, settings, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [vendorId, setVendorId] = useState(p.vendor || ''); const [vq, setVq] = useState('');
  const [lines, setLines] = useState<PLine[]>([]);
  const [pdisc, setPdisc] = useState(''); const [ptax, setPtax] = useState('');
  const [freight, setFreight] = useState(''); const [freightTo, setFreightTo] = useState<'vendor' | 'driver'>('vendor'); const [freightAcc, setFreightAcc] = useState('');
  const [broughtBy, setBroughtBy] = useState(''); const [vbn, setVbn] = useState(''); const [remarks, setRemarks] = useState('');
  const [pays, setPays] = useState<PayLine[]>([]); const [locId, setLocId] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const vRef = useRef<HTMLInputElement>(null); const iRef = useRef<HTMLInputElement>(null);
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (!d) return;
    if (!locId) { const mine = local.get('ploc.' + user.id); setLocId((d.locations.find((l) => l.id === mine) || d.locations.find((l) => l.isDefault) || d.locations[0])?.id || ''); }
    if (!pays.length && d.accounts.length) setPays([emptyPay((d.accounts.find((a) => a.kind === 'cash' && a.id !== 'acc-counter') || d.accounts[0]).id)]);
    if (!freightAcc && d.accounts.length) setFreightAcc(d.accounts[0].id);
    if (p.items && !prefilled) {
      setPrefilled(true);
      const ls: PLine[] = [];
      for (const part of p.items.split(',')) { const [id, q] = part.split(':'); const it = d.items.find((x) => x.id === id); if (it) { const u = it.units[0]; ls.push({ itemId: it.id, name: it.name, unit: u.name, factor: u.factor, qty: Math.max(1, Math.ceil(Number(q) / u.factor)), rate: lastRate(it, u.name, u.factor), recv: 0 }); } }
      setLines(ls);
    }
  }, [d]); // eslint-disable-line
  useEffect(() => { setTimeout(() => (vendorId ? iRef : vRef).current?.focus(), 60); }, []); // eslint-disable-line
  const lastRate = (it: Item, unit: string, factor: number) => {
    for (const x of d?.purchases || []) { const l = x.lines.find((y) => y.itemId === it.id && y.unit === unit); if (l) return l.rate; }
    return Math.round(it.cost * factor * 100) / 100;
  };
  const [mode, setMode] = useState<'purchase' | 'advanced'>(p.mode === 'po' ? 'advanced' : 'purchase'); const [refOpen, setRefOpen] = useState<Record<number, boolean>>({});
  const payRef = useRef<HTMLInputElement>(null);
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'purchase')) return <div className="page"><div className="note bad">You do not have permission to make purchases.</div></div>;
  const v = d.vendors.find((x) => x.id === vendorId);
  const goods = lines.reduce((a, l) => a + l.qty * l.rate, 0);
  const fr = num(freight);
  const vendorTotal = goods + (freightTo === 'vendor' ? fr : 0) + num(ptax) - num(pdisc);
  const paid = clearedSum(pays); const pending = pendingSum(pays); const prev = v ? vendorBalance(v, d.purchases, d.vpayments, d.preturns) : 0;
  const landed = landedPerBase({ lines, freight: fr, disc: num(pdisc) }, false);
  const after = prev + vendorTotal - paid;
  const needApproval = vendorTotal > (settings.poLimit || 100000) && !can(user, 'approvePO');
  const vRes: PickItem[] = vq.trim() ? d.vendors.filter((x) => x.active && (x.name + ' ' + x.code + ' ' + x.phone + ' ' + x.contact).toLowerCase().includes(vq.trim().toLowerCase())).slice(0, 8)
    .map((x) => ({ key: x.id, label: x.name, sub: x.code + ' · ' + x.phone, right: (() => { const b = vendorBalance(x, d.purchases, d.vpayments, d.preturns); return b > 0 ? pkr(b) + ' payable' : ''; })() })) : [];
  const setLoc = (id: string) => { setLocId(id); local.set('ploc.' + user.id, id); };
  const acts = d.accounts.filter((a) => a.active);
  const setPay = (i: number, patch: Partial<PayLine>) => setPays(pays.map((x, j) => (j === i ? { ...x, ...patch, cleared: (patch.chequeDate ?? x.chequeDate) ? false : true } : x)));
  const stockText = (it: Item) => levelText(it, levelBuckets(it, d.moves, locId)) + ' · ' + (d.locations.find((l) => l.id === locId)?.name || '');
  const save = async (asPO: boolean) => {
    if (!v) { setMsg('Choose a vendor.'); return; }
    if (!lines.length || lines.some((l) => l.qty <= 0)) { setMsg('Add items with a quantity.'); return; }
    if (freightTo === 'driver' && fr > 0 && !freightAcc) { setMsg('Choose the account the driver is paid from.'); return; }
    setBusy(true);
    const status = asPO ? (needApproval ? 'waiting' : 'ordered') : 'received';
    const rec: Purchase = {
      id: uid(), updatedAt: 0, no: await nextNo(asPO ? 'PO' : 'PB'), date: Date.now(), vendorId: v.id, vendorBillNo: vbn.trim(),
      lines: lines.map((l) => ({ ...l, recv: asPO ? 0 : l.qty })), freight: fr, freightTo, freightAccId: freightAcc, broughtBy: broughtBy.trim(),
      pays: pays.filter((x) => x.amount > 0), remarks: remarks.trim(), status, kind: asPO ? 'po' : 'bill', locId, by: user.name, disc: num(pdisc) || undefined, tax: num(ptax) || undefined,
    };
    // paying more than this bill: the extra goes to the vendor's older bills as a payment
    const excess = !asPO ? clearedSum(rec.pays) - pOrderTotal(rec) : 0;
    if (excess > 0.5) {
      let left = pOrderTotal(rec); const onBill: PayLine[] = []; const rest: PayLine[] = [];
      for (const x of rec.pays) { if (!x.cleared) { onBill.push(x); continue; } const a = Math.min(x.amount, Math.max(0, left)); if (a > 0) onBill.push({ ...x, amount: a }); if (x.amount - a > 0) rest.push({ ...x, amount: x.amount - a }); left -= a; }
      const olds = d.purchases.filter((x) => x.vendorId === v.id && x.status !== 'cancelled').sort((a, b) => a.date - b.date).map((x) => ({ x, r: pDue(x, d.vpayments, d.preturns) })).filter((o) => o.r > 0.5);
      let ex = excess; const alloc: { purchaseId: string; amount: number }[] = [];
      for (const o of olds) { const a = Math.min(ex, o.r); if (a <= 0) break; alloc.push({ purchaseId: o.x.id, amount: a }); ex -= a; }
      await put('vpayments', { id: uid(), updatedAt: 0, no: await nextNo('VP'), date: Date.now(), vendorId: v.id, pays: rest, alloc, note: 'Paid with purchase ' + rec.no, by: user.name });
      rec.pays = onBill;
    }
    await put('purchases', rec);
    if (!asPO) await receiveInto(rec, rec.lines.map((l) => l.qty), d, settings.costMethod || 'average', user);
    await log(user, asPO ? 'Purchase order made' : 'Purchase saved', rec.no + ' · ' + v.name + ' · ' + pkr(pOrderTotal(rec)) + (status === 'waiting' ? ' · waiting approval' : ''), rec.id, 'purchase');
    toast(rec.no + (status === 'waiting' ? ' sent for approval' : ' saved')); open({ s: 'PurchaseView', p: { id: rec.id, done: '1' } });
  };
  const PSTAGES = ['Order', 'Approval', 'Receive', 'Bill', 'Pay', 'Return'];
  return (
    <div className="page so">
      <div className="card so-head">
        <div className="so-col">
          <label className="so-f"><span>Vendor *</span>
            {v ? <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}><DocLink kind="vendor" id={v.id}><strong>{v.name}</strong></DocLink><span className="small muted">{v.code}</span><span className="grow" /><button className="btn sm" onClick={() => { setVendorId(''); setTimeout(() => vRef.current?.focus(), 30); }}>Change</button></div>
              : <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}><div className="grow"><Picker inputRef={vRef} value={vq} onChange={setVq} results={vRes} onPick={(k) => { setVendorId(k); setVq(''); setTimeout(() => iRef.current?.focus(), 30); }} placeholder="Name, code or phone · Enter" ariaLabel="Vendor" /></div>
                <button className="btn sm ghost" onClick={() => open({ s: 'VendorForm', p: { back: 'purchase' } })}>+ New</button></div>}
          </label>
          <label className="so-f"><span>Contact</span><input className="inp" readOnly tabIndex={-1} value={v?.contact || ''} /></label>
          <label className="so-f"><span>Phone</span><input className="inp" readOnly tabIndex={-1} value={v?.phone || ''} /></label>
          <label className="so-f"><span>Address</span><input className="inp" readOnly tabIndex={-1} value={v ? [v.address, v.city].filter(Boolean).join(', ') : ''} /></label>
        </div>
        <div className="so-col">
          <label className="so-f"><span>Purchaser</span><input className="inp" readOnly tabIndex={-1} value={user.name} /></label>
          <label className="so-f"><span>Location</span><select className="sel" tabIndex={-1} value={locId} onChange={(e) => setLoc(e.target.value)} aria-label="Receive into">{d.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <label className="so-f"><span>Vendor bill #</span><input className="inp" tabIndex={-1} value={vbn} onChange={(e) => setVbn(e.target.value)} placeholder="Their bill no." /></label>
        </div>
        <div className={'credit-box' + (!v ? ' off' : v.limit && after > v.limit ? ' bad' : '')}>
          {!v ? <span className="small muted">Choose a vendor to see the account</span> : <>
            <div className="row"><span className="k">Credit they give</span><b>{v.limit ? pkr(v.limit) : 'No limit'}</b></div>
            <div className="row"><span>Previous payable</span><span>{pkr(prev)}</span></div>
            <div className="row"><span>With this bill</span><span>{pkr(after)}</span></div>
            {v.terms && <div className="row"><span>Terms</span><span>{v.terms}</span></div>}
          </>}
        </div>
        <div className="so-box">
          <div className="row"><span className="k">{mode === 'advanced' ? 'Order #' : 'Bill #'}</span><strong className="mono">New</strong></div>
          <div className="row"><span className="k">Date</span><span>{dateText(Date.now())}</span></div>
          <div className="row"><span className="k">Status</span><Badge s="New" /></div>
        </div>
      </div>
      <div className="card">
        <LineGrid lines={lines} setLines={(ls) => { setLines(ls); setMsg(''); }} items={d.items}
          rateFor={(it, u, f) => lastRate(it, u, f)}
          makeLine={(it, n) => ({ itemId: it.id, name: it.name, unit: it.units[0].name, factor: it.units[0].factor, qty: n, rate: lastRate(it, it.units[0].name, it.units[0].factor), recv: 0 })}
          lineTotal={(l) => l.qty * l.rate} stockText={stockText} priceHint={(it) => 'last ' + pkr(lastRate(it, it.units[0].name, it.units[0].factor))}
          rateWarn={(l, it) => { const last = it ? lastRate(it, l.unit, l.factor) : 0; return last > 0 && l.rate > last ? 'higher than last ' + fmt(last) : ''; }}
          newRef={iRef} onTabOut={() => { if (mode === 'purchase') { payRef.current?.focus(); payRef.current?.select(); } else (document.querySelector('.so-actions button') as HTMLButtonElement | null)?.focus(); }} />
        {can(user, 'seeCost') && fr > 0 && lines.length > 0 && <div className="small muted">Landed cost per smallest unit (with freight): {lines.map((l, i) => l.name + ' ' + fmt(Math.round(landed[i] * 100) / 100)).join(' · ')}</div>}
      </div>
      <div className="card so-foot">
        <div className="so-col">
          <div className="grid2">
            <Field label="Freight for the whole bill (PKR)" hint="Split over items by value, added to their cost"><input className="inp r" tabIndex={-1} value={freight} onChange={(e) => setFreight(e.target.value)} placeholder="0" /></Field>
            <Field label="Freight paid to"><select className="sel" tabIndex={-1} value={freightTo} onChange={(e) => setFreightTo(e.target.value as 'vendor' | 'driver')}><option value="vendor">Included in vendor bill</option><option value="driver">Driver / transporter – paid now</option></select></Field>
            {freightTo === 'driver' && <Field label="Driver paid from"><select className="sel" tabIndex={-1} value={freightAcc} onChange={(e) => setFreightAcc(e.target.value)}>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
            <Field label="Brought by"><input className="inp" tabIndex={-1} value={broughtBy} onChange={(e) => setBroughtBy(e.target.value)} placeholder="Driver, vehicle no." /></Field>
          </div>
          <Field label="Remarks"><textarea className="inp" tabIndex={-1} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
          <div className="mode-tabs top">
          <button className={'mode-tab' + (mode === 'purchase' ? ' on' : '')} onClick={() => setMode('purchase')}>Purchase</button>
          <button className={'mode-tab' + (mode === 'advanced' ? ' on' : '')} onClick={() => setMode('advanced')}>Advanced</button>
          </div>
        </div>
        <div className="so-tot">
          <div className="row small"><span className="grow">Goods ({lines.length} items)</span><span>{pkr(goods)}</span></div>
          <div className="row small"><span className="grow">Discount</span><input className="inp r mini" tabIndex={-1} value={pdisc} onChange={(e) => setPdisc(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" aria-label="Vendor discount" /></div>
          <div className="row small"><span className="grow">Freight {freightTo === 'vendor' ? '(on bill)' : '(paid to driver)'}</span><span>{fr ? pkr(fr) : '–'}</span></div>
          <div className="row small"><span className="grow">Tax</span><input className="inp r mini" tabIndex={-1} value={ptax} onChange={(e) => setPtax(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" aria-label="Tax" /></div>
          <div className="row sep"><strong className="grow">Today's bill</strong><strong className="big">{pkr(vendorTotal)}</strong></div>
          {v && <div className="row small"><span className="grow">Previous payable</span><span>{pkr(prev)}</span></div>}
          {v && <div className="row sep"><strong className="grow">Total due</strong><strong className="big" style={{ color: 'var(--warn)' }}>{pkr(prev + vendorTotal)}</strong></div>}
        </div>
        <div className="so-tot">
          {mode === 'purchase' && <div className="pay-box">
            {pays.map((x, i) => (
              <div key={i} className="pay-line">
                <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
                  <span className="small" style={{ width: 44, fontWeight: 600 }}>{i === 0 ? 'Paid' : 'Split'}</span>
                  <select className="sel" value={x.accId} onChange={(e) => setPay(i, { accId: e.target.value })} aria-label={'Account ' + (i + 1)}>{acts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                  <input ref={i === 0 ? payRef : undefined} className="inp r" style={{ width: 120, fontWeight: 700 }} value={x.amount ? String(x.amount) : ''} onChange={(e) => setPay(i, { amount: num(e.target.value) })} placeholder="0" aria-label={'Amount ' + (i + 1)} />
                  <button type="button" tabIndex={-1} className="btn sm ghost" title="TID / cheque no. / cheque date" aria-label={'Show TID or cheque for payment ' + (i + 1)} onClick={() => setRefOpen({ ...refOpen, [i]: !refOpen[i] })}>{refOpen[i] ? '▾' : '⋯'}</button>
                  {i > 0 && <button type="button" tabIndex={-1} className="btn danger sm" onClick={() => setPays(pays.filter((_, j) => j !== i))} aria-label={'Remove payment ' + (i + 1)}>×</button>}
                </div>
                {refOpen[i] && <div className="row" style={{ flexWrap: 'nowrap', gap: 6, paddingLeft: 50 }}>
                  <input className="inp" value={x.ref} onChange={(e) => setPay(i, { ref: e.target.value })} placeholder="TID / cheque no." aria-label={'Reference ' + (i + 1)} />
                  <input className="inp" type="date" style={{ width: 150 }} value={x.chequeDate} onChange={(e) => setPay(i, { chequeDate: e.target.value })} aria-label={'Cheque date ' + (i + 1)} /></div>}
              </div>
            ))}
            <div className="row small" style={{ justifyContent: 'space-between' }}><button type="button" tabIndex={-1} className="link" onClick={() => setPay(pays.length - 1, { amount: Math.max(0, vendorTotal - pays.slice(0, -1).reduce((a, y) => a + y.amount, 0)) })}>Pay today's bill</button>
              {v && prev > 0 && <button type="button" tabIndex={-1} className="link" onClick={() => setPay(pays.length - 1, { amount: Math.max(0, prev + vendorTotal - pays.slice(0, -1).reduce((a, y) => a + y.amount, 0)) })}>Pay total due</button>}
              <button type="button" tabIndex={-1} className="link" onClick={() => { setPays([...pays, emptyPay((acts.find((a) => a.kind !== 'cash') || acts[0]).id)]); setRefOpen({ ...refOpen, [pays.length]: true }); }}>+ Split</button></div>
            {pending > 0 && <div className="note warn">Cheque {pkr(pending)} is pending until cleared.</div>}
          </div>}
          {mode === 'purchase' && <div className="row" style={{ fontWeight: 700, color: (v ? after : vendorTotal - paid) > 0.5 ? 'var(--warn)' : 'var(--good)' }}><span className="grow">{(v ? after : vendorTotal - paid) > 0.5 ? 'Balance after payment (we owe)' : (v ? after : 0) < -0.5 ? 'Advance with vendor' : 'Account clear'}</span><span style={{ fontSize: 18 }}>{pkr(Math.abs(v ? after : vendorTotal - paid))}</span></div>}
          {v && v.limit ? <div className={'small ' + (after > v.limit ? 'note bad' : 'muted')} style={{ margin: 0 }}>Credit they give: {pkr(v.limit)} · {after > v.limit ? 'over by ' + pkr(after - v.limit) : 'room ' + pkr(v.limit - after)}</div> : null}
          {mode === 'advanced' && needApproval && <div className="note warn">Above {pkr(settings.poLimit || 100000)}: the order needs Admin approval.</div>}
          {msg && <div className="note bad">{msg}</div>}
          <div className="so-actions">
            {mode === 'purchase'
              ? <button className="btn good lg" disabled={busy} onClick={() => save(false)}>Goods received · Complete</button>
              : <button className="btn pri lg" disabled={busy} onClick={() => save(true)}>{needApproval ? 'Save order · send for approval' : 'Save purchase order'}</button>}
          </div>
        </div>
      </div>
      {mode === 'advanced' && <div className="card so-stages">
        {(<>
          <div className="stage-tabs">{PSTAGES.map((s, i) => <button key={s} className={'stage-tab' + (i === 0 ? ' on' : '')} disabled={i > 0} title={i > 0 ? 'Save the order first' : ''}><span className="dot todo" />{s}</button>)}</div>
          <div className="stage-body small">Write the order and save it. Then Approval, Receive (stock comes in), Bill, Pay and Return open on the saved order. No stock moves until goods are received.</div>
        </>)}
      </div>}
    </div>
  );
}

// ======================= Purchase view =======================
export function PurchaseView({ p }: { p: Record<string, string> }) {
  const { open, user, settings, toast, setTitle } = useApp();
  const d = useLiveQuery(loadAll, []);
  const x = d?.purchases.find((y) => y.id === p.id);
  const [recv, setRecv] = useState<string[] | null>(null); const [vbn, setVbn] = useState('');
  const [cancel, setCancel] = useState(false); const [reason, setReason] = useState('');
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (x) setTitle((x.kind === 'po' ? 'PO ' : 'Purchase ') + x.no); }, [x?.no]); // eslint-disable-line
  useEffect(() => { if (p.done && x) setTimeout(() => doneRef.current?.focus(), 80); }, [!!x]); // eslint-disable-line
  if (!d) return <div className="page muted">Loading…</div>;
  if (!x) return <div className="page"><div className="empty">Purchase not found.</div></div>;
  const v = d.vendors.find((y) => y.id === x.vendorId);
  const status = pPayStatus(x, d.vpayments, d.preturns);
  const due = pDue(x, d.vpayments, d.preturns);
  const landed = landedPerBase(x, false);
  const allocs = d.vpayments.filter((y) => y.alloc.some((a) => a.purchaseId === x.id));
  const rets = d.preturns.filter((r) => r.purchaseId === x.id);
  const acc = (id: string) => d.accounts.find((a) => a.id === id)?.name || '?';
  const stage = { waiting: 'Waiting approval', ordered: 'Ordered', partial: 'Partly received', received: x.kind === 'po' ? 'Received' : 'Goods received', cancelled: 'Cancelled' }[x.status];
  const approve = async () => { await put('purchases', { ...x, status: 'ordered', approvedBy: user.name }); await log(user, 'PO approved', x.no, x.id, 'purchase'); toast('Approved'); };
  const doReceive = async () => {
    if (!recv) return;
    const deltas = x.lines.map((l, i) => Math.min(Math.max(0, num(recv[i])), l.qty - l.recv));
    if (!deltas.some((q) => q > 0)) { toast('Enter quantities received'); return; }
    const lines = x.lines.map((l, i) => ({ ...l, recv: l.recv + deltas[i] }));
    const all = lines.every((l) => l.recv >= l.qty);
    const upd: Purchase = { ...x, lines, status: all ? 'received' : 'partial', vendorBillNo: vbn.trim() || x.vendorBillNo };
    await put('purchases', upd); await receiveInto(upd, deltas, d, settings.costMethod || 'average', user);
    setRecv(null); toast(all ? 'All goods received' : 'Partly received');
  };
  const doCancel = async () => { await put('purchases', { ...x, status: 'cancelled', cancelReason: reason.trim() + ' · by ' + user.name }); await log(user, 'Purchase cancelled', x.no + ' · ' + reason, x.id, 'purchase'); setCancel(false); toast('Cancelled'); };
  const setPayState = async (i: number, patch: Partial<PayLine>) => { await put('purchases', { ...x, pays: x.pays.map((y, j) => (j === i ? { ...y, ...patch } : y)) }); await log(user, patch.bounced ? 'Cheque bounced' : 'Cheque cleared', x.no, x.id, 'purchase'); };
  const print = () => printDoc({
    title: x.kind === 'po' && x.status !== 'received' ? 'Purchase Order' : 'Purchase Bill', no: x.no, date: x.date, settings, party: v?.name, partyLines: [v?.phone || '', x.vendorBillNo ? 'Vendor bill: ' + x.vendorBillNo : ''].filter(Boolean),
    cols: ['#', 'Code', 'Item', 'Unit', 'Qty', 'Rate', 'Amount'], rows: x.lines.map((l, i) => [i + 1, d.items.find((it) => it.id === l.itemId)?.code || '', l.name, l.unit, l.qty, fmt(l.rate), fmt(l.qty * l.rate)]),
    totals: [['Goods', fmt(pGoods(x))], ...(x.freight ? [['Freight' + (x.freightTo === 'driver' ? ' (paid to driver)' : ''), fmt(x.freight)] as [string, string]] : []), ['Vendor total', fmt(pOrderTotal(x))]],
    notes: [x.remarks].filter(Boolean),
  });
  return (
    <div className="page">
      <Head title={(x.kind === 'po' ? 'Purchase Order ' : 'Purchase ') + x.no} sub={dateText(x.date) + ' · ' + (v?.name || '') + ' · by ' + x.by + (x.approvedBy ? ' · approved by ' + x.approvedBy : '')}>
        <Badge s={stage} />{status !== stage && <Badge s={status} />}
        {v && <button className="btn" onClick={() => open({ s: 'VendorProfile', p: { id: v.id } })}>Vendor</button>}
        <button className="btn" onClick={print}>Print</button>
      </Head>
      {x.status === 'cancelled' && <div className="note bad">Cancelled: {x.cancelReason}</div>}
      {p.done && <div className="row"><div ref={doneRef} tabIndex={0} className={'note grow ' + (due > 0.5 && (x.status === 'received' || x.status === 'partial') ? 'warn' : 'good')} style={{ outline: 'none', margin: 0 }}>Saved {x.no}{x.status === 'waiting' ? ' · waiting for approval' : x.kind === 'po' && x.status === 'ordered' ? ' · order sent' : due > 0.5 ? ' · balance ' + pkr(due) + ' on the vendor’s account' : ' · Paid'} · Tab → Print</div>
        <button className="btn pri" onClick={print}>Print</button><button className="btn good" tabIndex={-1} onClick={() => open({ s: 'NewPurchase', p: { n: String(Date.now()) } })}>+ New</button></div>}
      <div className="card so-stages">
        <div className="stage-tabs">
          {([
            ['Order', true, () => {}],
            ['Approval', x.status !== 'waiting', () => { if (x.status === 'waiting' && can(user, 'approvePO')) void approve(); }],
            ['Receive', x.status === 'received', () => { if ((x.status === 'ordered' || x.status === 'partial') && can(user, 'purchase')) { setRecv(x.lines.map((l) => String(l.qty - l.recv))); setVbn(x.vendorBillNo); } }],
            ['Bill', !!x.vendorBillNo || x.kind === 'bill', () => { if (x.status === 'ordered' || x.status === 'partial') { setRecv(x.lines.map((l) => String(l.qty - l.recv))); setVbn(x.vendorBillNo); } }],
            ['Pay', status === 'Paid', () => { if (can(user, 'payVendor') && x.status !== 'waiting' && x.status !== 'cancelled') open({ s: 'PayVendor', p: { vendor: x.vendorId } }); }],
            ['Return', rets.length > 0, () => { if ((x.status === 'received' || x.status === 'partial') && can(user, 'purchase')) open({ s: 'NewPurchaseReturn', p: { purchase: x.id } }); }],
          ] as [string, boolean, () => void][]).map(([t, ok, go]) => <button key={t} tabIndex={-1} className="stage-tab" onClick={go} title={t}><span className={'dot ' + (ok ? 'ok' : 'todo')} />{t}</button>)}
        </div>
        <div className="stage-body small">{x.status === 'waiting' ? 'Waiting for approval.' : x.status === 'ordered' ? 'Ordered. Click Receive when goods arrive (stock comes in then).' : x.status === 'partial' ? 'Partly received. Receive the rest when it comes.' : x.status === 'cancelled' ? 'Cancelled.' : 'Goods received. ' + (status === 'Paid' ? 'Fully paid.' : 'Click Pay to pay the vendor.')}</div>
      </div>
      <div className="cols">
        <div className="main-col">
          <div className="tbl-wrap"><table className="tbl"><thead><tr><th>#</th><th>Code</th><th>Item</th><th>Unit</th><th className="r">Ordered</th><th className="r">Received</th><th className="r">Remaining</th><th className="r">Rate</th><th className="r">Amount</th>{can(user, 'seeCost') && <th className="r">Landed / smallest</th>}</tr></thead><tbody>
            {x.lines.map((l, i) => (
              <tr key={i}><td className="muted">{i + 1}</td><td className="mono small"><button className="link" onClick={() => open({ s: 'ItemProfile', p: { id: l.itemId } })}>{d.items.find((it) => it.id === l.itemId)?.code}</button></td><td><button className="link" onClick={() => open({ s: 'ItemProfile', p: { id: l.itemId } })}>{l.name}</button></td><td>{l.unit}</td><td className="r">{l.qty}</td><td className="r">{l.recv}</td>
                <td className="r" style={{ color: l.qty - l.recv > 0 ? 'var(--warn)' : undefined }}>{l.qty - l.recv}</td><td className="r">{fmt(l.rate)}</td><td className="r">{fmt(l.qty * l.rate)}</td>
                {can(user, 'seeCost') && <td className="r">{fmt(Math.round(landed[i] * 100) / 100)}</td>}</tr>
            ))}
          </tbody></table></div>
          {recv && (
            <div className="card"><h2>Receive goods</h2>
              <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Item</th><th className="r">Remaining</th><th className="r">Received now</th></tr></thead><tbody>
                {x.lines.map((l, i) => <tr key={i}><td><ItemLink id={l.itemId}>{l.name}</ItemLink> <span className="muted small">{l.unit}</span></td><td className="r">{l.qty - l.recv}</td><td className="r"><input className="inp r" style={{ width: 90 }} value={recv[i]} aria-label={'Received ' + l.name} onChange={(e) => setRecv(recv.map((r, j) => (j === i ? e.target.value : r)))} /></td></tr>)}
              </tbody></table></div>
              <Field label="Vendor's bill no."><input className="inp" value={vbn} onChange={(e) => setVbn(e.target.value)} /></Field>
              <div className="row"><span className="grow small muted">Stock goes into {d.locations.find((l) => l.id === x.locId)?.name}. Cost updates by {settings.costMethod === 'last' ? 'last' : 'average'} cost.</span><button className="btn" onClick={() => setRecv(null)}>Cancel</button><button className="btn good" onClick={doReceive}>Save received</button></div>
            </div>
          )}
          {x.remarks && <div className="card small">Remarks: {x.remarks}</div>}
        </div>
        <aside className="side-col">
          <div className="card">
            <div className="row small"><span className="grow">Goods</span><span>{pkr(pGoods(x))}</span></div>
            {x.freight > 0 && <div className="row small"><span className="grow">Freight ({x.freightTo === 'vendor' ? 'vendor bill' : 'paid to driver from ' + acc(x.freightAccId)})</span><span>{pkr(x.freight)}</span></div>}
            {x.broughtBy && <div className="row small"><span className="grow">Brought by</span><span>{x.broughtBy}</span></div>}
            <div className="row"><strong className="grow">Vendor total</strong><strong>{pkr(pOrderTotal(x))}</strong></div>
            {(x.status === 'partial') && <div className="row small"><span className="grow">Billed so far (received)</span><span>{pkr(pBilled(x))}</span></div>}
            <div className="row"><span className="grow">Paid</span><strong style={{ color: 'var(--good)' }}>{pkr(pPaid(x, d.vpayments))}</strong></div>
            {rets.length > 0 && <div className="row small"><span className="grow">Returned</span><span>{pkr(rets.reduce((a, r) => a + r.total, 0))}</span></div>}
            {(x.status === 'received' || x.status === 'partial') && <div className="row"><span className="grow">Still to pay</span><strong style={{ color: due > 0.5 ? 'var(--warn)' : undefined }}>{pkr(Math.max(0, due))}</strong></div>}
            {x.pays.map((y, i) => (
              <div key={i} className="row small"><span className="grow">{acc(y.accId)}{y.ref ? ' · ' + y.ref : ''}{y.chequeDate ? ' · cheque ' + y.chequeDate : ''}</span><span>{pkr(y.amount)}</span>
                {!y.cleared && !y.bounced && <><Badge s="Pending" />{can(user, 'clearCheque') && <><button className="btn sm" onClick={() => setPayState(i, { cleared: true })}>Cleared</button><button className="btn sm danger" onClick={() => setPayState(i, { bounced: true })}>Bounced</button></>}</>}
                {y.bounced && <Badge s="Bounced" />}</div>
            ))}
            {allocs.map((a) => <div key={a.id} className="row small"><span className="grow">Payment <button className="link" onClick={() => open({ s: 'VPaymentView', p: { id: a.id } })}>{a.no}</button></span><span>{pkr(a.alloc.filter((z) => z.purchaseId === x.id).reduce((s, z) => s + z.amount, 0))}</span></div>)}
          </div>
          {x.status === 'waiting' && (can(user, 'approvePO') ? <button className="btn good" onClick={approve}>Approve purchase order</button> : <div className="note warn">Waiting for Admin approval.</div>)}
          {(x.status === 'ordered' || x.status === 'partial') && can(user, 'purchase') && !recv && <button className="btn good" onClick={() => { setRecv(x.lines.map((l) => String(l.qty - l.recv))); setVbn(x.vendorBillNo); }}>Receive goods</button>}
          {can(user, 'payVendor') && x.status !== 'cancelled' && x.status !== 'waiting' && <button className="btn pri" onClick={() => open({ s: 'PayVendor', p: { vendor: x.vendorId } })}>Pay Vendor</button>}
          {(x.status === 'received' || x.status === 'partial') && can(user, 'purchase') && <button className="btn" onClick={() => open({ s: 'NewPurchaseReturn', p: { purchase: x.id } })}>Return items to vendor</button>}
          {(x.status === 'waiting' || x.status === 'ordered') && x.lines.every((l) => l.recv === 0) && (can(user, 'approvePO') || x.by === user.name) && <button className="btn danger" onClick={() => setCancel(true)}>Cancel order</button>}
        </aside>
      </div>
      {cancel && <Modal title={'Cancel ' + x.no} onClose={() => setCancel(false)}>
        <Field label="Reason (required)"><input className="inp" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
        {clearedSum(x.pays) > 0 && <div className="note warn">An advance of {pkr(clearedSum(x.pays))} was paid. It stays on the vendor's account as advance.</div>}
        <div className="row"><span className="grow" /><button className="btn" onClick={() => setCancel(false)}>Keep</button><button className="btn danger" disabled={!reason.trim()} onClick={doCancel}>Cancel order</button></div>
      </Modal>}
    </div>
  );
}

// ======================= Purchases list =======================
export function Purchases({ p }: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const [q, setQ] = useState(''); const [f, setF] = useState(p.f || 'all');
  const d = useLiveQuery(loadAll, []);
  if (!d) return <div className="page muted">Loading…</div>;
  const t = q.trim().toLowerCase();
  const vn = (id: string) => d.vendors.find((v) => v.id === id)?.name || '';
  const rows = d.purchases.filter((x) => {
    const okF = f === 'all' || (f === 'orders' && ['waiting', 'ordered', 'partial'].includes(x.status)) || (f === 'waiting' && x.status === 'waiting')
      || (f === 'bills' && (x.status === 'received' || x.status === 'partial')) || (f === 'unpaid' && pDue(x, d.vpayments, d.preturns) > 0.5) || (f === 'cancelled' && x.status === 'cancelled');
    return okF && (!t || (x.no + ' ' + vn(x.vendorId) + ' ' + x.vendorBillNo).toLowerCase().includes(t));
  });
  return (
    <div className="page">
      <Head title="Purchases" sub={rows.length + ' records'}>
        {can(user, 'purchase') && <button className="btn" onClick={() => open({ s: 'PurchaseReturns' })}>Returns</button>}
        {can(user, 'payVendor') && <button className="btn" onClick={() => open({ s: 'PayVendor' })}>Pay Vendor</button>}
        {can(user, 'purchase') && <button className="btn pri" onClick={() => open({ s: 'NewPurchase' })}>+ New Purchase</button>}
      </Head>
      <div className="card">
        <input className="inp" placeholder="Search no., vendor or vendor bill no." value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="row">{[['all', 'All'], ['orders', 'Open orders'], ['waiting', 'Waiting approval'], ['bills', 'Goods received'], ['unpaid', 'Unpaid'], ['payments', 'Payments'], ['cancelled', 'Cancelled']].map(([k, l]) => <button key={k} className={'chip' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{l}</button>)}</div>
      </div>
      {f === 'payments' ? (d.vpayments.length ? <VPayTable rows={d.vpayments} d={d} /> : <div className="empty">No vendor payments yet.</div>) : <PurchaseTable rows={rows} d={d} />}
    </div>
  );
}

// ======================= Pay Vendor =======================
export function PayVendor({ p }: { p: Record<string, string> }) {
  const { open, user, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [vendorId, setVendorId] = useState(p.vendor || ''); const [vq, setVq] = useState('');
  const [pays, setPays] = useState<PayLine[]>([]); const [manual, setManual] = useState<Record<string, string> | null>(null); const [note, setNote] = useState(''); const [msg, setMsg] = useState('');
  useEffect(() => { if (d && !pays.length) setPays([emptyPay(d.accounts[0]?.id || '')]); }, [d]); // eslint-disable-line
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'payVendor')) return <div className="page"><div className="note bad">You do not have permission to pay vendors.</div></div>;
  const v = d.vendors.find((x) => x.id === vendorId);
  const cleared = clearedSum(pays);
  const openBills = v ? d.purchases.filter((x) => x.vendorId === v.id && (x.status === 'received' || x.status === 'partial')).sort((a, b) => a.date - b.date).map((x) => ({ x, rest: pDue(x, d.vpayments, d.preturns) })).filter((b) => b.rest > 0.5) : [];
  let left = cleared; const auto: Record<string, number> = {};
  for (const b of openBills) { const a = Math.min(left, b.rest); if (a > 0) { auto[b.x.id] = a; left -= a; } }
  const alloc: Record<string, number> = manual ? Object.fromEntries(Object.entries(manual).map(([k, val]) => [k, num(val)])) : auto;
  const applied = Object.values(alloc).reduce((a, b) => a + b, 0);
  const prev = v ? vendorBalance(v, d.purchases, d.vpayments, d.preturns) : 0;
  const vRes: PickItem[] = vq.trim() ? d.vendors.filter((x) => (x.name + ' ' + x.code + ' ' + x.phone).toLowerCase().includes(vq.trim().toLowerCase())).slice(0, 8)
    .map((x) => { const b = vendorBalance(x, d.purchases, d.vpayments, d.preturns); return { key: x.id, label: x.name, sub: x.code, right: b > 0 ? pkr(b) + ' payable' : '' }; }) : [];
  const save = async () => {
    if (!v) { setMsg('Choose a vendor.'); return; }
    const ps = pays.filter((x) => x.amount > 0); if (!ps.length) { setMsg('Enter the amount paid.'); return; }
    if (applied > cleared + 0.5) { setMsg('Applied to bills is more than the cleared money.'); return; }
    for (const b of openBills) if ((alloc[b.x.id] || 0) > b.rest + 0.5) { setMsg('Too much applied to ' + b.x.no); return; }
    const al: VAlloc[] = Object.entries(alloc).filter(([, a]) => a > 0).map(([purchaseId, amount]) => ({ purchaseId, amount }));
    const r: VPayment = { id: uid(), updatedAt: 0, no: await nextNo('VP'), date: Date.now(), vendorId: v.id, pays: ps, alloc: al, note: note.trim(), by: user.name };
    await put('vpayments', r); await log(user, 'Vendor paid', r.no + ' · ' + v.name + ' · ' + pkr(ps.reduce((a, y) => a + y.amount, 0)), r.id, 'vpay');
    toast('Payment ' + r.no + ' saved'); open({ s: 'VPaymentView', p: { id: r.id } });
  };
  return (
    <div className="page">
      <Head title="Pay Vendor" sub="Money paid to a vendor clears their bills, oldest first" />
      <div className="card">{v ? <div className="row"><div className="grow"><strong style={{ fontSize: 17 }}>{v.name}</strong> <span className="small muted">{v.code}</span><div className="small" style={{ fontWeight: 600, color: 'var(--warn)' }}>Payable now: {pkr(prev)}</div></div><button className="btn sm" onClick={() => { setVendorId(''); setManual(null); }}>Change</button></div>
        : <Picker value={vq} onChange={setVq} results={vRes} onPick={(k) => { setVendorId(k); setVq(''); setManual(null); }} placeholder="Vendor: name, code or phone · ↑ ↓ Enter" ariaLabel="Vendor" autoFocus />}</div>
      {v && <div className="cols">
        <div className="main-col"><div className="card">
          <div className="row"><h2 className="grow">Apply to bills</h2><button className="btn sm" onClick={() => setManual(null)}>Oldest first</button><button className="btn sm" onClick={() => setManual({})}>Clear</button></div>
          {openBills.length === 0 ? <div className="empty">No unpaid bills. Money stays as advance.</div> : (
            <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Bill</th><th>Date</th><th>Vendor bill</th><th className="r">Remaining</th><th className="r">Pay now</th><th>After</th></tr></thead><tbody>
              {openBills.map(({ x, rest }) => { const a = alloc[x.id] || 0; return (
                <tr key={x.id}><td><button className="link" onClick={() => open({ s: 'PurchaseView', p: { id: x.id } })}>{x.no}</button></td><td>{dateText(x.date)}</td><td>{x.vendorBillNo}</td><td className="r">{pkr(rest)}</td>
                  <td className="r"><input className="inp r" style={{ width: 110 }} aria-label={'Pay ' + x.no} value={manual ? (manual[x.id] ?? '') : (a ? String(a) : '')} onChange={(e) => setManual({ ...(manual ?? Object.fromEntries(Object.entries(auto).map(([k, val]) => [k, String(val)]))), [x.id]: e.target.value })} /></td>
                  <td><Badge s={rest - a <= 0.5 ? 'Paid' : a > 0 ? 'Partly paid' : 'Unpaid'} /></td></tr>); })}
            </tbody></table></div>)}
        </div></div>
        <aside className="side-col"><div className="card">
          <PayLinesEditor pays={pays} setPays={setPays} accounts={d.accounts} label="Money paid" />
          <div className="row small"><span className="grow">Applied to bills</span><strong>{pkr(applied)}</strong></div>
          <div className="row small"><span className="grow">Advance (on account)</span><strong>{pkr(Math.max(0, cleared - applied))}</strong></div>
          <div className="row" style={{ fontWeight: 700 }}><span className="grow">Payable after</span><span>{pkr(prev - cleared)}</span></div>
          <Field label="Note"><input className="inp" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          {msg && <div className="note bad">{msg}</div>}
          <button className="btn good lg" onClick={save}>Save payment</button>
        </div></aside>
      </div>}
    </div>
  );
}

export function VPaymentView({ p }: { p: Record<string, string> }) {
  const { open, user, toast, setTitle, settings } = useApp();
  const d = useLiveQuery(loadAll, []);
  const r = d?.vpayments.find((x) => x.id === p.id);
  useEffect(() => { if (r) setTitle('Payment ' + r.no); }, [r?.no]); // eslint-disable-line
  if (!d) return <div className="page muted">Loading…</div>;
  if (!r) return <div className="page"><div className="empty">Payment not found.</div></div>;
  const v = d.vendors.find((x) => x.id === r.vendorId);
  const pno = (id: string) => d.purchases.find((x) => x.id === id)?.no || '?';
  const setState = async (i: number, patch: Partial<PayLine>) => {
    const pays = r.pays.map((x, j) => (j === i ? { ...x, ...patch } : x)); const alloc = [...r.alloc];
    if (patch.cleared) { let left = r.pays[i].amount; const bills = d.purchases.filter((x) => x.vendorId === r.vendorId && (x.status === 'received' || x.status === 'partial')).sort((a, b) => a.date - b.date).map((x) => ({ x, rest: pDue(x, d.vpayments, d.preturns) })).filter((b) => b.rest > 0.5);
      for (const b of bills) { const a = Math.min(left, b.rest); if (a <= 0) break; const ex = alloc.find((y) => y.purchaseId === b.x.id); if (ex) ex.amount += a; else alloc.push({ purchaseId: b.x.id, amount: a }); left -= a; } }
    await put('vpayments', { ...r, pays, alloc }); await log(user, patch.bounced ? 'Cheque bounced' : 'Cheque cleared', r.no, r.id, 'vpay'); toast(patch.bounced ? 'Marked bounced' : 'Cleared and applied');
  };
  return (
    <div className="page">
      <Head title={'Vendor payment ' + r.no} sub={dateText(r.date) + ' · by ' + r.by}>
        {v && <button className="btn" onClick={() => open({ s: 'VendorProfile', p: { id: v.id } })}>Vendor</button>}
        <button className="btn" onClick={() => printDoc({ title: 'Payment Voucher', no: r.no, date: r.date, settings, party: v?.name, cols: ['Account', 'Reference', 'Amount'], rows: r.pays.map((x) => [d.accounts.find((a) => a.id === x.accId)?.name || '', x.ref + (x.chequeDate ? ' cheque ' + x.chequeDate : ''), fmt(x.amount)]), totals: [['Total paid', fmt(r.pays.reduce((a, x) => a + x.amount, 0))]], notes: [r.alloc.length ? 'Against: ' + r.alloc.map((a) => pno(a.purchaseId) + ' (' + fmt(a.amount) + ')').join(', ') : 'On account', r.note].filter(Boolean) })}>Print voucher</button>
      </Head>
      <div className="card">
        <div className="row"><span className="grow">Vendor</span><strong>{v?.name}</strong></div>
        {r.pays.map((x, i) => <div key={i} className="row"><span className="grow">{d.accounts.find((a) => a.id === x.accId)?.name}{x.ref ? ' · ' + x.ref : ''}{x.chequeDate ? ' · cheque ' + x.chequeDate : ''}</span><strong>{pkr(x.amount)}</strong>
          {!x.cleared && !x.bounced && <><Badge s="Pending" />{can(user, 'clearCheque') && <><button className="btn sm" onClick={() => setState(i, { cleared: true })}>Cleared</button><button className="btn sm danger" onClick={() => setState(i, { bounced: true })}>Bounced</button></>}</>}{x.bounced && <Badge s="Bounced" />}</div>)}
        <div className="hr" /><h2>Applied to</h2>
        {r.alloc.length === 0 ? <span className="small muted">On account (advance)</span> : r.alloc.map((a) => <div key={a.purchaseId} className="row"><button className="link grow" style={{ textAlign: 'left' }} onClick={() => open({ s: 'PurchaseView', p: { id: a.purchaseId } })}>{pno(a.purchaseId)}</button><span>{pkr(a.amount)}</span></div>)}
        {r.note && <div className="small">Note: {r.note}</div>}
        {v && <div className="row" style={{ fontWeight: 700 }}><span className="grow">Vendor balance now</span><span>{pkr(vendorBalance(v, d.purchases, d.vpayments, d.preturns))}</span></div>}
        {pendingSum(r.pays) > 0 && <div className="note warn">Pending cheques are not counted until cleared.</div>}
      </div>
    </div>
  );
}

// ======================= Purchase returns =======================
export function PurchaseReturns(_: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const d = useLiveQuery(loadAll, []);
  if (!d) return <div className="page muted">Loading…</div>;
  return (
    <div className="page">
      <Head title="Purchase Returns" sub="Goods sent back to vendors">{can(user, 'purchase') && <button className="btn pri" onClick={() => open({ s: 'NewPurchaseReturn' })}>+ New Return</button>}</Head>
      {d.preturns.length === 0 ? <div className="empty">No returns yet.</div> : <PReturnTable rows={d.preturns} d={d} />}
    </div>
  );
}

export function NewPurchaseReturn({ p }: { p: Record<string, string> }) {
  const { open, user, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [vendorId, setVendorId] = useState(''); const [vq, setVq] = useState(''); const [pid, setPid] = useState(p.purchase || '');
  const [lines, setLines] = useState<(RLine & { max?: number })[]>([]); const [reason, setReason] = useState(''); const [locId, setLocId] = useState(''); const [msg, setMsg] = useState('');
  const [init, setInit] = useState(false);
  useEffect(() => {
    if (!d || init) return; setInit(true);
    setLocId(d.locations[0]?.id || '');
    if (p.purchase) { const x = d.purchases.find((y) => y.id === p.purchase); if (x) { setVendorId(x.vendorId); setLocId(x.locId); loadBill(x.id); } }
  }, [d]); // eslint-disable-line
  const loadBill = (id: string) => {
    const x = d!.purchases.find((y) => y.id === id); setPid(id); if (!x) { setLines([]); return; }
    const done = (itemId: string, unit: string) => d!.preturns.filter((r) => r.purchaseId === id).reduce((a, r) => a + r.lines.filter((l) => l.itemId === itemId && l.unit === unit).reduce((b, l) => b + l.qty, 0), 0);
    setLines(x.lines.filter((l) => l.recv > 0).map((l) => ({ itemId: l.itemId, name: l.name, unit: l.unit, factor: l.factor, qty: 0, rate: l.rate, max: l.recv - done(l.itemId, l.unit) })));
  };
  if (!d) return <div className="page muted">Loading…</div>;
  const v = d.vendors.find((x) => x.id === vendorId);
  const st = stockMap(d.moves.filter((m) => m.locId === locId));
  const total = lines.reduce((a, l) => a + l.qty * l.rate, 0);
  const vRes: PickItem[] = vq.trim() ? d.vendors.filter((x) => (x.name + ' ' + x.code).toLowerCase().includes(vq.trim().toLowerCase())).slice(0, 8).map((x) => ({ key: x.id, label: x.name, sub: x.code })) : [];
  const bills = v ? d.purchases.filter((x) => x.vendorId === v.id && (x.status === 'received' || x.status === 'partial')) : [];
  const save = async () => {
    if (!v) { setMsg('Choose a vendor.'); return; }
    const ls = lines.filter((l) => l.qty > 0); if (!ls.length) { setMsg('Enter quantities to return.'); return; }
    for (const l of ls) { if (l.max !== undefined && l.qty > l.max) { setMsg(l.name + ': more than bought on this bill (' + l.max + ').'); return; } if ((st.get(l.itemId) || 0) < l.qty * l.factor) { setMsg(l.name + ': not enough stock at this location.'); return; } }
    if (!reason.trim()) { setMsg('Write the reason (damaged, wrong item, expired).'); return; }
    const r: PReturn = { id: uid(), updatedAt: 0, no: await nextNo('PR'), date: Date.now(), vendorId: v.id, purchaseId: pid, lines: ls.map(({ max: _m, ...l }) => l), total: ls.reduce((a, l) => a + l.qty * l.rate, 0), locId, reason: reason.trim(), by: user.name };
    await put('preturns', r);
    await putMany('moves', ls.map((l) => ({ id: uid(), updatedAt: 0, itemId: l.itemId, locId, qty: -(l.qty * l.factor), kind: 'preturn' as const, ref: r.id, date: r.date, unit: l.unit })));
    await log(user, 'Purchase return', r.no + ' · ' + v.name + ' · ' + pkr(r.total), r.id, 'preturn');
    toast('Return ' + r.no + ' saved · vendor balance reduced'); open({ s: 'PurchaseReturns' });
  };
  return (
    <div className="page">
      <Head title="Return to Vendor" sub="Stock goes out; the vendor's balance goes down by the return amount">
        <select className="sel" style={{ width: 160 }} value={locId} onChange={(e) => setLocId(e.target.value)} aria-label="From location">{d.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      </Head>
      <div className="card">{v ? <div className="row"><strong className="grow">{v.name}</strong><button className="btn sm" onClick={() => { setVendorId(''); setLines([]); setPid(''); }}>Change</button></div>
        : <Picker value={vq} onChange={setVq} results={vRes} onPick={(k) => { setVendorId(k); setVq(''); }} placeholder="Vendor · ↑ ↓ Enter" ariaLabel="Vendor" autoFocus />}
        {v && <Field label="Against purchase bill (optional)"><select className="sel" value={pid} onChange={(e) => loadBill(e.target.value)}><option value="">No bill – choose items</option>{bills.map((x) => <option key={x.id} value={x.id}>{x.no} · {dateText(x.date)} · {pkr(pBilled(x))}</option>)}</select></Field>}
      </div>
      {v && <div className="card">
        {!pid && <ItemAdder items={d.items} stock={st} onAdd={(it, n) => { const u = it.units[0]; setLines([...lines, { itemId: it.id, name: it.name, unit: u.name, factor: u.factor, qty: n, rate: Math.round(it.cost * u.factor * 100) / 100 }]); }} />}
        {lines.length === 0 ? <div className="empty">{pid ? 'No received items on this bill.' : 'Add items to return.'}</div> : (
          <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Item</th><th>Unit</th>{pid && <th className="r">Can return</th>}<th className="r">Return qty</th><th className="r">Rate</th><th className="r">Amount</th></tr></thead><tbody>
            {lines.map((l, i) => <tr key={i}><td>{l.name}</td><td>{l.unit}</td>{pid && <td className="r">{l.max}</td>}
              <td className="r"><input className="inp r" style={{ width: 80 }} aria-label={'Return ' + l.name} value={l.qty ? String(l.qty) : ''} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: num(e.target.value) } : x)))} /></td>
              <td className="r"><input className="inp r" style={{ width: 90 }} aria-label="Rate" value={String(l.rate)} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, rate: num(e.target.value) } : x)))} /></td><td className="r">{fmt(l.qty * l.rate)}</td></tr>)}
          </tbody></table></div>)}
        <Field label="Reason (required)"><input className="inp" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Damaged, wrong item, expired" /></Field>
        <div className="row"><strong className="grow">Return amount {pkr(total)}</strong>{msg && <span className="note bad">{msg}</span>}<button className="btn good" onClick={save}>Save return</button></div>
      </div>}
    </div>
  );
}
