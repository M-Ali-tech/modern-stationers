import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, alive, put, putMany, uid, type Item, type Unit, type Move } from '../db';
import { log, pkr, fmt, num, stockMap, stockByLoc, mixedQty, dateText, can, nextNo, levelBuckets, levelText } from '../logic';
import { ConvertUnits } from '../units';
import { useApp, Head, Badge, Field, Modal, type Screen } from '../ui';

const MOVE_LABEL: Record<string, string> = { open: 'Opening', sale: 'Sale', cancel: 'Cancelled sale', adjust: 'Adjustment', purchase: 'Purchase', preturn: 'Purchase return', sreturn: 'Sales return', transfer: 'Transfer', count: 'Stock count', wo: 'Work order', convert: 'Units opened' };

export function Items(_: { p: Record<string, string> }) {
  const { open, user } = useApp();
  const [q, setQ] = useState(''); const [cat, setCat] = useState(''); const [low, setLow] = useState(false);
  const d = useLiveQuery(async () => ({ items: alive(await db.items.toArray()), moves: alive(await db.moves.toArray()) }), []);
  if (!d) return <div className="page muted">Loading…</div>;
  const st = stockMap(d.moves);
  const cats = [...new Set(d.items.map((i) => i.category).filter(Boolean))].sort();
  const t = q.trim().toLowerCase();
  const rows = d.items.filter((i) => (!t || (i.name + ' ' + i.code + ' ' + i.barcode).toLowerCase().includes(t)) && (!cat || i.category === cat) && (!low || (st.get(i.id) || 0) <= i.reorder))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="page">
      <Head title="Items" sub={d.items.length + ' items'}>{can(user, 'manageItems') && <button className="btn pri" onClick={() => open({ s: 'ItemForm' })}>+ New Item</button>}</Head>
      <div className="card">
        <input className="inp" placeholder="Search name, code or barcode" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="row">
          <select className="sel" style={{ width: 200 }} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
          <button className={'chip' + (low ? ' on' : '')} onClick={() => setLow(!low)}>Low stock only</button>
        </div>
      </div>
      {rows.length === 0 ? <div className="empty">No items found.</div> : (
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Code</th><th>Item</th><th>Category</th><th>Units</th><th className="r">Price</th><th className="r">In stock</th></tr></thead><tbody>
          {rows.map((i) => { const s = st.get(i.id) || 0; return (
            <tr key={i.id} className="click" onClick={() => open({ s: 'ItemProfile', p: { id: i.id } })}>
              <td className="mono">{i.code}</td><td><button className="link">{i.name}</button>{!i.active && <> <Badge s="Inactive" /></>}</td><td>{i.category}</td>
              <td className="small">{i.units.map((u) => u.name + (u.factor > 1 ? ' (' + u.factor + ')' : '')).join(' · ')}</td>
              <td className="r">{pkr(i.units[0]?.retail || 0)}</td>
              <td className="r" style={{ color: s <= i.reorder ? 'var(--bad)' : undefined, fontWeight: 600 }}>{mixedQty(i, s)}</td>
            </tr>); })}
        </tbody></table></div>
      )}
    </div>
  );
}

const blankUnit = (): Unit => ({ name: 'Piece', factor: 1, retail: 0, wholesale: 0, min: 0 });

