import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject, type KeyboardEvent } from 'react';
import type { Settings, User } from './db';

// ---------- App context ----------
export type ScreenName =
  | 'Home' | 'Items' | 'ItemForm' | 'ItemProfile' | 'Customers' | 'CustomerForm' | 'CustomerProfile'
  | 'NewSale' | 'QuickSale' | 'Sales' | 'SaleView' | 'ReceivePayment' | 'ReceiptView' | 'Settings' | 'Users' | 'MyAccount'
  | 'Vendors' | 'VendorForm' | 'VendorProfile' | 'NewPurchase' | 'Purchases' | 'PurchaseView' | 'PayVendor' | 'VPaymentView' | 'PurchaseReturns' | 'NewPurchaseReturn'
  | 'Transfers' | 'NewTransfer' | 'StockCount' | 'Reorder' | 'BulkPrice' | 'WorkOrders' | 'NewWorkOrder'
  | 'Quotations' | 'SalesReturns' | 'NewSalesReturn' | 'CashBank' | 'Reports' | 'ActivityLog' | 'ImportExport' | 'Modules' | 'DayClose';
export interface Screen { s: ScreenName; p?: Record<string, string> }
export type Device = 'desktop' | 'tablet' | 'mobile';
export interface Ctx {
  user: User; settings: Settings; device: Device;
  open: (s: Screen) => void; openNew: (s: Screen) => void; setTitle: (t: string) => void;
  toast: (msg: string) => void; logout: () => void;
}
export const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => { const c = useContext(AppCtx); if (!c) throw new Error('no ctx'); return c; };

export const TITLES: Record<ScreenName, string> = {
  Home: 'Home', Items: 'Items', ItemForm: 'Item', ItemProfile: 'Item', Customers: 'Customers', CustomerForm: 'Customer', CustomerProfile: 'Customer',
  NewSale: 'New Sale', QuickSale: 'Retail Counter', DayClose: 'Day Close', Sales: 'Sales List', SaleView: 'Bill', ReceivePayment: 'Receive Payment', ReceiptView: 'Receipt',
  Settings: 'Settings', Users: 'Users & Roles', MyAccount: 'My Account',
  Vendors: 'Vendors', VendorForm: 'Vendor', VendorProfile: 'Vendor', NewPurchase: 'New Purchase', Purchases: 'Purchases', PurchaseView: 'Purchase', PayVendor: 'Pay Vendor', VPaymentView: 'Vendor Payment',
  PurchaseReturns: 'Purchase Returns', NewPurchaseReturn: 'Purchase Return', Transfers: 'Stock Transfers', NewTransfer: 'Transfer Stock', StockCount: 'Stock Count', Reorder: 'Reorder List',
  BulkPrice: 'Bulk Price Update', WorkOrders: 'Work Orders', NewWorkOrder: 'Work Order', Quotations: 'Quotations', SalesReturns: 'Sales Returns', NewSalesReturn: 'Sales Return',
  CashBank: 'Cash & Bank', Reports: 'Reports', ActivityLog: 'Activity Log', ImportExport: 'Import / Export', Modules: 'All Modules',
};

// ---------- Small parts ----------
export function Head({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="head">
      <div className="grow"><h1>{title}</h1>{sub && <div className="sub">{sub}</div>}</div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}
export const Stat = ({ k, v, note, color }: { k: string; v: ReactNode; note?: string; color?: string }) => (
  <div className="stat"><span className="k">{k}</span><span className="v" style={{ color }}>{v}</span>{note && <span className="small muted">{note}</span>}</div>
);
export function Badge({ s }: { s: string }) {
  const tone = /paid$|^paid|done|active|completed|cleared/i.test(s) && !/partly|unpaid/i.test(s) ? 'good' : /partly|pending|draft|approval|due/i.test(s) ? 'warn' : /unpaid|cancel|over|blocked|out/i.test(s) ? 'bad' : 'blue';
  return <span className={'badge ' + tone}>{s}</span>;
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="lbl">{label}{children}{hint && <span className="small muted" style={{ fontWeight: 400 }}>{hint}</span>}</label>;
}
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const k = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-label={title}>
        <div className="row"><h2 className="grow">{title}</h2><button className="btn ghost" onClick={onClose} aria-label="Close">✕</button></div>
        {children}
      </div>
    </div>
  );
}

