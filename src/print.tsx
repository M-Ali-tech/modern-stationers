import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { Sale, Customer, Account, Settings, Receipt } from './db';
import { fmt, dateText, timeText, lineNet, clearedSum, pendingSum } from './logic';

export type PrintSize = 'A4' | 'A5' | '80mm';
export interface BillData { sale: Sale; customer: Customer | null; accounts: Account[]; settings: Settings; prevBalance: number | null; copy?: boolean; extra?: number }

export function Bill({ sale: s, customer: c, accounts, settings, prevBalance, size, copy, extra }: BillData & { size: PrintSize }) {
  const cls = size === 'A4' ? 'a4' : size === 'A5' ? 'a5' : 't80';
  const t80 = size === '80mm';
  const paid = clearedSum(s.pays); const pend = pendingSum(s.pays);
  const accName = (id: string) => accounts.find((a) => a.id === id)?.name || '';
  const discAmt = s.gross + (s.delivery || 0) + (s.tax || 0) - s.total;
  return (
    <div className={'bill ' + cls}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: t80 ? 14 : 20, fontWeight: 700 }}>{settings.company}</div>
        <div>{[settings.address, settings.phone].filter(Boolean).join(' · ')}</div>
        <div style={{ fontWeight: 700, letterSpacing: '0.15em', borderTop: '1px solid #000', borderBottom: '1px solid #000', margin: '6px 0', padding: '3px 0' }}>{s.status === 'draft' ? 'DRAFT' : s.status === 'quote' ? 'QUOTATION' : 'INVOICE'}{copy ? ' · DUPLICATE' : ''}</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span>No. <b>{s.no}</b></span><span>{dateText(s.date)} {timeText(s.date)}</span></div>
      <div style={{ margin: '6px 0', padding: t80 ? 0 : '6px 8px', border: t80 ? 0 : '1px solid #000', borderRadius: 4 }}>
        <b>{c ? c.name + ' (' + c.code + ')' : (s.walkinName || 'Walk-in Customer')}</b>
        {(c?.phone || s.walkinPhone) && <div>{c?.phone || s.walkinPhone}{c?.area ? ' · ' + c.area : ''}</div>}
      </div>
      <table>
        <thead><tr style={{ borderBottom: '1px solid #000' }}>{!t80 && <th>#</th>}{!t80 && <th>Code</th>}<th>Item</th><th className="r">Qty</th>{!t80 && <th>Unit</th>}<th className="r">Rate</th><th className="r">Amount</th></tr></thead>
        <tbody>
          {s.lines.map((l, i) => (
            <tr key={i}>{!t80 && <td>{i + 1}</td>}{!t80 && <td>{l.code || ''}</td>}<td>{t80 && l.code ? <span style={{ fontSize: '0.85em' }}>{l.code} · </span> : null}{l.name}{l.disc ? <div style={{ fontSize: '0.85em' }}>disc. {l.discType === '%' ? l.disc + '%' : fmt(l.disc)}</div> : null}</td>
              <td className="r">{l.qty}{t80 ? ' ' + l.unit : ''}</td>{!t80 && <td>{l.unit}</td>}<td className="r">{fmt(l.rate)}</td><td className="r">{fmt(lineNet(l))}</td></tr>
          ))}
        </tbody>
      </table>
      <div style={{ borderTop: '1px solid #000', marginTop: 4, paddingTop: 4, marginLeft: t80 ? 0 : '45%' }}>
        <Row k="Items total" v={fmt(s.gross)} />
        {discAmt > 0 && <Row k="Bill discount" v={'−' + fmt(discAmt)} />}
        {(s.delivery || 0) > 0 && <Row k="Delivery charges" v={fmt(s.delivery || 0)} />}
        {(s.tax || 0) > 0 && <Row k="Tax" v={fmt(s.tax || 0)} />}
        <Row k="BILL TOTAL (PKR)" v={fmt(s.total)} b />
        {s.pays.filter((p) => p.cleared).map((p, i) => <Row key={i} k={'Received · ' + accName(p.accId)} v={fmt(p.amount)} />)}
        {pend > 0 && <Row k="Cheque (pending)" v={fmt(pend)} />}
        {s.total - paid > 0.5 ? <Row k="Balance of this bill" v={fmt(s.total - paid)} b /> : paid - s.total > 0.5 ? <Row k="Change" v={fmt(paid - s.total)} /> : null}
      </div>
      {s.status === 'quote' && <div style={{ marginTop: 6 }}>Valid till: {s.validTill || '–'}. Prices may change after this date.</div>}
      {c && prevBalance !== null && s.status !== 'quote' && (
        <div style={{ border: '1.5px solid #000', borderRadius: 4, padding: '4px 8px', marginTop: 6 }}>
          <Row k="Previous balance" v={fmt(prevBalance)} />
          <Row k="This bill" v={fmt(s.total)} />
          <Row k="Received" v={'−' + fmt(paid + (extra || 0))} />
          <Row k="NEW BALANCE" v={fmt(prevBalance + s.total - paid - (extra || 0))} b />
        </div>
      )}
      {s.remarks && <div style={{ marginTop: 6 }}>Remarks: {s.remarks}</div>}
      <div style={{ textAlign: 'center', marginTop: 10 }}>{settings.footer}</div>
      <div style={{ textAlign: 'center', fontSize: '0.85em' }}>Served by {s.by}</div>
    </div>
  );
}
const Row = ({ k, v, b }: { k: string; v: string; b?: boolean }) => (<div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: b ? 700 : 400 }}><span>{k}</span><span>{v}</span></div>);

