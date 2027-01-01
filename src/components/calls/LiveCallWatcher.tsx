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
import { MdCall, MdCallMade, MdCallReceived, MdClose, MdPhoneCallback, MdHistory, MdLock } from 'react-icons/md';
import { useAppSelector } from '../../hooks';
import { getTheme, AppTheme } from '../../styles/theme';
import './LiveCallWatcher.css';
import { toast } from '@/utils/toast';
import { LEAD_STATUS_LABELS, LeadStatus } from '../../types/index';
import type { CallOutcome } from '../../services/callService';
import { maxFollowUpYmd, slotPast, TIME_SLOTS } from '../leads/LeadStageSelect';
import { EMPLOYEE_NEXT_STAGES, LeadStage, stageOf } from '../../utils/leadStages';
import { fetchLeadById } from '../../services/leadService';
import { leadCode } from '../../utils/leadCode';
import { dayPassed } from '../leads/leadListBits';
import {
  BuyingTimeline, LiveCallDetails, LiveEvent, LiveState, NextStep, NotInterestedReason,
  closeLiveCall, fetchLiveCalls, fetchLiveCallWhatsapp, markLiveCallPersonal, saveLiveCallDetails, setLiveStatus,
} from '../../services/liveCallService';

const HIDDEN_POLL_MS = 30_000;
/** 26 Dec — after the server waited for a popup, ask again almost at once. */
const WAITED_AGAIN_MS = 250;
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
    const n = new Notification(ev.kind === 'ringing' ? `Incoming call · ${who}` : ev.kind === 'dialing' ? `Calling · ${who}` : `How did the call go? · ${who}`, {
      body: ev.kind === 'ringing' ? 'Your DGCRM Calls phone is ringing.' : ev.kind === 'dialing' ? 'Your DGCRM Calls phone is calling.' : 'Fill in the call details in the CRM.',
      tag: `dgcrm-call-${ev.id}`,
    });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* notifications blocked or unsupported */ }
}

// ── Small helpers ────────────────────────────────────────────────────────

