import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { put, putMany, uid, type Transfer, type TLine, type StockCount, type CLine, type WorkOrder, type Item, type Move } from '../db';
import { pkr, fmt, num, dateText, can, nextNo, loadAll, stockMap, mixedQty, log } from '../logic';
import { useApp, Head, Badge, Field, Picker, ItemLink, type PickItem } from '../ui';
import { ItemAdder } from '../parts';
import { printDoc } from '../print';

const NoPerm = () => <div className="page"><div className="note bad">You do not have permission for this screen.</div></div>;

// ======================= Transfers =======================
export function Transfers(_: { p: Record<string, string> }) {
  const { open, user, settings } = useApp();
  const d = useLiveQuery(loadAll, []);
  if (!d) return <div className="page muted">Loading…</div>;
  const ln = (id: string) => d.locations.find((l) => l.id === id)?.name || '?';
  return (
    <div className="page">
      <Head title="Stock Transfers" sub="Stock moved between shop and godowns">{can(user, 'stock') && <button className="btn pri" onClick={() => open({ s: 'NewTransfer' })}>+ Transfer Stock</button>}</Head>
      {d.transfers.length === 0 ? <div className="empty">No transfers yet.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>No.</th><th>Date</th><th>From</th><th>To</th><th>Items</th><th>By</th><th /></tr></thead><tbody>
          {d.transfers.map((t) => <tr key={t.id}><td className="mono">{t.no}</td><td>{dateText(t.date)}</td><td>{ln(t.fromLoc)}</td><td>{ln(t.toLoc)}</td><td className="small">{t.lines.map((l, k) => <span key={k}>{k ? ', ' : ''}<ItemLink id={l.itemId}>{l.name}</ItemLink> ×{l.qty} {l.unit}</span>)}</td><td className="small">{t.by}</td>
            <td><button className="btn sm" onClick={() => printDoc({ title: 'Stock Transfer', no: t.no, date: t.date, settings, party: ln(t.fromLoc) + ' → ' + ln(t.toLoc), cols: ['Item', 'Unit', 'Qty'], rows: t.lines.map((l) => [l.name, l.unit, l.qty]), notes: [t.note].filter(Boolean) })}>Print</button></td></tr>)}
        </tbody></table></div>
      )}
    </div>
  );
}

