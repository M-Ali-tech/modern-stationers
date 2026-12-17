import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { put, uid, type Shift } from '../db';
import { pkr, num, dateText, timeText, loadAll, accountRows, nextNo, log, can } from '../logic';
import { useApp, Head, Badge, Field, Stat } from '../ui';

/** Retail counter: open the day with the cash in the galla, close it with a count. */
export function DayClose(_: { p: Record<string, string> }) {
  const { user, settings, toast, open } = useApp();
  const d = useLiveQuery(loadAll, []);
  const [counted, setCounted] = useState(''); const [note, setNote] = useState(''); const [openCash, setOpenCash] = useState('');
  if (!d) return <div className="page muted">Loading…</div>;
  const acc = d.accounts.find((a) => a.id === (settings.counterAccId || 'acc-counter')) || d.accounts.find((a) => a.kind === 'cash');
  if (!acc) return <div className="page"><div className="empty">No cash account for the counter. Set it in Settings → Retail counter.</div></div>;
  const shift = d.shifts.find((x) => x.status === 'open' && x.accId === acc.id);
  const rows = shift ? accountRows(acc, d).filter((r) => r.date >= shift.date && !r.pending && !r.bounced) : [];
  const sum = (k: (r: typeof rows[number]) => boolean) => rows.filter(k).reduce((a, r) => a + r.amount, 0);
  const sales = sum((r) => r.kind === 'sale'); const received = sum((r) => r.kind === 'receipt');
  const refunds = sum((r) => r.kind === 'sreturn'); const other = sum((r) => r.kind !== 'sale' && r.kind !== 'receipt' && r.kind !== 'sreturn');
  const expected = shift ? shift.opening + sales + received + refunds + other : 0;
  const bills = shift ? d.sales.filter((s) => s.kind === 'pos' && s.status === 'done' && s.date >= shift.date) : [];
  const udhaar = bills.reduce((a, s) => a + Math.max(0, s.total - s.pays.filter((x) => x.cleared).reduce((b, x) => b + x.amount, 0)), 0);
  const diff = num(counted) - expected;
  const past = d.shifts.filter((x) => x.accId === acc.id && x.status === 'closed' && (can(user, 'cash') || x.by === user.name || x.closedBy === user.name)).slice(0, 30);

  const openDay = async () => {
    const x: Shift = { id: uid(), updatedAt: 0, no: await nextNo('DC'), date: Date.now(), accId: acc.id, opening: num(openCash), by: user.name, status: 'open' };
    await put('shifts', x); await log(user, 'Counter day opened', x.no + ' · opening cash ' + pkr(x.opening), x.id, 'shift'); setOpenCash(''); toast('Counter day opened');
  };
  const close = async () => {
    if (!shift || counted.trim() === '') return;
    const x: Shift = { ...shift, status: 'closed', closeAt: Date.now(), closedBy: user.name, expected, counted: num(counted), diff, note: note.trim() };
    await put('shifts', x);
    await log(user, 'Counter day closed', x.no + ' · expected ' + pkr(expected) + ' · counted ' + pkr(num(counted)) + (Math.abs(diff) > 0.5 ? ' · difference ' + pkr(diff) : ''), x.id, 'shift');
    setCounted(''); setNote(''); toast('Day closed · ' + (Math.abs(diff) < 0.5 ? 'cash matches' : (diff > 0 ? 'extra ' : 'short ') + pkr(Math.abs(diff))));
  };

  return (
    <div className="page">
      <Head title="Counter Day Close" sub={acc.name + (shift ? ' · opened ' + dateText(shift.date) + ' ' + timeText(shift.date) + ' by ' + shift.by : ' · day not opened')}>
        <button className="btn" onClick={() => open({ s: 'QuickSale' })}>Quick Sale</button>
      </Head>
      {!shift ? (
        <div className="card"><h2>Open the counter day</h2>
          <span className="small muted">Count the cash in {acc.name} before the first bill and write it here.</span>
          <div className="row"><input className="inp r" style={{ width: 180 }} value={openCash} onChange={(e) => setOpenCash(e.target.value.replace(/[^0-9]/g, ''))} placeholder="Opening cash" aria-label="Opening cash" autoFocus />
            <button className="btn pri" onClick={() => void openDay()}>Open day</button></div>
        </div>
      ) : (
        <>
          <div className="grid4">
            <Stat k="Opening cash" v={pkr(shift.opening)} />
            <Stat k="Cash from bills" v={pkr(sales)} note={bills.length + ' counter bills'} />
            <Stat k="Refunds and other" v={pkr(refunds + other + received)} note={received ? 'incl. ' + pkr(received) + ' udhaar received' : 'returns, expenses, transfers'} />
            <Stat k="Cash that should be in galla" v={pkr(expected)} color="var(--accent)" />
          </div>
          {udhaar > 0 && <div className="note warn">Udhaar given today: <b>{pkr(udhaar)}</b> (not in the galla).</div>}
          <div className="card"><h2>Close the day</h2>
            <div className="grid2">
              <Field label="Cash counted in galla (PKR) *"><input className="inp r" value={counted} onChange={(e) => setCounted(e.target.value.replace(/[^0-9]/g, ''))} autoFocus aria-label="Cash counted" /></Field>
              <Field label="Note"><input className="inp" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 2,000 given to owner" /></Field>
            </div>
            {counted.trim() !== '' && (
              <div className={'note ' + (Math.abs(diff) < 0.5 ? 'good' : 'bad')}>
                {Math.abs(diff) < 0.5 ? 'Cash matches.' : (diff > 0 ? 'Extra cash: ' : 'Short: ') + pkr(Math.abs(diff))}
              </div>
            )}
            <div className="row"><span className="grow" /><button className="btn pri" disabled={counted.trim() === ''} onClick={() => void close()}>Close day</button></div>
          </div>
          <div className="card"><h2>Cash movements since opening</h2>
            {rows.length === 0 ? <div className="empty">No cash in or out yet.</div> : (
              <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Time</th><th>Details</th><th>Ref</th><th className="r">Amount</th></tr></thead><tbody>
                {rows.map((r, i) => <tr key={i}><td>{timeText(r.date)}</td><td>{r.text}</td><td>{r.kind === 'sale' ? <button className="link" onClick={() => open({ s: 'SaleView', p: { id: r.refId } })}>{r.ref}</button> : r.ref}</td><td className="r" style={{ color: r.amount < 0 ? 'var(--bad)' : undefined }}>{pkr(r.amount)}</td></tr>)}
              </tbody></table></div>
            )}
          </div>
        </>
      )}
      <div className="card"><h2>Past days</h2>
        {past.length === 0 ? <div className="empty">No closed days yet.</div> : (
          <div className="tbl-wrap"><table className="tbl"><thead><tr><th>No.</th><th>Opened</th><th>Closed</th><th className="r">Opening</th><th className="r">Expected</th><th className="r">Counted</th><th>Result</th><th>Note</th></tr></thead><tbody>
            {past.map((x) => (
              <tr key={x.id}><td className="mono">{x.no}</td><td>{dateText(x.date)} {timeText(x.date)} · {x.by}</td><td>{x.closeAt ? timeText(x.closeAt) + ' · ' + x.closedBy : ''}</td>
                <td className="r">{pkr(x.opening)}</td><td className="r">{pkr(x.expected || 0)}</td><td className="r">{pkr(x.counted || 0)}</td>
                <td><Badge s={Math.abs(x.diff || 0) < 0.5 ? 'Matched' : (x.diff! > 0 ? 'Extra ' : 'Short ') + pkr(Math.abs(x.diff!))} /></td><td className="small">{x.note}</td></tr>
            ))}
          </tbody></table></div>
        )}
      </div>
    </div>
  );
}
