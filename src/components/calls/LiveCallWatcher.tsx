// ==========================================
// DREAM GROUP CRM - LIVE CALL POPUPS (V_31.0)
// ==========================================
// While the employee's DGCRM Calls phone rings, a card shows who is calling,
// the last conversation and where the lead stands. After an answered call
// (~30 s after hang-up, when the phone syncs it) a form asks how it went,
// with a required next step. Data comes from GET /call-sync/live, polled
// every few seconds while the tab is visible (slower when hidden, and every
// few minutes for a login with no Calls phone). Any error just waits for
// the next poll: this never gets in the way of the page underneath.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { MdCall, MdClose, MdOpenInNew, MdPhoneCallback, MdHistory } from 'react-icons/md';
import { useAppSelector } from '../../hooks';
import { getTheme, AppTheme } from '../../styles/theme';
import './LiveCallWatcher.css';
import { toast } from '@/utils/toast';
import { LEAD_STATUS_LABELS, LeadStatus } from '../../types/index';
import type { CallOutcome } from '../../services/callService';
import { maxFollowUpYmd } from '../leads/LeadStageSelect';
import {
  BuyingTimeline, LiveCallDetails, LiveEvent, LiveState, NextStep, NotInterestedReason,
  closeLiveCall, fetchLiveCalls, saveLiveCallDetails, setLiveStatus,
} from '../../services/liveCallService';

const HIDDEN_POLL_MS = 30_000;
/** "Later" hides a form this long; it then comes back until filled or skipped. */
const SNOOZE_MS = 15 * 60_000;
const ERROR_POLL_MS = 60_000;
/** After a failed poll, try again soon (a network blip), then back off. */
const RETRY_POLL_MS = 8_000;

// V_31.0 (client review) — with several CRM tabs open, only the tab the
// employee used last shows the popups (no duplicates). Each tab has an id;
// the last focused one is remembered in localStorage.
const ACTIVE_TAB_KEY = 'dgcrm.calls.activeTab';
const TAB_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
const readActiveTab = (): string | null => { try { return localStorage.getItem(ACTIVE_TAB_KEY); } catch { return null; } };
const markThisTabActive = () => { try { localStorage.setItem(ACTIVE_TAB_KEY, TAB_ID); } catch { /* private mode: every tab shows */ } };

/** A browser notification for a popup, when the CRM is not in front. Never throws. */
function notifyCall(ev: LiveEvent): void {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const who = ev.card.kind === 'none' ? `…${ev.number_last4 ?? ''}` : (ev.card as { name?: string }).name || `…${ev.number_last4 ?? ''}`;
    const n = new Notification(ev.kind === 'ringing' ? `Incoming call · ${who}` : `How did the call go? · ${who}`, {
      body: ev.kind === 'ringing' ? 'Your DGCRM Calls phone is ringing.' : 'Fill in the call details in the CRM.',
      tag: `dgcrm-call-${ev.id}`,
    });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* notifications blocked or unsupported */ }
}

// ── Small helpers ────────────────────────────────────────────────────────

