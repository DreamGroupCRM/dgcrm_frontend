// src/components/leads/LeadTimeline.tsx
// V_31.0 — one timeline on the lead page: comments (with replies), status
// changes, calls from the DGCRM Calls phone (talk time, outcome, note and
// the next step decided after the call) and linked tasks (call-backs, site
// visits), newest first, with a filter. A phone "Call note (…)" comment is
// not repeated when its call is shown with the same note.
import React, { useMemo, useState } from 'react';
import { MdCallMade, MdCallMissed, MdCallReceived, MdChatBubbleOutline, MdEventAvailable, MdReply, MdSwapHoriz } from 'react-icons/md';
import type { AppTheme } from '../../styles/theme';
import type { LeadActivity } from '../../types/index';
import type { CallLog, CallOutcome } from '../../services/callService';
import type { LeadFollowUps } from '../../services/leadService';
import { formatDate } from '../../utils';

type Threaded = LeadActivity & { replies: LeadActivity[] };
type Filter = 'all' | 'calls' | 'comments' | 'tasks' | 'status';

const OUTCOME: Record<CallOutcome, { label: string; color: string }> = {
  interested: { label: 'Interested', color: '#047857' },
  not_interested: { label: 'Not interested', color: '#64748B' },
  call_later: { label: 'Call later', color: '#B45309' },
  wrong_number: { label: 'Wrong number', color: '#DC2626' },
  existing_customer: { label: 'Existing customer', color: '#6D28D9' },
};
const NEXT_STEP: Record<string, string> = {
  call_again: 'Call again', site_visit: 'Site visit', whatsapp: 'Send details on WhatsApp', booking: 'Booking discussion',
};
const talk = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) : '';

type Item =
  | { kind: 'comment' | 'status'; at: string; a: Threaded }
  | { kind: 'call'; at: string; c: CallLog; decision?: LeadFollowUps['decisions'][number] }
  | { kind: 'task'; at: string; task: LeadFollowUps['tasks'][number] };

