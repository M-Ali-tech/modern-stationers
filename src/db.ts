import Dexie, { type Table } from 'dexie';

// ---------- Types ----------
export type Role = 'Admin' | 'Manager' | 'Salesman' | 'Cashier' | 'Counter' | 'Storekeeper' | 'Purchaser' | 'Delivery';
export const ROLES: Role[] = ['Admin', 'Manager', 'Salesman', 'Cashier', 'Counter', 'Storekeeper', 'Purchaser', 'Delivery'];

export interface Base { id: string; updatedAt: number; deleted?: number }

export interface User extends Base { username: string; name: string; roles: Role[]; pass: string; active: boolean }
export interface Account extends Base { name: string; kind: 'cash' | 'bank' | 'wallet'; active: boolean; opening?: number }
export interface Location extends Base { name: string; isDefault?: boolean }
export interface Unit { name: string; factor: number; retail: number; wholesale: number; min: number }
export interface Item extends Base {
  code: string; name: string; barcode: string; category: string; units: Unit[];
  cost: number; reorder: number; shelf: string; active: boolean; quick?: boolean;
  /** true = retail counter sells this from the Retail Counter location; false/empty = from the wholesale (default) location */
  counter?: boolean;
}
export type MoveKind = 'open' | 'sale' | 'cancel' | 'adjust' | 'purchase' | 'preturn' | 'sreturn' | 'transfer' | 'count' | 'wo' | 'convert';
/** qty is always in the smallest unit. unit = the unit the stock is physically kept in (packed carton, packet, loose piece); empty = not known */
export interface Move extends Base { itemId: string; locId: string; qty: number; kind: MoveKind; ref: string; date: number; unit?: string }
export type CustType = 'cash' | 'credit' | 'advance' | 'monthly';
export type Pricing = 'retail' | 'wholesale';
export interface Customer extends Base {
  code: string; name: string; shop: string; contact?: string; phone: string; city: string; area: string; // name = shop name (main label); contact = customer / person name
  type: CustType; pricing: Pricing; limit: number; opening: number; terms: string; notes: string; active: boolean;
}
export interface PayLine { accId: string; amount: number; ref: string; chequeDate: string; cleared: boolean; bounced?: boolean }
export interface SaleLine { itemId: string; code?: string; name: string; unit: string; factor: number; qty: number; rate: number; disc: number; discType: 'Rs' | '%'; locId?: string }
export type SaleStatus = 'draft' | 'done' | 'cancelled' | 'quote' | 'order';
export interface StageMark { at: number; by: string; name?: string }
export interface Sale extends Base {
  no: string; date: number; customerId: string | null; walkinName: string; walkinPhone: string;
  lines: SaleLine[]; billDisc: number; billDiscType: 'Rs' | '%'; gross: number; total: number;
  pays: PayLine[]; remarks: string; status: SaleStatus; locId: string; by: string; kind: 'sale' | 'pos';
  needsApproval?: boolean; cancelReason?: string; quoteOf?: string; convertedTo?: string; validTill?: string;
  /** Advanced sales order stages. Stock leaves at Pick. */
  stage?: { order?: StageMark; pick?: StageMark; note?: StageMark; delivered?: StageMark };
  orderNo?: string; rep?: string;
  /** added to the bill total (total already includes them) */
  delivery?: number; tax?: number;
  /** money paid with this bill beyond its total, saved as a receipt against old bills */
  extraReceipt?: string;
}
export interface Alloc { saleId: string; amount: number }
export interface Receipt extends Base { no: string; date: number; customerId: string; pays: PayLine[]; alloc: Alloc[]; note: string; by: string }
export interface Settings extends Base {
  company: string; address: string; phone: string; footer: string; accent: string;
  negativeStock: 'block' | 'warn' | 'allow'; poLimit: number; costMethod?: 'average' | 'last';
  counterLocId?: string; counterAccId?: string; counterCredit?: number;
}
export type VendType = 'cash' | 'credit' | 'advance';
export interface Vendor extends Base { code: string; name: string; contact: string; phone: string; city: string; address: string; opening: number; terms: string; notes: string; active: boolean; type?: VendType; limit?: number }
export interface PLine { itemId: string; name: string; unit: string; factor: number; qty: number; rate: number; recv: number }
export type PStatus = 'waiting' | 'ordered' | 'partial' | 'received' | 'cancelled';
export interface Purchase extends Base {
  no: string; date: number; vendorId: string; vendorBillNo: string; lines: PLine[]; freight: number; freightTo: 'vendor' | 'driver'; freightAccId: string;
  broughtBy: string; pays: PayLine[]; remarks: string; status: PStatus; kind: 'po' | 'bill'; locId: string; by: string; approvedBy?: string; cancelReason?: string;
  /** vendor discount (lowers cost) and tax on the vendor bill */
  disc?: number; tax?: number;
}
export interface VAlloc { purchaseId: string; amount: number }
export interface VPayment extends Base { no: string; date: number; vendorId: string; pays: PayLine[]; alloc: VAlloc[]; note: string; by: string }
export interface RLine { itemId: string; name: string; unit: string; factor: number; qty: number; rate: number }
export interface PReturn extends Base { no: string; date: number; vendorId: string; purchaseId: string; lines: RLine[]; total: number; locId: string; reason: string; by: string }
export interface SReturn extends Base { no: string; date: number; saleId: string; customerId: string | null; lines: RLine[]; total: number; refundAccId: string; refund: number; locId: string; reason: string; by: string }
export interface TLine { itemId: string; name: string; unit: string; factor: number; qty: number }
export interface Transfer extends Base { no: string; date: number; fromLoc: string; toLoc: string; lines: TLine[]; note: string; by: string }
export interface CLine { itemId: string; name: string; system: number; counted: number | null }
export interface StockCount extends Base { no: string; date: number; locId: string; category: string; lines: CLine[]; status: 'open' | 'posted'; note: string; by: string }
export interface WorkOrder extends Base { no: string; date: number; outItemId: string; outName: string; outQty: number; comps: { itemId: string; name: string; qty: number }[]; locId: string; note: string; by: string }
export interface CashTx extends Base { no: string; date: number; kind: 'expense' | 'transfer' | 'in'; accId: string; toAccId: string; amount: number; category: string; note: string; by: string }
/** Retail counter day: opened with cash in the galla, closed with a count */
export interface Shift extends Base { no: string; date: number; accId: string; opening: number; by: string; status: 'open' | 'closed'; closeAt?: number; closedBy?: string; expected?: number; counted?: number; diff?: number; note?: string }
export interface Log extends Base { date: number; user: string; action: string; ref: string; refKind: string; text: string }
export interface Outbox { seq?: number; tbl: string; id: string }
export interface Meta { key: string; value: unknown }

