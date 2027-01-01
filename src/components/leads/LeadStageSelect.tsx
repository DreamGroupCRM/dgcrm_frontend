// src/components/leads/LeadStageSelect.tsx
// V_31.0 (client review) — change a lead's stage straight from the Leads
// list. The 7 stages, as on the tabs; the stages a lead may not move to are
// greyed out (a stage only moves forward; an admin may also move back).
// V_32.0 (client review) — every stage change opens a popup: the next
// follow-up date + time (needed for Follow-up and Site Visit — a site visit
// also goes to Tasks — optional for the rest), a reason for Not Interested,
// and a remark (always needed). It shows in the lead's Chat History. The
// backend checks the same rules again.
import DateInput from '../common/DateInput';
import React, { useEffect, useRef, useState } from 'react';
import { MdEdit, MdExpandMore } from 'react-icons/md';
import { CategoryIcon, whenLabel } from './leadListBits';
import { createPortal } from 'react-dom';
import { toast } from '@/utils/toast';
import type { AppTheme } from '../../styles/theme';
import type { Lead } from '../../types/index';
import { LEAD_STATUS_LABELS } from '../../types/index';
import { LeadStage, STAGE_LABELS, STAGE_STATUSES, STAGE_TABS, canMoveLead, stageOf } from '../../utils/leadStages';
import { changeLeadStage, fetchLeadProjects, fetchLeadWhatsapp, LeadStageChange, quickCloseLead, updateLead } from '../../services/leadService';
import { LEAD_STATUS_FAMILY, useAppearanceTokens } from '../../styles/appearanceTokens';

const TARGET: Record<string, string> = {
  new: 'new', follow_up: 'follow_up', site_visit: 'site_visit_scheduled', visited: 'visited',
  booked: 'booked', not_booked: 'not_booked', not_interested: 'not_interested',
};
const REASONS: { value: NonNullable<LeadStageChange['reason']>; label: string }[] = [
  // 1 Jan 2027 (client) — only these four reasons.
  { value: 'budget', label: 'Budget too high' }, { value: 'already_bought', label: 'Bought elsewhere' },
  { value: 'possession', label: 'Want ready possession' }, { value: 'other', label: 'Other reason' },
];
// 1 Jan 2027 (client) — Not Booked (usually after a visit): a reason that fills the remark.
const NOT_BOOKED_REASONS = ['Budget not suitable', 'Location not suitable', 'Far from market', 'Call not answered', 'Other'] as const;
// V_32.0 (client review) — the next call / visit is a date (today or later;
// past dates are blocked in the calendar) and a time from the office hours
// list, 9:00 AM to 7:00 PM, one slot per hour.
const pad2 = (n: number) => String(n).padStart(2, '0');
const ymdOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export const todayYmd = () => ymdOf(new Date());
const tomorrowYmd = () => { const d = new Date(); d.setDate(d.getDate() + 1); return ymdOf(d); };
export const TIME_SLOTS: { value: string; label: string }[] = Array.from({ length: 11 }, (_, i) => {
  const h = 9 + i;
  return { value: `${pad2(h)}:00`, label: `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'AM' : 'PM'}` };
});
/** V_32.0 (client review) — the Category column's names for the stages. */
export const CATEGORY_LABELS: Record<string, string> = {
  new: 'New Lead', follow_up: 'Follow Up', site_visit: 'Site Visit', visited: 'Visited', booked: 'Booked',
  not_booked: 'Not Booked', not_interested: 'Not Interested', existing_customer: 'Existing Customer',
};
/** V_32.0 (client review) — follow-ups per lead, and the latest follow-up day (2 months ahead). */
export const MAX_FOLLOW_UPS = 10;
export const maxFollowUpYmd = () => { const d = new Date(); d.setMonth(d.getMonth() + 2); return ymdOf(d); };
/** A slot already gone today (5 minutes' grace). */
export const slotPast = (ymd: string, hhmm: string) => new Date(`${ymd}T${hhmm}:00`).getTime() < Date.now() - 5 * 60_000;

