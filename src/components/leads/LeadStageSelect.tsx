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
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from '@/utils/toast';
import type { AppTheme } from '../../styles/theme';
import type { Lead } from '../../types/index';
import { LEAD_STATUS_LABELS } from '../../types/index';
import { LeadStage, STAGE_LABELS, STAGE_STATUSES, STAGE_TABS, canMoveLead, stageOf } from '../../utils/leadStages';
import { changeLeadStage, LeadStageChange } from '../../services/leadService';
import { LEAD_STATUS_FAMILY, useAppearanceTokens } from '../../styles/appearanceTokens';

const TARGET: Record<string, string> = {
  new: 'new', follow_up: 'follow_up', site_visit: 'site_visit_scheduled', visited: 'visited',
  booked: 'booked', not_booked: 'not_booked', not_interested: 'not_interested',
};
const REASONS: { value: NonNullable<LeadStageChange['reason']>; label: string }[] = [
  { value: 'budget', label: 'Budget too high' }, { value: 'location', label: 'Location not suitable' },
  { value: 'already_bought', label: 'Bought elsewhere' }, { value: 'just_enquiry', label: 'Just enquiring' },
  { value: 'possession', label: 'Wants ready possession' }, { value: 'other', label: 'Other reason' },
];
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
/** A slot already gone today (5 minutes' grace). */
export const slotPast = (ymd: string, hhmm: string) => new Date(`${ymd}T${hhmm}:00`).getTime() < Date.now() - 5 * 60_000;

/** A stage name in its own colour (as on the stage dropdown). */
const StageChip: React.FC<{ status: string; label: string }> = ({ status, label }) => {
  const { family } = useAppearanceTokens();
  const c = family(LEAD_STATUS_FAMILY[status as keyof typeof LEAD_STATUS_FAMILY] ?? 'accentInfo');
  return <span style={{ padding: '4px 10px', borderRadius: 8, background: c.bg, color: c.fg, border: `1px solid ${c.fg}33` }}>{label}</span>;
};