/** Print one bill: renders it off-screen, opens the print dialog, then cleans up. */
export function printBill(data: BillData, size: PrintSize) {
  const el = document.createElement('div');
  el.className = 'print-area';
  el.style.position = 'fixed'; el.style.left = '-10000px'; el.style.top = '0';
  document.body.appendChild(el);
  const style = document.createElement('style');
  style.textContent = '@page { size: ' + (size === 'A4' ? 'A4' : size === 'A5' ? 'A5' : '80mm auto') + '; margin: ' + (size === '80mm' ? '2mm' : '8mm') + '; } @media print { .print-area { left: 0 !important; } }';
  document.head.appendChild(style);
  const root = createRoot(el);
  flushSync(() => root.render(<Bill {...data} size={size} />));
  const done = () => { root.unmount(); el.remove(); style.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => { window.print(); setTimeout(done, 1000); }, 50);
}

export function billText(d: BillData): string {
  const s = d.sale; const paid = clearedSum(s.pays);
  const lines = s.lines.map((l) => `• ${l.name} – ${l.qty} ${l.unit} × ${fmt(l.rate)} = ${fmt(lineNet(l))}`);
  const out = [`*${d.settings.company}*`, `Bill ${s.no} · ${dateText(s.date)}`, d.customer ? d.customer.name : (s.walkinName || 'Walk-in'), '', ...lines, '', `*Total: PKR ${fmt(s.total)}*`, `Received: PKR ${fmt(paid)}`];
  if (d.customer && d.prevBalance !== null) out.push(`Previous balance: PKR ${fmt(d.prevBalance)}`, `*New balance: PKR ${fmt(d.prevBalance + s.total - paid)}*`);
  out.push('', d.settings.footer);
  return out.join('\n');
}
export function receiptText(r: Receipt, c: Customer, settings: Settings, newBal: number, saleNo: (id: string) => string) {
  const amt = r.pays.reduce((a, p) => a + p.amount, 0);
  return [`*${settings.company}*`, `Payment receipt ${r.no} · ${dateText(r.date)}`, c.name, '', `Received: PKR ${fmt(amt)}`, r.alloc.length ? 'Against: ' + r.alloc.map((a) => saleNo(a.saleId) + ' (' + fmt(a.amount) + ')').join(', ') : 'On account',
    `Balance now: PKR ${fmt(newBal)}`, '', 'Thank you.'].join('\n');
}
export const waLink = (phone: string, text: string) => {
  let p = phone.replace(/[^0-9]/g, ''); if (p.startsWith('0')) p = '92' + p.slice(1);
  return 'https://wa.me/' + p + '?text=' + encodeURIComponent(text);
};

// ---------- Generic document print (purchases, returns, transfers, quotations) ----------
export interface DocData {
  title: string; no: string; date: number; party?: string; partyLines?: string[]; settings: Settings;
  cols: string[]; rows: (string | number)[][]; totals?: [string, string][]; notes?: string[];
}
export function DocPrint({ d, size }: { d: DocData; size: PrintSize }) {
  // a column is right-aligned when it holds numbers (not the # column)
  const numCol = (j: number) => j > 0 && d.rows.length > 0 && d.rows.every((r) => r[j] === '' || typeof r[j] === 'number' || /^[−\-]?[\d,.]+%?$/.test(String(r[j])));
  const cls = size === 'A4' ? 'a4' : size === 'A5' ? 'a5' : 't80';
  return (
    <div className={'bill ' + cls}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: size === '80mm' ? 14 : 20, fontWeight: 700 }}>{d.settings.company}</div>
        <div>{[d.settings.address, d.settings.phone].filter(Boolean).join(' · ')}</div>
        <div style={{ fontWeight: 700, letterSpacing: '0.12em', borderTop: '1px solid #000', borderBottom: '1px solid #000', margin: '6px 0', padding: '3px 0' }}>{d.title.toUpperCase()}</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>No. <b>{d.no}</b></span><span>{dateText(d.date)} {timeText(d.date)}</span></div>
      {d.party && <div style={{ margin: '6px 0', padding: '6px 8px', border: '1px solid #000', borderRadius: 4 }}><b>{d.party}</b>{(d.partyLines || []).map((l, i) => <div key={i}>{l}</div>)}</div>}
      <table><thead><tr style={{ borderBottom: '1px solid #000' }}>{d.cols.map((c, i) => <th key={i} className={numCol(i) ? 'r' : ''}>{c}</th>)}</tr></thead>
        <tbody>{d.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={numCol(j) ? 'r' : ''}>{c}</td>)}</tr>)}</tbody></table>
      {d.totals && <div style={{ borderTop: '1px solid #000', marginTop: 4, paddingTop: 4, marginLeft: size === '80mm' ? 0 : '45%' }}>{d.totals.map(([k, v], i) => <Row key={i} k={k} v={v} b={i === d.totals!.length - 1} />)}</div>}
      {(d.notes || []).map((n, i) => <div key={i} style={{ marginTop: 6 }}>{n}</div>)}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 28 }}><span>Prepared by ____________</span><span>Received by ____________</span></div>
    </div>
  );
}
export function printDoc(d: DocData, size: PrintSize = 'A4') {
  const el = document.createElement('div'); el.className = 'print-area'; el.style.position = 'fixed'; el.style.left = '-10000px'; el.style.top = '0';
  document.body.appendChild(el);
  const style = document.createElement('style');
  style.textContent = '@page { size: ' + (size === 'A4' ? 'A4' : size === 'A5' ? 'A5' : '80mm auto') + '; margin: 8mm; } @media print { .print-area { left: 0 !important; } }';
  document.head.appendChild(style);
  const root = createRoot(el); flushSync(() => root.render(<DocPrint d={d} size={size} />));
  const done = () => { root.unmount(); el.remove(); style.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done); setTimeout(() => { window.print(); setTimeout(done, 1000); }, 50);
}
