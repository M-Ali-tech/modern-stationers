import { db, uid, put, putMany, type Account, type Location, type Item, type Customer, type Move, type Settings, type User, type Vendor } from './db';
import { hashPass } from './logic';

/** First run: one admin user, payment accounts, one location, settings. */
export async function ensureBasics() {
  if ((await db.users.count()) === 0) {
    const admin: User = { id: uid(), updatedAt: 0, username: 'admin', name: 'Admin', roles: ['Admin'], pass: hashPass('admin', 'admin123'), active: true };
    await put('users', admin);
  }
  if ((await db.accounts.count()) === 0) {
    const acc: Account[] = [
      ['Cash Counter', 'cash'], ['Account 2 – Bank', 'bank'], ['Account 3 – Bank', 'bank'], ['JazzCash', 'wallet'], ['Easypaisa', 'wallet'],
    ].map(([name, kind]) => ({ id: uid(), updatedAt: 0, name, kind: kind as Account['kind'], active: true }));
    await putMany('accounts', acc);
  }
  if ((await db.locations.count()) === 0) {
    const locs: Location[] = [{ id: uid(), updatedAt: 0, name: 'Main Shop', isDefault: true }, { id: uid(), updatedAt: 0, name: 'Godown 1' }];
    await putMany('locations', locs);
  }
  // Demo logins for practice (one per role). Each shows on the sign-in screen until its password is changed.
  const demo: [string, string, User['roles']][] = [['manager', 'Manager', ['Manager']], ['salesman', 'Salesman', ['Salesman']], ['cashier', 'Cashier', ['Cashier']], ['counter', 'Counter', ['Counter']], ['store', 'Storekeeper', ['Storekeeper']], ['purchaser', 'Purchaser', ['Purchaser']], ['delivery', 'Delivery', ['Delivery']]];
  for (const [un, name, roles] of demo) {
    if (await db.users.get('demo-' + un) || await db.users.where('username').equals(un).first()) continue;
    await put('users', { id: 'demo-' + un, updatedAt: 0, username: un, name, roles, pass: hashPass(un, un + '123'), active: true } as User);
  }
  // Retail counter: its own stock place and its own galla (fixed ids so every device makes the same ones)
  if (!(await db.locations.get('loc-counter'))) await put('locations', { id: 'loc-counter', updatedAt: 0, name: 'Retail Counter' } as Location);
  if (!(await db.accounts.get('acc-counter'))) await put('accounts', { id: 'acc-counter', updatedAt: 0, name: 'Counter Galla', kind: 'cash', active: true } as Account);
  if ((await db.settings.count()) === 0) {
    const s: Settings = { id: 'main', updatedAt: 0, company: 'Modern Stationers and Paper Products', address: 'Lahore', phone: '', footer: 'Thank you for your business.', accent: '#1E4FA8', negativeStock: 'warn', poLimit: 100000, counterLocId: 'loc-counter', counterAccId: 'acc-counter', counterCredit: 5000 };
    await put('settings', s);
  }
}

