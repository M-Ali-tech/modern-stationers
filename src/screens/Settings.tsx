import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, alive, put, uid, local, ROLES, SYNC_TABLES, type Settings as S, type Account, type Location, type User, type Role } from '../db';
import { hashPass, can, deviceCode, log } from '../logic';
import { getConfig, saveConfig, syncNow, onStatus, type SyncStatus } from '../sync';
import { useApp, Head, Field, Badge, Modal } from '../ui';

export function Settings(_: { p: Record<string, string> }) {
  const { user, settings, toast, open } = useApp();
  const accounts = useLiveQuery(async () => alive(await db.accounts.toArray()).sort((a, b) => a.name.localeCompare(b.name)), []);
  const locs = useLiveQuery(async () => alive(await db.locations.toArray()), []);
  const [s, setS] = useState<S>(settings);
  const [dev, setDev] = useState(deviceCode());
  const cfg = getConfig();
  const [sb, setSb] = useState({ url: cfg?.url || '', key: cfg?.key || '', email: cfg?.email || '', password: cfg?.password || '' });
  const [st, setSt] = useState<SyncStatus | null>(null);
  useEffect(() => onStatus(setSt), []);
  if (!can(user, 'settings')) return <div className="page"><div className="note bad">Only Admin can open Settings.</div></div>;
  if (!accounts || !locs) return <div className="page muted">Loading…</div>;
  const saveCompany = async () => { await put('settings', s); local.set('device', dev); await log(user, 'Settings changed', 'Company / stock / cost settings'); toast('Settings saved'); };
  const exportData = async () => {
    const out: Record<string, unknown[]> = {};
    for (const t of SYNC_TABLES) out[t] = await (db as unknown as Record<string, { toArray: () => Promise<unknown[]> }>)[t].toArray();
    const blob = new Blob([JSON.stringify({ app: 'modern-stationers', at: new Date().toISOString(), data: out })], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'backup-' + new Date().toISOString().slice(0, 10) + '.json'; a.click();
  };
  const importData = async (f: File) => {
    const j = JSON.parse(await f.text()) as { app: string; data: Record<string, { id: string }[]> };
    if (j.app !== 'modern-stationers') { toast('Not a backup of this app'); return; }
    if (!window.confirm('Restore this backup? Records with the same id will be replaced.')) return;
    for (const t of SYNC_TABLES) { const rows = j.data[t] || []; await (db as unknown as Record<string, { bulkPut: (r: unknown[]) => Promise<unknown> }>)[t].bulkPut(rows); await db.outbox.bulkAdd(rows.map((r) => ({ tbl: t, id: r.id }))); }
    toast('Backup restored');
  };
  return (
    <div className="page">
      <Head title="Settings" sub="Admin only"><button className="btn" onClick={() => open({ s: 'Users' })}>Users & Roles</button></Head>
      <div className="card"><h2>Company and bill</h2>
        <div className="grid2">
          <Field label="Company name"><input className="inp" value={s.company} onChange={(e) => setS({ ...s, company: e.target.value })} /></Field>
          <Field label="Phone on bill"><input className="inp" inputMode="numeric" maxLength={15} value={s.phone} onChange={(e) => setS({ ...s, phone: e.target.value.replace(/\D/g, '') })} /></Field>
          <Field label="Address on bill"><input className="inp" value={s.address} onChange={(e) => setS({ ...s, address: e.target.value })} /></Field>
          <Field label="Bill footer"><input className="inp" value={s.footer} onChange={(e) => setS({ ...s, footer: e.target.value })} /></Field>
          <Field label="Theme colour"><div className="row">{['#1E4FA8', '#0F766E', '#15803D', '#9F1239', '#334155'].map((c) => <button key={c} onClick={() => setS({ ...s, accent: c })} aria-label={'Colour ' + c} style={{ width: 32, height: 32, borderRadius: '50%', border: '3px solid ' + (s.accent === c ? '#0F172A' : '#fff'), background: c, cursor: 'pointer', boxShadow: '0 0 0 1px #CBD5E1' }} />)}</div></Field>
          <Field label="Selling more than stock"><select className="sel" value={s.negativeStock} onChange={(e) => setS({ ...s, negativeStock: e.target.value as S['negativeStock'] })}><option value="block">Block</option><option value="warn">Warn but allow</option><option value="allow">Allow</option></select></Field>
          <Field label="Item cost method"><select className="sel" value={s.costMethod || 'average'} onChange={(e) => setS({ ...s, costMethod: e.target.value as 'average' | 'last' })}><option value="average">Average cost</option><option value="last">Last purchase cost</option></select></Field>
          <Field label="Purchase order approval above (PKR)" hint="Non-Admin POs above this wait for Admin"><input className="inp r" value={String(s.poLimit || '')} onChange={(e) => setS({ ...s, poLimit: Number(e.target.value.replace(/[^0-9]/g, '')) || 0 })} /></Field>
          <Field label="This device code" hint="Goes into bill numbers (INV-A-00001) so two counters never clash. Different on every device."><input className="inp mono" value={dev} onChange={(e) => setDev(e.target.value.toUpperCase().slice(0, 3))} /></Field>
        </div>
        <div><button className="btn pri" onClick={saveCompany}>Save</button></div>
      </div>
      <div className="card"><h2>Retail counter</h2>
        <span className="small muted">The counter's own stock place, its own galla, and how much udhaar a counter bill can give without a Manager.</span>
        <div className="grid3">
          <Field label="Counter stock location"><select className="sel" value={s.counterLocId || 'loc-counter'} onChange={(e) => setS({ ...s, counterLocId: e.target.value })}>{(locs || []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Counter galla (cash account)"><select className="sel" value={s.counterAccId || 'acc-counter'} onChange={(e) => setS({ ...s, counterAccId: e.target.value })}>{(accounts || []).filter((x) => x.kind === 'cash').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          <Field label="Udhaar limit per bill (PKR)" hint="Above this a Manager must approve. 0 = no limit"><input className="inp r" value={String(s.counterCredit ?? 5000)} onChange={(e) => setS({ ...s, counterCredit: Number(e.target.value.replace(/[^0-9]/g, '')) || 0 })} /></Field>
        </div>
        <div><button className="btn pri" onClick={saveCompany}>Save</button></div>
      </div>
      <EditList title="Payment accounts" rows={accounts} kinds={['cash', 'bank', 'wallet']} onSave={(r) => put('accounts', r as Account)} make={() => ({ id: uid(), updatedAt: 0, name: '', kind: 'bank', active: true } as Account)} />
      <EditList title="Locations (shop, godowns)" rows={locs} onSave={(r) => put('locations', r as Location)} make={() => ({ id: uid(), updatedAt: 0, name: '' } as Location)} />
      <div className="card"><h2>Sync between devices (Supabase)</h2>
        <span className="small muted">Leave empty to keep data on this device only. See README for the 5-minute setup. All devices must use the same values.</span>
        <div className="grid2">
          <Field label="Project URL"><input className="inp" value={sb.url} onChange={(e) => setSb({ ...sb, url: e.target.value.trim() })} placeholder="https://xxxx.supabase.co" /></Field>
          <Field label="Anon public key"><input className="inp" value={sb.key} onChange={(e) => setSb({ ...sb, key: e.target.value.trim() })} /></Field>
          <Field label="Shop account email"><input className="inp" value={sb.email} onChange={(e) => setSb({ ...sb, email: e.target.value.trim() })} /></Field>
          <Field label="Shop account password"><input className="inp" type="password" value={sb.password} onChange={(e) => setSb({ ...sb, password: e.target.value })} /></Field>
        </div>
        <div className="row"><button className="btn pri" onClick={() => { saveConfig(sb.url && sb.key ? sb : null); toast('Sync settings saved'); }}>Save and sync</button><button className="btn" onClick={() => void syncNow()}>Sync now</button>
          {st && st.state !== 'error' && <Badge s={st.state === 'local' ? 'Not set up' : st.state === 'online' ? 'Synced' : st.state} />}</div>
        {st?.state === 'error' && <div className="note bad"><strong>Sync problem:</strong> {st.error}</div>}
        {st?.state === 'online' && <div className="small muted">Last sync {new Date(st.last).toLocaleString()} · {st.pending} changes waiting</div>}
      </div>
      <div className="card"><h2>Backup</h2>
        <span className="small muted">Download all data as one file. Keep it safe: it has customer accounts.</span>
        <div className="row"><button className="btn" onClick={exportData}>Download backup</button><label className="btn">Restore backup<input type="file" accept="application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importData(f); }} /></label></div>
      </div>
    </div>
  );
}

function EditList({ title, rows, kinds, onSave, make }: { title: string; rows: (Account | Location)[]; kinds?: string[]; onSave: (r: Account | Location) => Promise<unknown>; make: () => Account | Location }) {
  const [edit, setEdit] = useState<Record<string, Account | Location>>({});
  const all = [...rows, ...Object.values(edit).filter((e) => !rows.some((r) => r.id === e.id))];
  return (
    <div className="card"><h2>{title}</h2>
      <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Name</th>{kinds && <th>Type</th>}<th>{kinds ? 'Active' : 'Default'}</th><th /></tr></thead><tbody>
        {all.map((r0) => { const r = edit[r0.id] || r0; const dirty = !!edit[r0.id]; const set = (patch: Partial<Account & Location>) => setEdit({ ...edit, [r.id]: { ...r, ...patch } as Account | Location }); return (
          <tr key={r.id}>
            <td><input className="inp" value={r.name} onChange={(e) => set({ name: e.target.value })} aria-label="Name" /></td>
            {kinds && <td><select className="sel" value={(r as Account).kind} onChange={(e) => set({ kind: e.target.value as Account['kind'] })} aria-label="Type">{kinds.map((k) => <option key={k} value={k}>{k}</option>)}</select></td>}
            <td>{kinds ? <input type="checkbox" checked={(r as Account).active} onChange={(e) => set({ active: e.target.checked })} aria-label="Active" /> : <input type="radio" name={title} checked={!!(r as Location).isDefault} onChange={async () => { for (const x of rows as Location[]) if (x.isDefault && x.id !== r.id) await onSave({ ...x, isDefault: false }); set({ isDefault: true }); }} aria-label="Default" />}</td>
            <td>{dirty && <button className="btn pri sm" disabled={!r.name.trim()} onClick={async () => { await onSave(r); const n = { ...edit }; delete n[r.id]; setEdit(n); }}>Save</button>}</td>
          </tr>); })}
      </tbody></table></div>
      <div><button className="btn sm" onClick={() => { const n = make(); setEdit({ ...edit, [n.id]: n }); }}>+ Add</button></div>
    </div>
  );
}

export function Users(_: { p: Record<string, string> }) {
  const { user, toast } = useApp();
  const users = useLiveQuery(async () => alive(await db.users.toArray()), []);
  const [ed, setEd] = useState<(User & { newPass?: string }) | null>(null); const [err, setErr] = useState('');
  if (!can(user, 'users')) return <div className="page"><div className="note bad">Only Admin can manage users.</div></div>;
  if (!users) return <div className="page muted">Loading…</div>;
  const save = async () => {
    if (!ed) return; const name = ed.username.trim().toLowerCase();
    if (!/^[a-z0-9._]{3,}$/.test(name)) { setErr('Username: at least 3 letters/numbers, no spaces.'); return; }
    if (users.some((u) => u.username === name && u.id !== ed.id)) { setErr('Username already taken.'); return; }
    if (!ed.roles.length) { setErr('Choose at least one role.'); return; }
    const isNew = !users.some((u) => u.id === ed.id);
    if (isNew && (!ed.newPass || ed.newPass.length < 6)) { setErr('Password: at least 6 characters.'); return; }
    if (ed.id === user.id && !ed.roles.includes('Admin')) { setErr('You cannot remove your own Admin role.'); return; }
    const { newPass, ...rest } = ed;
    await put('users', { ...rest, username: name, pass: newPass ? hashPass(name, newPass) : rest.pass });
    await log(user, 'User saved', name + ' · ' + ed.roles.join(' + ') + (ed.active ? '' : ' · blocked'), ed.id, 'user'); setEd(null); setErr(''); toast('User saved');
  };
  return (
    <div className="page">
      <Head title="Users & Roles" sub="One person can have several roles"><button className="btn pri" onClick={() => setEd({ id: uid(), updatedAt: 0, username: '', name: '', roles: ['Salesman'], pass: '', active: true, newPass: '' })}>+ New User</button></Head>
      <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Name</th><th>Username</th><th>Roles</th><th>Status</th></tr></thead><tbody>
        {users.map((u) => <tr key={u.id} className="click" onClick={() => setEd({ ...u, newPass: '' })}><td><button className="link">{u.name}</button></td><td className="mono">{u.username}</td><td>{u.roles.join(' + ')}</td><td><Badge s={u.active ? 'Active' : 'Blocked'} /></td></tr>)}
      </tbody></table></div>
      <div className="card small"><h2>What each role can do</h2>
        <div><b>Admin:</b> everything, sees cost, settings, users.</div><div><b>Manager:</b> sell, cancel bills, approve over-limit credit and below-minimum price, items, customers, payments.</div>
        <div><b>Salesman:</b> sell, add customers. Over-limit credit goes for approval.</div><div><b>Cashier:</b> sell, receive payments, clear cheques, retail counter.</div><div><b>Counter:</b> retail counter only: Quick Sale, counter bills, returns, Day Close. Opens straight into Quick Sale.</div><div><b>Storekeeper:</b> items and stock. <b>Purchaser:</b> items, vendors, purchases.</div>
      </div>
      {ed && (
        <Modal title={users.some((u) => u.id === ed.id) ? 'Edit user' : 'New user'} onClose={() => { setEd(null); setErr(''); }}>
          <Field label="Full name"><input className="inp" value={ed.name} onChange={(e) => setEd({ ...ed, name: e.target.value })} autoFocus /></Field>
          <Field label="Username"><input className="inp mono" value={ed.username} onChange={(e) => setEd({ ...ed, username: e.target.value })} /></Field>
          <Field label={users.some((u) => u.id === ed.id) ? 'New password (leave empty to keep)' : 'Password'}><input className="inp" type="password" value={ed.newPass || ''} onChange={(e) => setEd({ ...ed, newPass: e.target.value })} /></Field>
          <span className="lbl">Roles</span>
          <div className="row">{ROLES.map((r: Role) => <label key={r} className="row small"><input type="checkbox" checked={ed.roles.includes(r)} onChange={(e) => setEd({ ...ed, roles: e.target.checked ? [...ed.roles, r] : ed.roles.filter((x) => x !== r) })} /> {r}</label>)}</div>
          <label className="row small"><input type="checkbox" checked={ed.active} onChange={(e) => setEd({ ...ed, active: e.target.checked })} /> Active (can sign in)</label>
          {err && <div className="note bad">{err}</div>}
          <div className="row"><span className="grow" /><button className="btn" onClick={() => setEd(null)}>Cancel</button><button className="btn pri" onClick={save}>Save</button></div>
        </Modal>
      )}
    </div>
  );
}

export function MyAccount(_: { p: Record<string, string> }) {
  const { user, toast, logout } = useApp();
  const [cur, setCur] = useState(''); const [n1, setN1] = useState(''); const [n2, setN2] = useState(''); const [err, setErr] = useState('');
  const save = async () => {
    if (hashPass(user.username, cur) !== user.pass) { setErr('Current password is wrong.'); return; }
    if (n1.length < 6) { setErr('New password: at least 6 characters.'); return; }
    if (n1 !== n2) { setErr('The two new passwords do not match.'); return; }
    await put('users', { ...user, pass: hashPass(user.username, n1) }); setCur(''); setN1(''); setN2(''); setErr(''); toast('Password changed');
  };
  return (
    <div className="page">
      <Head title="My Account" sub={user.name + ' · ' + user.username + ' · ' + user.roles.join(' + ')}><button className="btn danger" onClick={logout}>Sign out</button></Head>
      <div className="card" style={{ maxWidth: 480 }}><h2>Change password</h2>
        <Field label="Current password"><input className="inp" type="password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
        <Field label="New password"><input className="inp" type="password" value={n1} onChange={(e) => setN1(e.target.value)} /></Field>
        <Field label="New password again"><input className="inp" type="password" value={n2} onChange={(e) => setN2(e.target.value)} /></Field>
        {err && <div className="note bad">{err}</div>}
        <div><button className="btn pri" onClick={save}>Change password</button></div>
      </div>
    </div>
  );
}
