import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, local, type User } from './db';
import { hashPass, timeText, can, counterOnly } from './logic';
import { ensureBasics } from './seed';
import { onStatus, startSync, syncNow, type SyncStatus } from './sync';
import { AppCtx, TITLES, Icon, ICONS, type Ctx, type Device, type Screen, type ScreenName } from './ui';
import Home from './screens/Home';
import { Items, ItemForm, ItemProfile } from './screens/Items';
import { Customers, CustomerForm, CustomerProfile } from './screens/Customers';
import NewSale from './screens/NewSale';
import QuickSale from './screens/QuickSale';
import { Sales, SaleView } from './screens/Sales';
import { ReceivePayment, ReceiptView } from './screens/Payments';
import { Settings, Users, MyAccount } from './screens/Settings';
import { Vendors, VendorForm, VendorProfile, NewPurchase, Purchases, PurchaseView, PayVendor, VPaymentView, PurchaseReturns, NewPurchaseReturn } from './screens/Purchases';
import { Transfers, NewTransfer, StockCount, Reorder, BulkPrice, WorkOrders, NewWorkOrder } from './screens/Inventory';
import { DayClose } from './screens/Counter';
import { Quotations, SalesReturns, NewSalesReturn, CashBank, Reports, ActivityLog, ImportExport, Modules, moduleGroups } from './screens/More';

const SCREENS: Record<ScreenName, (p: { p: Record<string, string> }) => ReactNode> = {
  Home, Items, ItemForm, ItemProfile, Customers, CustomerForm, CustomerProfile, NewSale, QuickSale, Sales, SaleView, ReceivePayment, ReceiptView, Settings, Users, MyAccount,
  Vendors, VendorForm, VendorProfile, NewPurchase, Purchases, PurchaseView, PayVendor, VPaymentView, PurchaseReturns, NewPurchaseReturn,
  Transfers, NewTransfer, StockCount, Reorder, BulkPrice, WorkOrders, NewWorkOrder, Quotations, SalesReturns, NewSalesReturn, CashBank, Reports, ActivityLog, ImportExport, Modules, DayClose,
};

