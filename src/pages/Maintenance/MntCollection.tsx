// V_33.0 — Screen 4: Employee Collection (the employee's landing page).
// Assigned pending flats, oldest dues first; search by mobile, flat or name.
// Pick a flat → outstanding, advance, last receipt, follow-ups → collect with
// a confirmation preview → receipt. WhatsApp only for a verified due.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MdSearch, MdWhatsapp, MdReceiptLong, MdArrowBack } from 'react-icons/md';
import { toast } from '@/utils/toast';
import type { AppTheme } from '../../styles/theme';
import { mnt, errText, CollectionRow, MntLedger, CollectPreview, MntReceipt } from '../../services/maintenanceService';
import { rs, toPaise, monthLabel, dateLabel, todayYmd, newKey, MODE_LABEL, Pill, StateBox, wingLabel } from './mntUi';
import MntReceiptModal from './MntReceiptModal';

const MntCollection: React.FC<{ t: AppTheme; accent: string; onOpenLedger: (id: number) => void; initialAccount?: number | null }> = ({ t, accent, onOpenLedger, initialAccount }) => {
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<CollectionRow[] | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<number | null>(initialAccount ?? null);
  const load = useCallback(async () => {
    setError('');
    try { setRows((await mnt.collection({ search: search.trim() || undefined })).rows); } catch (e) { setError(errText(e, 'Could not load your flats.')); }
  }, [search]);
  useEffect(() => { const id = window.setTimeout(() => void load(), 250); return () => window.clearTimeout(id); }, [load]);

  const card: React.CSSProperties = { background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` };
  const list = (
    <section className="mnt-card" style={card} aria-label="Assigned flats" data-tour="collect-list">
      <div style={{ position: 'relative', marginBottom: 10 }}>
        <MdSearch size={18} style={{ position: 'absolute', left: 10, top: 12, color: t.textSecondary }} />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search mobile, flat or name" aria-label="Search"
          style={{ width: '100%', minHeight: 44, fontSize: 16, padding: '8px 10px 8px 34px', borderRadius: 10, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText, boxSizing: 'border-box' }} />
      </div>
      {error ? <StateBox t={t} kind="error" text={error} onRetry={() => void load()} />
        : rows == null ? <StateBox t={t} kind="loading" />
          : rows.length === 0 ? <StateBox t={t} kind="empty" text={search ? 'No flat matches. Search by mobile, flat number or name.' : 'Nothing pending. Flats with dues show here (an employee sees only the flats assigned to them).'} />
            : (
              <div style={{ display: 'grid', gap: 8 }}>
                {rows.map((r) => (
                  <button key={r.id} type="button" onClick={() => setPicked(r.id)} aria-pressed={picked === r.id}
                    style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 12, cursor: 'pointer', minHeight: 56,
                      border: `1.5px solid ${picked === r.id ? accent : t.surfaceBorder}`, background: picked === r.id ? `${accent}12` : t.surfaceBg, color: t.textPrimary }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <b style={{ fontSize: 14.5 }}>{r.customer_name ?? 'Owner not linked'}</b>
                      <b style={{ color: r.outstanding > 0 ? '#b91c1c' : '#166534', fontVariantNumeric: 'tabular-nums' }}>{r.outstanding > 0 ? rs(r.outstanding) : r.credit > 0 ? `Adv ${rs(r.credit)}` : 'Paid'}</b>
                    </div>
                    <div style={{ fontSize: 12.5, color: t.textSecondary, display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                      <span>{r.building_name} · {wingLabel(r.wing_name)} · Flat {r.flat_number}</span>
                      {r.customer_mobile && <span>· {r.customer_mobile}</span>}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                      {r.unknown_due > 0 && <Pill bg="#ede9fe" fg="#5b21b6">Earlier dues {rs(r.unknown_due)}</Pill>}
                      {r.oldest_unpaid_month && <Pill bg="#fee2e2" fg="#b91c1c">Since {monthLabel(r.oldest_unpaid_month)} · {r.unpaid_months} month{r.unpaid_months === 1 ? '' : 's'}</Pill>}
                      {!r.verified && <Pill bg="#fef3c7" fg="#92400e" title="Old dues are being checked — no reminders yet">Checking old dues</Pill>}
                    </div>
                  </button>
                ))}
              </div>
            )}
    </section>
  );

  return (
    <div className="mnt-two">
      <div className={picked ? 'mnt-hide-phone' : undefined}>{list}</div>
      {picked ? <CollectPanel key={picked} t={t} accent={accent} id={picked} onBack={() => setPicked(null)} onSaved={() => void load()} onOpenLedger={onOpenLedger} />
        : <div className="mnt-wide-only"><StateBox t={t} kind="empty" text="Pick a flat from the list to collect." /></div>}
      <style>{`@media (max-width: 900px) { .mnt-hide-phone { display: ${picked ? 'none' : 'block'}; } }`}</style>
    </div>
  );
};

const CollectPanel: React.FC<{ t: AppTheme; accent: string; id: number; onBack: () => void; onSaved: () => void; onOpenLedger: (id: number) => void }> = ({ t, accent, id, onBack, onSaved, onOpenLedger }) => {
  const [data, setData] = useState<MntLedger | null>(null);
  const [error, setError] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayYmd());
  const [mode, setMode] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<CollectPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<MntReceipt | null>(null);
  const [fuNote, setFuNote] = useState('');
  const [fuDate, setFuDate] = useState('');
  // One key per payment attempt: a retry after a timeout gets the same receipt.
  const key = useRef(newKey());

  const load = useCallback(async () => {
    setError('');
    try { setData(await mnt.ledger(id)); } catch (e) { setError(errText(e, 'Could not load this flat.')); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const body = useMemo(() => ({ account_id: id, amount_paise: toPaise(amount), payment_date: date, mode, reference: reference.trim() || null, note: note.trim() || null, idempotency_key: key.current }), [id, amount, date, mode, reference, note]);

  const doPreview = async () => {
    if (!(body.amount_paise > 0)) { toast.error('Enter the amount received.'); return; }
    if (mode !== 'cash' && !reference.trim()) { toast.error('Enter the UPI / bank transaction reference.'); return; }
    setBusy(true);
    try { setPreview(await mnt.collectPreview(body)); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true);
    const attempt = async (n: number): Promise<MntReceipt> => {
      try { return await mnt.collect({ ...body, confirm_excess: (preview?.excess ?? 0) > 0 }); } catch (e) {
        const status = (e as { response?: { status?: number } })?.response?.status;
        // Network timeout: retry safely with the same key (same receipt).
        if (!status && n < 2) return attempt(n + 1);
        throw e;
      }
    };
    try {
      const r = await attempt(0);
      setReceipt(r); setPreview(null); setAmount(''); setReference(''); setNote(''); key.current = newKey();
      toast.success(`Saved · receipt ${r.receipt_no}`);
      await load(); onSaved();
    } catch (e) { toast.error(errText(e, 'Not saved. Check your internet and try again — it will not save twice.')); } finally { setBusy(false); }
  };
  const whatsapp = async () => {
    try {
      const w = await mnt.whatsapp(id);
      const url = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? `https://wa.me/${w.phone}?text=${encodeURIComponent(w.text)}` : `https://web.whatsapp.com/send?phone=${w.phone}&text=${encodeURIComponent(w.text)}`;
      window.open(url, '_blank', 'noopener');
      toast.info('WhatsApp opened — check the message and press Send there.');
      void load();
    } catch (e) { toast.error(errText(e)); }
  };
  const saveFollowup = async () => {
    try { await mnt.followup(id, { note: fuNote.trim() || undefined, next_call_date: fuDate || null }); setFuNote(''); setFuDate(''); toast.success('Follow-up saved'); void load(); } catch (e) { toast.error(errText(e)); }
  };

  const card: React.CSSProperties = { background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` };
  const input: React.CSSProperties = { border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText };
  if (error) return <StateBox t={t} kind="error" text={error} onRetry={() => void load()} />;
  if (!data) return <StateBox t={t} kind="loading" />;
  const a = data.account; const s = data.summary;
  return (
    <section className="mnt-card" style={{ ...card, display: 'grid', gap: 12 }} aria-label="Collect payment">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <button type="button" onClick={onBack} aria-label="Back to the list" className="mnt-back" style={{ border: 'none', background: 'none', cursor: 'pointer', color: t.textPrimary, padding: 4 }}><MdArrowBack size={22} /></button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 900 }}>{a.customer_name ?? 'Owner not linked'}</div>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: accent }}>{a.building_name} · {wingLabel(a.wing_name)} · Flat {a.flat_number}</div>
          <div style={{ fontSize: 12.5, color: t.textSecondary }}>{a.customer_mobile ?? 'No mobile'} · Collector: {a.collector_name ?? '—'}</div>
        </div>
        <button type="button" onClick={() => onOpenLedger(id)} className="master-btn-primary" style={{ background: t.surfaceBg, color: accent, border: `1px solid ${accent}` }}><MdReceiptLong size={16} /> Ledger</button>
      </div>
      <div className="mnt-grid" style={{ marginBottom: 0 }}>
        <div className="mnt-stat" style={{ background: '#fef2f2' }}><span style={{ fontSize: 12, fontWeight: 700, color: '#7f1d1d' }}>Outstanding</span><span style={{ fontSize: 22, fontWeight: 900, color: '#b91c1c' }}>{rs(s.outstanding)}</span></div>
        <div className="mnt-stat" style={{ background: '#eff6ff' }}><span style={{ fontSize: 12, fontWeight: 700, color: '#1e3a8a' }}>Advance</span><span style={{ fontSize: 22, fontWeight: 900, color: '#1d4ed8' }}>{rs(s.credit)}</span></div>
        <div className="mnt-stat" style={{ background: t.insetBg }}><span style={{ fontSize: 12, fontWeight: 700 }}>Last receipt</span><span style={{ fontSize: 14, fontWeight: 800 }}>{s.last_payment ? `${rs(s.last_payment.amount)} · ${dateLabel(s.last_payment.date)}` : 'None yet'}</span></div>
        <div className="mnt-stat" style={{ background: t.insetBg }}><span style={{ fontSize: 12, fontWeight: 700 }}>Monthly</span><span style={{ fontSize: 14, fontWeight: 800 }}>{rs(s.monthly_rate)}{s.oldest_unpaid_month ? ` · due since ${monthLabel(s.oldest_unpaid_month)}` : ''}</span></div>
      </div>

      {!preview ? (
        <div style={{ display: 'grid', gap: 10 }}>
          <div className="mnt-form">
            <label className="mnt-field">Amount received (₹) *
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder={s.outstanding > 0 ? String(s.outstanding / 100) : '0'} style={input} />
            </label>
            <label className="mnt-field">Payment date *<input type="date" value={date} max={todayYmd()} onChange={(e) => setDate(e.target.value)} style={input} /></label>
          </div>
          <div className="mnt-row" role="radiogroup" aria-label="Mode">
            {(['cash', 'upi', 'bank'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className="mnt-big-btn"
                style={{ flex: '1 1 90px', border: `1.5px solid ${mode === m ? accent : t.inputBorder}`, background: mode === m ? accent : t.surfaceBg, color: mode === m ? '#fff' : t.textPrimary }}>{MODE_LABEL[m]}</button>
            ))}
          </div>
          <div className="mnt-form">
            {mode !== 'cash' && <label className="mnt-field">{mode === 'upi' ? 'UPI reference' : 'Bank reference'} *<input value={reference} onChange={(e) => setReference(e.target.value.slice(0, 80))} style={input} /></label>}
            <label className="mnt-field">Note (optional)<input value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} style={input} /></label>
          </div>
          <div className="mnt-row">
            {s.outstanding > 0 && <button type="button" onClick={() => setAmount(String(s.outstanding / 100))} className="mnt-big-btn" style={{ border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: t.textPrimary }}>Full due {rs(s.outstanding)}</button>}
            <button type="button" disabled={busy} onClick={() => void doPreview()} className="mnt-big-btn" style={{ flex: '1 1 160px', border: 'none', background: accent, color: '#fff' }}>{busy ? 'Checking…' : 'Review payment'}</button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 10, padding: 12, borderRadius: 12, border: `2px solid ${accent}` }} aria-live="polite">
          <div style={{ fontWeight: 900, fontSize: 15 }}>Confirm payment</div>
          <div className="mnt-grid" style={{ marginBottom: 0 }}>
            <div><div style={{ fontSize: 12 }}>Old due</div><b>{rs(preview.old_due)}</b></div>
            <div><div style={{ fontSize: 12 }}>Payment</div><b style={{ color: '#166534' }}>{rs(preview.payment)} · {MODE_LABEL[mode]}</b></div>
            <div><div style={{ fontSize: 12 }}>New due</div><b style={{ color: '#b91c1c' }}>{rs(preview.new_due)}</b></div>
            <div><div style={{ fontSize: 12 }}>Advance after</div><b style={{ color: '#1d4ed8' }}>{rs(preview.new_credit)}</b></div>
          </div>
          {preview.allocation.length > 0 && <div style={{ fontSize: 13 }}>Settles: {preview.allocation.map((x) => `${x.month ? monthLabel(x.month) : x.label} ${rs(x.amount)}`).join(' · ')}</div>}
          {preview.excess > 0 && <div style={{ padding: '8px 10px', borderRadius: 8, background: '#fef3c7', color: '#92400e', fontWeight: 700, fontSize: 13 }}>{rs(preview.excess)} is more than the due and will be kept as advance.</div>}
          {preview.duplicate_reference.length > 0 && <div style={{ padding: '8px 10px', borderRadius: 8, background: '#fee2e2', color: '#b91c1c', fontWeight: 700, fontSize: 13 }}>This reference was already used: {preview.duplicate_reference.map((d) => `${d.receipt_no} (${dateLabel(d.date)}, ${rs(d.amount)})`).join(', ')}. Check before saving.</div>}
          <div className="mnt-row">
            <button type="button" disabled={busy} onClick={() => setPreview(null)} className="mnt-big-btn" style={{ border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: t.textPrimary }}>Edit</button>
            <button type="button" disabled={busy} onClick={() => void save()} className="mnt-big-btn" style={{ flex: '1 1 160px', border: 'none', background: '#15803d', color: '#fff' }}>
              {busy ? 'Saving…' : preview.excess > 0 ? `Save — keep ${rs(preview.excess)} as advance` : 'Save & get receipt'}
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gap: 8, borderTop: `1px solid ${t.divider}`, paddingTop: 10 }}>
        <div className="mnt-row" style={{ justifyContent: 'space-between' }}>
          <b>Follow-up</b>
          <button type="button" onClick={() => void whatsapp()} disabled={!a.verified || s.outstanding <= 0}
            title={!a.verified ? 'Old dues are being checked — no reminder yet' : s.outstanding <= 0 ? 'Nothing is due' : 'Opens WhatsApp with the message; you press Send'}
            className="mnt-big-btn" style={{ border: 'none', background: !a.verified || s.outstanding <= 0 ? '#9ca3af' : '#16a34a', color: '#fff', display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <MdWhatsapp size={18} /> WhatsApp reminder
          </button>
        </div>
        <div className="mnt-form">
          <label className="mnt-field">Note<input value={fuNote} onChange={(e) => setFuNote(e.target.value)} placeholder="e.g. Will pay on Saturday" style={input} /></label>
          <label className="mnt-field">Next call<input type="date" value={fuDate} min={todayYmd()} onChange={(e) => setFuDate(e.target.value)} style={input} /></label>
        </div>
        <button type="button" onClick={() => void saveFollowup()} className="mnt-big-btn" style={{ border: `1px solid ${accent}`, background: t.surfaceBg, color: accent }}>Save follow-up</button>
        {data.followups.slice(0, 4).map((f) => (
          <div key={f.id} style={{ fontSize: 12.5, color: t.textSecondary }}>
            {dateLabel(f.at)} · <b>{f.employee ?? '—'}</b>: {f.note ?? ''}{f.next_call_date ? ` · next call ${dateLabel(f.next_call_date)}` : ''}
          </div>
        ))}
      </div>
      {receipt && <MntReceiptModal r={receipt} onClose={() => setReceipt(null)} />}
    </section>
  );
};

export default MntCollection;