const LeadTimeline: React.FC<{
  t: AppTheme; accent: string; systemBorder: string;
  activities: Threaded[]; calls: CallLog[]; followUps: LeadFollowUps;
  onReply: (a: LeadActivity) => void;
}> = ({ t, accent, systemBorder, activities, calls, followUps, onReply }) => {
  const [filter, setFilter] = useState<Filter>('all');

  const items = useMemo<Item[]>(() => {
    const notes = calls.map((c) => (c.note ?? '').trim()).filter(Boolean);
    const decisionOf = new Map(followUps.decisions.map((d) => [String(d.call_log_id), d]));
    const list: Item[] = [];
    for (const a of activities) {
      // The call itself shows this note.
      if (a.action === 'comment' && /^Call note \(/.test(a.remark) && notes.some((n) => a.remark.endsWith(n))) continue;
      list.push({ kind: a.action === 'status_change' ? 'status' : 'comment', at: a.action_date, a });
    }
    for (const c of calls) list.push({ kind: 'call', at: c.started_at, c, decision: decisionOf.get(String(c.id)) });
    for (const task of followUps.tasks) list.push({ kind: 'task', at: String(task.created_at), task });
    return list.sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime());
  }, [activities, calls, followUps]);

  const counts = useMemo(() => ({
    all: items.length,
    calls: items.filter((i) => i.kind === 'call').length,
    comments: items.filter((i) => i.kind === 'comment').length,
    tasks: items.filter((i) => i.kind === 'task').length,
    status: items.filter((i) => i.kind === 'status').length,
  }), [items]);
  const shown = items.filter((i) => filter === 'all' || (filter === 'calls' ? i.kind === 'call' : filter === 'comments' ? i.kind === 'comment' : filter === 'tasks' ? i.kind === 'task' : i.kind === 'status'));

  const FILTERS: { v: Filter; label: string }[] = [
    { v: 'all', label: 'All' }, { v: 'calls', label: 'Calls' }, { v: 'comments', label: 'Comments' }, { v: 'tasks', label: 'Tasks' }, { v: 'status', label: 'Status' },
  ];
  const icon = (i: Item) => {
    if (i.kind === 'call') {
      const Icon = i.c.direction === 'outgoing' ? MdCallMade : i.c.direction === 'missed' || i.c.direction === 'rejected' ? MdCallMissed : MdCallReceived;
      return { Icon, color: i.c.direction === 'missed' || i.c.direction === 'rejected' ? '#DC2626' : i.c.direction === 'outgoing' ? '#1D4ED8' : '#047857' };
    }
    if (i.kind === 'task') return { Icon: MdEventAvailable, color: '#B45309' };
    if (i.kind === 'status') return { Icon: MdSwapHoriz, color: systemBorder };
    return { Icon: MdChatBubbleOutline, color: accent };
  };

  return (
    <div>
      <div className="flex flex-wrap gap-1.5" style={{ marginBottom: 14 }} role="tablist" aria-label="Timeline filter">
        {FILTERS.map((f) => {
          const on = filter === f.v;
          return (
            <button key={f.v} type="button" role="tab" aria-selected={on} onClick={() => setFilter(f.v)}
              style={{ padding: '4px 11px', borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: `1px solid ${on ? accent : t.surfaceBorder}`, background: on ? accent : t.insetBg, color: on ? '#fff' : t.textPrimary }}>
              {f.label} <span style={{ opacity: 0.75 }}>({counts[f.v]})</span>
            </button>
          );
        })}
      </div>

      {shown.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 20, color: t.textSecondary }}>Nothing here yet.</div>
      ) : (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, position: 'relative' }}>
          {shown.map((i, idx) => {
            const { Icon, color } = icon(i);
            return (
              <li key={`${i.kind}-${i.kind === 'call' ? i.c.id : i.kind === 'task' ? i.task.id : i.a.id}`} className="flex gap-3" style={{ paddingBottom: idx === shown.length - 1 ? 0 : 14, position: 'relative' }}>
                {idx < shown.length - 1 && <span aria-hidden style={{ position: 'absolute', left: 13, top: 28, bottom: 0, width: 2, background: t.surfaceBorder }} />}
                <span className="flex items-center justify-center" style={{ width: 28, height: 28, borderRadius: 999, background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, flexShrink: 0, zIndex: 1 }}>
                  <Icon size={15} color={color} />
                </span>
                <div style={{ minWidth: 0, flex: 1, paddingTop: 3 }}>
                  {i.kind === 'call' && (
                    <>
                      <div className="flex items-center gap-2 flex-wrap" style={{ fontSize: 12.5, color: t.textPrimary }}>
                        <strong>{i.c.direction === 'outgoing' ? 'Outgoing call' : i.c.direction === 'missed' ? 'Missed call' : i.c.direction === 'rejected' ? 'Rejected call' : 'Incoming call'}</strong>
                        {i.c.duration_sec > 0 && <span style={{ color: t.textSecondary }}>{talk(i.c.duration_sec)}</span>}
                        {i.c.employee_name && <span style={{ color: t.textSecondary }}>· {i.c.employee_name}</span>}
                        {i.c.outcome && <span style={{ fontSize: 11, fontWeight: 700, color: OUTCOME[i.c.outcome]?.color }}>{OUTCOME[i.c.outcome]?.label}</span>}
                      </div>
                      {i.decision?.next_step && (
                        <div style={{ fontSize: 12, marginTop: 3, color: '#B45309', fontWeight: 600 }}>
                          Next: {NEXT_STEP[i.decision.next_step] ?? i.decision.next_step}{i.decision.next_at ? ` — ${when(String(i.decision.next_at))}` : ''}
                        </div>
                      )}
                      {i.c.note && <div style={{ fontSize: 12.5, color: t.textPrimary, marginTop: 4, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{i.c.note}</div>}
                    </>
                  )}
                  {i.kind === 'task' && (
                    <div style={{ fontSize: 12.5, color: t.textPrimary }}>
                      <strong>{i.task.title}</strong>
                      <span style={{ color: t.textSecondary }}>
                        {i.task.due_at ? ` · due ${when(String(i.task.due_at))}` : ''}{i.task.assigned_to ? ` · ${i.task.assigned_to}` : ''}
                      </span>
                      <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: i.task.status === 'completed' ? '#047857' : '#B45309', textTransform: 'capitalize' }}>{i.task.status.replace(/_/g, ' ')}</span>
                    </div>
                  )}
                  {(i.kind === 'comment' || i.kind === 'status') && (
                    <>
                      <div style={{ fontSize: 12.5, color: t.textPrimary, overflowWrap: 'anywhere' }}>
                        {i.kind === 'status' ? <em style={{ color: t.textSecondary }}>{i.a.remark}</em> : <><strong>{i.a.employee_name || 'Unknown'}</strong>: {i.a.remark}</>}
                      </div>
                      {i.a.replies.length > 0 && (
                        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {i.a.replies.map((r) => (
                            <div key={r.id} style={{ borderLeft: `2px solid ${t.surfaceBorder}`, paddingLeft: 10 }}>
                              <div style={{ fontSize: 12, color: t.textPrimary }}><strong>{r.employee_name || 'Unknown'}</strong>: {r.remark}</div>
                              <div style={{ fontSize: 10, color: t.textSecondary, marginTop: 2 }}>{formatDate(r.action_date)}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex items-center gap-3" style={{ fontSize: 10.5, color: t.textSecondary, marginTop: 3 }}>
                    <span>{when(i.at)}</span>
                    {i.kind === 'comment' && (
                      <button type="button" onClick={() => onReply(i.a)} className="flex items-center gap-1"
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: accent, padding: 0 }}>
                        <MdReply size={13} /> Reply
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};

export default LeadTimeline;
