// src/components/leads/LeadStageSelect.tsx
// V_31.0 (client review) — change a lead's stage straight from the Leads
// list. The 7 stages, as on the tabs; the stages a lead may not move to are
// greyed out (a stage only moves forward; an admin may also move back).
// Follow-up and Site Visit ask for a date and time (a site visit also goes
// to Tasks), Not Interested for a reason; the others save at once with an
// Undo for a few minutes. The backend checks the same rules again.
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
// list, 9:00 AM to 7:00 PM every half hour.
const pad2 = (n: number) => String(n).padStart(2, '0');
const ymdOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const todayYmd = () => ymdOf(new Date());
const tomorrowYmd = () => { const d = new Date(); d.setDate(d.getDate() + 1); return ymdOf(d); };
export const TIME_SLOTS: { value: string; label: string }[] = Array.from({ length: 21 }, (_, i) => {
  const mins = 9 * 60 + i * 30;
  const h = Math.floor(mins / 60); const m = mins % 60;
  return { value: `${pad2(h)}:${pad2(m)}`, label: `${((h + 11) % 12) + 1}:${pad2(m)} ${h < 12 ? 'AM' : 'PM'}` };
});
/** A slot already gone today (5 minutes' grace). */
const slotPast = (ymd: string, hhmm: string) => new Date(`${ymd}T${hhmm}:00`).getTime() < Date.now() - 5 * 60_000;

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

  const pick = (stage: LeadStage) => {
    if (stage === current) return;
    if (stage === 'follow_up' || stage === 'site_visit' || stage === 'not_interested') {
      setDate(tomorrowYmd()); setTime('11:00'); setReason(null); setNote(''); setAsk(stage);
      return;
    }
    void save({ stage: stage as LeadStageChange['stage'] });
  };

  const submitAsk = () => {
    if (!ask) return;
    if (ask === 'not_interested') {
      if (!reason) { toast.error('Pick why they are not interested.'); return; }
      void save({ stage: 'not_interested', reason, note: note.trim() || null });
      return;
    }
    if (!date) { toast.error('Pick the date.'); return; }
    if (!time) { toast.error('Pick the time.'); return; }
    const ms = new Date(`${date}T${time}:00`).getTime();
    if (Number.isNaN(ms) || slotPast(date, time)) { toast.error('Pick a date and time from now on.'); return; }
    void save({ stage: ask as LeadStageChange['stage'], at: ms, note: note.trim() || null });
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
          {STAGE_TABS.map((s) => {
            const ok = s === current || isAdmin || canMoveLead(lead.status, TARGET[s]);
            return <option key={s} value={s} disabled={!ok}>{STAGE_LABELS[s]}{isAdmin && s !== current && !canMoveLead(lead.status, TARGET[s]) ? ' (move back)' : ''}</option>;
          })}
        </select>
      </label>
      {ask && createPortal(
        <div className="fixed inset-0 flex items-center justify-center" style={{ zIndex: 1250, background: 'rgba(15,23,42,0.45)', padding: 16 }} onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setAsk(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="stage-dialog-title"
            style={{ width: 'min(420px, 100%)', background: t.surfaceBg, color: t.textPrimary, borderRadius: 14, padding: 18, display: 'grid', gap: 12, boxShadow: '0 24px 64px rgba(15,23,42,0.3)', fontFamily: t.fontFamily }}>
            <div>
              <div id="stage-dialog-title" style={{ fontSize: 15, fontWeight: 800 }}>{lead.name} → {STAGE_LABELS[ask]}</div>
              <div style={{ fontSize: 12, color: t.textSecondary }}>Now: {LEAD_STATUS_LABELS[lead.status] ?? lead.status}</div>
            </div>
            {ask !== 'not_interested' ? (
              <div style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 600 }}>
                <span>{ask === 'site_visit' ? 'Visit date & time *' : 'Next call date & time *'}</span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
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
            ) : (
              <div style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>Why not interested? *</span>
                <div className="flex flex-wrap gap-2">
                  {REASONS.map((r) => (
                    <button key={r.value} type="button" aria-pressed={reason === r.value} onClick={() => setReason(r.value)}
                      style={{ padding: '6px 11px', borderRadius: 999, fontSize: 12, cursor: 'pointer', border: `1px solid ${reason === r.value ? 'var(--brand-ink, #0f766e)' : t.inputBorder}`, background: reason === r.value ? 'var(--brand-ink, #0f766e)' : t.inputBg, color: reason === r.value ? '#fff' : t.textPrimary }}>
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 600 }}>
              Note
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Optional" style={inputStyle} />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAsk(null)} disabled={saving}
                style={{ padding: '8px 14px', borderRadius: 8, border: `1px solid ${t.surfaceBorder}`, background: t.insetBg, color: t.textPrimary, cursor: 'pointer' }}>Cancel</button>
              <button type="button" onClick={submitAsk} disabled={saving} className="master-btn-primary">{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default LeadStageSelect;