export function NewTransfer(_: { p: Record<string, string> }) {
  const { open, user, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [lines, setLines] = useState<TLine[]>([]); const [note, setNote] = useState(''); const [msg, setMsg] = useState('');
  useEffect(() => { if (d && !from && d.locations.length > 1) { setFrom(d.locations[0].id); setTo(d.locations[1].id); } }, [d]); // eslint-disable-line
  const st = useMemo(() => (d ? stockMap(d.moves.filter((m) => m.locId === from)) : new Map<string, number>()), [d, from]);
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'stock')) return <NoPerm />;
  if (d.locations.length < 2) return <div className="page"><div className="note warn">Add a second location in Settings first.</div></div>;
  const save = async () => {
    if (from === to) { setMsg('From and To must be different.'); return; }
    const ls = lines.filter((l) => l.qty > 0); if (!ls.length) { setMsg('Add items.'); return; }
    for (const l of ls) if ((st.get(l.itemId) || 0) < l.qty * l.factor) { setMsg(l.name + ': not enough stock at ' + d.locations.find((x) => x.id === from)?.name); return; }
    const t: Transfer = { id: uid(), updatedAt: 0, no: await nextNo('TR'), date: Date.now(), fromLoc: from, toLoc: to, lines: ls, note: note.trim(), by: user.name };
    await put('transfers', t);
    const mv: Move[] = ls.flatMap((l) => [
      { id: uid(), updatedAt: 0, itemId: l.itemId, locId: from, qty: -(l.qty * l.factor), kind: 'transfer' as const, ref: t.id, date: t.date, unit: l.unit },
      { id: uid(), updatedAt: 0, itemId: l.itemId, locId: to, qty: l.qty * l.factor, kind: 'transfer' as const, ref: t.id, date: t.date, unit: l.unit },
    ]);
    await putMany('moves', mv); await log(user, 'Stock transfer', t.no + ' · ' + ls.length + ' items', t.id, 'transfer');
    toast('Transfer ' + t.no + ' saved'); open({ s: 'Transfers' });
  };
  return (
    <div className="page">
      <Head title="Transfer Stock" sub="Stock leaves one place and arrives at the other at once" />
      <div className="card"><div className="grid2">
        <Field label="From"><select className="sel" value={from} onChange={(e) => setFrom(e.target.value)}>{d.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
        <Field label="To"><select className="sel" value={to} onChange={(e) => setTo(e.target.value)}>{d.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
      </div></div>
      <div className="card">
        <ItemAdder items={d.items} stock={st} onAdd={(it, n) => { const u = it.units[0]; setLines([...lines, { itemId: it.id, name: it.name, unit: u.name, factor: u.factor, qty: n }]); }} />
        {lines.length === 0 ? <div className="empty">Add the items to move.</div> : (
          <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Item</th><th className="r">At source</th><th>Unit</th><th className="r">Qty</th><th /></tr></thead><tbody>
            {lines.map((l, i) => { const it = d.items.find((x) => x.id === l.itemId)!; const short = (st.get(l.itemId) || 0) < l.qty * l.factor; return (
              <tr key={i}><td>{l.name}</td><td className="r" style={{ color: short ? 'var(--bad)' : undefined }}>{mixedQty(it, st.get(l.itemId) || 0)}</td>
                <td><select className="sel" style={{ width: 100 }} value={l.unit} aria-label="Unit" onChange={(e) => { const u = it.units.find((x) => x.name === e.target.value)!; setLines(lines.map((x, j) => (j === i ? { ...x, unit: u.name, factor: u.factor } : x))); }}>{it.units.map((u) => <option key={u.name}>{u.name}</option>)}</select></td>
                <td className="r"><input className="inp r" style={{ width: 80 }} aria-label="Quantity" value={String(l.qty)} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: num(e.target.value) } : x)))} /></td>
                <td><button className="btn danger sm" aria-label="Remove" onClick={() => setLines(lines.filter((_, j) => j !== i))}>×</button></td></tr>); })}
          </tbody></table></div>)}
        <Field label="Note"><input className="inp" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Vehicle, person carrying" /></Field>
        <div className="row"><span className="grow" />{msg && <span className="note bad">{msg}</span>}<button className="btn good" onClick={save}>Save transfer</button></div>
      </div>
    </div>
  );
}

