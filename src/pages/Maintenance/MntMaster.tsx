// V_33.0 — Screen 1: Building & Customer Master (admin). Building → wing →
// flat → current customer, with possession, first billing month, monthly
// rate (building default + flat override), collector and plan. A drawer
// sets up a flat, reassigns the collector or transfers to a new owner.
import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from '@/utils/toast';
import type { AppTheme } from '../../styles/theme';
import { mnt, errText, MasterData, MasterFlat } from '../../services/maintenanceService';
import { rs, toPaise, monthLabel, dateLabel, thisMonth, nextMonth, Pill, StateBox, wingLabel } from './mntUi';

const MntMaster: React.FC<{ t: AppTheme; accent: string; onOpenLedger: (id: number) => void; onSetup: (id: number) => void }> = ({ t, accent, onOpenLedger, onSetup }) => {
  const [buildingId, setBuildingId] = useState<number | ''>('');
  const [wingId, setWingId] = useState<number | ''>('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<MasterData | null>(null);
  const [error, setError] = useState('');
  const [drawer, setDrawer] = useState<MasterFlat | null>(null);
  // 31 Dec (client) — set up many flats at once.
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  useEffect(() => { setPicked(new Set()); }, [buildingId, wingId]);
  const [collectors, setCollectors] = useState<{ id: number; name: string }[]>([]);
  const [rate, setRate] = useState('');
  const [rateFrom, setRateFrom] = useState(nextMonth());

  const load = useCallback(async () => {
    setError('');
    try { setData(await mnt.master({ building_id: buildingId || undefined, wing_id: wingId || undefined, search: search.trim() || undefined })); }
    catch (e) { setError(errText(e, 'Could not load buildings.')); }
  }, [buildingId, wingId, search]);
  useEffect(() => { const id = window.setTimeout(() => void load(), 200); return () => window.clearTimeout(id); }, [load]);
  useEffect(() => { mnt.collectors().then(setCollectors).catch(() => setCollectors([])); }, []);
  // 30 Dec — the first visit opens the first building (not an empty "pick a building").
  useEffect(() => { if (buildingId === '' && data?.buildings.length) setBuildingId(data.buildings[0].id); }, [data, buildingId]);

  const building = data?.buildings.find((b) => b.id === buildingId);
  const saveDefault = async () => {
    if (!buildingId) return;
    const p = toPaise(rate);
    if (!(p > 0)) { toast.error('Enter the monthly rate.'); return; }
    try { await mnt.setRate({ building_id: Number(buildingId), rate_paise: p, effective_from: rateFrom }); toast.success(`Default rate ${rs(p)} from ${monthLabel(rateFrom)}`); setRate(''); void load(); } catch (e) { toast.error(errText(e)); }
  };

  const card: React.CSSProperties = { background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` };
  const input: React.CSSProperties = { border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText };
  const th: React.CSSProperties = { background: t.insetBg, color: t.textPrimary };
  const td: React.CSSProperties = { borderTop: `1px solid ${t.divider}`, color: t.textPrimary };
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <section className="mnt-card" style={card}>
        <div className="mnt-form">
          <label className="mnt-field">Building
            <select value={buildingId} onChange={(e) => { setBuildingId(e.target.value ? Number(e.target.value) : ''); setWingId(''); }} style={input}>
              <option value="">Select building</option>
              {data?.buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <label className="mnt-field">Wing
            <select value={wingId} disabled={!buildingId} onChange={(e) => setWingId(e.target.value ? Number(e.target.value) : '')} style={input}>
              <option value="">All wings</option>
              {data?.wings.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
          <label className="mnt-field">Search<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Flat, name or mobile" style={input} /></label>
        </div>
        {buildingId !== '' && (
          <div className="mnt-row" data-tour="rate" style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${t.divider}` }}>
            <span style={{ fontSize: 13 }}>Building default rate: <b>{rs(building?.default_rate_paise)}</b> / month</span>
            <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ''))} placeholder="New rate ₹" aria-label="New default rate" style={{ ...input, minHeight: 40, borderRadius: 8, padding: '6px 8px', width: 120 }} />
            <input type="month" value={rateFrom} onChange={(e) => setRateFrom(e.target.value)} aria-label="From month" style={{ ...input, minHeight: 40, borderRadius: 8, padding: '6px 8px' }} />
            <button type="button" className="master-btn-primary" onClick={() => void saveDefault()}>Set default rate</button>
            <span style={{ fontSize: 12, color: t.textSecondary }}>Months already billed keep their old rate.</span>
          </div>
        )}
      </section>

      {error ? <StateBox t={t} kind="error" text={error} onRetry={() => void load()} />
        : !data ? <StateBox t={t} kind="loading" />
          : !buildingId ? <StateBox t={t} kind="empty" text="Pick a building to see its flats." />
            : data.flats.length === 0 ? <StateBox t={t} kind="empty" text="No flats match." />
              : (
                <section className="mnt-card mnt-table-wrap" style={{ ...card, padding: 0 }}>
                  {(() => {
                    const open = data.flats.filter((f) => !f.account).map((f) => f.flat_id);
                    if (!open.length) return null;
                    const all = open.every((id) => picked.has(id));
                    return (
                      <div className="mnt-row" style={{ justifyContent: 'space-between', padding: '10px 12px', borderBottom: `1px solid ${t.divider}` }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700, cursor: 'pointer' }}>
                          <input type="checkbox" checked={all} onChange={() => setPicked(all ? new Set() : new Set(open))} style={{ width: 18, height: 18 }} />
                          Select all not set up ({open.length})
                        </label>
                        <button type="button" className="master-btn-primary" disabled={!picked.size} onClick={() => setBulkOpen(true)} data-tour="bulk-setup"
                          style={picked.size ? undefined : { opacity: 0.55, cursor: 'not-allowed' }}>Set up selected ({picked.size})</button>
                      </div>
                    );
                  })()}
                  <table className="mnt-table mnt-stack">
                    <thead><tr>
                      <th style={{ ...th, width: 36 }} aria-label="Select"></th>
                      <th style={th}>Flat</th><th style={th}>Customer</th><th style={th}>Possession</th><th style={th}>First billing</th>
                      <th style={th}>Monthly</th><th style={th}>Collector</th><th style={th}>Due / advance</th><th style={th}></th>
                    </tr></thead>
                    <tbody>
                      {data.flats.map((f) => (
                        <tr key={f.flat_id}>
                          <td style={td} data-l="Select">{!f.account && (
                            <input type="checkbox" aria-label={`Select flat ${f.flat_number}`} checked={picked.has(f.flat_id)} style={{ width: 18, height: 18 }}
                              onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(f.flat_id)) n.delete(f.flat_id); else n.add(f.flat_id); return n; })} />
                          )}</td>
                          <td style={td} data-l="Flat"><b>{f.wing_name}/{f.flat_number}</b></td>
                          <td style={td} data-l="Customer">{f.customer_name ?? <span style={{ color: t.textSecondary }}>No customer</span>}{f.customer_mobile ? <div style={{ fontSize: 12, color: t.textSecondary }}>{f.customer_mobile}</div> : null}</td>
                          <td style={td} data-l="Possession">{f.account ? dateLabel(f.account.possession_date) : f.possession_granted ? 'Given' : '—'}</td>
                          <td style={td} data-l="First billing">{f.account ? monthLabel(f.account.billing_start_month) : '—'}</td>
                          <td style={td} data-l="Monthly">{f.account ? rs(f.account.monthly_rate) : '—'}{f.account?.plan_months ? <div style={{ fontSize: 12, color: t.textSecondary }}>Plan {f.account.plan_months} mo</div> : null}</td>
                          <td style={td} data-l="Collector">{f.account?.collector_name ?? '—'}</td>
                          <td style={td} data-l="Due">{f.account ? (f.account.outstanding > 0 ? <b style={{ color: '#b91c1c' }}>{rs(f.account.outstanding)}</b> : f.account.credit > 0 ? <span style={{ color: '#1d4ed8' }}>Adv {rs(f.account.credit)}</span> : 'Paid') : '—'}
                            {f.account && !f.account.verified ? <div><Pill bg="#fef3c7" fg="#92400e">Not verified</Pill></div> : null}</td>
                          <td style={td} data-l="">
                            <div className="mnt-row">
                              <button type="button" className="master-btn-primary" data-tour={f.account ? undefined : 'setup-btn'} onClick={() => setDrawer(f)} style={f.account ? { background: t.surfaceBg, color: accent, border: `1px solid ${accent}` } : undefined}>{f.account ? 'Edit' : 'Set up'}</button>
                              {f.account && <button type="button" className="master-btn-primary" onClick={() => onOpenLedger(f.account!.id)} style={{ background: t.surfaceBg, color: accent, border: `1px solid ${accent}` }}>Ledger</button>}
                              {f.account && <button type="button" className="master-btn-primary" onClick={() => onSetup(f.account!.id)} style={{ background: t.surfaceBg, color: accent, border: `1px solid ${accent}` }}>Old dues / advance</button>}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}
      {bulkOpen && data && <BulkDrawer t={t} accent={accent} flats={data.flats.filter((f) => picked.has(f.flat_id))} buildingName={building?.name ?? ''} collectors={collectors}
        onClose={() => setBulkOpen(false)} onSaved={() => { setPicked(new Set()); void load(); }} />}
      {drawer && <AccountDrawer t={t} accent={accent} flat={drawer} buildingId={Number(buildingId)} buildingName={building?.name ?? ''} collectors={collectors} onClose={() => setDrawer(null)} onSaved={() => { setDrawer(null); void load(); }} />}
    </div>
  );
};

