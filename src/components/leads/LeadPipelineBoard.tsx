// src/components/leads/LeadPipelineBoard.tsx
// V_31.0 — the "Follow up" board on the Leads page: one column per open
// stage (New, Follow-up, Site Visit, Visited), a card per lead. Client
// review: only the calls to make — a lead shows when its next call or open
// task (site visit, call back) is due today or within 3 days, overdue ones
// first; a New lead with nothing scheduled shows for the days it came in.
// Booked / Not Booked / Not Interested are final and stay in the list.
//
// Moving a card is an ordinary lead update (PUT /leads/:id); a stage only
// moves forward (utils/leadStages.ts, enforced again by the backend). The
// "Move to" menu lists only the stages a lead may go to; an admin also sees
// the earlier ones (a correction, written to the lead's history).
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from '@/utils/toast';
import type { AppTheme } from '../../styles/theme';
import type { Lead, LeadStatus } from '../../types/index';
import { LEAD_STATUS_LABELS } from '../../types/index';
import { fetchLeadList, updateLead } from '../../services/leadService';
import { canMoveLead, STAGE_STATUSES } from '../../utils/leadStages';
import { showAlert } from '../../utils';

type ColumnKey = 'new' | 'follow' | 'visit' | 'visited';
export const PIPELINE: { key: ColumnKey; title: string; statuses: LeadStatus[] }[] = [
  { key: 'new', title: 'New', statuses: STAGE_STATUSES.new },
  { key: 'follow', title: 'Follow-up', statuses: STAGE_STATUSES.follow_up },
  { key: 'visit', title: 'Site Visit', statuses: STAGE_STATUSES.site_visit },
  { key: 'visited', title: 'Visited', statuses: STAGE_STATUSES.visited },
];
/** Where a card can be moved to: the open columns plus the final stages. */
const TARGETS: { label: string; status: LeadStatus; column: ColumnKey | null }[] = [
  { label: 'New', status: 'new', column: 'new' },
  { label: 'Follow-up', status: 'follow_up', column: 'follow' },
  { label: 'Site Visit', status: 'site_visit_scheduled', column: 'visit' },
  { label: 'Visited', status: 'visited', column: 'visited' },
  { label: 'Booked', status: 'booked', column: null },
  { label: 'Not Booked', status: 'not_booked', column: null },
  { label: 'Not Interested', status: 'not_interested', column: null },
];
const PER_COLUMN = 50;
type Range = 0 | 3;