// ======================= Stock count =======================
export function StockCount({ p }: { p: Record<string, string> }) {
  const { open, user, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [locId, setLocId] = useState(''); const [cat, setCat] = useState(''); const [random, setRandom] = useState(false);
  const [sheet, setSheet] = useState<StockCount | null>(null); const [counted, setCounted] = useState<Record<string, string>>({});
  useEffect(() => { if (d && !locId) setLocId(d.locations[0]?.id || ''); }, [d]); // eslint-disable-line
  useEffect(() => { if (d && p.id) { const c = d.counts.find((x) => x.id === p.id); if (c) { setSheet(c); setCounted(Object.fromEntries(c.lines.filter((l) => l.counted !== null).map((l) => [l.itemId, String(l.counted)]))); } } }, [d, p.id]);
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'stock')) return <NoPerm />;
  const cats = [...new Set(d.items.map((i) => i.category).filter(Boolean))].sort();
  const ln = (id: string) => d.locations.find((l) => l.id === id)?.name || '?';
  const start = async () => {
    const st = stockMap(d.moves.filter((m) => m.locId === locId));
    let its = d.items.filter((i) => i.active && (!cat || i.category === cat));
    if (random) its = [...its].sort(() => Math.random() - 0.5).slice(0, 20);
    const c: StockCount = { id: uid(), updatedAt: 0, no: await nextNo('SC'), date: Date.now(), locId, category: random ? 'Random 20' : cat || 'All items', lines: its.map((i) => ({ itemId: i.id, name: i.name, system: st.get(i.id) || 0, counted: null })), status: 'open', note: '', by: user.name };
    await put('counts', c); setSheet(c); setCounted({});
  };
  if (sheet) {
    const st = stockMap(d.moves.filter((m) => m.locId === sheet.locId));
    const lines: CLine[] = sheet.lines.map((l) => ({ ...l, counted: counted[l.itemId] !== undefined && counted[l.itemId] !== '' ? num(counted[l.itemId]) : null }));
    const diffs = lines.filter((l) => l.counted !== null && l.counted !== (st.get(l.itemId) || 0));
    const saveDraft = async () => { await put('counts', { ...sheet, lines }); toast('Count saved'); };
    const post = async () => {
      const mv: Move[] = diffs.map((l) => ({ id: uid(), updatedAt: 0, itemId: l.itemId, locId: sheet.locId, qty: (l.counted as number) - (st.get(l.itemId) || 0), kind: 'count', ref: sheet.id, date: Date.now() }));
      await putMany('moves', mv); await put('counts', { ...sheet, lines, status: 'posted' });
      await log(user, 'Stock count posted', sheet.no + ' · ' + mv.length + ' differences', sheet.id, 'count'); toast('Stock corrected for ' + mv.length + ' items'); setSheet(null); open({ s: 'StockCount' });
    };
    return (
      <div className="page">
        <Head title={'Stock Count ' + sheet.no} sub={ln(sheet.locId) + ' · ' + sheet.category + ' · ' + dateText(sheet.date)}><Badge s={sheet.status === 'posted' ? 'Posted' : 'Open'} /><button className="btn" onClick={() => { setSheet(null); open({ s: 'StockCount' }); }}>Back</button></Head>
        <span className="small muted">Type what is on the shelf, in the smallest unit. Leave empty if not counted. Posting corrects stock to the counted number.</span>
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Item</th><th className="r">System now</th><th className="r">Counted (smallest)</th><th className="r">Difference</th></tr></thead><tbody>
          {lines.map((l) => { const it = d.items.find((x) => x.id === l.itemId); const sys = st.get(l.itemId) || 0; const diff = l.counted === null ? null : l.counted - sys; return (
            <tr key={l.itemId}><td><ItemLink id={l.itemId}>{l.name}</ItemLink></td><td className="r">{it ? mixedQty(it, sys) : sys}<div className="small muted">{fmt(sys)}</div></td>
              <td className="r">{sheet.status === 'posted' ? (l.counted ?? '–') : <input className="inp r" style={{ width: 100 }} aria-label={'Counted ' + l.name} value={counted[l.itemId] ?? ''} onChange={(e) => setCounted({ ...counted, [l.itemId]: e.target.value })} />}</td>
              <td className="r" style={{ fontWeight: 600, color: diff ? (diff < 0 ? 'var(--bad)' : 'var(--good)') : undefined }}>{diff === null ? '' : diff === 0 ? 'OK' : (diff > 0 ? '+' : '') + fmt(diff)}</td></tr>); })}
        </tbody></table></div>
        {sheet.status === 'open' && <div className="row"><span className="grow small">{diffs.length} differences · {lines.filter((l) => l.counted !== null).length} of {lines.length} counted</span><button className="btn" onClick={saveDraft}>Save and continue later</button><button className="btn good" onClick={post}>Post count</button></div>}
      </div>
    );
  }
  return (
    <div className="page">
      <Head title="Stock Count" sub="Physical count and daily spot check" />
      <div className="card"><h2>Start a count</h2>
        <div className="grid3">
          <Field label="Location"><select className="sel" value={locId} onChange={(e) => setLocId(e.target.value)}>{d.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Category"><select className="sel" value={cat} onChange={(e) => setCat(e.target.value)} disabled={random}><option value="">All items</option>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Daily spot check"><label className="row small"><input type="checkbox" checked={random} onChange={(e) => setRandom(e.target.checked)} /> 20 random items</label></Field>
        </div>
        <div><button className="btn pri" onClick={start}>Start count</button></div>
      </div>
      {d.counts.length === 0 ? <div className="empty">No counts yet.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>No.</th><th>Date</th><th>Location</th><th>Scope</th><th>Status</th><th>By</th></tr></thead><tbody>
          {d.counts.map((c) => <tr key={c.id} className="click" onClick={() => open({ s: 'StockCount', p: { id: c.id } })}><td><button className="link">{c.no}</button></td><td>{dateText(c.date)}</td><td>{ln(c.locId)}</td><td>{c.category}</td><td><Badge s={c.status === 'posted' ? 'Posted' : 'Open'} /></td><td className="small">{c.by}</td></tr>)}
        </tbody></table></div>)}
    </div>
  );
}