const talk = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const ago = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = Math.round((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};
const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '';
const lakh = (rupees: number | null | undefined) => (rupees == null ? null : `₹${(rupees / 100000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} L`);

const OUTCOMES: { v: CallOutcome; label: string }[] = [
  { v: 'interested', label: 'Interested' }, { v: 'call_later', label: 'Call later' }, { v: 'not_interested', label: 'Not interested' },
  { v: 'wrong_number', label: 'Wrong number' }, { v: 'existing_customer', label: 'Existing customer' },
];
const OUTCOME_LABEL = Object.fromEntries(OUTCOMES.map((o) => [o.v, o.label])) as Record<CallOutcome, string>;
const NEXT_STEPS: { v: NextStep; label: string }[] = [
  { v: 'call_again', label: 'Call again' }, { v: 'site_visit', label: 'Site visit' },
  { v: 'whatsapp', label: 'Send details on WhatsApp' }, { v: 'booking', label: 'Booking discussion' },
];
const REASONS: { v: NotInterestedReason; label: string }[] = [
  { v: 'budget', label: 'Budget too high' }, { v: 'location', label: 'Location not suitable' },
  { v: 'already_bought', label: 'Already bought elsewhere' }, { v: 'just_enquiry', label: 'Just enquiring' },
  { v: 'possession', label: 'Wants ready possession' }, { v: 'other', label: 'Other' },
];
const TIMELINES: { v: BuyingTimeline; label: string }[] = [
  { v: 'immediate', label: 'Immediately' }, { v: '1_3_months', label: '1–3 months' },
  { v: '3_6_months', label: '3–6 months' }, { v: 'later', label: 'After 6 months' },
];
const LOOKING_FOR = ['1 BHK', '2 BHK', '3 BHK', 'Shop'];
const PURPOSE = ['Self use', 'Investment'];
const FUNDING = ['Home loan', 'Self funded'];

const CATEGORY_TONE: Record<string, { bg: string; fg: string; label: string }> = {
  hot: { bg: '#fee2e2', fg: '#b91c1c', label: 'Hot' },
  warm: { bg: '#fef3c7', fg: '#b45309', label: 'Warm' },
  cold: { bg: '#dbeafe', fg: '#1d4ed8', label: 'Cold' },
};

/** Quick times for "call again" / site visit, local time. */
function quickTimes(now = new Date()): { label: string; at: Date }[] {
  const at = (days: number, h: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, 0, 0);
  const list = [
    { label: 'In 1 hour', at: new Date(now.getTime() + 3600e3) },
    { label: 'Today 6 pm', at: at(0, 18) },
    { label: 'Tomorrow 11 am', at: at(1, 11) },
    { label: 'In 2 days', at: at(2, 11) },
  ];
  return list.filter((q) => q.at.getTime() > now.getTime() + 5 * 60e3);
}
const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const Pill: React.FC<{ bg: string; fg: string; children: React.ReactNode }> = ({ bg, fg, children }) => (
  <span style={{ background: bg, color: fg, borderRadius: 999, padding: '1px 8px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{children}</span>
);

const Chip: React.FC<{ t: AppTheme; on: boolean; onClick: () => void; children: React.ReactNode; tone?: 'brand' | 'red' }> = ({ t, on, onClick, children, tone = 'brand' }) => {
  const accent = tone === 'red' ? '#dc2626' : 'var(--brand-ink, #0f766e)';
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      style={{
        padding: '6px 12px', borderRadius: 999, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', lineHeight: 1.2,
        border: `1px solid ${on ? accent : t.inputBorder}`, background: on ? accent : t.inputBg, color: on ? '#fff' : t.textPrimary,
      }}>
      {children}
    </button>
  );
};

const Label: React.FC<{ t: AppTheme; children: React.ReactNode; required?: boolean }> = ({ t, children, required }) => (
  <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: t.textSecondary, margin: '14px 0 7px' }}>
    {children}{required && <span style={{ color: '#dc2626' }}> *</span>}
  </div>
);

// ── Caller summary (shared by both popups) ───────────────────────────────

