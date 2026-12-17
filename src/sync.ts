import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { db, local, getMeta, setMeta, onLocalChange, SYNC_TABLES, type SyncTable } from './db';

/*
  Sync model
  - Every record lives in the browser (IndexedDB), so the app works offline.
  - When Supabase is set up (Settings → Sync), changes are pushed to one table
    "records" (tbl, id, data jsonb, updated_at, deleted, srv) and pulled back by the
    server time "srv", so every device ends up with the same data.
  - Conflicts: the latest save wins (by updated_at).
*/

export type SyncState = 'local' | 'online' | 'offline' | 'syncing' | 'error';
export interface SyncStatus { state: SyncState; last: number; pending: number; error: string }

let status: SyncStatus = { state: 'local', last: Number(local.get('lastSync', '0')), pending: 0, error: '' };
const subs = new Set<(s: SyncStatus) => void>();
const emit = (patch: Partial<SyncStatus>) => { status = { ...status, ...patch }; subs.forEach((f) => f(status)); };
export const getStatus = () => status;
export const onStatus = (f: (s: SyncStatus) => void) => { subs.add(f); f(status); return () => { subs.delete(f); }; };

export interface SyncConfig { url: string; key: string; email: string; password: string }
export const getConfig = (): SyncConfig | null => {
  const url = cleanUrl(local.get('sb.url')); const key = local.get('sb.key').trim();
  if (!url || !key) return null;
  return { url, key, email: local.get('sb.email'), password: local.get('sb.pass') };
};
// "https://xxxx.supabase.co/rest/v1/" or without https → "https://xxxx.supabase.co"
export const cleanUrl = (u: string) => { let x = (u || '').trim().replace(/\/+$/, '').replace(/\/(rest|auth)\/v1.*$/, ''); if (x && !/^https?:\/\//.test(x)) x = 'https://' + x; return x; };
// plain-English reason for the most common setup mistakes
export function explain(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes('invalid login credentials')) return 'Shop account email or password is wrong, or the user is not created in Supabase → Authentication → Users.';
  if (m.includes('email not confirmed')) return 'Shop account email is not confirmed. In Supabase → Authentication → Users, create the user with "Auto Confirm User" ticked.';
  if (m.includes('invalid api key') || m.includes('no api key')) return 'Anon public key is wrong. Copy it again from Supabase → Project Settings → API.';
  if (m.includes('records') && (m.includes('does not exist') || m.includes('could not find'))) return 'Table "records" is missing. Run supabase/schema.sql once in Supabase → SQL Editor.';
  if (m.includes('row-level security') || m.includes('permission denied')) return 'Not allowed: shop account is not signed in, or schema.sql policies were not run.';
  if (m.includes('failed to fetch') || m.includes('networkerror') || m.includes('load failed')) return 'Cannot reach Supabase. Check the Project URL and the internet.';
  if (m.includes('jwt')) return 'Login expired. Press Sync now again.';
  return msg;
}
export const saveConfig = (c: SyncConfig | null) => {
  try { localStorage.removeItem('ms.sb.auth'); } catch { /* ignore */ }
  local.set('sb.url', cleanUrl(c?.url ?? '')); local.set('sb.key', c?.key ?? ''); local.set('sb.email', c?.email ?? ''); local.set('sb.pass', c?.password ?? '');
  client = null; void syncNow();
};

let client: SupabaseClient | null = null;
async function getClient(): Promise<SupabaseClient | null> {
  const c = getConfig(); if (!c) return null;
  if (!client) {
    client = createClient(c.url, c.key, { auth: { persistSession: true, storageKey: 'ms.sb.auth' } });
  }
  const { data } = await client.auth.getSession();
  if (data.session && c.email && data.session.user.email?.toLowerCase() !== c.email.toLowerCase()) await client.auth.signOut();
  const again = data.session && c.email && data.session.user.email?.toLowerCase() === c.email.toLowerCase();
  if (!again && c.email && c.password) {
    const { error } = await client.auth.signInWithPassword({ email: c.email, password: c.password });
    if (error) throw new Error(error.message);
  }
  return client;
}

let running = false;
export async function syncNow(): Promise<void> {
  const pending = await db.outbox.count();
  if (!getConfig()) { emit({ state: 'local', pending }); return; }
  if (!navigator.onLine) { emit({ state: 'offline', pending }); return; }
  if (running) return;
  running = true; emit({ state: 'syncing', pending });
  try {
    const sb = await getClient(); if (!sb) return;
    // push
    for (;;) {
      const batch = await db.outbox.orderBy('seq').limit(200).toArray();
      if (!batch.length) break;
      const seen = new Map<string, { tbl: string; id: string }>();
      batch.forEach((b) => seen.set(b.tbl + '|' + b.id, b));
      const rows = [];
      for (const { tbl, id } of seen.values()) {
        const rec = await (db as unknown as Record<string, { get: (k: string) => Promise<Record<string, unknown> | undefined> }>)[tbl].get(id);
        if (!rec) continue;
        rows.push({ tbl, id, data: rec, updated_at: rec.updatedAt as number, deleted: !!rec.deleted });
      }
      if (rows.length) {
        const { error } = await sb.from('records').upsert(rows, { onConflict: 'tbl,id' });
        if (error) throw new Error(error.message);
      }
      await db.outbox.bulkDelete(batch.map((b) => b.seq!));
    }
    // pull
    let since = await getMeta<number>('srv', 0);
    let first = true;
    for (;;) {
      // first page looks back 5 seconds so a save that committed late is not missed
      const from = first && since > 0 ? since - 5_000_000 : since; first = false;
      const { data, error } = await sb.from('records').select('tbl,id,data,updated_at,srv').gt('srv', from).order('srv', { ascending: true }).limit(1000);
      if (error) throw new Error(error.message);
      if (!data || !data.length) break;
      for (const row of data as { tbl: SyncTable; id: string; data: Record<string, unknown>; updated_at: number; srv: number }[]) {
        if (!SYNC_TABLES.includes(row.tbl)) continue;
        const t = (db as unknown as Record<string, { get: (k: string) => Promise<{ updatedAt?: number } | undefined>; put: (v: unknown) => Promise<unknown> }>)[row.tbl];
        const cur = await t.get(row.id);
        if (!cur || (cur.updatedAt ?? 0) <= row.updated_at) await t.put(row.data);
        since = Math.max(since, Number(row.srv));
      }
      await setMeta('srv', since);
      if (data.length < 1000) break;
    }
    const now = Date.now(); local.set('lastSync', String(now));
    emit({ state: 'online', last: now, pending: await db.outbox.count(), error: '' });
    window.dispatchEvent(new Event('ms-data'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.toLowerCase().includes('jwt') && client) { try { await client.auth.signOut(); } catch { /* ignore */ } }
    emit({ state: 'error', error: explain(msg), pending: await db.outbox.count() });
  } finally { running = false; }
}

let timer: number | undefined;
export function startSync() {
  void syncNow();
  window.addEventListener('online', () => void syncNow());
  window.addEventListener('offline', () => void syncNow());
  onLocalChange(() => { window.clearTimeout(timer); timer = window.setTimeout(() => void syncNow(), 1500); void db.outbox.count().then((n) => emit({ pending: n })); });
  window.setInterval(() => void syncNow(), 60000);
}