// ======================= Reorder =======================
export function Reorder(_: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [sel, setSel] = useState<Record<string, string>>({});
  if (!d) return <div className="page muted">Loading…</div>;
  const st = stockMap(d.moves);
  const lastVendor = (id: string) => { for (const x of d.purchases) if (x.lines.some((l) => l.itemId === id)) return d.vendors.find((v) => v.id === x.vendorId)?.name || ''; return ''; };
  const sold30 = (id: string) => { const from = Date.now() - 30 * 864e5; return -d.moves.filter((m) => m.itemId === id && m.kind === 'sale' && m.date >= from).reduce((a, m) => a + m.qty, 0); };
  const rows = d.items.filter((i) => i.active && (st.get(i.id) || 0) <= i.reorder).map((i) => { const have = st.get(i.id) || 0; return { i, have, sug: Math.max(i.reorder * 2 - have, i.reorder, 1) }; });
  const chosen = Object.entries(sel).filter(([, q]) => num(q) > 0);
  return (
    <div className="page">
      <Head title="Reorder List" sub={rows.length + ' items at or below reorder level'}>
        {can(user, 'purchase') && <button className="btn pri" disabled={!chosen.length} onClick={() => open({ s: 'NewPurchase', p: { items: chosen.map(([id, q]) => id + ':' + num(q)).join(',') } })}>Create purchase ({chosen.length})</button>}
        {can(user, 'stock') && d.locations.length > 1 && <button className="btn" onClick={() => open({ s: 'NewTransfer' })}>Make transfer</button>}
      </Head>
      {rows.length === 0 ? <div className="empty">All items are above their reorder level.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th /><th>Item</th><th className="r">In stock</th><th className="r">Reorder at</th><th className="r">Sold 30 days</th><th>Last vendor</th><th className="r">Order qty (smallest)</th></tr></thead><tbody>
          {rows.map(({ i, have, sug }) => (
            <tr key={i.id}><td><input type="checkbox" aria-label={'Select ' + i.name} checked={sel[i.id] !== undefined} onChange={(e) => { const n = { ...sel }; if (e.target.checked) n[i.id] = String(sug); else delete n[i.id]; setSel(n); }} /></td>
              <td><button className="link" onClick={() => open({ s: 'ItemProfile', p: { id: i.id } })}>{i.name}</button></td><td className="r" style={{ color: 'var(--bad)', fontWeight: 600 }}>{mixedQty(i, have)}</td><td className="r">{fmt(i.reorder)}</td><td className="r">{fmt(sold30(i.id))}</td><td>{lastVendor(i.id)}</td>
              <td className="r"><input className="inp r" style={{ width: 100 }} aria-label={'Order ' + i.name} value={sel[i.id] ?? ''} placeholder={String(sug)} onChange={(e) => setSel({ ...sel, [i.id]: e.target.value })} /></td></tr>
          ))}
        </tbody></table></div>)}
      <span className="small muted">Suggested quantity = twice the reorder level minus stock. Create purchase opens New Purchase with these items in the largest-first unit rounded up.</span>
    </div>
  );
}

