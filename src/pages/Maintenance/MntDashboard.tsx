// V_33.0 — Screen 5: Admin Dashboard. Outstanding as of a date, net
// collections in a period, advance, customers and flats pending; building-
// wise dues, employee-wise collections, age of the oldest unpaid month and
// the pending list (WhatsApp from the flat's page). Every figure drills in.
import React, { useCallback, useEffect, useState } from 'react';
import type { AppTheme } from '../../styles/theme';
import { toast } from '@/utils/toast';
import { mnt, errText, MntDashboard as Dash } from '../../services/maintenanceService';
import { rs, monthLabel, todayYmd, AGE_LABEL, STATUS_TONE, Pill, Stat, StateBox } from './mntUi';

const MntDashboard: React.FC<{ t: AppTheme; accent: string; onOpenLedger: (id: number) => void; onCollect: (id: number) => void }> = ({ t, accent, onOpenLedger, onCollect }) => {
  const today = todayYmd();
  const [f, setF] = useState({ as_of: today, from: `${today.slice(0, 7)}-01`, to: today, building_id: '', employee_id: '', status: '', age: '' });
  const [d, setD] = useState<Dash | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setD(await mnt.dashboard(Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')))); } catch (e) { setError(errText(e, 'Could not load the dashboard.')); }
  }, [f]);
  useEffect(() => { void load(); }, [load]);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  // Phones: the filters fold away so the totals are on the first screen.
  const [narrow] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches);
  const [showFilters, setShowFilters] = useState(!narrow);
  // Safe to run any time: only missing months are added (never twice).
  const [running, setRunning] = useState(false);
  // UAT only — sample data to try every case (the server checks it is UAT).
  const [sample, setSample] = useState<{ available: boolean; accounts: number } | null>(null);
  const [sampleBusy, setSampleBusy] = useState(false);
  useEffect(() => { mnt.sampleStatus().then(setSample).catch(() => setSample(null)); }, []);
  const sampleAction = async (loadIt: boolean) => {
    if (!loadIt && !window.confirm('Remove all sample maintenance data? Only the sample flats are removed.')) return;
    setSampleBusy(true);
    try {
      if (loadIt) { const r = await mnt.loadSample(); toast.success(`Sample data loaded: ${r.accounts} flats in ${r.old_building} and ${r.new_building}`); }
      else { const r = await mnt.removeSample(); toast.success(`Sample data removed (${r.removed} flats)`); }
      setSample(await mnt.sampleStatus()); void load();
    } catch (e) { toast.error(errText(e)); } finally { setSampleBusy(false); }
  };
  const runNow = async () => {
    setRunning(true);
    try { const r = await mnt.runBilling(); if (r.accounts === 0) { toast.info('No flat is set up for maintenance yet, so there is nothing to bill. Start in Building & Customer.'); void load(); return; } toast.success(`Billing done · ${r.added} month${r.added === 1 ? '' : 's'} added${r.skipped_no_rate ? ` · ${r.skipped_no_rate} waiting for a rate` : ''}`); void load(); }
    catch (e) { toast.error(errText(e)); } finally { setRunning(false); }
  };

  const card: React.CSSProperties = { background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` };
  const input: React.CSSProperties = { border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText };
  const th: React.CSSProperties = { background: t.insetBg, color: t.textPrimary };
  const td: React.CSSProperties = { borderTop: `1px solid ${t.divider}`, color: t.textPrimary };
  if (error) return <StateBox t={t} kind="error" text={error} onRetry={() => void load()} />;
  if (!d) return <StateBox t={t} kind="loading" />;
  const pendingFiltered = d.pending;
  const activeFilters = [f.building_id, f.employee_id, f.status, f.age].filter(Boolean).length;
  const maxB = Math.max(1, ...d.buildings.map((b) => b.outstanding));
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <section className="mnt-card" style={card}>
        {narrow && (
          <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters((x) => !x)}
            style={{ width: '100%', minHeight: 44, display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'none', border: 'none', color: t.textPrimary, fontWeight: 800, fontSize: 14, cursor: 'pointer', padding: 0 }}>
            <span>Filters{activeFilters ? ` · ${activeFilters} on` : ''}</span><span aria-hidden>{showFilters ? '▴' : '▾'}</span>
          </button>
        )}
        {showFilters && <div className="mnt-form" style={narrow ? { marginTop: 8 } : undefined}>
          <label className="mnt-field">Outstanding as of<input type="date" value={f.as_of} max={today} onChange={(e) => set('as_of', e.target.value)} style={input} /></label>
          <label className="mnt-field">Collections from<input type="date" value={f.from} onChange={(e) => set('from', e.target.value)} style={input} /></label>
          <label className="mnt-field">to<input type="date" value={f.to} onChange={(e) => set('to', e.target.value)} style={input} /></label>
          <label className="mnt-field">Building
            <select value={f.building_id} onChange={(e) => set('building_id', e.target.value)} style={input}><option value="">All buildings</option>{d.filters.buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          </label>
          <label className="mnt-field">Collector
            <select value={f.employee_id} onChange={(e) => set('employee_id', e.target.value)} style={input}><option value="">All collectors</option>{d.filters.employees.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          </label>
          <label className="mnt-field">Status
            <select value={f.status} onChange={(e) => set('status', e.target.value)} style={input}><option value="">Any</option>{Object.entries(STATUS_TONE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          </label>
          <label className="mnt-field">Oldest unpaid
            <select value={f.age} onChange={(e) => set('age', e.target.value)} style={input}><option value="">Any age</option>{Object.entries(AGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
        </div>}
      </section>

      {sample?.available && (
        <div className="mnt-row" style={{ justifyContent: 'space-between', gap: 10, padding: '10px 14px', borderRadius: 12, background: '#fef3c7', color: '#92400e', border: '1px dashed #f59e0b', fontSize: 13 }}>
          <span><b>UAT test copy:</b> {sample.accounts ? `sample data is loaded (${sample.accounts} flats, names end with “(sample)”).` : 'load sample flats to try every case (advance, old dues, rate rise, sold flat, ageing).'}</span>
          {sample.accounts
            ? <button type="button" disabled={sampleBusy} onClick={() => void sampleAction(false)} className="master-btn-primary" style={{ background: '#fff', color: '#b91c1c', border: '1px solid #fca5a5' }}>{sampleBusy ? 'Removing…' : 'Remove sample data'}</button>
            : <button type="button" disabled={sampleBusy} onClick={() => void sampleAction(true)} className="master-btn-primary" style={{ background: '#92400e', color: '#fff', border: '1px solid #92400e' }}>{sampleBusy ? 'Loading…' : 'Load sample data'}</button>}
        </div>
      )}
      <div className="mnt-row" style={{ justifyContent: 'space-between', fontSize: 12.5, color: t.textSecondary }}>
        <span>{d.billing ? <>Monthly billing last ran {d.billing.last_run_at ? new Date(d.billing.last_run_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '—'}{d.billing.error ? <b style={{ color: '#b91c1c' }}> · failed: {d.billing.error}</b> : ''}</> : 'Monthly billing has not run yet.'}</span>
        <button type="button" disabled={running} onClick={() => void runNow()} className="master-btn-primary" style={{ background: t.surfaceBg, color: accent, border: `1px solid ${accent}` }}>{running ? 'Running…' : 'Run billing now'}</button>
      </div>
      <div className="mnt-grid" style={{ marginBottom: 0 }}>
        <Stat t={t} label={`Outstanding · ${f.as_of === today ? 'today' : f.as_of}`} value={rs(d.totals.outstanding)} tone="#b91c1c" sub={d.totals.unknown_earlier_due ? `incl. ${rs(d.totals.unknown_earlier_due)} earlier · period unknown` : undefined} onClick={() => set('status', '')} />
        <Stat t={t} label="Collected (net)" value={rs(d.totals.collections)} tone={d.totals.collections < 0 ? '#b91c1c' : '#166534'}
          sub={d.totals.reversed ? `received ${rs(d.totals.received ?? 0)} · reversed ${rs(d.totals.reversed)} · ${f.from} – ${f.to}` : `${f.from} – ${f.to}`} />
        <Stat t={t} label="Advance held" value={rs(d.totals.advance)} tone="#1d4ed8" onClick={() => set('status', 'advance')} />
        <Stat t={t} label="Customers" value={d.totals.customers} />
        <Stat t={t} label="Pending customers" value={d.totals.pending_customers} onClick={() => set('status', 'unpaid')} />
        <Stat t={t} label="Pending flats" value={d.totals.pending_flats} onClick={() => set('status', 'partial')} />
      </div>

      <div className="mnt-two">
        <section className="mnt-card" style={card}>
          <div style={{ fontWeight: 900, marginBottom: 8 }}>Dues by building</div>
          {d.buildings.length === 0 ? <div style={{ color: t.textSecondary }}>No accounts yet.</div> : d.buildings.map((b) => (
            <div key={b.building} style={{ display: 'grid', gap: 3, marginBottom: 8 }}>
              <div className="mnt-row" style={{ justifyContent: 'space-between', fontSize: 13.5 }}><b>{b.building}</b><span>{rs(b.outstanding)} · {b.pending_flats}/{b.flats} flats</span></div>
              <div style={{ height: 8, borderRadius: 6, background: t.insetBg, overflow: 'hidden' }}><div style={{ height: '100%', width: `${(b.outstanding / maxB) * 100}%`, background: '#dc2626' }} /></div>
            </div>
          ))}
          <div style={{ fontWeight: 900, margin: '12px 0 8px' }}>Age of the oldest unpaid month</div>
          <div className="mnt-row">
            {Object.entries(AGE_LABEL).map(([k, v]) => (
              <button key={k} type="button" onClick={() => set('age', f.age === k ? '' : k)} aria-pressed={f.age === k}
                style={{ minHeight: 40, padding: '6px 12px', borderRadius: 10, cursor: 'pointer', fontWeight: 700, fontSize: 13, border: `1px solid ${f.age === k ? accent : t.inputBorder}`, background: f.age === k ? accent : t.surfaceBg, color: f.age === k ? '#fff' : t.textPrimary }}>
                {v}: {d.ages[k] ?? 0}
              </button>
            ))}
          </div>
        </section>
        <section className="mnt-card" style={card}>
          <div style={{ fontWeight: 900, marginBottom: 8 }}>Collections by employee</div>
          <div className="mnt-table-wrap">
            <table className="mnt-table">
              <thead><tr><th style={th}>Employee</th><th style={th}>Receipts</th><th style={th}>Net collected</th></tr></thead>
              <tbody>{d.employees.length === 0 ? <tr><td colSpan={3} style={{ ...td, textAlign: 'center' }}>No collections in this period.</td></tr>
                : d.employees.map((e) => <tr key={e.employee_id ?? 0}><td style={td}>{e.name}</td><td style={td}>{e.receipts}</td><td style={{ ...td, fontWeight: 800 }}>{rs(e.net)}</td></tr>)}</tbody>
            </table>
          </div>
          <div style={{ fontSize: 12, color: t.textSecondary, marginTop: 6 }}>By who collected; register receipts and advance used each month are not counted again.</div>
        </section>
      </div>

      <section className="mnt-card" style={{ ...card, padding: 0 }}>
        <div style={{ fontWeight: 900, padding: '12px 14px' }}>Pending ({pendingFiltered.length})</div>
        <div className="mnt-table-wrap">
          <table className="mnt-table mnt-stack">
            <thead><tr><th style={th}>Flat</th><th style={th}>Customer</th><th style={th}>Collector</th><th style={th}>Due</th><th style={th}>Since</th><th style={th}>Status</th><th style={th}></th></tr></thead>
            <tbody>{pendingFiltered.length === 0 ? <tr><td colSpan={7} style={{ ...td, textAlign: 'center' }}>Nothing pending for these filters.</td></tr>
              : pendingFiltered.map((p) => (
                <tr key={p.id}>
                  <td style={td} data-l="Flat"><b>{p.flat_label}</b></td>
                  <td style={td} data-l="Customer">{p.customer_name ?? '—'}{p.customer_mobile ? <div style={{ fontSize: 12, color: t.textSecondary }}>{p.customer_mobile}</div> : null}</td>
                  <td style={td} data-l="Collector">{p.collector_name ?? '—'}</td>
                  <td style={{ ...td, fontWeight: 800, color: '#b91c1c' }} data-l="Due">{rs(p.outstanding)}</td>
                  <td style={td} data-l="Since">{p.oldest_unpaid_month ? `${monthLabel(p.oldest_unpaid_month)} · ${p.unpaid_months} mo` : p.unknown_due ? 'Earlier · unknown' : '—'}</td>
                  <td style={td} data-l="Status"><Pill bg={STATUS_TONE[p.status]?.bg ?? '#eee'} fg={STATUS_TONE[p.status]?.fg ?? '#333'}>{STATUS_TONE[p.status]?.label ?? p.status}</Pill>{!p.verified ? <> <Pill bg="#fef3c7" fg="#92400e">Not verified</Pill></> : null}</td>
                  <td style={td} data-l=""><div className="mnt-row">
                    <button type="button" className="master-btn-primary" onClick={() => onCollect(p.id)}>Collect / WhatsApp</button>
                    <button type="button" className="master-btn-primary" onClick={() => onOpenLedger(p.id)} style={{ background: t.surfaceBg, color: accent, border: `1px solid ${accent}` }}>Ledger</button>
                  </div></td>
                </tr>
              ))}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default MntDashboard;