function useDevice(): Device {
  const get = (): Device => (window.innerWidth < 700 ? 'mobile' : window.innerWidth < 1100 ? 'tablet' : 'desktop');
  const [d, setD] = useState<Device>(get);
  useEffect(() => { const f = () => setD(get()); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return d;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState(local.get('session'));
  const device = useDevice();
  useEffect(() => { ensureBasics().then(() => { setReady(true); startSync(); }); }, []);
  const user = useLiveQuery(() => (userId ? db.users.get(userId) : undefined), [userId]);
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  useEffect(() => { if (settings?.accent) document.documentElement.style.setProperty('--accent', settings.accent); }, [settings?.accent]);
  if (!ready || !settings) return <div className="page"><p className="muted">Loading…</p></div>;
  if (!userId || !user || !user.active || user.deleted) {
    return <Login device={device} company={settings.company} onIn={(u) => { local.set('session', u.id); setUserId(u.id); }} />;
  }
  return <Shell key={user.id} user={user} settings={settings} device={device} logout={() => { local.set('session', ''); setUserId(''); }} />;
}

function Login({ onIn, company, device }: { onIn: (u: User) => void; company: string; device: Device }) {
  const [u, setU] = useState(''); const [p, setP] = useState(''); const [err, setErr] = useState(''); const [show, setShow] = useState(false);
  const firstRun = useLiveQuery(async () => { const a = await db.users.where('username').equals('admin').first(); return !!a && a.pass === hashPass('admin', 'admin123'); }, []);
  // practice logins: users whose password is still the demo one (username + 123)
  const demos = useLiveQuery(async () => (await db.users.toArray()).filter((x) => !x.deleted && x.active && x.pass === hashPass(x.username, x.username + '123')).sort((a, b) => (a.username === 'admin' ? -1 : b.username === 'admin' ? 1 : a.name.localeCompare(b.name))), []);
  const go = async () => {
    const name = u.trim().toLowerCase();
    const found = (await db.users.where('username').equals(name).toArray()).find((x) => !x.deleted);
    if (!found || found.pass !== hashPass(name, p)) { setErr('Wrong username or password.'); return; }
    if (!found.active) { setErr('This user is switched off. Ask the Admin.'); return; }
    onIn(found);
  };
  return (
    <div className={'login dev-' + device}>
      <section className="brand">
        <div className="row"><div className="logo" style={{ margin: 0, borderRadius: 14 }}><Icon d={ICONS.doc} color="var(--accent)" /></div><strong style={{ letterSpacing: '0.08em' }}>WHOLESALE · INVENTORY</strong></div>
        <div className="big"><h1>{company}</h1><p style={{ opacity: 0.9, fontSize: 17 }}>Stock, sales and customer accounts for every branch, online and offline.</p></div>
        <div className="big small" style={{ opacity: 0.8 }}>Works offline · syncs when back online · amounts in PKR</div>
      </section>
      <div className="form">
        <form className="box" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <h1 style={{ margin: 0 }}>Sign in</h1>
          <span className="sub">Enter your username and password.</span>
          <label className="lbl">Username<input className="inp" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} autoFocus /></label>
          <label className="lbl">Password<div className="row" style={{ flexWrap: 'nowrap' }}><input className="inp" type={show ? 'text' : 'password'} autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} /><button type="button" className="btn" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></div></label>
          {err && <div className="note bad">{err}</div>}
          <button className="btn pri lg" type="submit">Sign in</button>
          <span className="small muted">App version {__BUILD__}</span>
          {!!demos?.length && (
            <div className="demo-logins">
              <span className="small muted">Practice logins · click to sign in</span>
              <div className="demo-grid">
                {demos.map((x) => <button key={x.id} type="button" className="btn demo" onClick={() => onIn(x)}><b>{x.name}</b><span className="small muted">{x.username} / {x.username}123 · {x.roles.join(' + ')}</span></button>)}
              </div>
              {firstRun && <span className="small muted">Change these passwords in Users & Roles before real use; a changed password hides it here.</span>}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

interface Tab { id: number; s: Screen; title?: string; y?: number; back?: Screen[]; fwd?: Screen[] }
const VIEWERS = new Set<string>(['ItemProfile', 'SaleView', 'PurchaseView', 'CustomerProfile', 'VendorProfile', 'ReceiptView', 'VPaymentView']);
/** after saving one of these forms the result opens in the same tab */
const FORMS = new Set<string>(['ItemForm', 'CustomerForm', 'VendorForm', 'NewPurchase', 'ReceivePayment', 'PayVendor', 'NewSalesReturn', 'NewPurchaseReturn', 'NewTransfer', 'NewWorkOrder', 'NewSale']);
const loadTabs = (uid: string): Tab[] => { try { const t = JSON.parse(local.get('tabs.' + uid, '[]')) as Tab[]; return t.length ? t : [{ id: 1, s: { s: 'Home' } }]; } catch { return [{ id: 1, s: { s: 'Home' } }]; } };

function Shell({ user, settings, device, logout }: { user: User; settings: Ctx['settings']; device: Device; logout: () => void }) {
  const [tabs, setTabs] = useState<Tab[]>(() => (counterOnly(user) ? [{ id: 1, s: { s: 'QuickSale' } }] : loadTabs(user.id)));
  const [cur, setCur] = useState<number>(() => Number(local.get('curTab.' + user.id, '0')) || tabs[0].id);
  const [menu, setMenu] = useState(false);
  const [nav0, setNav0] = useState(false); const [fly, setFly] = useState('');
  const co = counterOnly(user);
  const [sheet, setSheet] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [sync, setSync] = useState<SyncStatus>({ state: 'local', last: 0, pending: 0, error: '' });
  useEffect(() => onStatus(setSync), []);
  useEffect(() => { // keep the focused field on screen when moving with Tab
    const f = (e: FocusEvent) => { const el = e.target as HTMLElement | null; if (el && el.scrollIntoView && el !== document.body) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
    document.addEventListener('focusin', f); return () => document.removeEventListener('focusin', f);
  }, []);
  const active = tabs.find((t) => t.id === cur) || tabs[0];
  useEffect(() => { local.set('tabs.' + user.id, JSON.stringify(tabs.map((t) => ({ id: t.id, s: t.s, title: t.title })))); local.set('curTab.' + user.id, String(active.id)); }, [tabs, active.id, user.id]);
  const toastT = useRef<number | undefined>(undefined);
  const toast = useCallback((m: string) => { setToastMsg(m); window.clearTimeout(toastT.current); toastT.current = window.setTimeout(() => setToastMsg(''), 2600); }, []);
  const keepY = (ts: Tab[]) => ts.map((t) => (t.id === active.id ? { ...t, y: window.scrollY } : t));
  const go = (t: Tab, s: Screen): Tab => (JSON.stringify(t.s) === JSON.stringify(s) ? t : { ...t, s, title: undefined, back: [...(t.back || []), t.s].slice(-30), fwd: [] });
  const open = useCallback((s: Screen) => { setTabs((ts) => ts.map((t) => (t.id === cur ? go(t, s) : t))); setMenu(false); setNav0(false); setSheet(false); window.scrollTo(0, 0); }, [cur]); // eslint-disable-line
  const goBack = () => setTabs((ts) => ts.map((t) => { if (t.id !== active.id || !t.back?.length) return t; const b = [...t.back]; const s = b.pop()!; return { ...t, s, title: undefined, back: b, fwd: [t.s, ...(t.fwd || [])] }; }));
  const goFwd = () => setTabs((ts) => ts.map((t) => { if (t.id !== active.id || !t.fwd?.length) return t; const [s, ...f] = t.fwd; return { ...t, s, title: undefined, back: [...(t.back || []), t.s], fwd: f }; }));
  const openNew = useCallback((s: Screen) => { const id = Math.max(...tabs.map((t) => t.id)) + 1; setTabs((ts) => [...keepY(ts), { id, s }]); setCur(id); setSheet(false); window.scrollTo(0, 0); }, [tabs, active.id]); // eslint-disable-line
  const pick = (t: Tab) => { if (t.id === active.id) { setSheet(false); return; } setTabs(keepY(tabs)); setCur(t.id); setSheet(false); setTimeout(() => window.scrollTo(0, t.y || 0), 20); };
  const close = (t: Tab) => { if (tabs.length < 2) return; const i = tabs.indexOf(t); const rest = tabs.filter((x) => x.id !== t.id); setTabs(rest); if (t.id === active.id) { const n = rest[Math.max(0, i - 1)]; setCur(n.id); setTimeout(() => window.scrollTo(0, n.y || 0), 20); } };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.altKey)) return;
      if (e.altKey && e.key.toLowerCase() === 't') { e.preventDefault(); openNew({ s: 'Home' }); }
      if (e.altKey && e.key.toLowerCase() === 'w') { e.preventDefault(); close(active); }
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); goBack(); }
      if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); goFwd(); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });
  const titleOf = (t: Tab) => t.title || TITLES[t.s.s];
  const makeCtx = (t: Tab): Ctx => ({
    user, settings, device, toast, logout,
    open: (s) => {
      // items, bills, orders, purchases, customers and vendors open in their own tab, so the work you are on stays open
      if (VIEWERS.has(s.s) && !FORMS.has(t.s.s) && !s.p?.same) { const ex = tabs.find((x) => JSON.stringify(x.s) === JSON.stringify(s)); if (ex) { setCur(ex.id); setNav0(false); setMenu(false); } else openNew(s); return; }
      setTabs((ts) => ts.map((x) => (x.id === t.id ? go(x, s) : x))); setMenu(false); setNav0(false); setSheet(false); window.scrollTo(0, 0);
    },
    openNew, setTitle: (title) => setTabs((ts) => ts.map((x) => (x.id === t.id && x.title !== title ? { ...x, title } : x))),
  });
  const ctxs = useMemo(() => new Map<number, Ctx>(), []);
  const getCtx = (t: Tab) => { const c = makeCtx(t); const old = ctxs.get(t.id); if (old && old.user === c.user && old.settings === c.settings && old.device === c.device && old.openNew === c.openNew) return old; ctxs.set(t.id, c); return c; };
  const syncDot = { local: '#94A3B8', online: '#22C55E', offline: '#F59E0B', syncing: '#3B82F6', error: '#EF4444' }[sync.state];
  const syncLabel = { local: 'Local mode', online: 'Online', offline: 'Offline', syncing: 'Syncing…', error: 'Sync problem' }[sync.state];
  const syncText = sync.state === 'local' ? 'Data saved on this device only · set up sync in Settings' : sync.state === 'error' ? sync.error : (sync.pending ? sync.pending + ' changes waiting · ' : 'All changes synced · ') + (sync.last ? 'last sync ' + timeText(sync.last) : '');
  const initials = user.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const mob = device === 'mobile';
  const nav: [ScreenName, string, string][] = [['Home', 'Home', ICONS.home], ['QuickSale', 'Quick Sale', ICONS.bolt], ['NewSale', 'New Sale', ICONS.plus], ['Customers', 'Customers', ICONS.users], ['Items', 'Items', ICONS.box]];
  nav.push(['Modules', device === 'tablet' ? 'All modules' : 'More', ICONS.list]);
  if (device === 'mobile') nav.splice(4, 1);
  return (
    <div className={'shell dev-' + device + (device !== 'desktop' ? ' has-bottombar' : '')}>
      <header className="topbar no-print">
        <div className="navgrp">
          <button className="logo" onClick={() => { setNav0(!nav0); setFly(''); setMenu(false); }} aria-label="Menu" aria-expanded={nav0} title="Menu"><Icon d={ICONS.list} color="var(--accent)" /></button>
          <button className="arrow" onClick={goBack} disabled={!active.back?.length} aria-label="Back" title="Back (Alt+←)">‹</button>
          {!mob && <button className="arrow" onClick={goFwd} disabled={!active.fwd?.length} aria-label="Forward" title="Forward (Alt+→)">›</button>}
          {nav0 && (
            <>
              <div className="menu-bg" onClick={() => setNav0(false)} />
              <div className="leftmenu" role="menu" onMouseLeave={() => setFly('')}>
                <button className="lm-home" onMouseEnter={() => setFly('')} onClick={() => open({ s: co ? 'QuickSale' : 'Home' })}><Icon d={ICONS.home} /> {co ? 'Quick Sale' : 'Home'}</button>
                {moduleGroups(user).map(([g, ic, links]) => { const ok = links.filter((l) => l[2]); if (!ok.length) return null; return (
                  <div key={g} className="lm-row" onMouseEnter={() => setFly(g)}>
                    <button className={'lm-head' + (fly === g ? ' on' : '')} aria-expanded={fly === g} onClick={() => setFly(g)}
                      onKeyDown={(e) => { if (e.key === 'ArrowRight') { setFly(g); setTimeout(() => (document.querySelector('.lm-sub button') as HTMLButtonElement | null)?.focus(), 0); } }}>
                      <Icon d={ic} /><span className="grow">{g}</span><span className="lm-arrow">›</span></button>
                    {fly === g && (
                      <div className="lm-sub" role="menu" aria-label={g}>
                        <div className="lm-h">{g}</div>
                        {ok.map(([s, t, , pp], i) => <button key={i} onClick={() => open({ s, p: pp })} onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'Escape') setFly(''); }}>{t}</button>)}
                      </div>
                    )}
                  </div>); })}
              </div>
            </>
          )}
        </div>
        {!mob && (
          <nav className="tabs" aria-label="Open tabs">
            {tabs.map((t) => (
              <div key={t.id} className={'tab' + (t.id === active.id ? ' on' : '')}>
                <button className="t" onClick={() => pick(t)} title={titleOf(t)}>{titleOf(t)}</button>
                {tabs.length > 1 && <button className="x" onClick={() => close(t)} aria-label="Close tab" title="Close tab (Alt+W)">×</button>}
              </div>
            ))}
            <button className="plus" onClick={() => openNew({ s: 'Home' })} aria-label="New tab" title="New tab (Alt+T)">+</button>
          </nav>
        )}
        {mob && <div className="mob-title"><strong>{titleOf(active)}</strong><button className="tabcount" onClick={() => setSheet(true)} aria-label="Open tabs list">{tabs.length}</button></div>}
        <div style={{ position: 'relative', flex: 'none' }}>
          <button className="userbtn" onClick={() => { setMenu(!menu); setNav0(false); }} aria-expanded={menu}><span className="avatar">{initials}</span>{device === 'desktop' && <span>{user.name} · {user.roles.join(' + ')} ▾</span>}</button>
          {menu && (
            <div className="menu">
              {!co && <button onClick={() => open({ s: 'Modules' })}>All Modules</button>}
              <button onClick={() => open({ s: 'MyAccount' })}>My Account</button>
              {can(user, 'settings') && <button onClick={() => open({ s: 'Settings' })}>Settings</button>}
              {co ? <button onClick={() => open({ s: 'DayClose' })}>Day Close</button> : <button onClick={() => open({ s: 'Sales' })}>Sales List</button>}
              {(can(user, 'purchase') || can(user, 'payVendor')) && <button onClick={() => open({ s: 'Purchases' })}>Purchases</button>}
              {(can(user, 'cash') || can(user, 'clearCheque')) && <button onClick={() => open({ s: 'CashBank' })}>Cash & Bank</button>}
              {can(user, 'reports') && <button onClick={() => open({ s: 'Reports' })}>Reports</button>}
              <button onClick={logout} style={{ color: 'var(--bad)' }}>Sign out</button>
            </div>
          )}
        </div>
      </header>
      <main style={{ flex: '1 1 auto' }}>
        {tabs.map((t) => {
          const Comp = co && (t.s.s === 'Home' || t.s.s === 'Modules') ? QuickSale : SCREENS[t.s.s] || Home;
          return (
            <div key={t.id + ':' + JSON.stringify(t.s)} className="pane" hidden={t.id !== active.id}>
              <AppCtx.Provider value={getCtx(t)}><Comp p={t.s.p || {}} /></AppCtx.Provider>
            </div>
          );
        })}
      </main>
      {device === 'desktop' && (
        <footer className="statusbar no-print">
          <span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: syncDot }} /><strong style={{ color: 'var(--ink)' }}>{syncLabel}</strong></span>
          <span className="grow" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{syncText}</span>
          <button className="btn sm" onClick={() => void syncNow()}>Sync now</button>
          <span>{tabs.length} tabs open</span>
          <span title="App version (time it was built)">v {__BUILD__}</span>
        </footer>
      )}
      {device !== 'desktop' && (
        <div className="bottombar no-print">
          <div className="sync" onClick={() => sync.state === 'error' && toast(sync.error)} title={syncText}><span className="dot" style={{ background: syncDot, width: 7, height: 7 }} /><strong style={{ color: 'var(--ink)' }}>{syncLabel}</strong><span className="grow" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{syncText}</span><button className="link" style={{ fontSize: 11, textDecoration: 'none' }} onClick={() => void syncNow()}>Sync now</button></div>
          <nav aria-label="Main menu">
            {nav.map(([s, label, d]) => (
              <button key={s} className={'bnav' + (active.s.s === s ? ' on' : '')} onClick={() => open({ s })} aria-current={active.s.s === s ? 'page' : undefined}>
                <span className="pill"><Icon d={d} /></span>{label}
              </button>
            ))}
          </nav>
        </div>
      )}
      {sheet && (
        <>
          <div className="modal-bg" style={{ zIndex: 84 }} onClick={() => setSheet(false)} />
          <div className="sheet" role="dialog" aria-label="Open tabs">
            <div className="row"><strong className="grow" style={{ fontSize: 16 }}>Open tabs · {tabs.length}</strong><button className="btn pri sm" onClick={() => openNew({ s: 'Home' })}>+ New tab</button></div>
            {tabs.map((t) => (
              <div key={t.id} className="row" style={{ flexWrap: 'nowrap', border: '1px solid ' + (t.id === active.id ? 'var(--accent)' : 'var(--line)'), borderRadius: 10, padding: '0 6px 0 4px' }}>
                <button className="grow" style={{ height: 48, border: 0, background: 'none', textAlign: 'left', padding: '0 8px', fontSize: 15, fontWeight: t.id === active.id ? 700 : 500, cursor: 'pointer' }} onClick={() => pick(t)}>{titleOf(t)}</button>
                {tabs.length > 1 && <button className="btn sm" onClick={() => close(t)} aria-label="Close tab">×</button>}
              </div>
            ))}
          </div>
        </>
      )}
      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  );
}