// ---------- Search picker (arrow keys, Enter/Tab to pick) ----------
export interface PickItem { key: string; label: string; sub?: string; right?: string }
export function Picker({ value, onChange, results, onPick, placeholder, inputRef, big, onTabEmpty, onEnterEmpty, onUpEmpty, autoFocus, ariaLabel }: {
  value: string; onChange: (v: string) => void; results: PickItem[]; onPick: (key: string, viaTab: boolean) => void; placeholder?: string;
  inputRef?: RefObject<HTMLInputElement | null>; big?: boolean; onTabEmpty?: () => boolean; onEnterEmpty?: () => void; onUpEmpty?: () => void; autoFocus?: boolean; ariaLabel?: string;
}) {
  const [hi, setHi] = useState(0);
  const [open, setOpen] = useState(false);
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef || own;
  const show = open && value.trim() !== '' && results.length > 0;
  const i = Math.min(hi, Math.max(0, results.length - 1));
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && !value.trim() && onUpEmpty) { e.preventDefault(); onUpEmpty(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((i + 1) % Math.max(1, results.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((i - 1 + results.length) % Math.max(1, results.length)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (value.trim() && results.length) { onPick(results[i].key, false); setHi(0); }
      else if (!value.trim()) onEnterEmpty?.();
    } else if (e.key === 'Tab' && !e.shiftKey) {
      if (value.trim() && results.length) { e.preventDefault(); onPick(results[i].key, true); setHi(0); }
      else if (!value.trim() && onTabEmpty && onTabEmpty()) e.preventDefault();
    } else if (e.key === 'Escape') { if (value) { e.stopPropagation(); onChange(''); } setOpen(false); }
  };
  return (
    <div className="picker">
      <input ref={ref} className={'inp' + (big ? ' big' : '')} value={value} placeholder={placeholder} aria-label={ariaLabel || placeholder} autoFocus={autoFocus}
        onChange={(e) => { onChange(e.target.value); setHi(0); setOpen(true); }} onKeyDown={key} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
      {show && (
        <div className="drop">
          {results.map((r, j) => (
            <button key={r.key} type="button" className={j === i ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); onPick(r.key, false); }}>
              <span><div>{r.label}</div>{r.sub && <div className="s">{r.sub}</div>}</span>{r.right && <span className="s">{r.right}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function useDebounced<T>(v: T, ms = 150) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

export const Icon = ({ d, size = 22, color = 'currentColor' }: { d: string; size?: number; color?: string }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
export const ICONS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  plus: 'M12 8v8M8 12h8M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  box: 'M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  doc: 'M7 3h8l4 4v14H7zM15 3v4h4',
};

// ---------- Links: any item or document number opens its own screen ----------
export function ItemLink({ id, children }: { id: string; children: ReactNode }) {
  const { openNew } = useApp();
  return <button type="button" className="link ext" title="Opens in a new tab" onClick={(e) => { e.stopPropagation(); openNew({ s: 'ItemProfile', p: { id } }); }}>{children}</button>;
}
export type DocKind = 'item' | 'sale' | 'purchase' | 'receipt' | 'vpay' | 'customer' | 'vendor' | 'sreturn' | 'preturn' | 'transfer' | 'count' | 'wo';
const DOC_SCREEN: Record<DocKind, ScreenName> = { item: 'ItemProfile', sale: 'SaleView', purchase: 'PurchaseView', receipt: 'ReceiptView', vpay: 'VPaymentView', customer: 'CustomerProfile', vendor: 'VendorProfile', sreturn: 'SalesReturns', preturn: 'PurchaseReturns', transfer: 'Transfers', count: 'StockCount', wo: 'WorkOrders' };
export function DocLink({ kind, id, children }: { kind: DocKind; id: string; children: ReactNode }) {
  const { openNew } = useApp();
  return <button type="button" className="link ext" title="Opens in a new tab" onClick={(e) => { e.stopPropagation(); openNew({ s: DOC_SCREEN[kind], p: { id } }); }}>{children}</button>;
}