/** A stage name in its own colour (as on the stage dropdown). */
const StageChip: React.FC<{ status: string; label: string }> = ({ status, label }) => {
  const { family } = useAppearanceTokens();
  const c = family(LEAD_STATUS_FAMILY[status as keyof typeof LEAD_STATUS_FAMILY] ?? 'accentInfo');
  return <span style={{ padding: '4px 10px', borderRadius: 8, background: c.bg, color: c.fg, border: `1px solid ${c.fg}33` }}>{label}</span>;
};

// 26 Dec (client) — `complete`: (1 Jan 2027: an "Incomplete" / "Missed call" badge) for a New → Incomplete /
// Missed calls lead. The same popup, plus the caller's name, address and
// project, and the category picked inside it (a missed call must be called
// back first — the server checks that).
const LeadStageSelect: React.FC<{ t: AppTheme; lead: Lead; isAdmin: boolean; onChanged: () => void; complete?: boolean }> = ({ t, lead, isAdmin, onChanged, complete }) => {
  const current = stageOf(lead.status);
  const unknownName = !lead.name || /^Unknown caller/i.test(lead.name);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [project, setProject] = useState('');
  const [projects, setProjects] = useState<{ id: string | null; name: string }[]>([]);
  const [completing, setCompleting] = useState(false);
  const [ask, setAsk] = useState<LeadStage | null>(null);
  const [date, setDate] = useState(tomorrowYmd());
  const [time, setTime] = useState('11:00');
  const [reason, setReason] = useState<LeadStageChange['reason'] | null>(null);
  const [note, setNote] = useState('');
  // The remark text a reason put there (replaced when another reason is picked, kept once edited).
  const [autoNote, setAutoNote] = useState('');
  const [nbReason, setNbReason] = useState<string | null>(null);
  const fillNote = (text: string) => { if (!note.trim() || note === autoNote) { setNote(text); setAutoNote(text); } };
  const [saving, setSaving] = useState(false);
  const [confirmPersonal, setConfirmPersonal] = useState(false);
  // V_32.0 (client review) — the stage list is our own menu (not a native
  // <select>), so picking the lead's own stage again also opens the popup.
  const [menu, setMenu] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (e.type === 'mousedown' && (menuRef.current?.contains(e.target as Node) || trigger.current?.contains(e.target as Node))) return;
      setMenu(null);
    };
    const shut = () => setMenu(null);
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    window.addEventListener('scroll', shut, true); window.addEventListener('resize', shut);
    return () => {
      document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close);
      window.removeEventListener('scroll', shut, true); window.removeEventListener('resize', shut);
    };
  }, [menu]);
  const openMenu = () => {
    if (menu) { setMenu(null); return; }
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const up = r.bottom + 300 > window.innerHeight && r.top > 300;
    setMenu({ top: up ? r.top - 4 : r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 208)), up });
  };
  const options = STAGE_TABS.filter((st) => st === current || isAdmin || canMoveLead(lead.status, TARGET[st]));
  const remarks = Number((lead as { remark_count?: number }).remark_count ?? 0);

  const save = async (body: LeadStageChange) => {
    setSaving(true);
    try {
      // The category first: when the server refuses it (e.g. "Call back
      // first"), nothing of the form is saved.
      await changeLeadStage(lead.id, body);
      if (completing && !body.undo) {
        const d: Record<string, string> = {};
        if (name.trim() && name.trim() !== lead.name) d.name = name.trim();
        if (address.trim() !== String(lead.address ?? '').trim()) d.address = address.trim();
        if (project && project !== projectValue(lead.project_name)) {
          if (project.startsWith('name:')) d.project_name = project.slice(5); else d.project_id = project;
        }
        if (Object.keys(d).length) {
          try { await updateLead(String(lead.id), d as never); } catch { toast.error('The category was saved, but the name / address / project could not be. Edit the lead to fix them.'); }
        }
      }
      setAsk(null);
      setCompleting(false);
      onChanged();
      if (body.undo) { toast.success(`${lead.name}: change undone.`); return; }
      const instant = body.stage === 'visited' || body.stage === 'booked' || body.stage === 'not_booked' || body.stage === 'new';
      toast.success(
        <span>
          {lead.name} → {STAGE_LABELS[body.stage]}
          {instant && (
            <button type="button" onClick={() => void save({ stage: body.stage, undo: true })}
              style={{ marginLeft: 10, background: 'none', border: 'none', padding: 0, color: 'inherit', fontWeight: 800, textDecoration: 'underline', cursor: 'pointer' }}>
              Undo
            </button>
          )}
        </span>,
        { autoClose: instant ? 8000 : 4000 },
      );
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Could not change the stage.');
    } finally {
      setSaving(false);
    }
  };

  // 22 Dec (client) — no lead moves on without a date: Visited too.
  const needsAt = (st: LeadStage | null) => st === 'follow_up' || st === 'site_visit' || st === 'visited';
  // V_32.0 (client review) — Booked, Not Booked and Not Interested close the
  // lead: no next follow-up is asked (and it leaves Today's work).
  const closes = (st: LeadStage | null) => st === 'booked' || st === 'not_booked' || st === 'not_interested';
  const pick = (stage: LeadStage) => {
    setMenu(null);
    // V_32.0 (client review) — 10 follow-ups at most; then only an admin acts on the lead.
    if (!isAdmin && remarks >= MAX_FOLLOW_UPS) {
      toast.error(`Maximum ${MAX_FOLLOW_UPS} follow-ups are allowed. No more follow-ups can be added for this lead — ask an admin to close it.`);
      return;
    }
    // Every pick goes through the popup (the same stage too: one more follow-up).
    if (needsAt(stage)) { setDate(tomorrowYmd()); setTime('11:00'); } else { setDate(''); setTime(''); }
    setReason(null); setNbReason(null); setNote(''); setAutoNote(''); setAsk(stage);
  };

  const projectValue = (pname?: string | null) => {
    if (!pname) return '';
    const p = projects.find((o) => o.name === pname);
    return p ? (p.id ?? `name:${p.name}`) : '';
  };
  const openComplete = () => {
    setCompleting(true);
    setName(unknownName ? '' : lead.name ?? '');
    setAddress(String(lead.address ?? ''));
    setProject('');
    fetchLeadProjects().then((list) => {
      setProjects(list);
      const p = list.find((o) => o.name === lead.project_name);
      if (p) setProject(p.id ?? `name:${p.name}`);
    }).catch(() => { /* the dropdown stays empty */ });
    pick(options.includes('follow_up') ? 'follow_up' : (current ?? 'new'));
  };

  const submitAsk = () => {
    if (!ask) return;
    if (completing && !name.trim()) { toast.error('Write the caller’s name.'); return; }
    if (ask === 'not_interested' && !reason) { toast.error('Pick why they are not interested.'); return; }
    if (ask === 'not_booked' && !nbReason) { toast.error('Pick why it was not booked.'); return; }
    let at: number | null = null;
    if (!closes(ask) && (needsAt(ask) || date || time)) {
      if (!date) { toast.error('Pick the follow-up date.'); return; }
      if (!time) { toast.error('Pick the follow-up time.'); return; }
      at = new Date(`${date}T${time}:00`).getTime();
      if (Number.isNaN(at) || slotPast(date, time)) { toast.error('Pick a date and time from now on.'); return; }
      if (date > maxFollowUpYmd()) { toast.error('A follow-up can be at most 2 months ahead.'); return; }
    }
    if (!note.trim()) { toast.error('Write a remark.'); return; }
    void save({ stage: ask as LeadStageChange['stage'], at, reason: ask === 'not_interested' ? reason ?? undefined : undefined, note: note.trim() });
  };

  // 29 Dec (client) — the after-call popup's other outcomes on Complete too:
  // Existing customer / Wrong number close the lead, Personal call hides it,
  // WhatsApp details opens WhatsApp. No call-back needed first.
  const quick = async (action: 'existing_customer' | 'wrong_number' | 'personal') => {
    setSaving(true);
    try {
      await quickCloseLead(lead.id, action, note.trim() || undefined);
      toast.success(action === 'personal' ? `${lead.name}: personal call — removed from the list.` : `${lead.name} → ${action === 'wrong_number' ? 'Wrong number' : 'Existing customer'}`);
      setAsk(null); setCompleting(false); setConfirmPersonal(false);
      onChanged();
    } catch (e) {
      toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Could not save. Try again.');
    } finally { setSaving(false); }
  };
  const whatsapp = async () => {
    try {
      const w = await fetchLeadWhatsapp(lead.id);
      const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (mobile) window.open(`https://wa.me/${w.phone}?text=${encodeURIComponent(w.text)}`, '_blank', 'noopener');
      else window.location.href = `whatsapp://send?phone=${w.phone}&text=${encodeURIComponent(w.text)}`;
    } catch (e) {
      toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Could not open WhatsApp for this lead.');
    }
  };
  const smallBtn = (bg: string, fg: string, border = 'none'): React.CSSProperties => ({ padding: '7px 10px', borderRadius: 8, border, background: bg, color: fg, fontWeight: 700, fontSize: 12, cursor: saving ? 'wait' : 'pointer', whiteSpace: 'nowrap' });

  const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 8, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText, fontSize: 13, boxSizing: 'border-box' };

  return (
    <>
      {complete ? (
        // 1 Jan 2027 (client) — not a category: a badge that says what is missing
        // ("Missed call" — call back first; "Incomplete" — talked, nothing written).
        // A click opens the same popup to fill the details and pick the category.
        (() => {
          const missed = (lead.missed_calls ?? 0) > 0;
          const c = missed ? { bg: '#fef2f2', fg: '#b91c1c', bd: '#fca5a5' } : { bg: '#fffbeb', fg: '#92400e', bd: '#f59e0b' };
          return (
            <button type="button" onClick={openComplete} disabled={saving}
              title={missed ? 'Missed call: call back first, then click to fill the details' : 'Incomplete: click to fill the details of this call'}
              aria-label={`${missed ? 'Missed call' : 'Incomplete'} — fill the details of ${lead.name}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 11px', borderRadius: 999, border: `1px solid ${c.bd}`, background: c.bg, color: c.fg, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
              {missed ? 'Missed call' : 'Incomplete'} <MdEdit size={14} aria-hidden="true" />
            </button>
          );
        })()
      ) : (
      /* White with black text for every stage (V_32.0, client review). */
      <button ref={trigger} type="button" onClick={openMenu} disabled={saving} aria-haspopup="menu" aria-expanded={!!menu}
        aria-label={`Category of ${lead.name}: ${current ? CATEGORY_LABELS[current] : (LEAD_STATUS_LABELS[lead.status] ?? lead.status)}`}
        title={current && STAGE_STATUSES[current].length > 1 ? LEAD_STATUS_LABELS[lead.status] : undefined}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, minWidth: 118, maxWidth: 160, minHeight: 32,
          padding: '5px 8px 5px 11px', borderRadius: 8, border: `1px solid ${t.inputBorder}`, background: '#fff', color: '#111827',
          fontSize: 12.5, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{current ? CATEGORY_LABELS[current] : (LEAD_STATUS_LABELS[lead.status] ?? lead.status)}</span>
        <MdExpandMore size={16} style={{ flexShrink: 0 }} />
      </button>
      )}
      {menu && createPortal(
        <div ref={menuRef} role="menu" aria-label={`Move ${lead.name} to`}
          style={{ position: 'fixed', zIndex: 1240, left: menu.left, ...(menu.up ? { bottom: window.innerHeight - menu.top } : { top: menu.top }), width: 200,
            background: '#f1f5f9', color: '#111827', border: '1px solid #cbd5e1', borderRadius: 10, boxShadow: '0 12px 32px rgba(15,23,42,0.22)', overflow: 'hidden', fontFamily: t.fontFamily }}>
          {/* V_32.0 (client review) — a soft background with a line between the options. */}
          {options.map((st, i) => (
            <button key={st} type="button" role="menuitem" onClick={() => pick(st)}
              onMouseEnter={(e) => { if (st !== current) e.currentTarget.style.background = '#e2e8f0'; }}
              onMouseLeave={(e) => { if (st !== current) e.currentTarget.style.background = 'transparent'; }}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%', padding: '10px 12px', border: 0,
                borderTop: i === 0 ? 0 : '1px solid #d5dde6',
                background: st === current ? '#dbeafe' : 'transparent', color: st === current ? '#1e3a8a' : '#111827', fontSize: 13, fontWeight: st === current ? 700 : 500, cursor: 'pointer', textAlign: 'left' }}>
              <span className="flex items-center gap-2"><CategoryIcon stage={st} /> {CATEGORY_LABELS[st]}</span>
              {st === current && <span style={{ fontSize: 10.5, fontWeight: 700, color: '#1e40af' }}>+ follow-up</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}
      {ask && createPortal(
        <div className="fixed inset-0 flex items-end sm:items-center justify-center" style={{ zIndex: 1250, background: 'rgba(15,23,42,0.45)', padding: 12 }} onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) { setAsk(null); setCompleting(false); } }}>
          <div role="dialog" aria-modal="true" aria-labelledby="stage-dialog-title"
            style={{ width: 'min(520px, 100%)', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto', background: t.surfaceBg, color: t.textPrimary, borderRadius: 16, padding: '14px 16px', display: 'grid', gap: 10, boxShadow: '0 24px 64px rgba(15,23,42,0.3)', fontFamily: t.fontFamily }}>
            {/* 1 Jan 2027 (client) — the name, then From → To beside it, on one line. */}
            <div>
              <div className="flex items-center flex-wrap gap-2" style={{ fontSize: 12.5, fontWeight: 700 }}>
                <span id="stage-dialog-title" style={{ fontSize: 16, fontWeight: 800, overflowWrap: 'anywhere', marginRight: 2 }}>{lead.name}</span>
                {ask === current ? (
                  <>
                    <StageChip status={lead.status} label={STAGE_LABELS[ask]} />
                    <span style={{ color: t.textSecondary, fontWeight: 600 }}>One more follow-up · stage stays the same</span>
                  </>
                ) : (
                  <>
                    <StageChip status={lead.status} label={current ? STAGE_LABELS[current] : (LEAD_STATUS_LABELS[lead.status] ?? lead.status)} />
                    <span aria-hidden="true" style={{ color: t.textSecondary }}>→</span>
                    <StageChip status={TARGET[ask] ?? ask} label={STAGE_LABELS[ask]} />
                  </>
                )}
                <span style={{ marginLeft: 'auto', fontSize: 11.5, color: t.textSecondary }}>Follow-up {Math.min(remarks + 1, MAX_FOLLOW_UPS)} of {MAX_FOLLOW_UPS}</span>
              </div>
            </div>
            {completing && (
              <div style={{ display: 'grid', gap: 10 }}>
                {(lead.missed_calls ?? 0) > 0 && (
                  <div style={{ fontSize: 12.5, padding: '6px 10px', borderRadius: 10, fontWeight: 600, background: '#fff7ed', color: '#9a3412', border: '1px solid #fed7aa', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    Missed call{(lead.missed_calls ?? 0) > 1 ? 's' : ''} from this number, call back from the office phone first.
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
                  <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
                    Full Name *
                    <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Caller’s name" style={inputStyle} />
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
                    Project
                    <select value={project} onChange={(e) => setProject(e.target.value)} style={inputStyle}>
                      <option value="">Select project</option>
                      {projects.map((p) => <option key={p.id ?? `n-${p.name}`} value={p.id ?? `name:${p.name}`}>{p.name}</option>)}
                    </select>
                  </label>
                </div>
                <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
                  Address
                  <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} placeholder="Where are they calling from?" style={inputStyle} />
                </label>
                <div style={{ display: 'grid', gap: 6 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>Category *</span>
                  <div className="flex flex-wrap gap-2">
                    {options.map((st) => (
                      <button key={st} type="button" aria-pressed={ask === st} onClick={() => { const keepNote = note; pick(st); setNote(keepNote); }}
                        style={{ padding: '6px 12px', borderRadius: 999, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', border: `1px solid ${ask === st ? 'var(--brand-ink, #0f766e)' : t.inputBorder}`, background: ask === st ? 'var(--brand-ink, #0f766e)' : t.inputBg, color: ask === st ? '#fff' : t.textPrimary }}>
                        {CATEGORY_LABELS[st]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {/* 25 Dec (client) — a Follow-up lead moves only after it was called
                from the office phone (checked by the server; admins are not). */}
            {current === 'follow_up' && (() => {
              const c = lead.last_call && (lead.last_call.direction === 'incoming' || lead.last_call.direction === 'outgoing') ? lead.last_call : null;
              const talk = c ? (c.duration_sec <= 0 ? 'not answered' : c.duration_sec >= 60 ? `${Math.floor(c.duration_sec / 60)}m ${c.duration_sec % 60}s` : `${c.duration_sec}s`) : '';
              return (
                <div style={{ fontSize: 12.5, padding: '8px 10px', borderRadius: 10, fontWeight: 600,
                  background: c ? '#eff6ff' : '#fff7ed', color: c ? '#1e3a8a' : '#9a3412', border: `1px solid ${c ? '#bfdbfe' : '#fed7aa'}` }}>
                  {c
                    ? <>Last call: {c.direction === 'incoming' ? 'Incoming' : 'Outgoing'} · {whenLabel(c.at)} · talked {talk}</>
                    : <>No call found for this lead yet. Call it from the office phone first{isAdmin ? ' (admin: not required)' : ''}.</>}
                </div>
              );
            })()}
            {ask === 'not_interested' && (
              <div style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>Why not interested? *</span>
                {/* 1 Jan 2027 (client) — four reasons in one row on light blue; the pick fills the remark. */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: 8, borderRadius: 10, background: 'rgba(14,165,233,0.12)', border: '1px solid rgba(14,165,233,0.35)' }}>
                  {REASONS.map((r) => (
                    <button key={r.value} type="button" aria-pressed={reason === r.value}
                      onClick={() => { setReason(r.value); if (r.value === 'other') { if (note === autoNote) { setNote(''); setAutoNote(''); } } else fillNote(r.label); }}
                      style={{ padding: '6px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', border: `1px solid ${reason === r.value ? '#0369a1' : '#7dd3fc'}`, background: reason === r.value ? '#0369a1' : t.inputBg, color: reason === r.value ? '#fff' : t.textPrimary }}>
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {ask === 'not_booked' && (
              <div style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>Why not booked? *</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: 8, borderRadius: 10, background: 'rgba(14,165,233,0.12)', border: '1px solid rgba(14,165,233,0.35)' }}>
                  {NOT_BOOKED_REASONS.map((r) => (
                    <button key={r} type="button" aria-pressed={nbReason === r}
                      onClick={() => { setNbReason(r); if (r === 'Other') { if (note === autoNote) { setNote(''); setAutoNote(''); } } else fillNote(r); }}
                      style={{ padding: '6px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', border: `1px solid ${nbReason === r ? '#0369a1' : '#7dd3fc'}`, background: nbReason === r ? '#0369a1' : t.inputBg, color: nbReason === r ? '#fff' : t.textPrimary }}>
                      {r}
                    </button>
                  ))}
                </div>
                {nbReason === 'Other' && <span style={{ fontSize: 11.5, color: t.textSecondary }}>Write the reason in the remark below.</span>}
              </div>
            )}
            {!closes(ask) && <div style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 700 }}>
              <span>{ask === 'site_visit' ? 'Site visit date & time *' : `Next follow-up date & time${needsAt(ask) ? ' *' : ' (optional)'}`}</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 8 }}>
                {/* The calendar closes as soon as a day is picked; past days are blocked. */}
                <DateInput t={t} value={date} min={todayYmd()} max={maxFollowUpYmd()} calendarZIndex={1300} aria-label="Date"
                  onChange={(v) => { setDate(v); if (v && time && slotPast(v, time)) setTime(''); }}
                  style={{ ...inputStyle, width: '100%' }} />
                <select value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" style={inputStyle}>
                  <option value="">Time</option>
                  {TIME_SLOTS.map((s) => <option key={s.value} value={s.value} disabled={!!date && slotPast(date, s.value)}>{s.label}</option>)}
                </select>
              </div>
              {ask === 'site_visit' && <span style={{ fontWeight: 400, color: t.textSecondary }}>The visit is added to Tasks for the lead's employee.</span>}
            </div>}
            <label style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 700 }}>
              Remark *
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} title="Shows in Chat History (500 characters at most)"
                placeholder="What did the customer say?" style={{ ...inputStyle, resize: 'vertical', fontSize: 14, lineHeight: 1.4 }} />
            </label>
            {completing && (
              <div style={{ display: 'grid', gap: 6, borderTop: `1px dashed ${t.surfaceBorder}`, paddingTop: 8 }} title="Or, without a follow-up">
                {confirmPersonal ? (
                  <div className="flex flex-wrap items-center gap-2" style={{ fontSize: 12.5 }}>
                    <span style={{ fontWeight: 600 }}>Remove this lead from the list as a personal call?</span>
                    <button type="button" disabled={saving} onClick={() => void quick('personal')} style={smallBtn('#dc2626', '#fff')}>Yes, personal call</button>
                    <button type="button" disabled={saving} onClick={() => setConfirmPersonal(false)} style={smallBtn(t.surfaceBg, t.textPrimary, `1px solid ${t.inputBorder}`)}>No</button>
                  </div>
                ) : (
                  <div className="flex gap-2" style={{ flexWrap: 'nowrap', justifyContent: 'space-between' }}>
                    <button type="button" disabled={saving} onClick={() => setConfirmPersonal(true)} title="Removed from the lists; its history stays" style={smallBtn(t.surfaceBg, '#b91c1c', '1px solid #fca5a5')}>Personal call</button>
                    <button type="button" disabled={saving} onClick={() => void whatsapp()} style={smallBtn('#16a34a', '#fff')}>WhatsApp details</button>
                    <button type="button" disabled={saving} onClick={() => void quick('wrong_number')} style={smallBtn(t.surfaceBg, t.textPrimary, `1px solid ${t.inputBorder}`)}>Wrong number</button>
                    <button type="button" disabled={saving} onClick={() => void quick('existing_customer')} style={smallBtn(t.surfaceBg, t.textPrimary, `1px solid ${t.inputBorder}`)}>Existing customer</button>
                  </div>
                )}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button type="button" onClick={() => { setAsk(null); setCompleting(false); setConfirmPersonal(false); }} disabled={saving}
                style={{ padding: '10px 14px', borderRadius: 8, border: `1px solid ${t.surfaceBorder}`, background: t.insetBg, color: t.textPrimary, cursor: 'pointer', fontWeight: 600 }}>Cancel</button>
              <button type="button" onClick={submitAsk} disabled={saving} className="master-btn-primary" style={{ justifyContent: 'center' }}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default LeadStageSelect;