export const SYNC_TABLES = ['users', 'accounts', 'locations', 'items', 'moves', 'customers', 'sales', 'receipts', 'settings', 'vendors', 'purchases', 'vpayments', 'preturns', 'sreturns', 'transfers', 'counts', 'workorders', 'cashtx', 'logs', 'shifts'] as const;
export type SyncTable = typeof SYNC_TABLES[number];

class ShopDB extends Dexie {
  users!: Table<User, string>;
  accounts!: Table<Account, string>;
  locations!: Table<Location, string>;
  items!: Table<Item, string>;
  moves!: Table<Move, string>;
  customers!: Table<Customer, string>;
  sales!: Table<Sale, string>;
  receipts!: Table<Receipt, string>;
  settings!: Table<Settings, string>;
  vendors!: Table<Vendor, string>;
  purchases!: Table<Purchase, string>;
  vpayments!: Table<VPayment, string>;
  preturns!: Table<PReturn, string>;
  sreturns!: Table<SReturn, string>;
  transfers!: Table<Transfer, string>;
  counts!: Table<StockCount, string>;
  workorders!: Table<WorkOrder, string>;
  cashtx!: Table<CashTx, string>;
  logs!: Table<Log, string>;
  shifts!: Table<Shift, string>;
  outbox!: Table<Outbox, number>;
  meta!: Table<Meta, string>;
  constructor() {
    super('modern-stationers');
    this.version(1).stores({
      users: 'id, username',
      accounts: 'id',
      locations: 'id',
      items: 'id, code, barcode, name',
      moves: 'id, itemId, ref',
      customers: 'id, code, name, phone',
      sales: 'id, no, date, customerId, status',
      receipts: 'id, no, date, customerId',
      settings: 'id',
      outbox: '++seq, tbl',
      meta: 'key',
    });
    this.version(2).stores({
      vendors: 'id, code, name, phone',
      purchases: 'id, no, date, vendorId, status',
      vpayments: 'id, no, date, vendorId',
      preturns: 'id, no, date, vendorId',
      sreturns: 'id, no, date, saleId, customerId',
      transfers: 'id, no, date',
      counts: 'id, no, date',
      workorders: 'id, no, date',
      cashtx: 'id, no, date',
      logs: 'id, date',
    });
    this.version(3).stores({ shifts: 'id, no, date, status' });
  }
}
export const db = new ShopDB();

// ---------- Helpers ----------
export const uid = (): string =>
  (globalThis.crypto && 'randomUUID' in globalThis.crypto)
    ? globalThis.crypto.randomUUID()
    : 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

const listeners = new Set<() => void>();
export const onLocalChange = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Save a record locally and queue it for sync. */
export async function put<T extends Base>(tbl: SyncTable, rec: T): Promise<T> {
  const r = { ...rec, updatedAt: Date.now() };
  await db.transaction('rw', (db as unknown as Record<string, Table>)[tbl], db.outbox, async () => {
    await (db as unknown as Record<string, Table>)[tbl].put(r);
    await db.outbox.add({ tbl, id: r.id });
  });
  listeners.forEach((f) => f());
  return r;
}
export async function putMany<T extends Base>(tbl: SyncTable, recs: T[]): Promise<void> {
  if (!recs.length) return;
  const now = Date.now();
  const rs = recs.map((r) => ({ ...r, updatedAt: now }));
  await db.transaction('rw', (db as unknown as Record<string, Table>)[tbl], db.outbox, async () => {
    await (db as unknown as Record<string, Table>)[tbl].bulkPut(rs);
    await db.outbox.bulkAdd(rs.map((r) => ({ tbl, id: r.id })));
  });
  listeners.forEach((f) => f());
}
export const alive = <T extends Base>(xs: T[]): T[] => xs.filter((x) => !x.deleted);

export async function getMeta<T>(key: string, def: T): Promise<T> {
  const m = await db.meta.get(key);
  return m ? (m.value as T) : def;
}
export const setMeta = (key: string, value: unknown) => db.meta.put({ key, value });

// Device-only settings (not synced)
export const local = {
  get: (k: string, d = ''): string => { try { return localStorage.getItem('ms.' + k) ?? d; } catch { return d; } },
  set: (k: string, v: string) => { try { localStorage.setItem('ms.' + k, v); } catch { /* ignore */ } },
};
