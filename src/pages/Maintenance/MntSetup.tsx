// V_33.0 — Screen 3: Old Dues & Advance Setup (admin). Old buildings: the
// last month of the paper register, then either one net due / advance or
// the register's months and receipts in detail (records already inside the
// net figure can be kept as reference only). New buildings: a prepaid term
// (default 60 months). Always a preview, then a confirmation.
import React, { useEffect, useState } from 'react';
import { toast } from '@/utils/toast';
import type { AppTheme } from '../../styles/theme';
import { mnt, errText, CollectionRow, MntCoverage, OpeningInput } from '../../services/maintenanceService';
import { rs, toPaise, monthLabel, thisMonth, StateBox, STATUS_TONE, Pill } from './mntUi';

type Preview = { problems: string[]; state: { outstanding: number; credit: number; items: { key: string; label: string; month: string | null; amount: number; remaining: number; status: 'paid' | 'partial' | 'unpaid' }[] }; billing_resumes: string | null };

const MntSetup: React.FC<{ t: AppTheme; accent: string; accountId: number | null; onPick: (id: number) => void; onOpenLedger: (id: number) => void }> = ({ t, accent, accountId, onPick, onOpenLedger }) => {
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<CollectionRow[] | null>(null);
  useEffect(() => {
    const id = window.setTimeout(() => { mnt.collection({ search: search.trim() || undefined, all: '1' }).then((r) => setRows(r.rows)).catch(() => setRows([])); }, 250);
    return () => window.clearTimeout(id);
  }, [search]);
  const [kind, setKind] = useState<'old' | 'new'>('old');
  const card: React.CSSProperties = { background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` };
  const input: React.CSSProperties = { border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText };
  const picked = rows?.find((r) => r.id === accountId);
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <section className="mnt-card" style={card}>
        <div className="mnt-form">
          <label className="mnt-field">Flat (set up in Master first)
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search flat, name or mobile" style={input} />
          </label>
          <label className="mnt-field">Pick
            <select value={accountId ?? ''} onChange={(e) => e.target.value && onPick(Number(e.target.value))} style={input}>
              <option value="">Select a flat</option>
              {(rows ?? []).map((r) => <option key={r.id} value={r.id}>{r.flat_label} — {r.customer_name ?? 'no name'}</option>)}
            </select>
          </label>
        </div>
        <div className="mnt-row" role="tablist" data-tour="setup-modes" style={{ marginTop: 10 }}>
          {([['old', 'Old building · paper register'], ['new', 'New building · advance plan']] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className="mnt-big-btn"
              style={{ flex: '1 1 200px', border: `1.5px solid ${kind === k ? accent : t.inputBorder}`, background: kind === k ? accent : t.surfaceBg, color: kind === k ? '#fff' : t.textPrimary }}>{l}</button>
          ))}
        </div>
      </section>
      {!accountId ? <StateBox t={t} kind="empty" text="Pick a flat to enter its old dues or advance." />
        : kind === 'old' ? <OldSetup key={`o${accountId}`} t={t} accent={accent} id={accountId} label={picked?.flat_label} onDone={() => onOpenLedger(accountId)} />
          : <NewSetup key={`n${accountId}`} t={t} accent={accent} id={accountId} label={picked?.flat_label} onDone={() => onOpenLedger(accountId)} />}
    </div>
  );
};

const OldSetup: React.FC<{ t: AppTheme; accent: string; id: number; label?: string; onDone: () => void }> = ({ t, accent, id, label, onDone }) => {
  const [cutoff, setCutoff] = useState('');
  const [mode, setMode] = useState<'net' | 'detailed'>('net');
  const [netType, setNetType] = useState<'due' | 'advance'>('due');
  const [net, setNet] = useState('');
  const [charges, setCharges] = useState<{ month: string; amount: string; note: string }[]>([{ month: '', amount: '', note: '' }]);
  const [receipts, setReceipts] = useState<{ date: string; amount: string; reference: string; note: string }[]>([]);
  const [refs, setRefs] = useState<{ date: string; amount: string; note: string }[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const input: React.CSSProperties = { border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText };
  const body = (): OpeningInput => mode === 'net'
    ? { cutoff_month: cutoff, mode, net_paise: (netType === 'due' ? 1 : -1) * toPaise(net), references: refs.filter((r) => r.date && r.amount).map((r) => ({ date: r.date, amount_paise: toPaise(r.amount), note: r.note })) }
    : { cutoff_month: cutoff, mode, charges: charges.filter((c) => c.month || c.amount).map((c) => ({ month: c.month, amount_paise: toPaise(c.amount), note: c.note })), receipts: receipts.filter((r) => r.date || r.amount).map((r) => ({ date: r.date, amount_paise: toPaise(r.amount), reference: r.reference, note: r.note })) };
  const doPreview = async () => {
    setBusy(true);
    try { setPreview(await mnt.openingPreview(id, body())); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  const post = async () => {
    setBusy(true);
    try { await mnt.openingPost(id, body()); toast.success('Old dues saved. The flat waits for a check before reminders.'); onDone(); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  const card: React.CSSProperties = { background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` };
  return (
    <section className="mnt-card" style={{ ...card, display: 'grid', gap: 12 }}>
      <div style={{ fontWeight: 900 }}>{label ?? 'Flat'} · old dues from the paper register</div>
      <div className="mnt-form">
        <label className="mnt-field">Last month covered by the paper register *<input type="month" value={cutoff} max={thisMonth()} onChange={(e) => { setCutoff(e.target.value); setPreview(null); }} style={input} /></label>
        <label className="mnt-field">How to enter
          <select value={mode} onChange={(e) => { setMode(e.target.value as 'net' | 'detailed'); setPreview(null); }} style={input}>
            <option value="net">One net figure at the cutoff</option>
            <option value="detailed">Month-wise from the register</option>
          </select>
        </label>
      </div>
      {mode === 'net' ? (
        <>
          <div className="mnt-form">
            <label className="mnt-field">At the cutoff the owner has
              <select value={netType} onChange={(e) => setNetType(e.target.value as 'due' | 'advance')} style={input}><option value="due">Dues to pay</option><option value="advance">Advance (credit)</option></select>
            </label>
            <label className="mnt-field">Amount ₹ *<input inputMode="decimal" value={net} onChange={(e) => { setNet(e.target.value.replace(/[^\d.]/g, '')); setPreview(null); }} style={input} /></label>
          </div>
          <div style={{ fontSize: 12.5, color: t.textSecondary }}>Shown as “Earlier dues · period unknown”. Months are never guessed from today's rate.</div>
          <details>
            <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13 }}>Register receipts already inside this figure (reference only)</summary>
            {refs.map((r, i) => (
              <div key={i} className="mnt-form" style={{ marginTop: 8 }}>
                <input type="date" value={r.date} onChange={(e) => setRefs((x) => x.map((y, j) => (j === i ? { ...y, date: e.target.value } : y)))} style={{ ...input, minHeight: 40, borderRadius: 8 }} aria-label="Date" />
                <input inputMode="decimal" value={r.amount} placeholder="₹" onChange={(e) => setRefs((x) => x.map((y, j) => (j === i ? { ...y, amount: e.target.value.replace(/[^\d.]/g, '') } : y)))} style={{ ...input, minHeight: 40, borderRadius: 8 }} aria-label="Amount" />
                <input value={r.note} placeholder="Register page / note" onChange={(e) => setRefs((x) => x.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)))} style={{ ...input, minHeight: 40, borderRadius: 8 }} aria-label="Note" />
              </div>
            ))}
            <button type="button" onClick={() => setRefs((x) => [...x, { date: '', amount: '', note: '' }])} style={{ marginTop: 8, background: 'none', border: `1px dashed ${accent}`, color: accent, borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontWeight: 700 }}>+ Add reference</button>
          </details>
        </>
      ) : (
        <>
          <div style={{ fontWeight: 700, fontSize: 13 }}>Register months (charges)</div>
          {charges.map((c, i) => (
            <div key={i} className="mnt-form">
              <input type="month" value={c.month} max={cutoff || undefined} onChange={(e) => { setCharges((x) => x.map((y, j) => (j === i ? { ...y, month: e.target.value } : y))); setPreview(null); }} style={{ ...input, minHeight: 40, borderRadius: 8 }} aria-label="Month" />
              <input inputMode="decimal" value={c.amount} placeholder="Charge ₹" onChange={(e) => { setCharges((x) => x.map((y, j) => (j === i ? { ...y, amount: e.target.value.replace(/[^\d.]/g, '') } : y))); setPreview(null); }} style={{ ...input, minHeight: 40, borderRadius: 8 }} aria-label="Charge" />
              <input value={c.note} placeholder="Note" onChange={(e) => setCharges((x) => x.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)))} style={{ ...input, minHeight: 40, borderRadius: 8 }} aria-label="Note" />
            </div>
          ))}
          <button type="button" onClick={() => setCharges((x) => [...x, { month: '', amount: x[x.length - 1]?.amount ?? '', note: '' }])} style={{ justifySelf: 'start', background: 'none', border: `1px dashed ${accent}`, color: accent, borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontWeight: 700 }}>+ Add month</button>
          <div style={{ fontWeight: 700, fontSize: 13 }}>Register receipts (money already paid)</div>
          {receipts.map((r, i) => (
            <div key={i} className="mnt-form">
              <input type="date" value={r.date} onChange={(e) => { setReceipts((x) => x.map((y, j) => (j === i ? { ...y, date: e.target.value } : y))); setPreview(null); }} style={{ ...input, minHeight: 40, borderRadius: 8 }} aria-label="Date" />
              <input inputMode="decimal" value={r.amount} placeholder="₹" onChange={(e) => { setReceipts((x) => x.map((y, j) => (j === i ? { ...y, amount: e.target.value.replace(/[^\d.]/g, '') } : y))); setPreview(null); }} style={{ ...input, minHeight: 40, borderRadius: 8 }} aria-label="Amount" />
              <input value={r.reference} placeholder="Old receipt no. / register page" onChange={(e) => setReceipts((x) => x.map((y, j) => (j === i ? { ...y, reference: e.target.value } : y)))} style={{ ...input, minHeight: 40, borderRadius: 8 }} aria-label="Reference" />
            </div>
          ))}
          <button type="button" onClick={() => setReceipts((x) => [...x, { date: '', amount: '', reference: '', note: '' }])} style={{ justifySelf: 'start', background: 'none', border: `1px dashed ${accent}`, color: accent, borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontWeight: 700 }}>+ Add register receipt</button>
        </>
      )}
      {!preview ? (
        <button type="button" disabled={busy || !cutoff} onClick={() => void doPreview()} className="mnt-big-btn" style={{ border: 'none', background: accent, color: '#fff', opacity: cutoff ? 1 : 0.6 }}>{busy ? 'Checking…' : 'Preview'}</button>
      ) : (
        <div style={{ display: 'grid', gap: 8, padding: 12, borderRadius: 12, border: `2px solid ${preview.problems.length ? '#dc2626' : accent}` }}>
          {preview.problems.length ? preview.problems.map((p) => <div key={p} style={{ color: '#b91c1c', fontWeight: 700, fontSize: 13.5 }}>• {p}</div>) : (
            <>
              <div style={{ fontWeight: 900 }}>After saving: {preview.state.outstanding > 0 ? <span style={{ color: '#b91c1c' }}>{rs(preview.state.outstanding)} due</span> : <span style={{ color: '#1d4ed8' }}>advance {rs(preview.state.credit)}</span>}</div>
              <div style={{ fontSize: 13 }}>Automatic billing restarts in <b>{monthLabel(preview.billing_resumes)}</b>. Register receipts are kept apart from live collections (live collections from this: ₹0).</div>
              <div style={{ fontSize: 13 }}>{preview.state.items.slice(0, 8).map((i) => <span key={i.key} style={{ marginRight: 8 }}>{i.month ? monthLabel(i.month) : i.label}: {rs(i.remaining)} <Pill bg={STATUS_TONE[i.status].bg} fg={STATUS_TONE[i.status].fg}>{STATUS_TONE[i.status].label}</Pill></span>)}{preview.state.items.length > 8 ? ' …' : ''}</div>
              <div style={{ fontSize: 12.5, padding: '6px 10px', borderRadius: 8, background: '#fef3c7', color: '#92400e', fontWeight: 600 }}>The flat is marked “not verified” — no WhatsApp reminders until an admin checks it against the register.</div>
            </>
          )}
          <div className="mnt-row">
            <button type="button" onClick={() => setPreview(null)} className="mnt-big-btn" style={{ border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: t.textPrimary }}>Edit</button>
            {!preview.problems.length && <button type="button" disabled={busy} onClick={() => void post()} className="mnt-big-btn" style={{ flex: 1, border: 'none', background: '#15803d', color: '#fff' }}>{busy ? 'Saving…' : 'Confirm & save'}</button>}
          </div>
        </div>
      )}
    </section>
  );
};

