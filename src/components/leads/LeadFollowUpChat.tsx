// src/components/leads/LeadFollowUpChat.tsx
// V_32.0 (client review) — the Follow-up icon on the Leads list: one lead's
// follow-up history as a chat. The employee's remarks and call notes on the
// right, what the customer said on each call (outcome, reason, next step) on
// the left, stage changes and tasks as small notes in between — each with
// its day and time, oldest first. Read only for now.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MdClose, MdForum } from 'react-icons/md';
import type { AppTheme } from '../../styles/theme';
import { LEAD_STATUS_LABELS, LeadActivity, LeadStatus } from '../../types/index';
import { fetchLeadActivities, fetchLeadFollowUps, LeadFollowUps } from '../../services/leadService';
import { fetchLeadCalls, CallLog, CallOutcome } from '../../services/callService';
import { leadCode } from '../../utils/leadCode';

const OUTCOME: Record<CallOutcome, string> = {
  interested: 'Interested', not_interested: 'Not interested', call_later: 'Call later',
  wrong_number: 'Wrong number', existing_customer: 'Existing customer',
};
const NEXT_STEP: Record<string, string> = {
  call_again: 'Call again', site_visit: 'Site visit', whatsapp: 'Send details on WhatsApp', booking: 'Booking discussion',
};
const talk = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dateTime = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '');

/** 'Status changed from "new" to "follow_up"' → 'Status changed from New to Follow-up'. */
const withStatusNames = (text: string) => text.replace(/"([a-z_]+)"/g, (m, code: string) => LEAD_STATUS_LABELS[code as LeadStatus] ?? m);

type Msg =
  | { side: 'employee'; at: string; who: string | null; title?: string; text: string }
  | { side: 'customer'; at: string; who: string | null; title: string; lines: string[]; missed?: boolean }
  | { side: 'note'; at: string; text: string };