const talk = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
// 22 Dec (client) — dates with the year, never "today" / "yesterday".
const ago = (iso: string | null | undefined) =>
  (iso ? `on ${new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : '');
const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) : '';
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
const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
  // After the call, "last conversation" means the one before this call.
  const past = (ev.history?.calls ?? []).filter((x) => !ev.call || x.at !== ev.call.started_at);
  const last = past.find((x) => x.note) ?? past[0];
  // 1 Jan 2027 (client) — overdue once the follow-up's whole day has gone.
  const overdue = dayPassed(c.next_call_at);
  const title = c.kind === 'lead' || c.kind === 'customer' ? c.name || 'Unknown caller' : `New enquiry${ev.number_last4 ? ` · ending ${ev.number_last4}` : ''}`;
  const facts = [c.project, lakh(c.budget), c.assigned_to?.length ? `With ${c.assigned_to.join(', ')}` : null].filter(Boolean);
  return (
    <div>
      <div className="flex items-center gap-2 flex-wrap">
        <span style={{ fontSize: compact ? 15 : 16, fontWeight: 800, color: t.textPrimary }}>{title}</span>
        {c.kind === 'customer' && <Pill bg="#dcfce7" fg="#15803d">Customer</Pill>}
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

// 22 Dec (client) — no "Open lead" here: the full lead page is not wanted
// during a call; the after-call form opens by itself when the call ends.
/**
 * 26 Dec (client) — New / Existing: is the number already in the CRM (a lead
 * or a customer from before this call)?
 */
export const isExistingCaller = (ev: LiveEvent): boolean => {
  if (ev.kind === 'after_call') return !!ev.customer_id || (!!ev.lead_id && ev.call?.lead_created === false);
  return ev.card.kind === 'lead' || ev.card.kind === 'customer';
};

export const CallerTag: React.FC<{ existing: boolean }> = ({ existing }) => (
  <span title={existing ? 'This number was already in the CRM' : 'A new number for the CRM'}
    style={{ background: existing ? '#dbeafe' : '#dcfce7', color: existing ? '#1e40af' : '#166534', borderRadius: 999, padding: '1px 9px', fontSize: 11, fontWeight: 800, letterSpacing: '0.02em', whiteSpace: 'nowrap' }}>
    {existing ? 'Existing' : 'New'}
  </span>
);

// 26 Dec (client) — the same card for an outgoing call (app 0.9.2+), in blue
// with "Calling from your phone", so the two are told apart at a glance.
const RingingCard: React.FC<{ t: AppTheme; ev: LiveEvent; onClose: () => void }> = ({ t, ev, onClose }) => (
  <div role="status" aria-live="polite" className="live-call-card"
    style={{
      position: 'fixed', right: 18, bottom: 18, zIndex: 1200, width: 'min(380px, calc(100vw - 32px))',
      background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 16, overflow: 'hidden',
      boxShadow: '0 18px 48px rgba(15,23,42,0.22)', fontFamily: t.fontFamily,
    }}>
    <div className="flex items-center justify-between" style={{ padding: '9px 12px', background: ev.kind === 'dialing' ? 'linear-gradient(135deg, #1d4ed8, #4338ca)' : 'var(--brand-gradient, #0f766e)', color: '#fff' }}>
      <span className="flex items-center gap-2" style={{ fontSize: 12.5, fontWeight: 700 }}>
        <span className="live-call-dot" />
        {ev.kind === 'dialing' ? <><MdCallMade size={15} /> Calling from your phone</> : <><MdCallReceived size={15} /> Incoming call on your phone</>}
        <CallerTag existing={isExistingCaller(ev)} />
      </span>
      <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', display: 'flex' }}><MdClose size={18} /></button>
    </div>
    <div style={{ padding: '12px 14px 14px' }}>
      <CallerSummary t={t} ev={ev} compact />
    </div>
  </div>
);

// ── After-call form ──────────────────────────────────────────────────────
// V_32.0 (client review, 21 Dec) — like Add Lead: the name (from the call,
// can be changed), the mobile (fixed), address, project, the category, the
// next follow-up (Follow-up / Site Visit; none once the lead is closed) and a
// remark. Below: Personal call (nothing kept), WhatsApp details, Wrong
// number, Existing customer, Later (stays in New → Incomplete) and Save.

const FORM_STAGES: { v: LeadStage; label: string }[] = [
  { v: 'new', label: 'New' }, { v: 'follow_up', label: 'Follow-up' }, { v: 'site_visit', label: 'Site Visit' },
  { v: 'visited', label: 'Visited' }, { v: 'booked', label: 'Booked' }, { v: 'not_booked', label: 'Not Booked' },
  { v: 'not_interested', label: 'Not Interested' },
];
const CLOSING: LeadStage[] = ['booked', 'not_booked', 'not_interested'];

// 22 Dec (client) — the form no longer blocks the page: it sits in the
// corner (no dark backdrop), can be made small, and stays on the call it was
// opened for while it is being filled.
const AfterCallForm: React.FC<{
  t: AppTheme; ev: LiveEvent; projects: { id: number | null; name: string }[]; newer: boolean;
  onDone: () => void; onLater: () => void; onOpen: () => void; onTouched: () => void;
}> = ({ t, ev, projects, newer, onDone, onLater, onOpen, onTouched }) => {
  const c = ev.card;
  const isLead = c.kind === 'lead' && !!ev.lead_id;
  const call = ev.call;
  const current = stageOf(c.status) ?? 'new';
  const choices = FORM_STAGES.filter((s) => s.v === current || EMPLOYEE_NEXT_STAGES[current].includes(s.v));
  const unknownName = !c.name || /^Unknown caller/i.test(c.name);
  const [name, setName] = useState(unknownName ? '' : c.name ?? '');
  const [address, setAddress] = useState('');
  // A Projects row by id, or a Building's project by name ("name:…").
  const [projectId, setProjectId] = useState<string>(c.project_id ? String(c.project_id) : '');
  const [small, setSmall] = useState(false);
  const [stage, setStage] = useState<LeadStage>(choices.some((x) => x.v === current) ? current : choices[0]?.v ?? 'follow_up');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [reason, setReason] = useState<NotInterestedReason | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmPersonal, setConfirmPersonal] = useState(false);

  // The lead's address as saved (the card leaves it out).
  useEffect(() => {
    if (!ev.lead_id) return;
    let live = true;
    fetchLeadById(String(ev.lead_id)).then((r) => { if (live && r?.data?.address) setAddress(String(r.data.address)); }).catch(() => undefined);
    return () => { live = false; };
  }, [ev.lead_id]);

  // 22 Dec (client) — no lead moves on without a date: Visited too.
  const needsAt = stage === 'follow_up' || stage === 'site_visit' || stage === 'visited';
  const closes = CLOSING.includes(stage);
  const pickStage = (v: LeadStage) => {
    setStage(v); setError('');
    if ((v === 'follow_up' || v === 'site_visit' || v === 'visited') && !date) { setDate(ymdOf(new Date(Date.now() + 86400000))); setTime('11:00'); }
  };

  const fail = (e: unknown, fallback: string) => {
    const r = (e as { response?: { status?: number; data?: { message?: string } } })?.response;
    if (r?.status === 404) { toast.error(r.data?.message || 'This call form is no longer available.'); onDone(); return; }
    setError(r?.data?.message || fallback);
  };

  const save = async () => {
    setError('');
    if (!isLead) {
      if (!note.trim()) { setError('Write a short note.'); return; }
      setSaving(true);
      try { await saveLiveCallDetails(ev.id, { note: note.trim() }); toast.success('Call note saved.'); onDone(); } catch (e) { fail(e, 'Could not save. Try again.'); } finally { setSaving(false); }
      return;
    }
    let at: number | null = null;
    if (!closes && (needsAt || date || time)) {
      if (!date || !time) { setError(`Pick the ${stage === 'site_visit' ? 'visit' : 'next follow-up'} date and time.`); return; }
      if (slotPast(date, time)) { setError('Pick a date and time from now on.'); return; }
      if (date > maxFollowUpYmd()) { setError('A follow-up can be at most 2 months ahead.'); return; }
      at = new Date(`${date}T${time}:00`).getTime();
    }
    if (stage === 'not_interested' && !reason) { setError('Pick why they are not interested.'); return; }
    if (!note.trim()) { setError('Write a remark — what did the customer say?'); return; }
    const lead: NonNullable<LiveCallDetails['lead']> = {};
    if (name.trim() && name.trim() !== (c.name ?? '')) lead.name = name.trim();
    if (address.trim()) lead.address = address.trim();
    if (projectId.startsWith('name:')) lead.project_name = projectId.slice(5);
    else if (projectId !== '' && projectId !== String(c.project_id ?? '')) lead.project_id = Number(projectId);
    setSaving(true);
    try {
      await saveLiveCallDetails(ev.id, {
        stage: stage as NonNullable<LiveCallDetails['stage']>, next_at: at, note: note.trim(),
        ...(stage === 'not_interested' && reason ? { reason } : {}),
        ...(Object.keys(lead).length ? { lead } : {}),
      });
      toast.success(stage === 'site_visit' ? 'Saved — site visit added.' : 'Saved.');
      onDone();
    } catch (e) { fail(e, 'Could not save. Try again.'); } finally { setSaving(false); }
  };

  /** Wrong number / Existing customer: one click (the note goes along when written). */
  const quick = async (outcome: CallOutcome) => {
    setSaving(true); setError('');
    try {
      await saveLiveCallDetails(ev.id, { outcome, ...(note.trim() ? { note: note.trim() } : {}), ...(name.trim() && name.trim() !== (c.name ?? '') ? { lead: { name: name.trim() } } : {}) });
      toast.success(outcome === 'wrong_number' ? 'Marked as wrong number.' : 'Marked as existing customer.');
      onDone();
    } catch (e) { fail(e, 'Could not save. Try again.'); } finally { setSaving(false); }
  };

  const personal = async () => {
    setSaving(true); setError('');
    try {
      const r = await markLiveCallPersonal(ev.id);
      toast.success(r.lead_removed ? 'Personal call — removed from the CRM (lead removed too).' : 'Personal call — removed from the CRM.');
      onDone();
    } catch (e) { fail(e, 'Could not remove the call. Try again.'); } finally { setSaving(false); setConfirmPersonal(false); }
  };

  const whatsapp = async () => {
    try {
      const w = await fetchLiveCallWhatsapp(ev.id);
      // 22 Dec (client) — on a computer, straight into the WhatsApp app (no
      // "Share on WhatsApp" browser tab); on a phone, wa.me opens the app.
      const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (mobile) window.open(`https://wa.me/${w.phone}?text=${encodeURIComponent(w.text)}`, '_blank', 'noopener');
      else window.location.href = `whatsapp://send?phone=${w.phone}&text=${encodeURIComponent(w.text)}`;
    } catch (e) {
      toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Could not open WhatsApp for this lead.');
    }
  };

  const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 10, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText, fontSize: 13, boxSizing: 'border-box' };
  const btn = (bg: string, fg: string, border = 'none'): React.CSSProperties => ({ padding: '8px 13px', borderRadius: 10, border, background: bg, color: fg, fontWeight: 700, fontSize: 12.5, cursor: saving ? 'wait' : 'pointer', whiteSpace: 'nowrap' });
  const already = isLead && call && call.lead_created === false && !ev.assigned_to_me;
  const title = (c.kind === 'lead' || c.kind === 'customer') && c.name && !unknownName ? c.name : call?.phone_number || 'Caller';

  if (small) {
    return createPortal(
      <div role="status" className="flex items-center gap-2" style={{ position: 'fixed', right: 18, bottom: 18, zIndex: 1300, background: t.surfaceBg, color: t.textPrimary, border: `1px solid ${t.surfaceBorder}`, borderRadius: 14, boxShadow: '0 12px 32px rgba(15,23,42,0.22)', padding: '9px 12px', fontFamily: t.fontFamily, maxWidth: 'calc(100vw - 36px)' }}>
        <MdCall size={16} style={{ color: 'var(--brand-ink, #0f766e)', flexShrink: 0 }} />
        <span style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Fill call: {title}</span>
        <button type="button" onClick={() => setSmall(false)} style={btn('var(--brand-gradient, #0f766e)', '#fff')}>Open</button>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div onInput={onTouched} onClick={onTouched} className="live-call-form" style={{ position: 'fixed', right: 18, bottom: 18, zIndex: 1300, width: 'min(560px, calc(100vw - 36px))' }}>
      <div role="dialog" aria-modal="false" aria-labelledby="after-call-title"
        style={{ maxHeight: 'calc(100vh - 110px)', display: 'flex', flexDirection: 'column', background: t.surfaceBg, color: t.textPrimary, borderRadius: 18, overflow: 'hidden', border: `1px solid ${t.surfaceBorder}`, boxShadow: '0 24px 64px rgba(15,23,42,0.3)', fontFamily: t.fontFamily }}>
        <div className="flex items-start justify-between gap-3" style={{ padding: '12px 16px', borderBottom: `1px solid ${t.surfaceBorder}` }}>
          <div>
            <div id="after-call-title" className="flex items-center gap-2" style={{ fontSize: 16, fontWeight: 800 }}>How was the call? <CallerTag existing={isExistingCaller(ev)} /></div>
            {call && (
              <div style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 2 }}>
                {call.direction === 'outgoing' ? 'Outgoing' : 'Incoming'} · talked {talk(call.duration_sec)} · {when(call.started_at)}
                {newer && <> · <b style={{ color: '#b45309' }}>a newer call is waiting</b></>}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setSmall(true)} aria-label="Make small" title="Make small — keep working, fill it later" style={{ background: 'transparent', border: 'none', color: t.textSecondary, cursor: 'pointer', display: 'flex', fontSize: 18, fontWeight: 800, lineHeight: 1, padding: '0 4px' }}>–</button>
            <button type="button" onClick={onLater} aria-label="Close" title="Close — same as Later: the lead stays in New → Incomplete" style={{ background: 'transparent', border: 'none', color: t.textSecondary, cursor: 'pointer', display: 'flex' }}><MdClose size={20} /></button>
          </div>
        </div>

        <div style={{ padding: '4px 16px 14px', overflowY: 'auto' }}>
          {already && (
            <div style={{ marginTop: 10, padding: '8px 11px', borderRadius: 10, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', fontSize: 12.5, fontWeight: 600 }}>
              Already in the system · {leadCode(ev.lead_id!)}{c.assigned_to?.length ? ` · assigned to ${c.assigned_to.join(', ')}` : ' · not assigned yet'}
            </div>
          )}
          <div style={{ marginTop: 10 }}><CallerSummary t={t} ev={ev} /></div>
          {(ev.lead_id || ev.customer_id) && (
            <button type="button" onClick={onOpen} className="flex items-center gap-1" style={{ marginTop: 8, background: 'transparent', border: 'none', color: 'var(--brand-ink, #0f766e)', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', padding: 0 }}>
              <MdHistory size={15} /> Full history on the {ev.customer_id ? 'customer' : 'lead'} page
            </button>
          )}

          {isLead && (
            <>
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', marginTop: 12 }}>
                <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                  Full Name
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder={unknownName ? 'Caller’s name' : ''} maxLength={120} style={inputStyle} />
                </label>
                <div style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                  Mobile Number
                  <div className="flex items-center gap-1.5" style={{ ...inputStyle, background: t.insetBg, color: t.textSecondary }} title="The number of the call — cannot be changed">
                    <MdLock size={13} /> {call?.phone_number || (ev.number_last4 ? `…${ev.number_last4}` : '—')}
                  </div>
                </div>
                <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                  Address
                  <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Where are they calling from?" maxLength={200} style={inputStyle} />
                </label>
                <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700 }}>
                  Project
                  <select value={projectId} onChange={(e) => setProjectId(e.target.value)} style={inputStyle}>
                    <option value="">Select project</option>
                    {projects.map((p) => <option key={p.id ?? `n-${p.name}`} value={p.id != null ? String(p.id) : `name:${p.name}`}>{p.name}</option>)}
                    {!!c.project_id && !projects.some((p) => p.id === c.project_id) && <option value={String(c.project_id)}>{c.project || `Project #${c.project_id}`}</option>}
                  </select>
                </label>
              </div>

              <Label t={t} required>Category</Label>
              <div className="flex flex-wrap gap-2">
                {choices.map((o) => <Chip key={o.v} t={t} on={stage === o.v} tone={o.v === 'not_interested' || o.v === 'not_booked' ? 'red' : 'brand'} onClick={() => pickStage(o.v)}>{o.label}{o.v === current ? ' (same)' : ''}</Chip>)}
              </div>

              {!closes && (
                <>
                  <Label t={t} required={needsAt}>{stage === 'site_visit' ? 'Site visit on' : 'Next follow-up'}</Label>
                  <div className="grid gap-2" style={{ gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', maxWidth: 420 }}>
                    <input type="date" value={date} min={ymdOf(new Date())} max={maxFollowUpYmd()} onChange={(e) => { setDate(e.target.value); if (e.target.value && time && slotPast(e.target.value, time)) setTime(''); }} style={inputStyle} aria-label="Date" />
                    <select value={time} onChange={(e) => setTime(e.target.value)} style={inputStyle} aria-label="Time">
                      <option value="">Time</option>
                      {TIME_SLOTS.map((s) => <option key={s.value} value={s.value} disabled={!!date && slotPast(date, s.value)}>{s.label}</option>)}
                    </select>
                  </div>
                </>
              )}

              {stage === 'not_interested' && (
                <>
                  <Label t={t} required>Why not interested</Label>
                  <div className="flex flex-wrap gap-2">
                    {REASONS.map((r) => <Chip key={r.v} t={t} on={reason === r.v} onClick={() => { setReason(r.v); setError(''); }}>{r.label}</Chip>)}
                  </div>
                </>
              )}
            </>
          )}

          <Label t={t} required>{isLead ? 'Remark' : 'Note'}</Label>
          <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} rows={3}
            placeholder="What did the customer say?" style={{ ...inputStyle, resize: 'vertical' }} />
          <div style={{ fontSize: 11, color: t.textSecondary, textAlign: 'right' }}>{note.length}/500</div>
        </div>

        <div className="flex items-center gap-2 flex-wrap" style={{ padding: '12px 18px', borderTop: `1px solid ${t.surfaceBorder}`, background: t.insetBg }}>
          {confirmPersonal ? (
            <>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: '#b91c1c' }}>Remove this call from the CRM{call?.lead_created ? ' (and the lead it made)' : ''}?</span>
              <button type="button" disabled={saving} onClick={() => void personal()} style={btn('#dc2626', '#fff')}>Yes, personal call</button>
              <button type="button" disabled={saving} onClick={() => setConfirmPersonal(false)} style={btn(t.surfaceBg, t.textPrimary, `1px solid ${t.inputBorder}`)}>No</button>
            </>
          ) : (
            <>
              <button type="button" disabled={saving} onClick={() => setConfirmPersonal(true)} title="Nothing of this call is kept in the CRM" style={btn(t.surfaceBg, '#b91c1c', '1px solid #fca5a5')}>Personal call</button>
              {isLead && <button type="button" disabled={saving} onClick={() => void whatsapp()} style={btn('#16a34a', '#fff')}>WhatsApp details</button>}
              {isLead && current === 'new' && <button type="button" disabled={saving} onClick={() => void quick('wrong_number')} style={btn(t.surfaceBg, t.textPrimary, `1px solid ${t.inputBorder}`)}>Wrong number</button>}
              {isLead && (current === 'new' || current === 'follow_up') && <button type="button" disabled={saving} onClick={() => void quick('existing_customer')} style={btn(t.surfaceBg, t.textPrimary, `1px solid ${t.inputBorder}`)}>Existing customer</button>}
              {error && <span role="alert" style={{ flexBasis: '100%', order: -1, fontSize: 12.5, color: '#dc2626', fontWeight: 700 }}>{error}</span>}
              <div className="flex gap-2" style={{ marginLeft: 'auto' }}>
                <button type="button" onClick={onLater} disabled={saving} title="The lead stays in New → Incomplete" style={btn(t.surfaceBg, t.textPrimary, `1px solid ${t.inputBorder}`)}>Later</button>
                <button type="button" onClick={() => void save()} disabled={saving} style={{ ...btn('var(--brand-gradient, #0f766e)', '#fff'), padding: '8px 20px' }}>{saving ? 'Saving…' : 'Save'}</button>
              </div>
            </>
          )}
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
  const newest = useRef(0);
  const generation = useRef(0);
  const [activeTab, setActiveTab] = useState<string | null>(() => readActiveTab());
  const isActiveTab = !activeTab || activeTab === TAB_ID;

  const poll = useCallback(async () => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    // Only the latest call schedules the next one (a wake-up while a request
    // waits on the server must not start a second loop).
    const run = ++generation.current;
    let next = ERROR_POLL_MS;
    try {
      // 26 Dec (client) — the tab showing the popups waits on the server
      // (it answers the moment a popup is saved); other tabs check slowly.
      const mine = !readActiveTab() || readActiveTab() === TAB_ID;
      const s = await fetchLiveCalls(mine ? { wait: true, after: newest.current } : {});
      if (run !== generation.current) return;
      newest.current = Math.max(newest.current, ...(s.events ?? []).map((e) => e.id));
      setState(s);
      failures.current = 0;
      setLiveStatus(s.enabled ? { state: 'live' } : { state: 'off', reason: s.reason });
      next = s.waited ? WAITED_AGAIN_MS : s.poll_ms || ERROR_POLL_MS;
      // A browser notification for each new popup, from the active tab only,
      // when the CRM is not in front.
      const fresh = (s.events ?? []).filter((e) => !seen.current.has(e.id));
      fresh.forEach((e) => seen.current.add(e.id));
      if (fresh.length && (document.hidden || !document.hasFocus()) && (!readActiveTab() || readActiveTab() === TAB_ID)) fresh.forEach(notifyCall);
    } catch {
      if (run !== generation.current) return;
      // Call sync off (503), network blip, signed out: try again soon, then back off.
      failures.current += 1;
      setLiveStatus({ state: 'reconnecting' });
      next = failures.current <= 3 ? RETRY_POLL_MS : ERROR_POLL_MS;
    }
    // A hidden tab still waits on the server (no timer slows that down); an
    // older server that does not wait is asked slowly, as before.
    if (document.hidden && next !== WAITED_AGAIN_MS) next = Math.max(next, HIDDEN_POLL_MS);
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
      generation.current += 1; // a request still waiting is dropped
    };
  }, [poll]);

  const events = useMemo(() => {
    const now = Date.now();
    return (state?.events ?? []).filter((e) => (hidden.get(e.id) ?? 0) <= now);
  }, [state, hidden]);
  const ringing = events.find((e) => e.kind === 'ringing' || e.kind === 'dialing');
  // 22 Dec (client) — the server sends only the latest call's form; earlier
  // unfilled calls stay in Leads → New → Incomplete. A form being filled is
  // kept (with what was typed) even when a newer call comes in meanwhile.
  const latest = events.find((e) => e.kind === 'after_call');
  const [locked, setLocked] = useState<LiveEvent | null>(null);
  const lockedOpen = locked && (hidden.get(locked.id) ?? 0) <= Date.now() ? locked : null;
  const form = lockedOpen ?? latest;

  const hide = (id: number, ms = Infinity) => {
    setHidden((h) => new Map(h).set(id, Date.now() + ms));
    setLocked((l) => (l?.id === id ? null : l));
  };
  // V_32.0 — a saved form changed a lead: an open Leads list reloads.
  const saved = (id: number) => { hide(id); window.dispatchEvent(new Event('dgcrm:leads-changed')); };
  const close = (id: number) => { hide(id); void closeLiveCall(id).catch(() => {}); };
  const snooze = (id: number) => { hide(id, SNOOZE_MS); window.setTimeout(() => setTick((n) => n + 1), SNOOZE_MS + 500); };
  const pathOf = (ev: LiveEvent) => (ev.customer_id
    ? `${admin ? '/admin/crm' : '/employee'}/customer-details/view/${ev.customer_id}`
    : ev.lead_id ? `${admin ? '/admin/crm/leads' : '/employee/leads'}/view/${ev.lead_id}` : null);
  // From the form: a new tab, so the half-filled form stays.
  const openNewTab = (ev: LiveEvent) => { const p = pathOf(ev); if (p) window.open(p, '_blank', 'noopener'); };

  if (!state?.enabled || !isActiveTab) return null;
  return (
    <>
      {ringing && !form && <RingingCard t={t} ev={ringing} onClose={() => close(ringing.id)} />}
      {form && (
        <AfterCallForm key={form.id} t={t} ev={form} projects={state.projects} newer={!!latest && latest.id !== form.id}
          onDone={() => saved(form.id)} onLater={() => close(form.id)} onOpen={() => openNewTab(form)}
          onTouched={() => { if (locked?.id !== form.id) setLocked(form); }} />
      )}
    </>
  );
};

export default LiveCallWatcher;