const CATEGORY: Record<string, { bg: string; fg: string; label: string }> = {
  hot: { bg: '#fee2e2', fg: '#b91c1c', label: 'Hot' },
  warm: { bg: '#fef3c7', fg: '#b45309', label: 'Warm' },
  cold: { bg: '#dbeafe', fg: '#1d4ed8', label: 'Cold' },
};
const ago = (iso: string) => {
  const d = Math.round((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d}d ago`;
};
const dueText = (iso: string) => {
  const d = new Date(iso);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((day.getTime() - today.getTime()) / 86400000);
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  const date = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `${date} ${time}`;
};
type BoardLead = Lead & { due_at?: string | null };

const LeadPipelineBoard: React.FC<{
  t: AppTheme; accent: string; isAdmin: boolean;
  filters: { search?: string; category?: string; source?: string; employee_id?: string };
  onOpen: (leadId: string) => void;
}> = ({ t, accent, isAdmin, filters, onOpen }) => {
  const [cols, setCols] = useState<Record<string, { rows: BoardLead[]; total: number }>>({});
  const [loading, setLoading] = useState(true);
  const [over, setOver] = useState<string | null>(null);
  const [range, setRange] = useState<Range>(3);
  const { search, category, source, employee_id } = filters;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await Promise.all(PIPELINE.map((c) => fetchLeadList(1, PER_COLUMN, {
        search, category, source, employee_id, status: c.statuses.join(','), due_within_days: range,
      })));
      const next: Record<string, { rows: BoardLead[]; total: number }> = {};
      PIPELINE.forEach((c, i) => { next[c.key] = { rows: (res[i].rows ?? []) as BoardLead[], total: res[i].total ?? 0 }; });
      setCols(next);
    } catch {
      toast.error('Could not load the Follow up board. Try again.');
    } finally {
      setLoading(false);
    }
  }, [search, category, source, employee_id, range]);
  useEffect(() => { void load(); }, [load]);

  const move = async (leadId: string, fromKey: string, status: LeadStatus) => {
    const lead = cols[fromKey]?.rows.find((l) => String(l.id) === leadId);
    if (!lead || lead.status === status) return;
    const target = TARGETS.find((x) => x.status === status);
    const back = !canMoveLead(lead.status, status);
    if (back) {
      if (!isAdmin) { toast.error('A stage cannot go back.'); return; }
      const ok = await showAlert.confirm(`${lead.name} is at ${LEAD_STATUS_LABELS[lead.status]}. Move back to ${LEAD_STATUS_LABELS[status]}? This is written to the lead's history.`, 'Move back?');
      if (!ok.isConfirmed) return;
    }
    const before = cols;
    const toCol = target?.column && target.column !== fromKey ? target.column : null;
    setCols((c) => {
      const next = { ...c, [fromKey]: { rows: c[fromKey].rows.filter((l) => String(l.id) !== leadId), total: c[fromKey].total - 1 } };
      if (toCol) next[toCol] = { rows: [{ ...lead, status }, ...c[toCol].rows], total: c[toCol].total + 1 };
      if (target?.column === fromKey) next[fromKey] = { rows: c[fromKey].rows.map((l) => (String(l.id) === leadId ? { ...l, status } : l)), total: c[fromKey].total };
      return next;
    });
    try {
      await updateLead(leadId, { status } as never);
      toast.success(`${lead.name} → ${LEAD_STATUS_LABELS[status]}`);
    } catch (e: any) {
      setCols(before);
      toast.error(e?.response?.data?.message || 'Could not move the lead.');
    }
  };

  const columnStatus = (key: string) => TARGETS.find((x) => x.column === key)?.status;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span style={{ fontSize: 12.5, color: t.textSecondary }}>
          Calls due {range === 0 ? 'today' : 'today and the next 3 days'}, overdue first. Older leads stay in the list.
        </span>
        <div role="group" aria-label="Days" className="flex" style={{ border: `1px solid ${t.inputBorder}`, borderRadius: 8, overflow: 'hidden' }}>
          {([[0, 'Today'], [3, 'Today + 3 days']] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={range === v} onClick={() => setRange(v)}
              style={{ padding: '7px 12px', fontSize: 12.5, fontWeight: 600, border: 'none', cursor: 'pointer', background: range === v ? accent : t.inputBg, color: range === v ? '#fff' : t.textPrimary }}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div style={{ overflowX: 'auto', paddingBottom: 6 }}>
        <div className="flex gap-3" style={{ width: 'max-content' }}>
          {PIPELINE.map((c) => {
            const col = cols[c.key];
            return (
              <section key={c.key} aria-label={c.title}
                onDragOver={(e) => { e.preventDefault(); setOver(c.key); }}
                onDragLeave={() => setOver((o) => (o === c.key ? null : o))}
                onDrop={(e) => {
                  e.preventDefault(); setOver(null);
                  const [id, from] = e.dataTransfer.getData('text/plain').split('|');
                  const st = columnStatus(c.key);
                  if (id && from && st && from !== c.key) void move(id, from, st);
                }}
                style={{ flex: '0 0 260px', width: 260, minWidth: 0, background: over === c.key ? t.tableRowHover : t.insetBg, border: `1px solid ${over === c.key ? accent : t.surfaceBorder}`, borderRadius: 12, display: 'flex', flexDirection: 'column', maxHeight: '70vh' }}>
                <header className="flex items-center justify-between" style={{ padding: '10px 12px', borderBottom: `1px solid ${t.surfaceBorder}` }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: t.textPrimary }}>{c.title}</span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: accent, fontVariantNumeric: 'tabular-nums' }}>{loading ? '…' : col?.total ?? 0}</span>
                </header>
                <div style={{ padding: 8, overflowY: 'auto', display: 'grid', gap: 8 }}>
                  {!loading && (col?.rows.length ?? 0) === 0 && <div style={{ fontSize: 12, color: t.textSecondary, padding: '8px 4px' }}>No calls due</div>}
                  {col?.rows.map((l) => {
                    const cat = l.category ? CATEGORY[l.category] : null;
                    const due = l.due_at ?? null;
                    const late = !!due && new Date(due).getTime() < Date.now();
                    const options = TARGETS.filter((x) => x.status !== l.status && (isAdmin || canMoveLead(l.status, x.status)));
                    return (
                      <article key={l.id} draggable
                        onDragStart={(e) => { e.dataTransfer.setData('text/plain', `${l.id}|${c.key}`); e.dataTransfer.effectAllowed = 'move'; }}
                        style={{ background: t.surfaceBg, border: `1px solid ${late ? '#fca5a5' : t.surfaceBorder}`, borderRadius: 10, padding: '9px 10px', cursor: 'grab', minWidth: 0, overflow: 'hidden' }}>
                        <button type="button" onClick={() => onOpen(String(l.id))}
                          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', color: t.textPrimary, fontSize: 13, fontWeight: 700, display: 'block', width: '100%' }}>
                          {l.name}
                        </button>
                        <div className="flex items-center gap-1.5 flex-wrap" style={{ marginTop: 4 }}>
                          {cat && <span style={{ background: cat.bg, color: cat.fg, borderRadius: 999, padding: '0 7px', fontSize: 10.5, fontWeight: 700 }}>{cat.label}</span>}
                          {c.statuses.length > 1 && <span style={{ fontSize: 10.5, color: t.textSecondary }}>{LEAD_STATUS_LABELS[l.status]}</span>}
                          {l.source && <span style={{ fontSize: 11, color: t.textSecondary, textTransform: 'capitalize' }}>· {l.source}</span>}
                          {l.assigned_to && <span style={{ fontSize: 11, color: t.textSecondary }}>· {l.assigned_to}</span>}
                        </div>
                        <div style={{ fontSize: 11.5, marginTop: 4, fontWeight: late ? 700 : 500, color: late ? '#b91c1c' : t.textSecondary }}>
                          {due ? `${late ? 'Overdue · ' : ''}${dueText(due)}` : `New · came in ${ago(l.created_at)}`}
                        </div>
                        {l.last_call && (
                          <div title={l.last_call.note ?? undefined} style={{ fontSize: 11, marginTop: 3, color: t.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            Last call {ago(l.last_call.at)}{l.last_call.employee ? ` · ${l.last_call.employee}` : ''}{l.last_call.note ? ` · ${l.last_call.note}` : ''}
                          </div>
                        )}
                        <label style={{ display: 'block', marginTop: 6 }}>
                          <span className="sr-only">Move to</span>
                          <select value="" onChange={(e) => e.target.value && void move(String(l.id), c.key, e.target.value as LeadStatus)}
                            style={{ width: '100%', fontSize: 11.5, padding: '3px 6px', borderRadius: 7, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.textSecondary }}>
                            <option value="">Move to…</option>
                            {options.map((x) => (
                              <option key={x.status} value={x.status}>{x.label}{!canMoveLead(l.status, x.status) ? ' (admin: move back)' : ''}</option>
                            ))}
                          </select>
                        </label>
                      </article>
                    );
                  })}
                  {col && col.total > col.rows.length && <div style={{ fontSize: 11.5, color: t.textSecondary, padding: '4px 4px 2px' }}>+{col.total - col.rows.length} more — use the list view</div>}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default LeadPipelineBoard;