const AccountDrawer: React.FC<{ t: AppTheme; accent: string; flat: MasterFlat; buildingId: number; buildingName: string; collectors: { id: number; name: string }[]; onClose: () => void; onSaved: () => void }> = ({ t, accent, flat, buildingId, buildingName, collectors, onClose, onSaved }) => {
  const acc = flat.account;
  const [possession, setPossession] = useState(acc?.possession_date ?? '');
  const [start, setStart] = useState(acc?.billing_start_month ?? '');
  const [confirm, setConfirm] = useState(false);
  const [collector, setCollector] = useState<string>(acc?.collector_employee_id ? String(acc.collector_employee_id) : '');
  const [override, setOverride] = useState('');
  const [ownerName, setOwnerName] = useState(flat.customer_name ?? '');
  const [ownerMobile, setOwnerMobile] = useState(flat.customer_mobile ?? '');
  const [transfer, setTransfer] = useState(false);
  // Review fix — old building (paper register up to a month) or a new possession.
  const [kind, setKind] = useState<'new' | 'old'>('new');
  const [cutoff, setCutoff] = useState('');
  const [backdated, setBackdated] = useState(false);
  const [busy, setBusy] = useState(false);
  // Mid-month possession: the first full month is the next one (no daily proration).
  useEffect(() => {
    if (acc || !possession) return;
    const [y, m, d] = possession.split('-').map(Number);
    const next = d > 1 ? new Date(y, m, 1) : new Date(y, m - 1, 1);
    setStart(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);
  }, [possession, acc]);
  const midMonth = !!possession && Number(possession.slice(8, 10)) > 1;

  const save = async () => {
    setBusy(true);
    try {
      if (!acc || transfer) {
        if (!possession) throw new Error('Enter the possession date.');
        if (!start) throw new Error('Pick the first billing month.');
        if (!confirm) throw new Error('Tick to confirm the first billing month.');
        if (!transfer && kind === 'old' && !cutoff) throw new Error('Enter the last month covered by the paper register.');
        const body = { flat_id: flat.flat_id, customer_id: transfer ? null : flat.customer_id, owner_name: ownerName || null, owner_mobile: ownerMobile || null, possession_date: possession, billing_start_month: start, confirm_billing_start: true, collector_employee_id: collector ? Number(collector) : null, flat_rate_paise: override ? toPaise(override) : null,
          cutoff_month: !transfer && kind === 'old' ? cutoff : null, confirm_backdated: backdated };
        if (transfer && acc) await mnt.transfer(acc.id, { ...body, from_month: start });
        else await mnt.createAccount(body);
        toast.success(transfer ? 'New owner set up — the old period keeps its history' : 'Maintenance set up');
      } else {
        await mnt.updateAccount(acc.id, { collector_employee_id: collector ? Number(collector) : null });
        // A new flat rate counts from next month; months already billed keep theirs.
        if (override) await mnt.setRate({ building_id: buildingId, flat_id: flat.flat_id, rate_paise: toPaise(override), effective_from: nextMonth() });
        toast.success('Saved');
      }
      onSaved();
    } catch (e) { toast.error(e instanceof Error && !(e as { response?: unknown }).response ? e.message : errText(e)); } finally { setBusy(false); }
  };
  const input: React.CSSProperties = { border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText };
  const editing = !!acc && !transfer;
  return createPortal(
    <div className="fixed inset-0 flex justify-end" style={{ zIndex: 1300, background: 'rgba(15,23,42,0.45)' }} onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <aside role="dialog" aria-modal="true" aria-label="Maintenance account" style={{ width: 'min(460px, 100%)', height: '100%', overflowY: 'auto', background: t.surfaceBg, color: t.textPrimary, padding: 18, display: 'grid', gap: 12, alignContent: 'start' }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 900 }}>{editing ? 'Maintenance account' : transfer ? 'Transfer to a new owner' : 'Set up maintenance'}</div>
          <div style={{ fontSize: 13.5, color: accent, fontWeight: 700 }}>{buildingName} · {wingLabel(flat.wing_name)} · Flat {flat.flat_number}</div>
        </div>
        {!editing && !transfer && (
          <div className="mnt-row" role="radiogroup" aria-label="Building type">
            {([['new', 'New possession'], ['old', 'Old building · paper register']] as const).map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className="mnt-big-btn"
                style={{ flex: '1 1 150px', fontSize: 13.5, border: `1.5px solid ${kind === k ? accent : t.inputBorder}`, background: kind === k ? accent : t.surfaceBg, color: kind === k ? '#fff' : t.textPrimary }}>{l}</button>
            ))}
          </div>
        )}
        {!editing && !transfer && kind === 'old' && (
          <label className="mnt-field">Paper register covers up to (month) *
            <input type="month" value={cutoff} max={thisMonth()} onChange={(e) => setCutoff(e.target.value)} style={input} />
            <span style={{ fontWeight: 400, color: t.textSecondary }}>The CRM bills from the month after this. Enter the old dues next in “Old dues &amp; Advance”.</span>
          </label>
        )}
        {!editing && (
          <>
            <div className="mnt-form">
              <label className="mnt-field">Owner name<input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} style={input} /></label>
              <label className="mnt-field">Mobile<input inputMode="tel" value={ownerMobile} onChange={(e) => setOwnerMobile(e.target.value)} style={input} /></label>
              <label className="mnt-field">Possession date *<input type="date" value={possession} onChange={(e) => setPossession(e.target.value)} style={input} /></label>
              <label className="mnt-field">{transfer ? 'New owner pays from' : 'First billing month'} *<input type="month" value={start} min={possession ? possession.slice(0, 7) : undefined} onChange={(e) => setStart(e.target.value)} style={input} /></label>
            </div>
            {midMonth && <div style={{ fontSize: 12.5, padding: '8px 10px', borderRadius: 8, background: '#fef3c7', color: '#92400e', fontWeight: 600 }}>Possession is mid-month. Full months only, no daily charge — billing is set from {monthLabel(start)}. Change it if agreed otherwise.</div>}
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13.5, fontWeight: 700, padding: '10px 12px', borderRadius: 10, border: `1.5px solid ${confirm ? '#15803d' : '#f59e0b'}` }}>
              <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1 }} />
              I confirm billing starts in {start ? monthLabel(start) : '—'} (never before possession).
            </label>
            {kind === 'new' && !transfer && start && start < thisMonth() && (
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, fontWeight: 600, padding: '8px 12px', borderRadius: 10, background: '#fef3c7', color: '#92400e' }}>
                <input type="checkbox" checked={backdated} onChange={(e) => setBackdated(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1 }} />
                Billing starts in the past: the months from {monthLabel(start)} are owed and are not in any paper register.
              </label>
            )}
          </>
        )}
        {editing && <div style={{ fontSize: 13 }}>Possession {dateLabel(acc!.possession_date)} · billing from {monthLabel(acc!.billing_start_month)} · now {rs(acc!.monthly_rate)}/month</div>}
        <div className="mnt-form">
          <label className="mnt-field">Collector (employee)
            <select value={collector} onChange={(e) => setCollector(e.target.value)} style={input}>
              <option value="">Not assigned</option>
              {collectors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="mnt-field">{editing ? `New flat rate ₹ from ${monthLabel(nextMonth())} (optional)` : 'Flat rate override ₹ (optional)'}<input inputMode="decimal" value={override} onChange={(e) => setOverride(e.target.value.replace(/[^\d.]/g, ''))} placeholder="Building default" style={input} /></label>
        </div>
        {editing && <div style={{ fontSize: 12, color: t.textSecondary }}>A new collector sees this flat from now; receipts already taken stay with who collected them.</div>}
        <div className="mnt-row" style={{ marginTop: 4 }}>
          <button type="button" onClick={onClose} disabled={busy} className="mnt-big-btn" style={{ border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: t.textPrimary }}>Cancel</button>
          <button type="button" onClick={() => void save()} disabled={busy} className="mnt-big-btn" style={{ flex: 1, border: 'none', background: accent, color: '#fff' }}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
        {acc && !transfer && (
          <button type="button" onClick={() => { setTransfer(true); setPossession(''); setStart(nextMonth()); setConfirm(false); setOwnerName(''); setOwnerMobile(''); }}
            style={{ background: 'none', border: 'none', color: '#b45309', fontWeight: 700, cursor: 'pointer', textAlign: 'left', padding: 0 }}>
            Flat sold / transferred? Close this period and set up the new owner →
          </button>
        )}
        {transfer && <div style={{ fontSize: 12.5, color: t.textSecondary }}>The old owner's dues and advance stay on the old period; nothing moves to the new owner.</div>}
      </aside>
    </div>,
    document.body,
  );
};

