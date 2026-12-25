// src/components/leads/LeadFollowUpChat.tsx
// V_32.0 (client review) — "Chat History" (the chat icon on the Leads list):
// one lead's follow-up history as a chat, WhatsApp-style — the date and time
// on top of each message; a stage change shows "From → To", then the remark
// in bigger text, then the next follow-up. The employee's remarks and call notes on the
// right, what the customer said on each call (outcome, reason, next step) on
// the left, stage changes and tasks as small notes in between — each with
// its day and time, oldest first. Read only for now.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MdCall, MdClose, MdEvent, MdForum } from 'react-icons/md';
import type { AppTheme } from '../../styles/theme';
import { LEAD_STATUS_LABELS, LeadActivity, LeadStatus } from '../../types/index';
import { fetchLeadActivities, fetchLeadFollowUps, LeadFollowUps } from '../../services/leadService';
import { fetchLeadCalls, CallLog, CallOutcome, callRecordingUrl } from '../../services/callService';
import { leadCode } from '../../utils/leadCode';
import { STAGE_LABELS, STAGE_STATUSES, LeadStage, stageOf } from '../../utils/leadStages';
import { LEAD_STATUS_FAMILY, useAppearanceTokens } from '../../styles/appearanceTokens';

/** "Follow-up" → its status ('follow_up'), for the stage colour. */
const STATUS_OF_LABEL: Record<string, string> = Object.fromEntries(
  (Object.keys(STAGE_LABELS) as LeadStage[]).map((k) => [STAGE_LABELS[k].toLowerCase(), STAGE_STATUSES[k]?.[0] ?? k]),
);
export interface StageRemark { from: string | null; to: string; same?: boolean; next: string | null; reason: string | null; remark: string; call?: string | null }
/**
 * A stage-change remark, in either form the server has written:
 *  V_32.0: "Stage: New → Follow-up\nNext follow-up: 22 Dec, 3:00 pm\nReason: …\nRemark: …"
 *  V_31.0: "Follow-up · Next call 22 Dec, 3:00 pm · note"
 * null when the text is an ordinary comment.
 */
export function parseStageRemark(text: string): StageRemark | null {
  const t = text.trim();
  const first = t.split('\n')[0] ?? '';
  // "Stage: A → B" (a stage change) or "Stage: A" (one more follow-up, same stage).
  const m = /^Stage: (.+?) → (.+)$/.exec(first) ?? /^Stage: (.+)$/.exec(first);
  if (m) {
    const line = (k: string) => t.split('\n').find((l) => l.startsWith(`${k}: `))?.slice(k.length + 2).trim() || null;
    const changed = m.length > 2 && m[2] !== undefined;
    return { from: changed ? m[1] : null, to: changed ? m[2] : m[1], same: !changed, next: line('Next follow-up') ?? line('Site visit'), reason: line('Reason'), remark: line('Remark') ?? '', call: line('Call') };
  }
  const parts = t.split(' · ');
  if (parts.length >= 2 && STATUS_OF_LABEL[parts[0].toLowerCase()]) {
    let next: string | null = null; let reason: string | null = null; const rest: string[] = [];
    for (const p of parts.slice(1)) {
      const n = /^(?:Next call|Site visit) (.+)$/.exec(p);
      if (n) next = n[1]; else if (p.startsWith('Reason: ')) reason = p.slice(8); else rest.push(p);
    }
    return { from: null, to: parts[0], next, reason, remark: rest.join(' · ') };
  }
  return null;
}

const OUTCOME: Record<CallOutcome, string> = {
  interested: 'Interested', not_interested: 'Not interested', call_later: 'Call later',
  wrong_number: 'Wrong number', existing_customer: 'Existing customer',
};
const NEXT_STEP: Record<string, string> = {
  call_again: 'Call again', site_visit: 'Site visit', whatsapp: 'Send details on WhatsApp', booking: 'Booking discussion',
};
const talk = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dateTime = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '');

/** 'Status changed from "new" to "follow_up"' → 'Status changed from New to Follow-up'. */
const withStatusNames = (text: string) => text.replace(/"([a-z_]+)"/g, (m, code: string) => LEAD_STATUS_LABELS[code as LeadStatus] ?? m);

type Msg =
  | { side: 'employee'; at: string; who: string | null; title?: string; text: string; stage?: StageRemark | null }
  | { side: 'customer'; at: string; who: string | null; title: string; lines: string[]; missed?: boolean; callId?: string; by?: string | null }
  | { side: 'note'; at: string; text: string };