const CallerSummary: React.FC<{ t: AppTheme; ev: LiveEvent; compact?: boolean }> = ({ t, ev, compact }) => {
  const c = ev.card;
  const tone = c.category ? CATEGORY_TONE[c.category] : null;
  // After the call, "last conversation" means the one before this call.
  const past = (ev.history?.calls ?? []).filter((x) => !ev.call || x.at !== ev.call.started_at);
  const last = past.find((x) => x.note) ?? past[0];
  const overdue = !!c.next_call_at && new Date(c.next_call_at).getTime() < Date.now();
  const title = c.kind === 'lead' || c.kind === 'customer' ? c.name || 'Unknown caller' : `New enquiry${ev.number_last4 ? ` · ending ${ev.number_last4}` : ''}`;
  const facts = [c.project, lakh(c.budget), c.assigned_to?.length ? `With ${c.assigned_to.join(', ')}` : null].filter(Boolean);
  return (
    <div>
      <div className="flex items-center gap-2 flex-wrap">
        <span style={{ fontSize: compact ? 15 : 16, fontWeight: 800, color: t.textPrimary }}>{title}</span>
        {c.kind === 'customer' && <Pill bg="#dcfce7" fg="#15803d">Customer</Pill>}
        {tone && <Pill bg={tone.bg} fg={tone.fg}>{tone.label}</Pill>}
        {c.status && <Pill bg={t.insetBg} fg={t.textSecondary}>{LEAD_STATUS_LABELS[c.status as LeadStatus] ?? c.status}</Pill>}
      </div>
      {facts.length > 0 && <div style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 3 }}>{facts.join(' · ')}</div>}
      {c.kind === 'new' && <div style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 3 }}>Not in the CRM yet — a lead is created when the call ends.</div>}
      {ev.access === 'basic' && <div style={{ fontSize: 12, color: t.textSecondary, marginTop: 6 }}>Notes are shown to the assigned employee.</div>}
      {last && (
        <div style={{ marginTop: 10, padding: '9px 11px', borderRadius: 10, background: t.insetBg, border: `1px solid ${t.surfaceBorder}` }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: t.textPrimary }}>
            Last spoke {ago(last.at)}{last.employee ? ` with ${last.employee}` : ''}{last.duration_sec ? ` (${talk(last.duration_sec)})` : ''}
          </div>
          {last.note && <div style={{ fontSize: 12.5, color: t.textPrimary, marginTop: 4, lineHeight: 1.45 }}>“{last.note}”</div>}
          {last.outcome && <div style={{ fontSize: 11.5, color: t.textSecondary, marginTop: 4 }}>Outcome: {OUTCOME_LABEL[last.outcome] ?? last.outcome}</div>}
        </div>
      )}
      {(c.next_call_at || (ev.history?.open_tasks?.length ?? 0) > 0) && (
        <div style={{ fontSize: 12, color: t.textSecondary, marginTop: 8, display: 'grid', gap: 2 }}>
          {c.next_call_at && (
            <div style={overdue ? { color: '#dc2626', fontWeight: 600 } : undefined}>
              <MdPhoneCallback style={{ display: 'inline', verticalAlign: -2 }} /> {overdue ? `Follow-up overdue since ${when(c.next_call_at)}` : `Next call: ${when(c.next_call_at)}`}
            </div>
          )}
          {ev.history?.open_tasks?.slice(0, 2).map((k, i) => <div key={i}>• {k.title}{k.due_at ? ` — ${when(k.due_at)}` : ''}</div>)}
        </div>
      )}
    </div>
  );
};

// ── Ringing card ─────────────────────────────────────────────────────────