/** The chat messages from the lead's comments, calls (with what was decided after each) and tasks. */
export function followUpMessages(activities: LeadActivity[], calls: CallLog[], followUps: LeadFollowUps): Msg[] {
  const decisionOf = new Map(followUps.decisions.map((d) => [String(d.call_log_id), d]));
  const callNotes = calls.map((c) => (c.note ?? '').trim()).filter(Boolean);
  const out: Msg[] = [];
  for (const a of activities) {
    if (!a.action_date) continue;
    if (a.action === 'status_change') { out.push({ side: 'note', at: a.action_date, text: withStatusNames(a.remark || 'Stage changed') }); continue; }
    // A phone "Call note (…)" comment is shown with its call instead.
    if (a.action === 'comment' && /^Call note \(/.test(a.remark) && callNotes.some((n) => a.remark.endsWith(n))) continue;
    if (!a.remark?.trim()) continue;
    out.push({ side: 'employee', at: a.action_date, who: a.employee_name, text: a.remark.trim() });
  }
  for (const c of calls) {
    if (!c.started_at) continue;
    const d = decisionOf.get(String(c.id));
    const missed = c.direction === 'missed' || c.direction === 'rejected';
    const lines: string[] = [];
    const outcome = (d?.outcome as CallOutcome | null) ?? c.outcome;
    if (outcome && OUTCOME[outcome]) lines.push(`Said: ${OUTCOME[outcome]}`);
    if (d?.reason) lines.push(`Reason: ${String(d.reason)}`);
    if (d?.timeline) lines.push(`Timeline: ${String(d.timeline)}`);
    if (d?.next_step) lines.push(`Next: ${NEXT_STEP[String(d.next_step)] ?? String(d.next_step)}${d.next_at ? ` · ${dateTime(String(d.next_at))}` : ''}`);
    out.push({
      side: 'customer', at: c.started_at, who: c.contact_name,
      title: missed ? 'Missed call' : `${c.direction === 'outgoing' ? 'Outgoing' : 'Incoming'} call · ${talk(Number(c.duration_sec) || 0)}`,
      lines, missed,
    });
    if ((c.note ?? '').trim()) {
      out.push({ side: 'employee', at: c.note_at || c.started_at, who: c.employee_name, title: 'Call note', text: String(c.note).trim() });
    }
  }
  for (const task of followUps.tasks) {
    if (!task.created_at) continue;
    out.push({ side: 'note', at: String(task.created_at), text: `${task.title}${task.due_at ? ` · ${dateTime(String(task.due_at))}` : ''}${task.assigned_to ? ` · ${task.assigned_to}` : ''}` });
  }
  return out.sort((x, y) => new Date(x.at).getTime() - new Date(y.at).getTime());
}

const LeadFollowUpChat: React.FC<{
  t: AppTheme; accent: string;
  lead: { id: string | number; name: string; mobile_number?: string | null };
  onClose: () => void;
}> = ({ t, accent, lead, onClose }) => {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [failed, setFailed] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    const id = String(lead.id);
    Promise.all([fetchLeadActivities(id), fetchLeadCalls(id).catch(() => [] as CallLog[]), fetchLeadFollowUps(id).catch(() => ({ tasks: [], decisions: [] }) as LeadFollowUps)])
      .then(([a, c, f]) => { if (live) setMsgs(followUpMessages(a, c, f)); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [lead.id]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const days = useMemo(() => {
    const groups: { day: string; items: Msg[] }[] = [];
    for (const m of msgs ?? []) {
      const day = dayLabel(m.at);
      if (!groups.length || groups[groups.length - 1].day !== day) groups.push({ day, items: [] });
      groups[groups.length - 1].items.push(m);
    }
    return groups;
  }, [msgs]);

  const bubble = (side: 'employee' | 'customer'): React.CSSProperties => ({
    maxWidth: '78%', padding: '8px 11px', borderRadius: 14, fontSize: 13, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
    ...(side === 'employee'
      ? { marginLeft: 'auto', background: accent, color: '#fff', borderBottomRightRadius: 4 }
      : { marginRight: 'auto', background: t.insetBg, color: t.textPrimary, border: `1px solid ${t.surfaceBorder}`, borderBottomLeftRadius: 4 }),
  });
  const meta = (side: 'employee' | 'customer'): React.CSSProperties => ({
    fontSize: 10.5, fontWeight: 600, marginBottom: 3, opacity: 0.85, color: side === 'employee' ? '#fff' : t.textSecondary,
  });

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Follow-up history — ${lead.name}`} onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 560, maxHeight: '88vh', display: 'flex', flexDirection: 'column', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 16, overflow: 'hidden' }}>
        <div className="flex items-center justify-between gap-2" style={{ padding: '12px 14px', background: 'var(--grad-table-header)', color: '#fff' }}>
          <div className="flex items-center gap-2" style={{ minWidth: 0 }}>
            <MdForum size={18} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Follow-up history — {lead.name}</div>
              <div style={{ fontSize: 11.5, opacity: 0.9 }}>{leadCode(lead.id)}{lead.mobile_number ? ` · ${lead.mobile_number}` : ''}</div>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'transparent', border: 0, color: '#fff', cursor: 'pointer', display: 'flex' }}><MdClose size={20} /></button>
        </div>
        <div className="flex items-center gap-3" style={{ padding: '6px 14px', fontSize: 11, color: t.textSecondary, borderBottom: `1px solid ${t.divider}` }}>
          <span className="flex items-center gap-1"><span style={{ width: 9, height: 9, borderRadius: 3, background: t.insetBg, border: `1px solid ${t.surfaceBorder}` }} /> Customer</span>
          <span className="flex items-center gap-1"><span style={{ width: 9, height: 9, borderRadius: 3, background: accent }} /> Employee remark</span>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '10px 14px 14px', display: 'flex', flexDirection: 'column', gap: 8, background: t.pageBg }}>
          {failed ? (
            <div style={{ textAlign: 'center', fontSize: 12.5, color: t.textSecondary, padding: 24 }}>Could not load the history. Try again.</div>
          ) : msgs === null ? (
            <div style={{ textAlign: 'center', fontSize: 12.5, color: t.textSecondary, padding: 24 }}>Loading…</div>
          ) : msgs.length === 0 ? (
            <div style={{ textAlign: 'center', fontSize: 12.5, color: t.textSecondary, padding: 24 }}>No follow-up yet for this lead.</div>
          ) : days.map((g) => (
            <React.Fragment key={g.day}>
              <div style={{ alignSelf: 'center', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 999, padding: '2px 10px', margin: '6px 0 2px' }}>{g.day}</div>
              {g.items.map((m, k) => m.side === 'note' ? (
                <div key={k} style={{ alignSelf: 'center', maxWidth: '90%', textAlign: 'center', fontSize: 11, color: t.textSecondary, fontStyle: 'italic' }}>
                  {m.text} · {time(m.at)}
                </div>
              ) : (
                <div key={k} style={bubble(m.side)}>
                  <div style={meta(m.side)}>
                    {m.side === 'employee' ? `${m.who || 'Employee'}${m.title ? ` · ${m.title}` : ''}` : `${m.who || 'Customer'} · ${m.title}`} · {time(m.at)}
                  </div>
                  {m.side === 'employee' ? m.text
                    : m.lines.length ? m.lines.map((ln, j) => <div key={j}>{ln}</div>)
                    : m.missed ? null
                    : <div style={{ color: t.textSecondary }}>No feedback recorded for this call.</div>}
                </div>
              ))}
            </React.Fragment>
          ))}
          <div ref={end} />
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default LeadFollowUpChat;