/** The chat messages from the lead's comments, calls (with what was decided after each) and tasks. */
export function followUpMessages(activities: LeadActivity[], calls: CallLog[], followUps: LeadFollowUps): Msg[] {
  const decisionOf = new Map(followUps.decisions.map((d) => [String(d.call_log_id), d]));
  const callNotes = calls.map((c) => (c.note ?? '').trim()).filter(Boolean);
  const out: Msg[] = [];
  // A stage change made from the popup writes its own message (From → To +
  // remark), so the plain "Status changed…" line beside it is not repeated.
  const stageMsgTimes = activities
    .filter((a) => a.action === 'comment' && a.remark && parseStageRemark(a.remark))
    .map((a) => new Date(a.action_date).getTime());
  for (const a of activities) {
    if (!a.action_date) continue;
    if (a.action === 'status_change') {
      const at = new Date(a.action_date).getTime();
      if (stageMsgTimes.some((x) => Math.abs(x - at) < 2 * 60_000)) continue;
      out.push({ side: 'note', at: a.action_date, text: withStatusNames(a.remark || 'Stage changed') });
      continue;
    }
    // A phone "Call note (…)" comment is shown with its call instead.
    if (a.action === 'comment' && /^Call note \(/.test(a.remark) && callNotes.some((n) => a.remark.endsWith(n))) continue;
    if (!a.remark?.trim()) continue;
    const stage = parseStageRemark(a.remark);
    // An older message ("Follow-up · …") has no "from": take it from the
    // stage change saved with it, so it too reads "From → To".
    if (stage && !stage.from && !stage.same) {
      const at = new Date(a.action_date).getTime();
      const sc = activities.find((x) => x.action === 'status_change' && Math.abs(new Date(x.action_date).getTime() - at) < 2 * 60_000);
      const m = sc ? /from "([a-z_]+)" to "([a-z_]+)"/.exec(sc.remark ?? '') : null;
      const fromStage = m ? stageOf(m[1]) : null;
      if (fromStage) stage.from = STAGE_LABELS[fromStage];
    }
    out.push({ side: 'employee', at: a.action_date, who: a.employee_name, text: a.remark.trim(), stage });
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
      // V_32.0 (client review, 21 Dec) — who took the call, and its recording when the phone saved one.
      by: c.employee_name,
      callId: c.recording_status === 'completed' ? String(c.id) : undefined,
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

  const { family, isDark } = useAppearanceTokens();
  const stageColor = (label: string | null) => family(LEAD_STATUS_FAMILY[STATUS_OF_LABEL[String(label ?? '').toLowerCase()] ?? ''] ?? 'accentInfo');
  const empBg = isDark ? 'rgba(20,184,166,0.16)' : '#e7f8ee';
  const empBorder = isDark ? 'rgba(94,234,212,0.35)' : '#bfe8cf';
  const bubble = (side: 'employee' | 'customer'): React.CSSProperties => ({
    maxWidth: 'min(88%, 420px)', padding: '8px 11px 9px', borderRadius: 12, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
    boxShadow: '0 1px 1px rgba(15,23,42,0.06)',
    ...(side === 'employee'
      ? { marginLeft: 'auto', background: empBg, color: t.textPrimary, border: `1px solid ${empBorder}`, borderTopRightRadius: 3 }
      : { marginRight: 'auto', background: t.surfaceBg, color: t.textPrimary, border: `1px solid ${t.surfaceBorder}`, borderTopLeftRadius: 3 }),
  });
  /** WhatsApp-style top line: who, then the day and time it was written. */
  const metaLine = (who: string, at: string, extra?: string) => (
    <div className="flex items-center justify-between gap-3" style={{ fontSize: 11, color: t.textSecondary, marginBottom: 4 }}>
      <span style={{ fontWeight: 700, color: t.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{who}{extra ? <span style={{ fontWeight: 600, color: t.textSecondary }}> · {extra}</span> : null}</span>
      <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{shortDay(at)}, {time(at)}</span>
    </div>
  );
  const chip = (label: string) => {
    const c = stageColor(label);
    return <span style={{ padding: '2px 8px', borderRadius: 6, fontSize: 11.5, fontWeight: 800, background: c.bg, color: c.fg, border: `1px solid ${c.fg}33`, whiteSpace: 'nowrap' }}>{label}</span>;
  };

  return createPortal(
    <div className="fixed inset-0 flex items-end sm:items-center justify-center" style={{ zIndex: 1200, background: 'rgba(0,0,0,0.5)', padding: 8 }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Chat History — ${lead.name}`} onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 560, height: 'min(720px, calc(100dvh - 16px))', display: 'flex', flexDirection: 'column', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 16, overflow: 'hidden', fontFamily: t.fontFamily }}>
        <div className="flex items-center justify-between gap-2" style={{ padding: '12px 14px', background: 'var(--grad-table-header)', color: '#fff' }}>
          <div className="flex items-center gap-2.5" style={{ minWidth: 0 }}>
            <MdForum size={20} style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', opacity: 0.85 }}>Chat History</div>
              <div style={{ fontWeight: 800, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{lead.name}</div>
              <div className="flex items-center gap-2" style={{ fontSize: 12, marginTop: 2 }}>
                <span style={{ padding: '0 6px', borderRadius: 5, background: 'rgba(255,255,255,0.2)', fontWeight: 800 }}>{leadCode(lead.id)}</span>
                {lead.mobile_number && <span style={{ fontVariantNumeric: 'tabular-nums' }}>{lead.mobile_number}</span>}
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'rgba(255,255,255,0.15)', border: 0, color: '#fff', cursor: 'pointer', display: 'flex', borderRadius: 8, padding: 6 }}><MdClose size={20} /></button>
        </div>
        <div className="flex items-center gap-3 flex-wrap" style={{ padding: '6px 14px', fontSize: 11, color: t.textSecondary, borderBottom: `1px solid ${t.divider}` }}>
          <span className="flex items-center gap-1"><span style={{ width: 9, height: 9, borderRadius: 3, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }} /> Call / customer</span>
          <span className="flex items-center gap-1"><span style={{ width: 9, height: 9, borderRadius: 3, background: empBg, border: `1px solid ${empBorder}` }} /> Employee remark</span>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '10px 12px 14px', display: 'flex', flexDirection: 'column', gap: 8, background: t.pageBg }}>
          {failed ? (
            <div style={{ textAlign: 'center', fontSize: 13, color: t.textSecondary, padding: 24 }}>Could not load the chat history. Try again.</div>
          ) : msgs === null ? (
            <div style={{ textAlign: 'center', fontSize: 13, color: t.textSecondary, padding: 24 }}>Loading…</div>
          ) : msgs.length === 0 ? (
            <div style={{ textAlign: 'center', fontSize: 13, color: t.textSecondary, padding: 24 }}>No chat history yet for this lead.</div>
          ) : days.map((g) => (
            <React.Fragment key={g.day}>
              <div style={{ alignSelf: 'center', fontSize: 11, fontWeight: 700, color: t.textSecondary, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 8, padding: '3px 10px', margin: '6px 0 2px' }}>{g.day}</div>
              {g.items.map((m, k) => m.side === 'note' ? (
                <div key={k} style={{ alignSelf: 'center', maxWidth: '92%', textAlign: 'center', fontSize: 11.5, color: t.textSecondary, background: t.insetBg, borderRadius: 8, padding: '3px 10px' }}>
                  {m.text} · {time(m.at)}
                </div>
              ) : m.side === 'employee' ? (
                <div key={k} style={bubble('employee')}>
                  {metaLine(m.who || 'Employee', m.at, m.title)}
                  {m.stage ? (
                    <>
                      <div className="flex items-center flex-wrap gap-1.5" style={{ marginBottom: 6 }}>
                        {/* V_32.0 (client review) — always "From → To" (same stage again: "Site Visit → Site Visit"). */}
                        {(m.stage.from || m.stage.same) && <>{chip(m.stage.from ?? m.stage.to)}<span aria-hidden="true" style={{ color: t.textSecondary, fontWeight: 800, fontSize: 14 }}>→</span></>}
                        {chip(m.stage.to)}
                      </div>
                      {m.stage.reason && <div style={{ fontSize: 12.5, fontWeight: 700, color: '#b91c1c', marginBottom: 3 }}>Reason: {m.stage.reason}</div>}
                      {/* 25 Dec (client) — the call made before this change, with its talk time. */}
                      {m.stage.call && <div style={{ fontSize: 12, fontWeight: 700, color: t.textSecondary, marginBottom: 3, display: 'flex', alignItems: 'center', gap: 4 }}><MdCall size={13} /> {m.stage.call}</div>}
                      {m.stage.remark && <div style={{ fontSize: 15, lineHeight: 1.45 }}>{m.stage.remark}</div>}
                      {m.stage.next && (
                        <div style={{ marginTop: 6, display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, padding: '2px 8px', borderRadius: 6, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary }}>
                          <MdEvent size={13} /> Next follow-up: {m.stage.next}
                        </div>
                      )}
                    </>
                  ) : <div style={{ fontSize: 15, lineHeight: 1.45 }}>{m.text}</div>}
                </div>
              ) : (
                <div key={k} style={bubble('customer')}>
                  {metaLine(m.who || 'Customer', m.at)}
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: m.missed ? '#b91c1c' : t.textPrimary, marginBottom: m.lines.length ? 3 : 0 }}>{m.title}</div>
                  {m.lines.map((ln, j) => <div key={j} style={{ fontSize: 14 }}>{ln}</div>)}
                  {m.by && <div style={{ fontSize: 11.5, color: t.textSecondary, marginTop: 2 }}>Call by {m.by}</div>}
                  {m.callId && <audio controls preload="none" src={callRecordingUrl(m.callId)} style={{ width: '100%', maxWidth: 280, height: 32, marginTop: 6 }} aria-label="Call recording" />}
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