export function ItemForm({ p }: { p: Record<string, string> }) {
  const { open, toast, user, setTitle } = useApp();
  const locs = useLiveQuery(async () => alive(await db.locations.toArray()), []);
  const all = useLiveQuery(async () => alive(await db.items.toArray()), []);
  const cats = useMemo(() => [...new Set((all || []).map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [all]);
  const [codeEdit, setCodeEdit] = useState(false); const [newCat, setNewCat] = useState<string | null>(null);
  const [it, setIt] = useState<Item | null>(null);
  const [opening, setOpening] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  useEffect(() => {
    (async () => {
      if (p.id) { const x = await db.items.get(p.id); if (x) { setIt(x); setTitle(x.name); } }
      else { setIt({ id: uid(), updatedAt: 0, code: await nextNo('ITM'), name: '', barcode: '', category: '', units: [blankUnit()], cost: 0, reorder: 0, shelf: '', active: true, quick: false }); setTitle('New Item'); }
    })();
  }, [p.id]); // eslint-disable-line
  if (!it || !locs || !all) return <div className="page muted">Loading…</div>;
  const codeDup = it.code.trim() ? all.find((x) => x.id !== it.id && x.code.trim().toLowerCase() === it.code.trim().toLowerCase()) : undefined;
  const catList = it.category && !cats.includes(it.category) ? [...cats, it.category] : cats;
  const set = (patch: Partial<Item>) => setIt({ ...it, ...patch });
  const setU = (i: number, patch: Partial<Unit>) => set({ units: it.units.map((u, j) => (j === i ? { ...u, ...patch } : u)) });
  const isNew = !p.id;
  const save = async () => {
    if (!it.name.trim()) { setErr('Item name is required.'); return; }
    if (!it.code.trim()) { setErr('Item code is required.'); return; }
    if (codeDup) { setErr('Code ' + it.code.trim() + ' is already used by ' + codeDup.name + '. Use another code.'); return; }
    if (!it.units.length || it.units.some((u) => !u.name.trim() || u.factor <= 0)) { setErr('Each unit needs a name and a size of 1 or more.'); return; }
    if (!it.units.some((u) => u.factor === 1)) { setErr('One unit must have size 1 (the smallest unit).'); return; }
    if (it.barcode) { const dup = (await db.items.where('barcode').equals(it.barcode).toArray()).find((x) => x.id !== it.id && !x.deleted); if (dup) { setErr('Barcode already used by ' + dup.name); return; } }
    await put('items', { ...it, name: it.name.trim(), code: it.code.trim() });
    if (p.id && codeEdit) await log(user, 'Item code changed', it.name + ' · ' + it.code.trim(), it.id, 'item');
    if (isNew) {
      const mv: Move[] = Object.entries(opening).filter(([, v]) => num(v) > 0).map(([locId, v]) => ({ id: uid(), updatedAt: 0, itemId: it.id, locId, qty: num(v), kind: 'open', ref: 'Opening stock', date: Date.now() }));
      await putMany('moves', mv);
    }
    toast('Item saved'); open({ s: 'ItemProfile', p: { id: it.id } });
  };
  return (
    <div className="page">
      <Head title={isNew ? 'New Item' : 'Edit Item'} sub={it.code}><button className="btn" onClick={() => open(isNew ? { s: 'Items' } : { s: 'ItemProfile', p: { id: it.id } })}>Cancel</button><button className="btn pri" onClick={save}>Save</button></Head>
      {err && <div className="note bad">{err}</div>}
      <div className="card">
        <h2>Basic</h2>
        <div className="grid2">
          <Field label="Item name *"><input className="inp" value={it.name} onChange={(e) => set({ name: e.target.value })} autoFocus /></Field>
          <Field label="Code" hint={codeDup ? undefined : codeEdit ? 'Must not match another item' : 'Made by the app · press ✏️ to change'}>
            <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
              <input className="inp mono" value={it.code} readOnly={!codeEdit} tabIndex={codeEdit ? 0 : -1} aria-label="Item code" aria-invalid={!!codeDup}
                style={{ background: codeEdit ? undefined : '#F1F5F9', color: codeEdit ? undefined : 'var(--mute)', borderColor: codeDup ? 'var(--bad)' : undefined, boxShadow: codeDup ? '0 0 0 2px #FECACA' : undefined }}
                onChange={(e) => set({ code: e.target.value.toUpperCase() })} />
              {can(user, 'manageItems') && <button type="button" className="btn sm" title={codeEdit ? 'Done' : 'Edit code'} aria-label={codeEdit ? 'Done editing code' : 'Edit code'} onClick={() => setCodeEdit(!codeEdit)}>{codeEdit ? '✓' : '✏️'}</button>}
            </div>
            {codeDup && <span className="small" style={{ color: 'var(--bad)', fontWeight: 600 }}>Already used by {codeDup.name} ({codeDup.code})</span>}
          </Field>
          <Field label="Barcode"><input className="inp mono" value={it.barcode} onChange={(e) => set({ barcode: e.target.value })} placeholder="Scan or type" /></Field>
          <Field label="Category">
            {newCat === null ? (
              <select className="sel" value={it.category} onChange={(e) => { if (e.target.value === '__new') setNewCat(''); else set({ category: e.target.value }); }} aria-label="Category">
                <option value="">– Choose category –</option>
                {catList.map((c) => <option key={c} value={c}>{c}</option>)}
                <option value="__new">+ Add new category…</option>
              </select>
            ) : (
              <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
                <input className="inp" value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="New category name" autoFocus aria-label="New category name"
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const v = newCat.trim(); const ex = catList.find((c) => c.toLowerCase() === v.toLowerCase()); if (v) set({ category: ex || v }); setNewCat(null); } if (e.key === 'Escape') setNewCat(null); }} />
                <button type="button" className="btn pri sm" disabled={!newCat.trim()} onClick={() => { const v = newCat.trim(); const ex = catList.find((c) => c.toLowerCase() === v.toLowerCase()); set({ category: ex || v }); setNewCat(null); }}>Add</button>
                <button type="button" className="btn sm" onClick={() => setNewCat(null)}>Cancel</button>
              </div>
            )}
          </Field>
          <Field label="Shelf / place"><input className="inp" value={it.shelf} onChange={(e) => set({ shelf: e.target.value })} /></Field>
          <Field label="Reorder level (smallest unit)"><input className="inp r" value={String(it.reorder || '')} onChange={(e) => set({ reorder: num(e.target.value) })} /></Field>
          {can(user, 'seeCost') && <Field label="Cost per smallest unit (PKR)"><input className="inp r" value={String(it.cost || '')} onChange={(e) => set({ cost: num(e.target.value) })} /></Field>}
        </div>
        <div className="row">
          <label className="row small"><input type="checkbox" checked={it.active} onChange={(e) => set({ active: e.target.checked })} /> Active (can be sold)</label>
          <label className="row small"><input type="checkbox" checked={!!it.quick} onChange={(e) => set({ quick: e.target.checked })} /> Show as quick button in Quick Sale</label>
        </div>
        <Field label="Retail counter sells this from" hint="Counter stock = the counter keeps its own stock (pencils, pens, rubbers). Wholesale stock = the counter sells from the main stock (copies, charts, staplers).">
          <select className="sel" style={{ maxWidth: 320 }} value={it.counter ? 'counter' : 'main'} onChange={(e) => set({ counter: e.target.value === 'counter' })}><option value="main">Wholesale stock</option><option value="counter">Counter stock (Retail Counter)</option></select>
        </Field>
      </div>
      <div className="card">
        <h2>Units and prices</h2>
        <span className="small muted">Size = how many smallest units are inside (e.g. Dabbi = 10 Pieces). Min price: sale below this needs a Manager.</span>
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Unit</th><th className="r">Size</th><th className="r">Retail price</th><th className="r">Wholesale price</th><th className="r">Min price</th>{can(user, 'seeCost') && <><th className="r">Cost</th><th className="r">Profit (retail / wholesale)</th></>}<th /></tr></thead><tbody>
          {it.units.map((u, i) => (
            <tr key={i}>
              <td><input className="inp" style={{ minWidth: 100 }} value={u.name} onChange={(e) => setU(i, { name: e.target.value })} aria-label="Unit name" /></td>
              <td><input className="inp r" style={{ width: 80 }} value={String(u.factor || '')} onChange={(e) => setU(i, { factor: num(e.target.value) })} aria-label="Size" /></td>
              <td><input className="inp r" style={{ width: 110 }} value={String(u.retail || '')} onChange={(e) => setU(i, { retail: num(e.target.value) })} aria-label="Retail price" /></td>
              <td><input className="inp r" style={{ width: 110 }} value={String(u.wholesale || '')} onChange={(e) => setU(i, { wholesale: num(e.target.value) })} aria-label="Wholesale price" /></td>
              <td><input className="inp r" style={{ width: 100 }} value={String(u.min || '')} onChange={(e) => setU(i, { min: num(e.target.value) })} aria-label="Min price" /></td>
              {can(user, 'seeCost') && (() => { const c = it.cost * (u.factor || 0); const pr = (x: number) => (x ? fmt(x - c) + (c ? ' (' + Math.round((x - c) / c * 100) + '%)' : '') : '–'); return <><td className="r">{fmt(c)}</td><td className="r small" style={{ color: u.retail && u.retail < c ? 'var(--bad)' : undefined }}>{pr(u.retail)} / {pr(u.wholesale)}</td></>; })()}
              <td>{it.units.length > 1 && <button className="btn danger sm" onClick={() => set({ units: it.units.filter((_, j) => j !== i) })} aria-label="Remove unit">×</button>}</td>
            </tr>
          ))}
        </tbody></table></div>
        <div className="row"><button className="btn sm" onClick={() => set({ units: [...it.units, { name: '', factor: 10, retail: 0, wholesale: 0, min: 0 }] })}>+ Add unit</button>
          {it.units.length > 1 && <button className="btn sm" title="Fill empty prices of smaller units from the biggest unit" onClick={() => { const top = [...it.units].sort((a, b) => b.factor - a.factor)[0]; set({ units: it.units.map((u) => (u === top ? u : { ...u, retail: u.retail || Math.round(top.retail / top.factor * u.factor), wholesale: u.wholesale || Math.round(top.wholesale / top.factor * u.factor) })) }); }}>Fill empty prices from {[...it.units].sort((a, b) => b.factor - a.factor)[0].name || 'top unit'}</button>}
          <span className="small muted">Cost of every unit comes from the cost per smallest unit, so profit is right whichever unit you sell.</span></div>
      </div>
      {isNew && (
        <div className="card">
          <h2>Opening stock (smallest unit)</h2>
          <div className="grid3">{locs.map((l) => <Field key={l.id} label={l.name}><input className="inp r" value={opening[l.id] || ''} onChange={(e) => setOpening({ ...opening, [l.id]: e.target.value })} /></Field>)}</div>
        </div>
      )}
    </div>
  );
}