// 31 Dec (client) — one form for many flats. Each flat's customer (name and
// mobile) comes from the CRM; the server sets them up one by one with the
// same rules and says which were skipped and why.
const BulkDrawer: React.FC<{ t: AppTheme; accent: string; flats: MasterFlat[]; buildingName: string; collectors: { id: number; name: string }[]; onClose: () => void; onSaved: () => void }> = ({ t, accent, flats: picked, buildingName, collectors, onClose, onSaved }) => {
  // The flats picked when the drawer opened (the list's selection clears after saving).
  const [flats] = useState(picked);
  const [kind, setKind] = useState<'new' | 'old'>('new');
  const [possession, setPossession] = useState('');
  const [start, setStart] = useState('');
  const [cutoff, setCutoff] = useState('');
  const [collector, setCollector] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [backdated, setBackdated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; skipped: { flat: string; reason: string }[] } | null>(null);
  // Possession mid-month: billing from the next month (as for one flat).
  useEffect(() => {
    if (!possession) return;
    const [y, m, d] = possession.split('-').map(Number);
    const next = d > 1 ? new Date(y, m, 1) : new Date(y, m - 1, 1);
    setStart(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);
  }, [possession]);
  const noCustomer = flats.filter((f) => !f.customer_id).length;
  const save = async () => {
    if (!possession) { toast.error('Enter the possession date.'); return; }
    if (!start) { toast.error('Pick the first billing month.'); return; }
    if (kind === 'old' && !cutoff) { toast.error('Enter the last month covered by the paper register.'); return; }
    if (!confirm) { toast.error('Tick to confirm the first billing month.'); return; }
    setBusy(true);
    try {
      const r = await mnt.bulkCreate({
        flat_ids: flats.map((f) => f.flat_id), possession_date: possession, billing_start_month: start, confirm_billing_start: true,
        cutoff_month: kind === 'old' ? cutoff : null, confirm_backdated: backdated, collector_employee_id: collector ? Number(collector) : null,
      });
      setResult(r);
      if (r.created) { toast.success(`${r.created} flat${r.created === 1 ? '' : 's'} set up`); onSaved(); }
    } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  const input: React.CSSProperties = { border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText };
  return createPortal(
    <div className="fixed inset-0 flex justify-end" style={{ zIndex: 1300, background: 'rgba(15,23,42,0.45)' }} onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <aside role="dialog" aria-modal="true" aria-label="Set up many flats" style={{ width: 'min(480px, 100%)', height: '100%', overflowY: 'auto', background: t.surfaceBg, color: t.textPrimary, padding: 18, display: 'grid', gap: 12, alignContent: 'start' }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 900 }}>Set up {flats.length} flat{flats.length === 1 ? '' : 's'}</div>
          <div style={{ fontSize: 13.5, color: accent, fontWeight: 700 }}>{buildingName} · {flats.slice(0, 8).map((f) => `${f.wing_name}/${f.flat_number}`).join(', ')}{flats.length > 8 ? ` +${flats.length - 8} more` : ''}</div>
        </div>
        {result ? (
          <>
            <div style={{ padding: '12px 14px', borderRadius: 12, background: '#f0fdf4', color: '#166534', fontWeight: 700 }}>{result.created} set up{result.skipped.length ? ` · ${result.skipped.length} skipped` : ''}</div>
            {result.skipped.length > 0 && (
              <div style={{ display: 'grid', gap: 6 }}>
                <b style={{ fontSize: 13.5 }}>Skipped</b>
                {result.skipped.map((s) => <div key={s.flat} style={{ fontSize: 13, padding: '8px 10px', borderRadius: 8, background: '#fff7ed', color: '#9a3412' }}><b>{s.flat}</b> — {s.reason}</div>)}
              </div>
            )}
            <div style={{ fontSize: 13, color: t.textSecondary }}>Next: enter old dues or an advance plan per flat in “Old dues &amp; Advance”, where needed.</div>
            <button type="button" className="master-btn-primary" onClick={onClose} style={{ justifyContent: 'center' }}>Done</button>
          </>
        ) : (
          <>
            <div className="mnt-row" role="radiogroup" aria-label="Building type">
              {([['new', 'New possession'], ['old', 'Old building · paper register']] as const).map(([k, l]) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className="mnt-big-btn"
                  style={{ flex: '1 1 150px', fontSize: 13.5, border: `1.5px solid ${kind === k ? accent : t.inputBorder}`, background: kind === k ? accent : t.surfaceBg, color: kind === k ? '#fff' : t.textPrimary }}>{l}</button>
              ))}
            </div>
            {kind === 'old' && (
              <label className="mnt-field">Paper register covers up to (month) *
                <input type="month" value={cutoff} max={thisMonth()} onChange={(e) => setCutoff(e.target.value)} style={input} />
                <span style={{ fontWeight: 400, color: t.textSecondary }}>The CRM bills from the month after this, for every selected flat.</span>
              </label>
            )}
            <div className="mnt-form">
              <label className="mnt-field">Possession date *<input type="date" value={possession} onChange={(e) => setPossession(e.target.value)} style={input} /></label>
              <label className="mnt-field">First billing month *<input type="month" value={start} min={possession ? possession.slice(0, 7) : undefined} onChange={(e) => setStart(e.target.value)} style={input} /></label>
              <label className="mnt-field">Collector (employee)
                <select value={collector} onChange={(e) => setCollector(e.target.value)} style={input}>
                  <option value="">Not assigned</option>
                  {collectors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            </div>
            <div style={{ fontSize: 12.5, color: t.textSecondary }}>Owner name and mobile come from each flat's customer in the CRM{noCustomer ? `; ${noCustomer} flat${noCustomer === 1 ? ' has' : 's have'} no customer yet (fill them later with Edit)` : ''}. The building's monthly rate applies.</div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, fontWeight: 600, padding: '8px 12px', borderRadius: 10, border: '1px solid #f59e0b' }}>
              <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1 }} />
              I confirm billing starts in {start ? monthLabel(start) : '—'} for all {flats.length} flats (never before possession).
            </label>
            {kind === 'new' && start && start < thisMonth() && (
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, fontWeight: 600, padding: '8px 12px', borderRadius: 10, background: '#fef3c7', color: '#92400e' }}>
                <input type="checkbox" checked={backdated} onChange={(e) => setBackdated(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1 }} />
                Billing starts in the past: the months from {monthLabel(start)} are owed and are not in any paper register.
              </label>
            )}
            <div className="mnt-row">
              <button type="button" onClick={onClose} disabled={busy} className="mnt-big-btn" style={{ flex: '1 1 120px', border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: t.textPrimary }}>Cancel</button>
              <button type="button" onClick={() => void save()} disabled={busy} className="mnt-big-btn" style={{ flex: '2 1 180px', border: 'none', background: accent, color: '#fff' }}>{busy ? 'Setting up…' : `Set up ${flats.length} flat${flats.length === 1 ? '' : 's'}`}</button>
            </div>
          </>
        )}
      </aside>
    </div>,
    document.body,
  );
};

export default MntMaster;
