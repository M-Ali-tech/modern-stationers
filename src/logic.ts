import { db, alive, local, put, uid, type Sale, type SaleLine, type Customer, type Receipt, type Item, type Move, type PayLine, type User, type Role, type Vendor, type Purchase, type VPayment, type PReturn, type SReturn, type CashTx, type Account } from './db';

// ---------- Formatting ----------
/** PKR grouping: 1,23,45,678 */
export const fmt = (n: number): string => {
  const neg = n < 0; const s = Math.round(Math.abs(n)).toString();
  let last = s.slice(-3); let rest = s.slice(0, -3);
  if (rest) last = ',' + last;
  rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return (neg ? '−' : '') + rest + last;
};
export const pkr = (n: number) => 'PKR ' + fmt(n);
export const num = (s: unknown): number => { const v = parseFloat(String(s ?? '').replace(/[^0-9.\-]/g, '')); return isFinite(v) ? v : 0; };
export const dateText = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const timeText = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

// ---------- Hashing (works on http too) ----------
export function sha256(msg: string): string {
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  const bytes = Array.from(new TextEncoder().encode(msg));
  const l = bytes.length * 8; bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (l >>> (i * 8)) & 0xff);
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < bytes.length; i += 64) {
    const w = new Array<number>(64);
    for (let j = 0; j < 16; j++) w[j] = (bytes[i + j * 4] << 24) | (bytes[i + j * 4 + 1] << 16) | (bytes[i + j * 4 + 2] << 8) | bytes[i + j * 4 + 3];
    for (let j = 16; j < 64; j++) {
      const s0 = r(w[j - 15], 7) ^ r(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = r(w[j - 2], 17) ^ r(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let j = 0; j < 64; j++) {
      const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[j] + w[j]) | 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
export const hashPass = (username: string, pass: string) => sha256('ms:' + username.trim().toLowerCase() + ':' + pass);

// ---------- Permissions ----------
export type Perm = 'seeCost' | 'cancelSale' | 'overLimit' | 'belowMin' | 'manageItems' | 'manageCustomers' | 'settings' | 'users' | 'receive' | 'clearCheque' | 'sell'
  | 'purchase' | 'approvePO' | 'payVendor' | 'stock' | 'returns' | 'cash' | 'reports' | 'logs' | 'counter';
const PERMS: Record<Role, Perm[]> = {
  Admin: ['seeCost', 'cancelSale', 'overLimit', 'belowMin', 'manageItems', 'manageCustomers', 'settings', 'users', 'receive', 'clearCheque', 'sell', 'purchase', 'approvePO', 'payVendor', 'stock', 'returns', 'cash', 'reports', 'logs', 'counter'],
  Manager: ['cancelSale', 'overLimit', 'belowMin', 'manageItems', 'manageCustomers', 'receive', 'clearCheque', 'sell', 'purchase', 'payVendor', 'stock', 'returns', 'cash', 'reports', 'counter'],
  Salesman: ['sell', 'manageCustomers'],
  Cashier: ['sell', 'receive', 'clearCheque', 'returns', 'cash', 'counter'],
  Counter: ['counter', 'returns'],
  Storekeeper: ['manageItems', 'stock'],
  Purchaser: ['manageItems', 'purchase'],
  Delivery: [],
};
export const can = (u: User | null, p: Perm) => !!u && u.roles.some((r) => PERMS[r]?.includes(p));

// ---------- Sales math ----------
export const lineGross = (l: SaleLine) => l.qty * l.rate;
export const lineDisc = (l: SaleLine) => { const g = lineGross(l); return l.discType === '%' ? Math.round(g * l.disc / 100) : Math.min(l.disc, g); };
export const lineNet = (l: SaleLine) => lineGross(l) - lineDisc(l);
export function saleTotals(lines: SaleLine[], billDisc: number, billDiscType: 'Rs' | '%') {
  const gross = lines.reduce((a, l) => a + lineNet(l), 0);
  const bd = billDiscType === '%' ? Math.round(gross * billDisc / 100) : Math.min(billDisc, gross);
  return { gross, billDiscAmt: bd, total: gross - bd };
}
export const clearedSum = (pays: PayLine[]) => pays.reduce((a, p) => a + (p.cleared ? p.amount : 0), 0);
export const pendingSum = (pays: PayLine[]) => pays.reduce((a, p) => a + (p.cleared ? 0 : p.amount), 0);

/** amount paid against a bill = cleared payments at sale + receipt allocations */
export function billPaid(s: Sale, receipts: Receipt[]): number {
  return clearedSum(s.pays) + receipts.reduce((a, r) => a + r.alloc.filter((x) => x.saleId === s.id).reduce((b, x) => b + x.amount, 0), 0);
}
export function billStatus(s: Sale, receipts: Receipt[]): 'Paid' | 'Partly paid' | 'Unpaid' | 'Cancelled' | 'Draft' | 'Open order' {
  if (s.status === 'cancelled') return 'Cancelled';
  if (s.status === 'order') return 'Open order';
  if (s.status === 'draft') return 'Draft';
  const p = billPaid(s, receipts);
  if (p >= s.total - 0.5) return 'Paid';
  return p > 0 ? 'Partly paid' : 'Unpaid';
}

export interface LedgerRow { date: number; text: string; ref: string; refId?: string; refKind?: 'sale' | 'receipt'; debit: number; credit: number; balance: number; pending?: boolean }
export function customerLedger(c: Customer, sales: Sale[], receipts: Receipt[], sreturns: SReturn[] = []): { rows: LedgerRow[]; balance: number; pending: number } {
  type Ev = Omit<LedgerRow, 'balance'>;
  const ev: Ev[] = [];
  const mine = sales.filter((s) => s.customerId === c.id && s.status === 'done' && !s.deleted);
  for (const s of mine) {
    ev.push({ date: s.date, text: 'Sale', ref: s.no, refId: s.id, refKind: 'sale', debit: s.total, credit: 0 });
    for (const p of s.pays) {
      if (p.amount <= 0) continue;
      ev.push({ date: s.date + 1, text: (p.cleared ? 'Paid at sale' : 'Cheque pending') + (p.ref ? ' · ' + p.ref : ''), ref: s.no, refId: s.id, refKind: 'sale', debit: 0, credit: p.cleared ? p.amount : 0, pending: !p.cleared });
    }
  }
  for (const r of receipts.filter((r) => r.customerId === c.id && !r.deleted)) {
    const against = r.alloc.map((a) => sales.find((s) => s.id === a.saleId)?.no).filter(Boolean).join(', ');
    const cl = clearedSum(r.pays); const pe = pendingSum(r.pays);
    if (cl) ev.push({ date: r.date, text: 'Payment received' + (against ? ' · against ' + against : ' · on account'), ref: r.no, refId: r.id, refKind: 'receipt', debit: 0, credit: cl });
    if (pe) ev.push({ date: r.date, text: 'Cheque pending (not counted until cleared)', ref: r.no, refId: r.id, refKind: 'receipt', debit: 0, credit: 0, pending: true });
  }
  for (const r of sreturns.filter((x) => x.customerId === c.id && !x.deleted)) {
    const cr = r.total - r.refund;
    ev.push({ date: r.date, text: 'Sales return' + (r.refund ? ' · refunded ' + fmt(r.refund) : '') + ' · against ' + (sales.find((s) => s.id === r.saleId)?.no || '–'), ref: r.no, debit: 0, credit: cr });
  }
  ev.sort((a, b) => a.date - b.date);
  let bal = c.opening || 0;
  const rows: LedgerRow[] = [{ date: 0, text: 'Opening balance', ref: '', debit: bal > 0 ? bal : 0, credit: bal < 0 ? -bal : 0, balance: bal }];
  let pending = 0;
  for (const e of ev) { bal += e.debit - e.credit; if (e.pending) pending += 1; rows.push({ ...e, balance: bal }); }
  return { rows, balance: bal, pending };
}
export function customerBalance(c: Customer, sales: Sale[], receipts: Receipt[], sreturns: SReturn[] = []) {
  let bal = c.opening || 0;
  for (const s of sales) if (s.customerId === c.id && s.status === 'done' && !s.deleted) bal += s.total - clearedSum(s.pays);
  for (const r of receipts) if (r.customerId === c.id && !r.deleted) bal -= clearedSum(r.pays);
  for (const r of sreturns) if (r.customerId === c.id && !r.deleted) bal -= r.total - r.refund;
  return bal;
}

// ---------- Stock ----------
export function stockMap(moves: Move[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const mv of moves) if (!mv.deleted) m.set(mv.itemId, (m.get(mv.itemId) || 0) + mv.qty);
  return m;
}
/** Only the Counter role (no other work): the app opens straight into Quick Sale */
export const counterOnly = (u: User | null) => !!u && u.roles.length > 0 && u.roles.every((r) => r === 'Counter');

/** Stock of one item split by the unit it is kept in (cartons still packed, packets, loose pieces).
 *  Tagged moves go to their unit. Untagged stock (opening, counts, adjustments) is treated as packed in the biggest units first. */
export function levelBuckets(it: Item, moves: Move[], locId?: string): Map<string, number> {
  const us = [...it.units].sort((a, b) => b.factor - a.factor);
  const b = new Map<string, number>(us.map((u) => [u.name, 0]));
  let loose = 0;
  for (const m of moves) {
    if (m.deleted || m.itemId !== it.id || (locId && m.locId !== locId)) continue;
    if (m.unit && b.has(m.unit)) b.set(m.unit, b.get(m.unit)! + m.qty); else loose += m.qty;
  }
  for (const u of us) { if (loose <= 0) break; const n = Math.floor(loose / u.factor + 1e-9); if (n > 0) { b.set(u.name, b.get(u.name)! + n * u.factor); loose -= n * u.factor; } }
  if (us.length && Math.abs(loose) > 1e-9) { const s = us[us.length - 1].name; b.set(s, b.get(s)! + loose); }
  return b;
}
/** "2 Carton · 5 Packet · 3 Piece" from the buckets */
export function levelText(it: Item, b: Map<string, number>): string {
  const us = [...it.units].sort((a, x) => x.factor - a.factor);
  const parts = us.map((u) => ({ u, n: +((b.get(u.name) || 0) / u.factor).toFixed(2) })).filter((x) => x.n !== 0).map((x) => fmt0(x.n) + ' ' + x.u.name);
  return parts.join(' · ') || '0 ' + (us[us.length - 1]?.name || '');
}
const fmt0 = (n: number) => (Number.isInteger(n) ? fmt(n) : String(n));

export function stockByLoc(moves: Move[], itemId: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const mv of moves) if (!mv.deleted && mv.itemId === itemId) m.set(mv.locId, (m.get(mv.locId) || 0) + mv.qty);
  return m;
}
/** 1250 pieces with units Carton(500), Dabbi(10) -> "2 Carton 25 Dabbi" */
export function mixedQty(it: Item, base: number): string {
  if (!it.units.length) return String(base);
  const us = [...it.units].sort((a, b) => b.factor - a.factor);
  let r = Math.abs(base); const parts: string[] = [];
  for (const u of us) { const k = Math.floor(r / u.factor); if (k > 0) { parts.push(k + ' ' + u.name); r -= k * u.factor; } }
  if (r > 0) parts.push(+r.toFixed(3) + ' ' + us[us.length - 1].name);
  return (base < 0 ? '−' : '') + (parts.join(' ') || '0 ' + us[us.length - 1].name);
}
export const baseUnit = (it: Item) => [...it.units].sort((a, b) => a.factor - b.factor)[0];
export const priceFor = (it: Item, unitName: string, pricing: 'retail' | 'wholesale') => {
  const u = it.units.find((x) => x.name === unitName) || it.units[0];
  return pricing === 'wholesale' && u.wholesale ? u.wholesale : u.retail;
};

// ---------- Document numbers ----------
export const deviceCode = () => (local.get('device', 'A') || 'A').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'A';
const NO_TABLE: Record<string, string> = { SO: 'sales', RT: 'sales', DC: 'shifts', INV: 'sales', DRF: 'sales', QT: 'sales', RCP: 'receipts', PO: 'purchases', PB: 'purchases', VP: 'vpayments', PR: 'preturns', SR: 'sreturns', TR: 'transfers', SC: 'counts', WO: 'workorders', CB: 'cashtx' };
export type NoPrefix = 'SO' | 'RT' | 'DC' | 'INV' | 'DRF' | 'QT' | 'RCP' | 'PO' | 'PB' | 'VP' | 'PR' | 'SR' | 'TR' | 'SC' | 'WO' | 'CB' | 'CUS' | 'ITM' | 'VEN';
export async function nextNo(prefix: NoPrefix): Promise<string> {
  const dev = deviceCode();
  if (prefix === 'CUS' || prefix === 'ITM' || prefix === 'VEN') {
    const rows: { code: string }[] = prefix === 'CUS' ? await db.customers.toArray() : prefix === 'ITM' ? await db.items.toArray() : await db.vendors.toArray();
    const max = rows.reduce((m, r) => { const mm = /-(\d+)$/.exec(r.code || ''); return Math.max(m, mm ? +mm[1] : 0); }, 0);
    return prefix + '-' + String(max + 1).padStart(4, '0');
  }
  const head = prefix + '-' + dev + '-';
  const rows = (await (db as unknown as Record<string, { toArray: () => Promise<{ no: string }[]> }>)[NO_TABLE[prefix]].toArray());
  const max = rows.reduce((m, r) => (r.no && r.no.startsWith(head) ? Math.max(m, +r.no.slice(head.length) || 0) : m), 0);
  return head + String(max + 1).padStart(5, '0');
}

// ---------- Purchases & vendors ----------
export const pGoods = (p: Purchase, received = false) => p.lines.reduce((a, l) => a + (received ? l.recv : l.qty) * l.rate, 0);
/** what the vendor bills us: received goods + freight if it is on the vendor's bill */
const pExtra = (p: Purchase) => (p.tax || 0) - (p.disc || 0);
export const pBilled = (p: Purchase) => (p.status === 'received' || p.status === 'partial') ? pGoods(p, true) + (p.freightTo === 'vendor' ? p.freight : 0) + pExtra(p) : 0;
export const pOrderTotal = (p: Purchase) => pGoods(p) + (p.freightTo === 'vendor' ? p.freight : 0) + pExtra(p);
export function pPaid(p: Purchase, vps: VPayment[]) { return clearedSum(p.pays) + vps.reduce((a, v) => a + v.alloc.filter((x) => x.purchaseId === p.id).reduce((b, x) => b + x.amount, 0), 0); }
export function pPayStatus(p: Purchase, vps: VPayment[], prs: PReturn[] = []): string {
  if (p.status === 'cancelled') return 'Cancelled';
  if (p.status === 'waiting') return 'Waiting approval';
  if (p.status === 'ordered') return 'Ordered';
  const due = pBilled(p) - pPaid(p, vps) - prs.filter((r) => r.purchaseId === p.id).reduce((a, r) => a + r.total, 0);
  if (due <= 0.5) return 'Paid';
  return pPaid(p, vps) > 0 ? 'Partly paid' : 'Unpaid';
}
export const pDue = (p: Purchase, vps: VPayment[], prs: PReturn[]) => pBilled(p) - pPaid(p, vps) - prs.filter((r) => r.purchaseId === p.id && !r.deleted).reduce((a, r) => a + r.total, 0);
/** landed cost per smallest unit for each line: rate + freight share by value */
export function landedPerBase(p: Pick<Purchase, 'lines' | 'freight' | 'disc'>, received = true): number[] {
  const val = p.lines.map((l) => (received ? l.recv || l.qty : l.qty) * l.rate);
  const tot = val.reduce((a, b) => a + b, 0) || 1;
  return p.lines.map((l, i) => { const q = (received ? l.recv || l.qty : l.qty) || 1; const share = (p.freight - (p.disc || 0)) * val[i] / tot; return (l.rate + share / q) / (l.factor || 1); });
}
export function vendorBalance(v: Vendor, ps: Purchase[], vps: VPayment[], prs: PReturn[]) {
  let bal = v.opening || 0;
  for (const p of ps) if (p.vendorId === v.id && !p.deleted && p.status !== 'cancelled') bal += pBilled(p) - clearedSum(p.pays);
  for (const x of vps) if (x.vendorId === v.id && !x.deleted) bal -= clearedSum(x.pays);
  for (const r of prs) if (r.vendorId === v.id && !r.deleted) bal -= r.total;
  return bal;
}
export function vendorLedger(v: Vendor, ps: Purchase[], vps: VPayment[], prs: PReturn[]) {
  type R = { date: number; text: string; ref: string; refId?: string; kind?: string; debit: number; credit: number; balance: number; pending?: boolean };
  const ev: Omit<R, 'balance'>[] = [];
  for (const p of ps.filter((x) => x.vendorId === v.id && !x.deleted && x.status !== 'cancelled')) {
    const b = pBilled(p); if (b) ev.push({ date: p.date, text: 'Purchase bill' + (p.vendorBillNo ? ' · vendor no. ' + p.vendorBillNo : ''), ref: p.no, refId: p.id, kind: 'purchase', debit: 0, credit: b });
    for (const x of p.pays) if (x.amount > 0) ev.push({ date: p.date + 1, text: (x.cleared ? 'Paid with ' + (p.kind === 'po' && p.status !== 'received' ? 'order (advance)' : 'bill') : x.bounced ? 'Cheque bounced' : 'Cheque pending') + (x.ref ? ' · ' + x.ref : ''), ref: p.no, refId: p.id, kind: 'purchase', debit: x.cleared ? x.amount : 0, credit: 0, pending: !x.cleared });
  }
  for (const x of vps.filter((y) => y.vendorId === v.id && !y.deleted)) {
    const against = x.alloc.map((a) => ps.find((p) => p.id === a.purchaseId)?.no).filter(Boolean).join(', ');
    const cl = clearedSum(x.pays), pe = pendingSum(x.pays);
    if (cl) ev.push({ date: x.date, text: 'Payment to vendor' + (against ? ' · against ' + against : ' · on account'), ref: x.no, refId: x.id, kind: 'vpay', debit: cl, credit: 0 });
    if (pe) ev.push({ date: x.date, text: 'Cheque pending (not counted until cleared)', ref: x.no, refId: x.id, kind: 'vpay', debit: 0, credit: 0, pending: true });
  }
  for (const r of prs.filter((y) => y.vendorId === v.id && !y.deleted)) ev.push({ date: r.date, text: 'Purchase return · ' + r.reason, ref: r.no, refId: r.id, kind: 'preturn', debit: r.total, credit: 0 });
  ev.sort((a, b) => a.date - b.date);
  let bal = v.opening || 0; const rows: R[] = [{ date: 0, text: 'Opening balance', ref: '', debit: 0, credit: bal, balance: bal }];
  for (const e of ev) { bal += e.credit - e.debit; rows.push({ ...e, balance: bal }); }
  return { rows, balance: bal };
}

// ---------- Cash & bank ----------
export interface AccRow { date: number; text: string; ref: string; refId: string; kind: string; amount: number; balance?: number; pending?: boolean; bounced?: boolean }
type All = Awaited<ReturnType<typeof loadAll>>;
export function accountRows(acc: Account, d: All): AccRow[] {
  const rows: AccRow[] = [];
  const add = (pays: PayLine[], date: number, text: string, ref: string, refId: string, kind: string, sign: number) => {
    for (const p of pays) if (p.accId === acc.id && p.amount > 0) rows.push({ date, text: text + (p.ref ? ' · ' + p.ref : ''), ref, refId, kind, amount: sign * p.amount, pending: !p.cleared && !p.bounced, bounced: p.bounced });
  };
  const cname = (id: string | null, w = '') => (id ? d.customers.find((c) => c.id === id)?.name || '?' : w || 'Walk-in');
  const vname = (id: string) => d.vendors.find((v) => v.id === id)?.name || '?';
  for (const s of d.sales) if (s.status === 'done') add(s.pays, s.date, 'Sale · ' + cname(s.customerId, s.walkinName), s.no, s.id, 'sale', 1);
  for (const r of d.receipts) add(r.pays, r.date, 'Received · ' + cname(r.customerId), r.no, r.id, 'receipt', 1);
  for (const p of d.purchases) if (p.status !== 'cancelled') {
    add(p.pays, p.date, 'Paid to ' + vname(p.vendorId), p.no, p.id, 'purchase', -1);
    if (p.freightTo === 'driver' && p.freight > 0 && p.freightAccId === acc.id && (p.status === 'received' || p.status === 'partial')) rows.push({ date: p.date, text: 'Freight to driver' + (p.broughtBy ? ' · ' + p.broughtBy : ''), ref: p.no, refId: p.id, kind: 'purchase', amount: -p.freight });
  }
  for (const x of d.vpayments) add(x.pays, x.date, 'Paid to ' + vname(x.vendorId), x.no, x.id, 'vpay', -1);
  for (const r of d.sreturns) if (r.refund > 0 && r.refundAccId === acc.id) rows.push({ date: r.date, text: 'Refund · sales return', ref: r.no, refId: r.id, kind: 'sreturn', amount: -r.refund });
  for (const t of d.cashtx) {
    if (t.kind === 'expense' && t.accId === acc.id) rows.push({ date: t.date, text: 'Expense · ' + t.category + (t.note ? ' · ' + t.note : ''), ref: t.no, refId: t.id, kind: 'cash', amount: -t.amount });
    if (t.kind === 'in' && t.accId === acc.id) rows.push({ date: t.date, text: 'Money in · ' + t.category + (t.note ? ' · ' + t.note : ''), ref: t.no, refId: t.id, kind: 'cash', amount: t.amount });
    if (t.kind === 'transfer' && t.accId === acc.id) rows.push({ date: t.date, text: 'Transfer to ' + (d.accounts.find((a) => a.id === t.toAccId)?.name || '?'), ref: t.no, refId: t.id, kind: 'cash', amount: -t.amount });
    if (t.kind === 'transfer' && t.toAccId === acc.id) rows.push({ date: t.date, text: 'Transfer from ' + (d.accounts.find((a) => a.id === t.accId)?.name || '?'), ref: t.no, refId: t.id, kind: 'cash', amount: t.amount });
  }
  rows.sort((a, b) => a.date - b.date);
  let bal = acc.opening || 0;
  for (const r of rows) { if (!r.pending && !r.bounced) bal += r.amount; r.balance = bal; }
  return rows;
}
export const accountBalance = (acc: Account, d: All) => { const r = accountRows(acc, d); return r.length ? r[r.length - 1].balance! : acc.opening || 0; };

// ---------- Activity log ----------
export async function log(user: User | string, action: string, text: string, ref = '', refKind = '') {
  await put('logs', { id: uid(), updatedAt: 0, date: Date.now(), user: typeof user === 'string' ? user : user.name, action, ref, refKind, text });
}

export async function loadAll() {
  const T = ['items', 'customers', 'sales', 'receipts', 'moves', 'accounts', 'locations', 'vendors', 'purchases', 'vpayments', 'preturns', 'sreturns', 'transfers', 'counts', 'workorders', 'cashtx', 'shifts'] as const;
  const got = await Promise.all(T.map((t) => (db as unknown as Record<string, { toArray: () => Promise<unknown[]> }>)[t].toArray()));
  const g = <X>(i: number) => alive(got[i] as (X & { deleted?: number; id: string; updatedAt: number })[]) as X[];
  const K = { cash: 0, bank: 1, wallet: 2 } as const;
  const byDate = <X extends { date: number }>(xs: X[]) => xs.sort((a, b) => b.date - a.date);
  return {
    items: g<Item>(0).sort((a, b) => a.name.localeCompare(b.name)), customers: g<Customer>(1).sort((a, b) => a.name.localeCompare(b.name)),
    sales: g<Sale>(2), receipts: g<Receipt>(3), moves: g<Move>(4),
    accounts: g<Account>(5).sort((a, b) => K[a.kind] - K[b.kind] || a.name.localeCompare(b.name)),
    locations: g<import('./db').Location>(6).sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault) || a.name.localeCompare(b.name)),
    vendors: g<Vendor>(7).sort((a, b) => a.name.localeCompare(b.name)), purchases: byDate(g<Purchase>(8)), vpayments: byDate(g<VPayment>(9)),
    preturns: byDate(g<PReturn>(10)), sreturns: byDate(g<SReturn>(11)), transfers: byDate(g<import('./db').Transfer>(12)), counts: byDate(g<import('./db').StockCount>(13)),
    workorders: byDate(g<import('./db').WorkOrder>(14)), cashtx: byDate(g<CashTx>(15)), shifts: byDate(g<import('./db').Shift>(16)),
  };
}