export function ItemProfile({ p }: { p: Record<string, string> }) {
  const { open, user, setTitle, toast } = useApp();
  const [conv, setConv] = useState(false); const [adj, setAdj] = useState(false); const [aLoc, setALoc] = useState(''); const [aQty, setAQty] = useState(''); const [aWhy, setAWhy] = useState('');
  const d = useLiveQuery(async () => ({
    it: await db.items.get(p.id), locs: alive(await db.locations.toArray()),
    moves: alive(await db.moves.where('itemId').equals(p.id).toArray()),
    sales: alive(await db.sales.toArray()),
    purchases: alive(await db.purchases.toArray()), preturns: alive(await db.preturns.toArray()), sreturns: alive(await db.sreturns.toArray()),
    transfers: alive(await db.transfers.toArray()), counts: alive(await db.counts.toArray()), workorders: alive(await db.workorders.toArray()),
  }), [p.id]);
  useEffect(() => { if (d?.it) setTitle(d.it.name); }, [d?.it?.name]); // eslint-disable-line
  if (!d) return <div className="page muted">Loading…</div>;
  if (!d.it) return <div className="page"><div className="empty">Item not found.</div></div>;
  const it = d.it; const total = d.moves.reduce((a, m) => a + m.qty, 0); const byLoc = stockByLoc(d.moves, it.id);
  const saleById = new Map(d.sales.map((s) => [s.id, s]));
  const docs = new Map<string, { no: string; go: Screen }>();
  d.purchases.forEach((x) => docs.set(x.id, { no: x.no, go: { s: 'PurchaseView', p: { id: x.id } } }));
  d.preturns.forEach((x) => docs.set(x.id, { no: x.no, go: { s: 'PurchaseReturns', p: {} } }));
  d.sreturns.forEach((x) => docs.set(x.id, { no: x.no, go: { s: 'SalesReturns', p: {} } }));
  d.transfers.forEach((x) => docs.set(x.id, { no: x.no, go: { s: 'Transfers', p: {} } }));
  d.counts.forEach((x) => docs.set(x.id, { no: x.no, go: { s: 'StockCount', p: { id: x.id } } }));
  d.workorders.forEach((x) => docs.set(x.id, { no: x.no, go: { s: 'WorkOrders', p: {} } }));
  const mv = [...d.moves].sort((a, b) => b.date - a.date).slice(0, 50);
  return (
    <div className="page">
      <Head title={it.name} sub={it.code + (it.barcode ? ' · ' + it.barcode : '') + (it.category ? ' · ' + it.category : '')}>
        {can(user, 'manageItems') && <button className="btn" onClick={() => open({ s: 'ItemForm', p: { id: it.id } })}>Edit</button>}
        {can(user, 'manageItems') && <button className="btn" onClick={() => { setALoc(d.locs[0]?.id || ''); setAdj(true); }}>Adjust stock</button>}
        {(can(user, 'stock') || can(user, 'counter')) && it.units.length > 1 && <button className="btn" onClick={() => setConv(true)}>Convert units</button>}
        <button className="btn pri" onClick={() => open({ s: 'NewSale' })}>New Sale</button>
      </Head>
      {adj && (
        <Modal title={'Adjust stock · ' + it.name} onClose={() => setAdj(false)}>
          <Field label="Location"><select className="sel" value={aLoc} onChange={(e) => setALoc(e.target.value)}>{d.locs.map((l) => <option key={l.id} value={l.id}>{l.name} (now {mixedQty(it, byLoc.get(l.id) || 0)})</option>)}</select></Field>
          <Field label="Change in smallest unit" hint="+50 adds, −5 removes (damaged, count difference)"><input className="inp r" value={aQty} onChange={(e) => setAQty(e.target.value)} placeholder="+50 or -5" autoFocus /></Field>
          <Field label="Reason (required)"><input className="inp" value={aWhy} onChange={(e) => setAWhy(e.target.value)} placeholder="Stock received, damaged, count difference" /></Field>
          <div className="row"><span className="grow" /><button className="btn" onClick={() => setAdj(false)}>Cancel</button>
            <button className="btn pri" disabled={!num(aQty) || !aWhy.trim()} onClick={async () => { const q = (aQty.trim().startsWith('-') || aQty.trim().startsWith('−') ? -1 : 1) * Math.abs(num(aQty)); await put('moves', { id: uid(), updatedAt: 0, itemId: it.id, locId: aLoc, qty: q, kind: 'adjust', ref: aWhy.trim() + ' · by ' + user.name, date: Date.now() } as Move); await log(user, 'Stock adjusted', it.name + ' · ' + q + ' · ' + aWhy.trim(), it.id, 'item'); setAdj(false); setAQty(''); setAWhy(''); toast('Stock adjusted'); }}>Save</button></div>
        </Modal>
      )}
      {conv && <ConvertUnits it={it} moves={d.moves} locs={d.locs} user={user} onClose={() => setConv(false)} onDone={(t) => { setConv(false); toast('Converted · ' + t); }} />}
      <div className="grid4">
        <div className="stat"><span className="k">In stock</span><span className="v" style={{ color: total <= it.reorder ? 'var(--bad)' : undefined }}>{mixedQty(it, total)}</span><span className="small muted">{fmt(total)} smallest units</span></div>
        <div className="stat"><span className="k">Reorder level</span><span className="v">{fmt(it.reorder)}</span></div>
        <div className="stat"><span className="k">Retail</span><span className="v">{pkr(it.units[0]?.retail || 0)}</span><span className="small muted">per {it.units[0]?.name}</span></div>
        {can(user, 'seeCost') ? <div className="stat"><span className="k">Cost</span><span className="v">{pkr(it.cost)}</span></div> : <div className="stat"><span className="k">Shelf</span><span className="v">{it.shelf || '–'}</span></div>}
      </div>
      <div className="cols">
        <div className="main-col">
          <div className="card"><h2>Stock movements</h2>
            {mv.length === 0 ? <div className="empty">No movements yet.</div> : (
              <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th>Location</th><th className="r">Qty</th></tr></thead><tbody>
                {mv.map((m) => { const s = saleById.get(m.ref); return (
                  <tr key={m.id}><td>{dateText(m.date)}</td><td><Badge s={MOVE_LABEL[m.kind] || m.kind} /></td>
                    <td>{s ? <button className="link" onClick={() => open({ s: 'SaleView', p: { id: s.id } })}>{s.no}</button> : docs.get(m.ref) ? <button className="link" onClick={() => open(docs.get(m.ref)!.go)}>{docs.get(m.ref)!.no}</button> : m.ref}</td>
                    <td>{d.locs.find((l) => l.id === m.locId)?.name}</td><td className="r" style={{ color: m.qty < 0 ? 'var(--bad)' : 'var(--good)' }}>{m.qty > 0 ? '+' : ''}{fmt(m.qty)}</td></tr>); })}
              </tbody></table></div>
            )}
          </div>
        </div>
        <div className="side-col">
          <div className="card"><h2>By location</h2>{d.locs.map((l) => <div key={l.id} className="row" style={{ alignItems: 'flex-start' }}><span className="grow">{l.name}{it.counter && l.id === 'loc-counter' ? ' · sells here' : ''}</span><span style={{ textAlign: 'right' }}><strong>{levelText(it, levelBuckets(it, d.moves, l.id))}</strong><div className="small muted">{fmt(byLoc.get(l.id) || 0)} {[...it.units].sort((a, b) => a.factor - b.factor)[0]?.name}</div></span></div>)}
            {it.units.length > 1 && <span className="small muted">Shows packed and loose stock. Opened packets are counted as loose.</span>}</div>
          <div className="card"><h2>Units</h2>{it.units.map((u) => <div key={u.name} className="row small"><span className="grow">{u.name}{u.factor > 1 ? ' = ' + u.factor : ''}</span><span>R {fmt(u.retail)} · W {fmt(u.wholesale)}</span></div>)}</div>
        </div>
      </div>
    </div>
  );
}