const RingingCard: React.FC<{ t: AppTheme; ev: LiveEvent; onOpen: () => void; onClose: () => void }> = ({ t, ev, onOpen, onClose }) => (
  <div role="status" aria-live="polite" className="live-call-card"
    style={{
      position: 'fixed', right: 18, bottom: 18, zIndex: 1200, width: 'min(380px, calc(100vw - 32px))',
      background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 16, overflow: 'hidden',
      boxShadow: '0 18px 48px rgba(15,23,42,0.22)', fontFamily: t.fontFamily,
    }}>
    <div className="flex items-center justify-between" style={{ padding: '9px 12px', background: 'var(--brand-gradient, #0f766e)', color: '#fff' }}>
      <span className="flex items-center gap-2" style={{ fontSize: 12.5, fontWeight: 700 }}>
        <span className="live-call-dot" /> <MdCall size={15} /> Incoming call on your phone
      </span>
      <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', display: 'flex' }}><MdClose size={18} /></button>
    </div>
    <div style={{ padding: '12px 14px 14px' }}>
      <CallerSummary t={t} ev={ev} compact />
      {(ev.lead_id || ev.customer_id) && (
        <button type="button" onClick={onOpen} className="flex items-center gap-1.5"
          style={{ marginTop: 12, padding: '7px 12px', borderRadius: 10, border: '1px solid var(--brand-ink, #0f766e)', background: 'transparent', color: 'var(--brand-ink, #0f766e)', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
          <MdOpenInNew size={15} /> Open {ev.customer_id ? 'customer' : 'lead'}
        </button>
      )}
    </div>
  </div>
);

// ── After-call form ──────────────────────────────────────────────────────

const AfterCallForm: React.FC<{
  t: AppTheme; ev: LiveEvent; projects: { id: number; name: string }[]; pending: number;
  onDone: () => void; onLater: () => void; onSkip: () => void; onOpen: () => void;
}> = ({ t, ev, projects, pending, onDone, onLater, onSkip, onOpen }) => {
  const c = ev.card;
  const isLead = c.kind === 'lead';
  const unknownName = !c.name || /^Unknown caller/i.test(c.name);
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [step, setStep] = useState<NextStep | null>(null);
  const [at, setAt] = useState('');
  const [reason, setReason] = useState<NotInterestedReason | null>(null);
  const [timeline, setTimeline] = useState<BuyingTimeline | null>(null);
  const [lookingFor, setLookingFor] = useState<string | null>(null);
  const [purpose, setPurpose] = useState<string | null>(null);
  const [funding, setFunding] = useState<string | null>(null);
  const [category, setCategory] = useState<'hot' | 'warm' | 'cold' | null>(null);
  const [budget, setBudget] = useState(c.budget != null ? String(c.budget / 100000) : '');
  const [projectId, setProjectId] = useState<number | ''>(c.project_id ?? '');
  const [name, setName] = useState(unknownName ? '' : c.name ?? '');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const effStep: NextStep | null = outcome === 'call_later' ? 'call_again' : outcome === 'interested' ? step : null;
  const needsTime = effStep === 'call_again' || effStep === 'site_visit';
  const showNeeds = outcome === 'interested' || outcome === 'call_later';
  const missing = !isLead ? (note.trim() ? null : 'Write a short note.')
    : !outcome ? 'Pick how the call went.'
      : outcome === 'interested' && !step ? 'Pick the next step.'
        : needsTime && !at ? `Pick when to ${effStep === 'site_visit' ? 'visit' : 'call again'}.`
          : outcome === 'not_interested' && !reason ? 'Pick why they are not interested.' : null;

  const save = async () => {
    if (missing) { setError(missing); return; }
    // V_32.0 (client review) — the next call / visit is at most 2 months ahead.
    if (needsTime && at && at.slice(0, 10) > maxFollowUpYmd()) { setError('Pick a date at most 2 months ahead.'); return; }
    const d: LiveCallDetails = {};
    if (note.trim()) d.note = note.trim();
    if (isLead && outcome) {
      d.outcome = outcome;
      if (outcome === 'interested' && step) d.next_step = step;
      if (needsTime) d.next_at = new Date(at).getTime();
      if (outcome === 'not_interested' && reason) d.reason = reason;
      if (showNeeds && timeline) d.timeline = timeline;
      const lead: NonNullable<LiveCallDetails['lead']> = {};
      if (showNeeds) {
        if (lookingFor) lead.looking_for = lookingFor;
        if (purpose) lead.purpose_buying = purpose;
        if (funding) lead.how_will_fund = funding;
        if (category) lead.category = category;
        const l = parseFloat(budget);
        const before = c.budget != null ? c.budget / 100000 : null;
        if (budget.trim() && Number.isFinite(l) && l >= 0 && l !== before) lead.budget = Math.round(l * 100000);
        if (projectId !== '' && projectId !== (c.project_id ?? '')) lead.project_id = Number(projectId);
      }
      if (name.trim() && name.trim() !== (c.name ?? '')) lead.name = name.trim();
      if (Object.keys(lead).length) d.lead = lead;
    }
    setSaving(true); setError('');
    try {
      await saveLiveCallDetails(ev.id, d);
      toast.success(effStep === 'site_visit' ? 'Saved — site visit added to Tasks.' : 'Call details saved.');
      onDone();
    } catch (e: any) {
      // The form is gone on the server (another employee's call, or removed):
      // say so and close it, instead of leaving it stuck on an error.
      if (e?.response?.status === 404) {
        toast.error(e?.response?.data?.message || 'This call form is no longer available. Add the details on the lead page.');
        onDone();
        return;
      }
      setError(e?.response?.data?.message || 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 10, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText, fontSize: 13 };
  const call = ev.call;

  return createPortal(
    <div className="fixed inset-0 flex items-center justify-center" style={{ zIndex: 1300, background: 'rgba(15,23,42,0.45)', padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="after-call-title"
        style={{ width: 'min(680px, 100%)', maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column', background: t.surfaceBg, color: t.textPrimary, borderRadius: 18, overflow: 'hidden', boxShadow: '0 24px 64px rgba(15,23,42,0.3)', fontFamily: t.fontFamily }}>
        <div className="flex items-start justify-between gap-3" style={{ padding: '14px 18px', borderBottom: `1px solid ${t.surfaceBorder}` }}>
          <div>
            <div id="after-call-title" style={{ fontSize: 17, fontWeight: 800 }}>How was the call?</div>
            {call && (
              <div style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 2 }}>
                {call.direction === 'outgoing' ? 'Outgoing' : 'Incoming'} · {talk(call.duration_sec)} · {when(call.started_at)}
                {pending > 1 && <> · <b style={{ color: '#b45309' }}>{pending - 1} more call{pending > 2 ? 's' : ''} to fill</b></>}
              </div>
            )}
          </div>
          <button type="button" onClick={onLater} aria-label="Ask again later" style={{ background: 'transparent', border: 'none', color: t.textSecondary, cursor: 'pointer', display: 'flex' }}><MdClose size={20} /></button>
        </div>

        <div style={{ padding: '6px 18px 16px', overflowY: 'auto' }}>
          <div style={{ marginTop: 10 }}><CallerSummary t={t} ev={ev} /></div>
          {(ev.lead_id || ev.customer_id) && (
            <button type="button" onClick={onOpen} className="flex items-center gap-1" style={{ marginTop: 8, background: 'transparent', border: 'none', color: 'var(--brand-ink, #0f766e)', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', padding: 0 }}>
              <MdHistory size={15} /> Full history on the {ev.customer_id ? 'customer' : 'lead'} page
            </button>
          )}

          {isLead && (
            <>
              <Label t={t} required>How did it go</Label>
              <div className="flex flex-wrap gap-2">
                {OUTCOMES.map((o) => <Chip key={o.v} t={t} on={outcome === o.v} tone={o.v === 'not_interested' || o.v === 'wrong_number' ? 'red' : 'brand'} onClick={() => { setOutcome(o.v); setError(''); }}>{o.label}</Chip>)}
              </div>

              {outcome === 'interested' && (
                <>
                  <Label t={t} required>Next step</Label>
                  <div className="flex flex-wrap gap-2">
                    {NEXT_STEPS.map((s) => <Chip key={s.v} t={t} on={step === s.v} onClick={() => { setStep(s.v); setError(''); }}>{s.label}</Chip>)}
                  </div>
                </>
              )}

              {needsTime && (
                <>
                  <Label t={t} required>{effStep === 'site_visit' ? 'Site visit on' : 'Call again on'}</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    {quickTimes().map((q) => {
                      const v = toLocalInput(q.at);
                      return <Chip key={q.label} t={t} on={at === v} onClick={() => setAt(v)}>{q.label}</Chip>;
                    })}
                    <input type="datetime-local" value={at} min={toLocalInput(new Date())} max={`${maxFollowUpYmd()}T23:59`} onChange={(e) => setAt(e.target.value)} style={{ ...inputStyle, width: 'auto' }} aria-label="Date and time" />
                  </div>
                </>
              )}

              {outcome === 'not_interested' && (
                <>
                  <Label t={t} required>Why not interested</Label>
                  <div className="flex flex-wrap gap-2">
                    {REASONS.map((r) => <Chip key={r.v} t={t} on={reason === r.v} onClick={() => { setReason(r.v); setError(''); }}>{r.label}</Chip>)}
                  </div>
                </>
              )}

              {showNeeds && (
                <>
                  <Label t={t}>What they want</Label>
                  <div className="flex flex-wrap gap-2">
                    {LOOKING_FOR.map((v) => <Chip key={v} t={t} on={lookingFor === v} onClick={() => setLookingFor(lookingFor === v ? null : v)}>{v}</Chip>)}
                    <span style={{ width: 1, background: t.surfaceBorder, margin: '0 2px' }} />
                    {PURPOSE.map((v) => <Chip key={v} t={t} on={purpose === v} onClick={() => setPurpose(purpose === v ? null : v)}>{v}</Chip>)}
                    <span style={{ width: 1, background: t.surfaceBorder, margin: '0 2px' }} />
                    {FUNDING.map((v) => <Chip key={v} t={t} on={funding === v} onClick={() => setFunding(funding === v ? null : v)}>{v}</Chip>)}
                  </div>
                  <Label t={t}>Buying in</Label>
                  <div className="flex flex-wrap gap-2">
                    {TIMELINES.map((v) => <Chip key={v.v} t={t} on={timeline === v.v} onClick={() => setTimeline(timeline === v.v ? null : v.v)}>{v.label}</Chip>)}
                  </div>
                  <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginTop: 14 }}>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: t.textSecondary, marginBottom: 5 }}>TEMPERATURE</div>
                      <div className="flex gap-1.5">
                        {(['hot', 'warm', 'cold'] as const).map((k) => <Chip key={k} t={t} on={(category ?? c.category) === k} onClick={() => setCategory(k)}>{CATEGORY_TONE[k].label}</Chip>)}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: t.textSecondary, marginBottom: 5 }}>BUDGET (LAKH ₹)</div>
                      <input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="e.g. 75" style={inputStyle} />
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: t.textSecondary, marginBottom: 5 }}>PROJECT</div>
                      <select value={projectId} onChange={(e) => setProjectId(e.target.value ? Number(e.target.value) : '')} style={inputStyle}>
                        <option value="">—</option>
                        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </div>
                  </div>
                </>
              )}

              {unknownName && (
                <>
                  <Label t={t}>Caller's name</Label>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Replaces “Unknown caller”" maxLength={120} style={inputStyle} />
                </>
              )}
            </>
          )}

          <Label t={t} required={!isLead}>Note</Label>
          <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 700))} rows={3}
            placeholder={isLead ? 'What was discussed, questions they asked…' : 'What the customer asked or said…'}
            style={{ ...inputStyle, resize: 'vertical' }} />
          <div style={{ fontSize: 11, color: t.textSecondary, textAlign: 'right' }}>{note.length}/700</div>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap" style={{ padding: '12px 18px', borderTop: `1px solid ${t.surfaceBorder}`, background: t.insetBg }}>
          {error
            ? <span role="alert" style={{ fontSize: 12.5, color: '#dc2626', fontWeight: 600 }}>{error}</span>
            : <button type="button" onClick={onSkip} disabled={saving} style={{ background: 'transparent', border: 'none', color: t.textSecondary, fontSize: 12, textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>Skip this call</button>}
          <div className="flex gap-2" style={{ marginLeft: 'auto' }}>
            <button type="button" onClick={onLater} disabled={saving} title="Ask again in 15 minutes"
              style={{ padding: '9px 16px', borderRadius: 11, border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: t.textPrimary, fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
              Later
            </button>
            <button type="button" onClick={save} disabled={saving}
              style={{ padding: '9px 20px', borderRadius: 11, border: 'none', background: missing ? '#9ca3af' : 'var(--brand-gradient, #0f766e)', color: '#fff', fontWeight: 700, fontSize: 13, cursor: saving ? 'wait' : 'pointer' }}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

// ── Watcher ──────────────────────────────────────────────────────────────

const LiveCallWatcher: React.FC = () => {
  const { mode } = useAppSelector((s) => s.theme);
  const t = getTheme(mode === 'dark');
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const admin = pathname.startsWith('/admin');
  const [state, setState] = useState<LiveState | null>(null);
  // id → hidden until (ms); Infinity = closed for good.
  const [hidden, setHidden] = useState<Map<number, number>>(new Map());
  const [, setTick] = useState(0);
  const timer = useRef<number | null>(null);
  const failures = useRef(0);
  const seen = useRef<Set<number>>(new Set());
  const [activeTab, setActiveTab] = useState<string | null>(() => readActiveTab());
  const isActiveTab = !activeTab || activeTab === TAB_ID;

  const poll = useCallback(async () => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    let next = ERROR_POLL_MS;
    try {
      const s = await fetchLiveCalls();
      setState(s);
      failures.current = 0;
      setLiveStatus(s.enabled ? { state: 'live' } : { state: 'off', reason: s.reason });
      next = s.poll_ms || ERROR_POLL_MS;
      // A browser notification for each new popup, from the active tab only,
      // when the CRM is not in front.
      const fresh = (s.events ?? []).filter((e) => !seen.current.has(e.id));
      fresh.forEach((e) => seen.current.add(e.id));
      if (fresh.length && (document.hidden || !document.hasFocus()) && (!readActiveTab() || readActiveTab() === TAB_ID)) fresh.forEach(notifyCall);
    } catch {
      // Call sync off (503), network blip, signed out: try again soon, then back off.
      failures.current += 1;
      setLiveStatus({ state: 'reconnecting' });
      next = failures.current <= 3 ? RETRY_POLL_MS : ERROR_POLL_MS;
    }
    if (document.hidden) next = Math.max(next, HIDDEN_POLL_MS);
    timer.current = window.setTimeout(() => { void poll(); }, next);
  }, []);

  useEffect(() => {
    if (!document.hidden) markThisTabActive();
    setActiveTab(readActiveTab());
    void poll();
    // Back on the tab or window, or back online: check at once (a hidden
    // tab is checked slowly, and browsers slow its timers down further).
    const wake = () => {
      if (document.hidden) return;
      markThisTabActive();
      setActiveTab(TAB_ID);
      void poll();
    };
    const onStorage = (e: StorageEvent) => { if (e.key === ACTIVE_TAB_KEY) setActiveTab(e.newValue); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    window.addEventListener('online', wake);
    window.addEventListener('storage', onStorage);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('storage', onStorage);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [poll]);

  const events = useMemo(() => {
    const now = Date.now();
    return (state?.events ?? []).filter((e) => (hidden.get(e.id) ?? 0) <= now);
  }, [state, hidden]);
  const ringing = events.find((e) => e.kind === 'ringing');
  const forms = events.filter((e) => e.kind === 'after_call').reverse(); // oldest call first
  const form = forms[0];

  const hide = (id: number, ms = Infinity) => setHidden((h) => new Map(h).set(id, Date.now() + ms));
  const close = (id: number) => { hide(id); void closeLiveCall(id).catch(() => {}); };
  const snooze = (id: number) => { hide(id, SNOOZE_MS); window.setTimeout(() => setTick((n) => n + 1), SNOOZE_MS + 500); };
  const pathOf = (ev: LiveEvent) => (ev.customer_id
    ? `${admin ? '/admin/crm' : '/employee'}/customer-details/view/${ev.customer_id}`
    : ev.lead_id ? `${admin ? '/admin/crm/leads' : '/employee/leads'}/view/${ev.lead_id}` : null);
  const open = (ev: LiveEvent) => { const p = pathOf(ev); if (p) navigate(p); };
  // From the form: a new tab, so the half-filled form stays.
  const openNewTab = (ev: LiveEvent) => { const p = pathOf(ev); if (p) window.open(p, '_blank', 'noopener'); };

  if (!state?.enabled || !isActiveTab) return null;
  return (
    <>
      {ringing && !form && <RingingCard t={t} ev={ringing} onOpen={() => open(ringing)} onClose={() => close(ringing.id)} />}
      {form && (
        <AfterCallForm key={form.id} t={t} ev={form} projects={state.projects} pending={forms.length}
          onDone={() => hide(form.id)} onLater={() => snooze(form.id)} onSkip={() => close(form.id)} onOpen={() => openNewTab(form)} />
      )}
    </>
  );
};

export default LiveCallWatcher;
