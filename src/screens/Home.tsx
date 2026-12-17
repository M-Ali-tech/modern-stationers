import { useLiveQuery } from 'dexie-react-hooks';
import { loadAll, pkr, startOfDay, customerBalance, vendorBalance, accountBalance, stockMap, billStatus, dateText, can } from '../logic';
import { useApp, Head, Stat, Badge, Icon, ICONS } from '../ui';
import { loadDemoData } from '../seed';

export default function Home(_: { p: Record<string, string> }) {
  const { user, open, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  if (!d) return <div className="page muted">Loading…</div>;
  const today = startOfDay();
  const todays = d.sales.filter((s) => s.status === 'done' && s.date >= today);
  const salesToday = todays.reduce((a, s) => a + s.total, 0);
  const cashIn = new Map<string, number>();
  for (const s of todays) for (const p of s.pays) if (p.cleared) cashIn.set(p.accId, (cashIn.get(p.accId) || 0) + p.amount);
  for (const r of d.receipts.filter((r) => r.date >= today)) for (const p of r.pays) if (p.cleared) cashIn.set(p.accId, (cashIn.get(p.accId) || 0) + p.amount);
  const totalIn = [...cashIn.values()].reduce((a, b) => a + b, 0);
  const receivable = d.customers.reduce((a, c) => { const b = customerBalance(c, d.sales, d.receipts, d.sreturns); return a + (b > 0 ? b : 0); }, 0);
  const payable = d.vendors.reduce((a, v) => { const b = vendorBalance(v, d.purchases, d.vpayments, d.preturns); return a + (b > 0 ? b : 0); }, 0);
  const waitingPO = d.purchases.filter((x) => x.status === 'waiting');
  const openPO = d.purchases.filter((x) => x.status === 'ordered' || x.status === 'partial');
  const st = stockMap(d.moves);
  const low = d.items.filter((i) => i.active && (st.get(i.id) || 0) <= i.reorder).length;
  const drafts = d.sales.filter((s) => s.status === 'draft');
  const pendingCheques = [...d.sales.flatMap((s) => (s.status === 'done' ? s.pays : [])), ...d.receipts.flatMap((r) => r.pays), ...d.purchases.flatMap((x) => (x.status !== 'cancelled' ? x.pays : [])), ...d.vpayments.flatMap((x) => x.pays)].filter((p) => !p.cleared && !p.bounced && p.amount > 0);
  const recent = d.sales.filter((s) => s.status !== 'quote').sort((a, b) => b.date - a.date).slice(0, 8);
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const empty = d.items.length === 0 && d.customers.length === 0;
  const quick: [string, () => void, boolean][] = [
    ['New Sale', () => open({ s: 'NewSale' }), true],
    ['Quick Sale (POS)', () => open({ s: 'QuickSale' }), true],
    ['Receive Payment', () => open({ s: 'ReceivePayment' }), can(user, 'receive')],
    ['New Customer', () => open({ s: 'CustomerForm' }), can(user, 'manageCustomers')],
    ['New Vendor', () => open({ s: 'VendorForm' }), can(user, 'purchase')],
    ['New Purchase', () => open({ s: 'NewPurchase' }), can(user, 'purchase')],
    ['New Item', () => open({ s: 'ItemForm' }), can(user, 'manageItems')],
  ];
  return (
    <div className="page">
      <Head title={hello + ', ' + user.name.split(' ')[0]} sub={user.roles.join(' + ') + ' · ' + dateText(Date.now())} />
      <div className="row">
        {quick.filter((q) => q[2]).map(([t, f], i) => <button key={t} className={'btn' + (i === 0 ? ' pri' : '')} onClick={f}>+ {t}</button>)}
      </div>
      {empty && (
        <div className="card">
          <h2>Getting started</h2>
          <p className="small" style={{ margin: 0 }}>No items or customers yet. Add your own, or load practice data (dummy names) to try the app.</p>
          <div className="row">
            <button className="btn" onClick={() => open({ s: 'ItemForm' })}>Add first item</button>
            {can(user, 'settings') && <button className="btn" onClick={async () => { await loadDemoData(); toast('Practice data loaded'); }}>Load practice data</button>}
          </div>
        </div>
      )}
      <div className="grid4">
        <Stat k="Sales today" v={pkr(salesToday)} note={todays.length + ' bills'} />
        <Stat k="Received today" v={pkr(totalIn)} note={[...cashIn.entries()].map(([k, v]) => (d.accounts.find((a) => a.id === k)?.name || '?') + ' ' + pkr(v)).join(' · ') || 'Nothing yet'} />
        <Stat k="Customer credit" v={pkr(receivable)} color="var(--warn)" note="Total receivable" />
        <Stat k="Low stock" v={low + ' items'} color={low ? 'var(--bad)' : undefined} note="At or below reorder level" />
      </div>
      {(can(user, 'payVendor') || can(user, 'cash')) && <div className="grid4">
        {can(user, 'payVendor') && <Stat k="Vendor payable" v={pkr(payable)} note={openPO.length + ' open purchase orders'} />}
        {can(user, 'cash') && d.accounts.slice(0, 3).map((a) => <Stat key={a.id} k={a.name} v={pkr(accountBalance(a, d))} note="Balance now" />)}
      </div>}
      {(drafts.length > 0 || pendingCheques.length > 0 || waitingPO.length > 0 || low > 0) && (
        <div className="card">
          <h2>Needs attention</h2>
          {drafts.length > 0 && <div className="row"><Badge s="Draft" /><span className="grow small">{drafts.length} bills saved but not completed{drafts.some((x) => x.needsApproval) ? ' (some need Manager approval)' : ''}</span><button className="btn sm" onClick={() => open({ s: 'Sales', p: { f: 'draft' } })}>Open</button></div>}
          {pendingCheques.length > 0 && <div className="row"><Badge s="Cheque pending" /><span className="grow small">{pendingCheques.length} cheques not cleared yet · {pkr(pendingCheques.reduce((a, p) => a + p.amount, 0))}</span><button className="btn sm" onClick={() => open(can(user, 'clearCheque') ? { s: 'CashBank', p: { tab: 'Cheques' } } : { s: 'Sales', p: { f: 'cheque' } })}>Open</button></div>}
          {waitingPO.length > 0 && <div className="row"><Badge s="Needs approval" /><span className="grow small">{waitingPO.length} purchase orders waiting for Admin approval</span><button className="btn sm" onClick={() => open({ s: 'Purchases', p: { f: 'waiting' } })}>Open</button></div>}
          {low > 0 && <div className="row"><Badge s="Low stock" /><span className="grow small">{low} items at or below reorder level</span><button className="btn sm" onClick={() => open({ s: 'Reorder' })}>Reorder list</button></div>}
        </div>
      )}
      <div className="card">
        <div className="row"><h2 className="grow">Recent bills</h2><button className="btn sm" onClick={() => open({ s: 'Sales' })}>All sales</button></div>
        {recent.length === 0 ? <div className="empty">No bills yet.</div> : (
          <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Bill</th><th>Customer</th><th>Date</th><th className="r">Amount</th><th>Status</th></tr></thead><tbody>
            {recent.map((s) => (
              <tr key={s.id} className="click" onClick={() => open({ s: 'SaleView', p: { id: s.id } })}>
                <td><button className="link">{s.no}</button></td>
                <td>{s.customerId ? d.customers.find((c) => c.id === s.customerId)?.name : (s.walkinName || 'Walk-in')}</td>
                <td>{dateText(s.date)}</td><td className="r">{pkr(s.total)}</td><td><Badge s={billStatus(s, d.receipts)} /></td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </div>
      <div className="grid3">
        {([['Customers', 'Customers', ICONS.users], ['Items', 'Items', ICONS.box], ['Sales', 'Sales List', ICONS.list], ['Purchases', 'Purchases', ICONS.doc], ['CashBank', 'Cash & Bank', ICONS.list], ['Modules', 'All Modules', ICONS.home]] as const).map(([s, t, ic]) => (
          <button key={s} className="card" style={{ cursor: 'pointer', textAlign: 'left', flexDirection: 'row', alignItems: 'center' }} onClick={() => open({ s })}>
            <Icon d={ic} color="var(--accent)" /><strong>{t}</strong>
          </button>
        ))}
      </div>
      <p className="small muted" style={{ margin: 0 }}>Cash shown is cleared money only. Pending cheques: {pkr(pendingCheques.reduce((a, p) => a + p.amount, 0))}.</p>
    </div>
  );
}
