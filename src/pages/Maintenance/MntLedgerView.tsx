// V_33.0 — Screen 2: Customer Ledger. Summary, month-wise view (opening,
// charge, paid, remaining, status) and transactions (receipt, employee,
// mode, reference, running balance). Search by date, reprint, statement.
import React, { useCallback, useEffect, useState } from 'react';
import { MdDownload, MdArrowBack } from 'react-icons/md';
import { toast } from '@/utils/toast';
import type { AppTheme } from '../../styles/theme';
import { mnt, errText, MntLedger, MntReceipt } from '../../services/maintenanceService';
import { rs, monthLabel, dateLabel, MODE_LABEL, Pill, STATUS_TONE, StateBox, Stat, toPaise, wingLabel } from './mntUi';
import MntReceiptModal from './MntReceiptModal';

const TYPE_LABEL: Record<string, string> = {
  opening_debt: 'Earlier dues (period unknown)', opening_credit: 'Earlier advance', historical_charge: 'Register charge',
  historical_receipt: 'Register receipt', charge: 'Monthly charge', receipt: 'Receipt', reversal: 'Receipt reversed', correction: 'Correction',
};

const MntLedgerView: React.FC<{ t: AppTheme; accent: string; id: number; admin: boolean; onBack: () => void }> = ({ t, accent, id, admin, onBack }) => {
  const [data, setData] = useState<MntLedger | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'months' | 'transactions'>('months');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [receipt, setReceipt] = useState<MntReceipt | null>(null);
  const load = useCallback(async () => {
    setError('');
    try { setData(await mnt.ledger(id, { from: from || undefined, to: to || undefined })); } catch (e) { setError(errText(e, 'Could not load the ledger.')); }
  }, [id, from, to]);
  useEffect(() => { void load(); }, [load]);

  const openReceipt = async (rid: number) => { try { setReceipt(await mnt.receipt(rid)); } catch (e) { toast.error(errText(e)); } };
  const statement = async () => {
    try {
      const blob = await mnt.statement(id, { from: from || undefined, to: to || undefined });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = `maintenance-${data?.account.flat_label.replace(/[^\w-]+/g, '-') ?? id}.csv`; link.click();
      URL.revokeObjectURL(url);
    } catch (e) { toast.error(errText(e)); }
  };
  const reverse = async (rid: number, no: string) => {
    const reason = window.prompt(`Why reverse receipt ${no}? (cheque bounced, wrong flat, …)`);
    if (!reason?.trim()) return;
    try { await mnt.reverse(rid, reason.trim()); toast.success(`${no} reversed`); void load(); } catch (e) { toast.error(errText(e)); }
  };
  const correction = async () => {
    const amt = window.prompt('Correction in ₹ (+ adds to due, − reduces due):');
    if (!amt) return;
    const reason = window.prompt('Reason for the correction:');
    if (!reason?.trim()) return;
    try { await mnt.correction(id, { amount_paise: toPaise(amt), reason: reason.trim() }); toast.success('Correction saved'); void load(); } catch (e) { toast.error(errText(e)); }
  };
  const verify = async () => {
    try { await mnt.updateAccount(id, { verified: true }); toast.success('Marked as verified — reminders allowed'); void load(); } catch (e) { toast.error(errText(e)); }
  };

  if (error) return <StateBox t={t} kind="error" text={error} onRetry={() => void load()} />;
  if (!data) return <StateBox t={t} kind="loading" />;
  const a = data.account; const s = data.summary;
  const card: React.CSSProperties = { background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` };
  const th: React.CSSProperties = { background: t.insetBg, color: t.textPrimary };
  const td: React.CSSProperties = { borderTop: `1px solid ${t.divider}`, color: t.textPrimary };
  const input: React.CSSProperties = { border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText, minHeight: 40, borderRadius: 8, padding: '6px 8px', fontSize: 14 };
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <section className="mnt-card" style={card}>
        <div className="mnt-row" style={{ justifyContent: 'space-between' }}>
          <div className="mnt-row">
            <button type="button" onClick={onBack} aria-label="Back" style={{ border: 'none', background: 'none', cursor: 'pointer', color: t.textPrimary }}><MdArrowBack size={22} /></button>
            <div>
              <div style={{ fontSize: 18, fontWeight: 900 }}>{a.customer_name ?? 'Owner not linked'}</div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: accent }}>{a.building_name} · {wingLabel(a.wing_name)} · Flat {a.flat_number}</div>
              <div style={{ fontSize: 12.5, color: t.textSecondary }}>
                Possession {dateLabel(a.possession_date)} · billing from {monthLabel(a.billing_start_month)}{a.cutoff_month ? ` · paper register up to ${monthLabel(a.cutoff_month)}` : ''}{a.status === 'closed' ? ` · closed after ${monthLabel(a.closed_month)}` : ''}
              </div>
            </div>
          </div>
          <div className="mnt-row">
            <Pill bg={STATUS_TONE[s.status].bg} fg={STATUS_TONE[s.status].fg}>{STATUS_TONE[s.status].label}</Pill>
            {!a.verified && <Pill bg="#fef3c7" fg="#92400e">Old dues not verified</Pill>}
            {admin && !a.verified && <button type="button" className="master-btn-primary" onClick={() => void verify()}>Mark verified</button>}
          </div>
        </div>
      </section>

      <div className="mnt-grid" style={{ marginBottom: 0 }}>
        <Stat t={t} label="Outstanding" value={rs(s.outstanding)} tone="#b91c1c" />
        <Stat t={t} label="Advance available" value={rs(s.credit)} tone="#1d4ed8" />
        <Stat t={t} label="Monthly rate" value={rs(s.monthly_rate)} />
        <Stat t={t} label="Total received" value={rs(s.total_received)} tone="#166534" />
        <Stat t={t} label="Last payment" value={s.last_payment ? rs(s.last_payment.amount) : '—'} sub={s.last_payment ? dateLabel(s.last_payment.date) : undefined} />
        <Stat t={t} label="Unpaid months" value={s.unpaid_months} sub={s.oldest_unpaid_month ? `oldest ${monthLabel(s.oldest_unpaid_month)}` : s.unknown_due ? 'earlier dues only' : 'none'} />
      </div>
      {s.unknown_due > 0 && <div style={{ padding: '8px 12px', borderRadius: 10, background: '#ede9fe', color: '#5b21b6', fontWeight: 700, fontSize: 13 }}>Earlier dues · period unknown: {rs(s.unknown_due)} (from the paper register; months not known)</div>}
      {data.plan && (
        <div style={{ padding: '8px 12px', borderRadius: 10, background: data.plan.full ? '#dcfce7' : '#fef3c7', color: data.plan.full ? '#166534' : '#92400e', fontWeight: 700, fontSize: 13 }}>
          Advance plan: {rs(data.plan.total)} for {monthLabel(data.plan.first_month)} – {monthLabel(data.plan.last_plan_month)} · received {rs(data.plan.received)}
          {data.plan.full ? ' · fully paid, rate locked for these months' : ` · covers about ${data.plan.covered_months} month${data.plan.covered_months === 1 ? '' : 's'}${data.plan.last_covered_month ? ` (to ${monthLabel(data.plan.last_covered_month)})` : ''} · short ${rs(data.plan.shortfall)}`}
        </div>
      )}

      <section className="mnt-card" style={card}>
        <div className="mnt-row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <div className="mnt-row" role="tablist" data-tour="ledger-picker">
            {(['months', 'transactions'] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
                style={{ minHeight: 40, padding: '6px 14px', borderRadius: 999, fontWeight: 700, cursor: 'pointer', border: `1px solid ${view === v ? accent : t.inputBorder}`, background: view === v ? accent : t.surfaceBg, color: view === v ? '#fff' : t.textPrimary }}>
                {v === 'months' ? 'Month-wise' : 'Transactions'}
              </button>
            ))}
          </div>
          <div className="mnt-row">
            <label style={{ fontSize: 12.5, fontWeight: 700 }}>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={input} /></label>
            <label style={{ fontSize: 12.5, fontWeight: 700 }}>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={input} /></label>
            <button type="button" className="master-btn-primary" onClick={() => void statement()}><MdDownload size={16} /> Statement</button>
            {admin && <button type="button" className="master-btn-primary" onClick={() => void correction()} style={{ background: t.surfaceBg, color: accent, border: `1px solid ${accent}` }}>Correction</button>}
          </div>
        </div>
        <div className="mnt-table-wrap">
          {view === 'months' ? (
            <table className="mnt-table mnt-stack">
              <thead><tr><th style={th}>Month</th><th style={th}>Charge</th><th style={th}>Paid / credit applied</th><th style={th}>Remaining</th><th style={th}>Status</th></tr></thead>
              <tbody>
                {data.months.length === 0 ? <tr><td colSpan={5} style={{ ...td, textAlign: 'center' }}>No charges yet.</td></tr>
                  : [...data.months].reverse().filter((m) => (!from || !m.month || m.month >= from.slice(0, 7)) && (!to || !m.month || m.month <= to.slice(0, 7))).map((m) => (
                    <tr key={m.key}>
                      <td style={td} data-l="Month"><b>{m.month ? monthLabel(m.month) : m.label}</b>{m.historical && m.month ? ' · register' : ''}</td>
                      <td style={td} data-l="Charge">{rs(m.amount)}</td>
                      <td style={td} data-l="Paid">{rs(m.paid)}</td>
                      <td style={{ ...td, fontWeight: 800, color: m.remaining ? '#b91c1c' : t.textPrimary }} data-l="Remaining">{rs(m.remaining)}</td>
                      <td style={td} data-l="Status"><Pill bg={STATUS_TONE[m.status].bg} fg={STATUS_TONE[m.status].fg}>{STATUS_TONE[m.status].label}</Pill></td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <table className="mnt-table mnt-stack">
              <thead><tr><th style={th}>Date</th><th style={th}>Entry</th><th style={th}>Receipt</th><th style={th}>Employee</th><th style={th}>Mode · Ref</th><th style={th}>Amount</th><th style={th}>Balance</th><th style={th}></th></tr></thead>
              <tbody>
                {data.transactions.length === 0 ? <tr><td colSpan={8} style={{ ...td, textAlign: 'center' }}>No entries in this range.</td></tr>
                  : [...data.transactions].reverse().map((x) => (
                    <tr key={x.id} style={{ opacity: x.reference_only ? 0.65 : 1 }}>
                      <td style={td} data-l="Date">{dateLabel(x.date)}</td>
                      <td style={td} data-l="Entry">{TYPE_LABEL[x.type] ?? x.type}{x.month ? ` · ${monthLabel(x.month)}` : ''}{x.reference_only ? ' · reference only' : ''}{x.note ? <div style={{ fontSize: 12, color: t.textSecondary }}>{x.note}</div> : null}</td>
                      <td style={td} data-l="Receipt">{x.receipt_no ? <button type="button" onClick={() => void openReceipt(x.receipt_id!)} style={{ background: 'none', border: 'none', color: accent, fontWeight: 700, cursor: 'pointer', padding: 0 }}>{x.receipt_no}</button> : '—'}{x.receipt_status === 'reversed' && x.type === 'receipt' ? <> <Pill bg="#fee2e2" fg="#b91c1c">Reversed</Pill></> : null}</td>
                      <td style={td} data-l="Employee">{x.employee ?? (x.historical ? 'Register' : '—')}</td>
                      <td style={td} data-l="Mode">{x.mode ? `${MODE_LABEL[x.mode] ?? x.mode}${x.reference ? ` · ${x.reference}` : ''}` : '—'}</td>
                      <td style={{ ...td, fontWeight: 800, color: x.amount < 0 ? '#166534' : '#b91c1c' }} data-l="Amount">{x.amount < 0 ? `− ${rs(-x.amount)}` : x.amount > 0 ? `+ ${rs(x.amount)}` : '—'}</td>
                      <td style={td} data-l="Balance">{x.running_balance == null ? '—' : x.running_balance < 0 ? `Adv ${rs(-x.running_balance)}` : rs(x.running_balance)}</td>
                      <td style={td} data-l="">{admin && x.type === 'receipt' && x.receipt_status === 'posted' && <button type="button" onClick={() => void reverse(x.receipt_id!, x.receipt_no!)} style={{ background: 'none', border: '1px solid #fca5a5', color: '#b91c1c', borderRadius: 8, padding: '4px 8px', cursor: 'pointer', fontSize: 12 }}>Reverse</button>}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
      {receipt && <MntReceiptModal r={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
};

export default MntLedgerView;