/** Optional demo data so staff can practise. Dummy names and numbers only. */
export async function loadDemoData() {
  const loc = (await db.locations.toArray()).find((l) => l.isDefault) || (await db.locations.toArray())[0];
  const mk = (code: string, name: string, cat: string, units: [string, number, number, number][], cost: number, quick = false): Item => ({
    id: uid(), updatedAt: 0, code, name, barcode: '896101410' + code.slice(-4), category: cat, cost, reorder: 20, shelf: '', active: true, quick,
    units: units.map(([n, f, r, w]) => ({ name: n, factor: f, retail: r, wholesale: w, min: Math.round(w * 0.95) })),
  });
  const items: Item[] = [
    mk('ITM-0101', 'A4 Paper Ream 80g', 'Paper', [['Ream', 1, 1210, 1150], ['Carton', 5, 6000, 5700]], 1050, true),
    mk('ITM-0102', 'A4 Paper Ream 70g', 'Paper', [['Ream', 1, 1050, 1000], ['Carton', 5, 5150, 4900]], 900, true),
    mk('ITM-0412', 'Ball Pen Blue', 'Pens', [['Piece', 1, 20, 18], ['Dabbi', 10, 180, 165], ['Carton', 2000, 34000, 32000]], 14, true),
    mk('ITM-0413', 'Ball Pen Black', 'Pens', [['Piece', 1, 20, 18], ['Dabbi', 10, 180, 165]], 14, true),
    mk('ITM-0430', 'Gel Pen Blue', 'Pens', [['Piece', 1, 45, 40], ['Dabbi', 12, 500, 460]], 32, true),
    mk('ITM-0501', 'Pencil HB', 'Pencils', [['Piece', 1, 15, 13], ['Dabbi', 12, 160, 145]], 10, true),
    mk('ITM-0520', 'Pencil Sharpener', 'Pencils', [['Piece', 1, 10, 9], ['Dabbi', 24, 210, 195]], 6, true),
    mk('ITM-0233', 'Register Copy 200 pages', 'Registers', [['Piece', 1, 180, 165], ['Dozen', 12, 2100, 1950]], 140, true),
    mk('ITM-0618', 'Gum Stick 21g', 'Glue', [['Piece', 1, 130, 120], ['Dabba', 12, 1500, 1400]], 95, true),
    mk('ITM-0450', 'Permanent Marker Black', 'Markers', [['Piece', 1, 60, 55], ['Dabbi', 10, 560, 520]], 40, true),
    mk('ITM-0151', 'Chart Paper (mixed colours)', 'Paper', [['Sheet', 1, 25, 22], ['Packet', 50, 1100, 1000]], 16),
    mk('ITM-0530', 'Scale 12 inch', 'Geometry', [['Piece', 1, 30, 27], ['Dozen', 12, 330, 300]], 20, true),
  ];
  // pens, pencils, sharpeners, markers: the retail counter keeps its own stock of these
  for (const it of items) if (['Pens', 'Pencils', 'Markers'].includes(it.category)) it.counter = true;
  await putMany('items', items);
  const moves: Move[] = items.map((it, i) => ({ id: uid(), updatedAt: 0, itemId: it.id, locId: loc.id, qty: [340, 85, 10374, 4200, 360, 2400, 800, 120, 600, 240, 900, 300][i], kind: 'open', ref: 'Opening stock', date: Date.now() }));
  await putMany('moves', moves);
  // a small stock on the retail counter for its own items
  await putMany('moves', items.filter((it) => it.counter).map((it) => ({ id: uid(), updatedAt: 0, itemId: it.id, locId: 'loc-counter', qty: it.units.length > 1 ? [...it.units].sort((a, b) => a.factor - b.factor)[1].factor * 3 + 4 : 30, kind: 'open' as const, ref: 'Opening stock', date: Date.now() })));
  if (!(await db.users.where('username').equals('counter').first())) await put('users', { id: uid(), updatedAt: 0, username: 'counter', name: 'Counter', roles: ['Counter'], pass: hashPass('counter', 'counter123'), active: true } as User);
  const c = (code: string, name: string, shop: string, phone: string, area: string, type: Customer['type'], pricing: Customer['pricing'], limit: number, opening: number): Customer => ({
    id: uid(), updatedAt: 0, code, name, shop, phone, city: 'Lahore', area, type, pricing, limit, opening, terms: type === 'credit' ? '30 days' : '', notes: '', active: true,
  });
  await putMany('customers', [
    c('CUS-0001', 'Ali Traders', 'Ali Traders', '03000000101', 'Urdu Bazar', 'credit', 'wholesale', 200000, 25400),
    c('CUS-0002', 'Bismillah Book Depot', 'Bismillah Book Depot', '03000000102', 'Anarkali', 'monthly', 'wholesale', 150000, 0),
    c('CUS-0003', 'City School Supplies', 'City School Supplies', '03000000103', 'Johar Town', 'credit', 'wholesale', 300000, 0),
    c('CUS-0004', 'Zubair General Store', 'Zubair General Store', '03000000109', 'Shadman', 'cash', 'retail', 0, 0),
    c('CUS-0005', 'Kids Corner Stationery', 'Kids Corner', '03000000110', 'DHA', 'advance', 'retail', 0, -8500),
  ]);
  const v = (code: string, name: string, contact: string, phone: string, city: string, opening: number, terms: string): Vendor => ({ id: uid(), updatedAt: 0, code, name, contact, phone, city, address: '', opening, terms, notes: '', active: true });
  await putMany('vendors', [
    v('VEN-0001', 'Ravi Paper Mills', 'Sales desk', '042-0000201', 'Lahore', 85000, '15 days'),
    v('VEN-0002', 'Neelam Pens Distributor', 'Order desk', '042-0000202', 'Lahore', 0, '7 days'),
    v('VEN-0003', 'Shan Office Supplies', 'Accounts', '021-0000203', 'Karachi', 0, 'Advance'),
  ]);
}