const NewSetup: React.FC<{ t: AppTheme; accent: string; id: number; label?: string; onDone: () => void }> = ({ t, accent, id, label, onDone }) => {
  const [months, setMonths] = useState('60');
  const [rate, setRate] = useState('');
  const [start, setStart] = useState(thisMonth());
  const [cov, setCov] = useState<MntCoverage | null>(null);
  const [busy, setBusy] = useState(false);
  const input: React.CSSProperties = { border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText };
  const body = () => ({ months: Number(months), rate_paise: toPaise(rate), start_month: start });
  const preview = async () => { setBusy(true); try { setCov((await mnt.planPreview(id, body())).coverage); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); } };
  const save = async () => { setBusy(true); try { await mnt.planSave(id, body()); toast.success('Plan saved. Record the money from Collection.'); onDone(); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); } };
  const card: React.CSSProperties = { background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` };
  return (
    <section className="mnt-card" style={{ ...card, display: 'grid', gap: 12 }}>
      <div style={{ fontWeight: 900 }}>{label ?? 'Flat'} · advance plan at possession</div>
      <div style={{ padding: '10px 12px', borderRadius: 10, background: '#eff6ff', color: '#1e3a8a', fontSize: 13, fontWeight: 600 }}>
        Assumption: a <b>fully</b> prepaid term keeps the agreed monthly rate for its months, even if the building rate changes. A partial advance only covers what it pays for — it never promises the whole term. The plan itself records no money: take the payment in Collection.
      </div>
      <div className="mnt-form">
        <label className="mnt-field">Months<input inputMode="numeric" value={months} onChange={(e) => { setMonths(e.target.value.replace(/\D/g, '')); setCov(null); }} style={input} /></label>
        <label className="mnt-field">Monthly rate ₹ *<input inputMode="decimal" value={rate} onChange={(e) => { setRate(e.target.value.replace(/[^\d.]/g, '')); setCov(null); }} style={input} /></label>
        <label className="mnt-field">First month<input type="month" value={start} onChange={(e) => { setStart(e.target.value); setCov(null); }} style={input} /></label>
      </div>
      {cov && (
        <div className="mnt-grid" style={{ marginBottom: 0 }}>
          <div><div style={{ fontSize: 12 }}>Rate × months</div><b>{rs(cov.total)}</b></div>
          <div><div style={{ fontSize: 12 }}>Actually received</div><b style={{ color: '#166534' }}>{rs(cov.received)}</b></div>
          <div><div style={{ fontSize: 12 }}>Shortfall</div><b style={{ color: cov.shortfall ? '#b91c1c' : '#166534' }}>{rs(cov.shortfall)}</b></div>
          <div><div style={{ fontSize: 12 }}>Coverage</div><b>{cov.covered_months ? `${monthLabel(cov.first_month)} – ${monthLabel(cov.last_covered_month)}` : 'None yet'}</b>{!cov.full && cov.covered_months > 0 ? <div style={{ fontSize: 12 }}>estimated, {cov.covered_months} months</div> : null}</div>
        </div>
      )}
      <div className="mnt-row">
        <button type="button" disabled={busy} onClick={() => void preview()} className="mnt-big-btn" style={{ border: `1px solid ${accent}`, background: t.surfaceBg, color: accent }}>{busy ? 'Checking…' : 'Preview'}</button>
        {cov && <button type="button" disabled={busy} onClick={() => void save()} className="mnt-big-btn" style={{ flex: 1, border: 'none', background: '#15803d', color: '#fff' }}>Confirm plan</button>}
      </div>
    </section>
  );
};

export default MntSetup;