// ======================= Bulk price update =======================
export function BulkPrice(_: { p: Record<string, string> }) {
  const { user, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [cat, setCat] = useState(''); const [q, setQ] = useState(''); const [field, setField] = useState<'retail' | 'wholesale' | 'both'>('both');
  const [how, setHow] = useState<'pct' | 'rs'>('pct'); const [val, setVal] = useState(''); const [round, setRound] = useState('1'); const [busy, setBusy] = useState(false);
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'manageItems') || !can(user, 'cancelSale')) return <NoPerm />;
  const cats = [...new Set(d.items.map((i) => i.category).filter(Boolean))].sort();
  const t = q.trim().toLowerCase();
  const its = d.items.filter((i) => (!cat || i.category === cat) && (!t || (i.name + ' ' + i.code).toLowerCase().includes(t)));
  const r = Math.max(1, num(round)); const v = num(val);
  const calc = (x: number) => { if (!x) return x; const n = how === 'pct' ? x * (1 + v / 100) : x + v; return Math.max(0, Math.round(n / r) * r); };
  const newOf = (it: Item) => it.units.map((u) => ({ ...u, retail: field !== 'wholesale' ? calc(u.retail) : u.retail, wholesale: field !== 'retail' ? calc(u.wholesale) : u.wholesale }));
  const apply = async () => {
    if (!v) return; setBusy(true);
    await putMany('items', its.map((it) => ({ ...it, units: newOf(it) })));
    await log(user, 'Bulk price update', its.length + ' items · ' + (how === 'pct' ? v + '%' : 'Rs ' + v) + ' · ' + field + (cat ? ' · ' + cat : ''));
    toast(its.length + ' items updated'); setVal(''); setBusy(false);
  };
  return (
    <div className="page">
      <Head title="Bulk Price Update" sub="Change many prices at once. Check the preview before applying." />
      <div className="card"><div className="grid3">
        <Field label="Category"><select className="sel" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Search"><input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or code" /></Field>
        <Field label="Prices"><select className="sel" value={field} onChange={(e) => setField(e.target.value as 'retail' | 'wholesale' | 'both')}><option value="both">Retail and wholesale</option><option value="retail">Retail only</option><option value="wholesale">Wholesale only</option></select></Field>
        <Field label="Change by"><div className="row" style={{ flexWrap: 'nowrap' }}><input className="inp r" value={val} onChange={(e) => setVal(e.target.value)} placeholder="+5 or -3" /><select className="sel" style={{ width: 90 }} value={how} onChange={(e) => setHow(e.target.value as 'pct' | 'rs')}><option value="pct">%</option><option value="rs">Rs</option></select></div></Field>
        <Field label="Round to nearest (Rs)"><select className="sel" value={round} onChange={(e) => setRound(e.target.value)}>{['1', '5', '10', '50'].map((x) => <option key={x}>{x}</option>)}</select></Field>
      </div></div>
      <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Item</th><th>Unit</th><th className="r">Retail now → new</th><th className="r">Wholesale now → new</th></tr></thead><tbody>
        {its.slice(0, 200).flatMap((it) => { const nu = newOf(it); return it.units.map((u, k) => (
          <tr key={it.id + k}><td>{k === 0 ? <ItemLink id={it.id}>{it.name}</ItemLink> : ''}</td><td>{u.name}</td><td className="r">{fmt(u.retail)}{v ? <> → <b>{fmt(nu[k].retail)}</b></> : ''}</td><td className="r">{fmt(u.wholesale)}{v ? <> → <b>{fmt(nu[k].wholesale)}</b></> : ''}</td></tr>)); })}
      </tbody></table></div>
      <div className="row"><span className="grow small">{its.length} items will change{its.length > 200 ? ' (first 200 shown)' : ''}. Old bills keep their old prices.</span><button className="btn pri" disabled={!v || busy || !its.length} onClick={apply}>Apply to {its.length} items</button></div>
    </div>
  );
}

// ======================= Work orders =======================
export function WorkOrders(_: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const d = useLiveQuery(loadAll, []);
  if (!d) return <div className="page muted">Loading…</div>;
  return (
    <div className="page">
      <Head title="Work Orders" sub="Make one item from others (packing, sets, bundles)">{can(user, 'stock') && <button className="btn pri" onClick={() => open({ s: 'NewWorkOrder' })}>+ New Work Order</button>}</Head>
      {d.workorders.length === 0 ? <div className="empty">No work orders yet.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>No.</th><th>Date</th><th>Made</th><th>Used</th><th>Location</th><th>By</th></tr></thead><tbody>
          {d.workorders.map((w) => { const it = d.items.find((x) => x.id === w.outItemId); return <tr key={w.id}><td className="mono">{w.no}</td><td>{dateText(w.date)}</td><td><b><ItemLink id={w.outItemId}>{w.outName}</ItemLink></b> × {it ? mixedQty(it, w.outQty) : w.outQty}</td><td className="small">{w.comps.map((c, k) => <span key={k}>{k ? ', ' : ''}<ItemLink id={c.itemId}>{c.name}</ItemLink> ×{fmt(c.qty)}</span>)}</td><td>{d.locations.find((l) => l.id === w.locId)?.name}</td><td className="small">{w.by}</td></tr>; })}
        </tbody></table></div>)}
    </div>
  );
}