const LeadStageSelect: React.FC<{ t: AppTheme; lead: Lead; isAdmin: boolean; onChanged: () => void }> = ({ t, lead, isAdmin, onChanged }) => {
  const { family } = useAppearanceTokens();
  const current = stageOf(lead.status);
  const [ask, setAsk] = useState<LeadStage | null>(null);
  const [date, setDate] = useState(tomorrowYmd());
  const [time, setTime] = useState('11:00');
  const [reason, setReason] = useState<LeadStageChange['reason'] | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const c = family(LEAD_STATUS_FAMILY[lead.status] ?? 'accentInfo');

  const save = async (body: LeadStageChange) => {
    setSaving(true);
    try {
      await changeLeadStage(lead.id, body);
      setAsk(null);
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

  const needsAt = (st: LeadStage | null) => st === 'follow_up' || st === 'site_visit';
  const pick = (stage: LeadStage) => {
    if (stage === current) return;
    // Every change goes through the popup — nothing is saved straight from the dropdown.
    if (needsAt(stage)) { setDate(tomorrowYmd()); setTime('11:00'); } else { setDate(''); setTime(''); }
    setReason(null); setNote(''); setAsk(stage);
  };

  const submitAsk = () => {
    if (!ask) return;
    if (ask === 'not_interested' && !reason) { toast.error('Pick why they are not interested.'); return; }
    let at: number | null = null;
    if (needsAt(ask) || date || time) {
      if (!date) { toast.error('Pick the follow-up date.'); return; }
      if (!time) { toast.error('Pick the follow-up time.'); return; }
      at = new Date(`${date}T${time}:00`).getTime();
      if (Number.isNaN(at) || slotPast(date, time)) { toast.error('Pick a date and time from now on.'); return; }
    }
    if (!note.trim()) { toast.error('Write a remark.'); return; }
    void save({ stage: ask as LeadStageChange['stage'], at, reason: ask === 'not_interested' ? reason ?? undefined : undefined, note: note.trim() });
  };

  const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 8, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.inputText, fontSize: 13, boxSizing: 'border-box' };

  return (
    <>
      <label title={current && STAGE_STATUSES[current].length > 1 ? LEAD_STATUS_LABELS[lead.status] : undefined} style={{ display: 'inline-flex' }}>
        <span className="sr-only">Stage of {lead.name}</span>
        <select value={current ?? ''} disabled={saving} onChange={(e) => pick(e.target.value as LeadStage)}
          style={{ appearance: 'auto', border: `1px solid ${c.fg}33`, borderRadius: 20, padding: '3px 6px 3px 10px', fontSize: 11, fontWeight: 700, background: c.bg, color: c.fg, cursor: 'pointer', maxWidth: 150 }}>
          {!current && <option value="">{LEAD_STATUS_LABELS[lead.status] ?? lead.status}</option>}
          {current === 'existing_customer' && <option value="existing_customer">Existing Customer</option>}
          {/* V_32.0 — an employee sees only the stages this lead may move to next; an admin sees all. */}
          {STAGE_TABS.filter((s) => s === current || isAdmin || canMoveLead(lead.status, TARGET[s])).map((s) => (
            <option key={s} value={s}>{STAGE_LABELS[s]}</option>
          ))}
        </select>
      </label>
      {ask && createPortal(
        <div className="fixed inset-0 flex items-end sm:items-center justify-center" style={{ zIndex: 1250, background: 'rgba(15,23,42,0.45)', padding: 12 }} onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setAsk(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="stage-dialog-title"
            style={{ width: 'min(440px, 100%)', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto', background: t.surfaceBg, color: t.textPrimary, borderRadius: 16, padding: 18, display: 'grid', gap: 14, boxShadow: '0 24px 64px rgba(15,23,42,0.3)', fontFamily: t.fontFamily }}>
            <div style={{ display: 'grid', gap: 8 }}>
              <div id="stage-dialog-title" style={{ fontSize: 16, fontWeight: 800, overflowWrap: 'anywhere' }}>{lead.name}</div>
              {/* From → To, in the stage colours. */}
              <div className="flex items-center flex-wrap gap-2" style={{ fontSize: 12.5, fontWeight: 700 }}>
                <StageChip status={lead.status} label={current ? STAGE_LABELS[current] : (LEAD_STATUS_LABELS[lead.status] ?? lead.status)} />
                <span aria-hidden="true" style={{ color: t.textSecondary }}>→</span>
                <StageChip status={TARGET[ask] ?? ask} label={STAGE_LABELS[ask]} />
              </div>
            </div>
            {ask === 'not_interested' && (
              <div style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>Why not interested? *</span>
                <div className="flex flex-wrap gap-2">
                  {REASONS.map((r) => (
                    <button key={r.value} type="button" aria-pressed={reason === r.value} onClick={() => setReason(r.value)}
                      style={{ padding: '7px 12px', borderRadius: 999, fontSize: 12.5, cursor: 'pointer', border: `1px solid ${reason === r.value ? 'var(--brand-ink, #0f766e)' : t.inputBorder}`, background: reason === r.value ? 'var(--brand-ink, #0f766e)' : t.inputBg, color: reason === r.value ? '#fff' : t.textPrimary }}>
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 700 }}>
              <span>{ask === 'site_visit' ? 'Site visit date & time *' : `Next follow-up date & time${needsAt(ask) ? ' *' : ' (optional)'}`}</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 8 }}>
                {/* The calendar closes as soon as a day is picked; past days are blocked. */}
                <DateInput t={t} value={date} min={todayYmd()} calendarZIndex={1300} aria-label="Date"
                  onChange={(v) => { setDate(v); if (v && time && slotPast(v, time)) setTime(''); }}
                  style={{ ...inputStyle, width: '100%' }} />
                <select value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" style={inputStyle}>
                  <option value="">Time</option>
                  {TIME_SLOTS.map((s) => <option key={s.value} value={s.value} disabled={!!date && slotPast(date, s.value)}>{s.label}</option>)}
                </select>
              </div>
              {ask === 'site_visit' && <span style={{ fontWeight: 400, color: t.textSecondary }}>The visit is added to Tasks for the lead's employee.</span>}
            </div>
            <label style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 700 }}>
              Remark *
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3}
                placeholder="What did the customer say?" style={{ ...inputStyle, resize: 'vertical', fontSize: 14, lineHeight: 1.4 }} />
              <span style={{ fontWeight: 400, fontSize: 11, color: t.textSecondary, textAlign: 'right' }}>{note.length}/500 · shows in Chat History</span>
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button type="button" onClick={() => setAsk(null)} disabled={saving}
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