export function NewWorkOrder(_: { p: Record<string, string> }) {
  const { open, user, toast } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [outId, setOutId] = useState(''); const [oq, setOq] = useState(''); const [outQty, setOutQty] = useState('');
  const [comps, setComps] = useState<{ itemId: string; name: string; qty: number }[]>([]); const [locId, setLocId] = useState(''); const [note, setNote] = useState(''); const [msg, setMsg] = useState('');
  useEffect(() => { if (d && !locId) setLocId(d.locations[0]?.id || ''); }, [d]); // eslint-disable-line
  if (!d) return <div className="page muted">Loading…</div>;
  if (!can(user, 'stock')) return <NoPerm />;
  const st = stockMap(d.moves.filter((m) => m.locId === locId));
  const out = d.items.find((x) => x.id === outId);
  const oRes: PickItem[] = oq.trim() ? d.items.filter((i) => (i.name + ' ' + i.code).toLowerCase().includes(oq.trim().toLowerCase())).slice(0, 8).map((i) => ({ key: i.id, label: i.name, sub: i.code })) : [];
  const cost = comps.reduce((a, c) => a + c.qty * (d.items.find((x) => x.id === c.itemId)?.cost || 0), 0);
  const save = async () => {
    const n = num(outQty);
    if (!out || n <= 0) { setMsg('Choose the item made and how many.'); return; }
    if (!comps.length) { setMsg('Add the items used.'); return; }
    for (const c of comps) if ((st.get(c.itemId) || 0) < c.qty) { setMsg(c.name + ': not enough stock.'); return; }
    const w: WorkOrder = { id: uid(), updatedAt: 0, no: await nextNo('WO'), date: Date.now(), outItemId: out.id, outName: out.name, outQty: n, comps, locId, note: note.trim(), by: user.name };
    await put('workorders', w);
    await putMany('moves', [...comps.map((c) => ({ id: uid(), updatedAt: 0, itemId: c.itemId, locId, qty: -c.qty, kind: 'wo' as const, ref: w.id, date: w.date })), { id: uid(), updatedAt: 0, itemId: out.id, locId, qty: n, kind: 'wo' as const, ref: w.id, date: w.date }]);
    const have = Math.max(0, stockMap(d.moves).get(out.id) || 0); const unit = cost / n;
    await put('items', { ...out, cost: Math.round(((have * out.cost + n * unit) / (have + n)) * 100) / 100 });
    await log(user, 'Work order', w.no + ' · made ' + n + ' ' + out.name, w.id, 'wo'); toast(w.no + ' saved'); open({ s: 'WorkOrders' });
  };
  return (
    <div className="page">
      <Head title="New Work Order" sub="Items used go out of stock; the item made comes in">
        <select className="sel" style={{ width: 160 }} value={locId} onChange={(e) => setLocId(e.target.value)} aria-label="Location">{d.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      </Head>
      <div className="card"><h2>Item made</h2>
        {out ? <div className="row"><strong className="grow">{out.name}</strong><button className="btn sm" onClick={() => setOutId('')}>Change</button></div> : <Picker value={oq} onChange={setOq} results={oRes} onPick={(k) => { setOutId(k); setOq(''); }} placeholder="Item made · ↑ ↓ Enter" ariaLabel="Item made" autoFocus />}
        <Field label={'Quantity made (smallest unit' + (out ? ': ' + [...out.units].sort((a, b) => a.factor - b.factor)[0].name : '') + ')'}><input className="inp r" style={{ maxWidth: 200 }} value={outQty} onChange={(e) => setOutQty(e.target.value)} /></Field>
      </div>
      <div className="card"><h2>Items used (smallest unit, total)</h2>
        <ItemAdder items={d.items} stock={st} onAdd={(it, n) => setComps([...comps, { itemId: it.id, name: it.name, qty: n }])} />
        {comps.length > 0 && <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Item</th><th className="r">In stock</th><th className="r">Qty used</th><th /></tr></thead><tbody>
          {comps.map((c, i) => { const it = d.items.find((x) => x.id === c.itemId)!; return <tr key={i}><td>{c.name}</td><td className="r">{mixedQty(it, st.get(c.itemId) || 0)}</td><td className="r"><input className="inp r" style={{ width: 90 }} aria-label="Qty used" value={String(c.qty)} onChange={(e) => setComps(comps.map((x, j) => (j === i ? { ...x, qty: num(e.target.value) } : x)))} /></td><td><button className="btn danger sm" aria-label="Remove" onClick={() => setComps(comps.filter((_, j) => j !== i))}>×</button></td></tr>; })}
        </tbody></table></div>}
        {can(user, 'seeCost') && <span className="small muted">Cost of items used {pkr(cost)}{num(outQty) > 0 ? ' · ' + pkr(cost / num(outQty)) + ' per unit made' : ''}</span>}
        <Field label="Note"><input className="inp" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="row"><span className="grow" />{msg && <span className="note bad">{msg}</span>}<button className="btn good" onClick={save}>Complete work order</button></div>
      </div>
    </div>
  );
}
