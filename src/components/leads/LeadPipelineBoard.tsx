// src/components/leads/LeadPipelineBoard.tsx
// V_31.0 — Leads as a pipeline: one column per stage, a card per lead. Drag
// a card to another column (or use its menu on touch screens) to move the
// lead; that is an ordinary lead update (PUT /leads/:id with the new
// status), with the same permission checks as the edit page. Closed leads
// (not interested, wrong number, not booked, cancelled) stay in the list.
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from '@/utils/toast';
import type { AppTheme } from '../../styles/theme';
import type { Lead, LeadStatus } from '../../types/index';
import { LEAD_STATUS_LABELS } from '../../types/index';
import { fetchLeadList, updateLead } from '../../services/leadService';

export const PIPELINE: { key: string; title: string; statuses: LeadStatus[]; drop: LeadStatus }[] = [
  { key: 'new', title: 'New', statuses: ['new'], drop: 'new' },
  { key: 'follow', title: 'Follow-up', statuses: ['follow_up', 'call_back'], drop: 'follow_up' },
  { key: 'unreachable', title: 'Not reachable', statuses: ['ringing', 'switched_off'], drop: 'ringing' },
  { key: 'visit', title: 'Site visit', statuses: ['site_visit_scheduled'], drop: 'site_visit_scheduled' },
  { key: 'visited', title: 'Visited', statuses: ['visited'], drop: 'visited' },
  { key: 'booked', title: 'Booked', statuses: ['booked'], drop: 'booked' },
];
const PER_COLUMN = 50;

const CATEGORY: Record<string, { bg: string; fg: string; label: string }> = {
  hot: { bg: '#fee2e2', fg: '#b91c1c', label: 'Hot' },
  warm: { bg: '#fef3c7', fg: '#b45309', label: 'Warm' },
  cold: { bg: '#dbeafe', fg: '#1d4ed8', label: 'Cold' },
};
const ago = (iso: string) => {
  const d = Math.round((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d}d ago`;
};
const short = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

const LeadPipelineBoard: React.FC<{
  t: AppTheme; accent: string;
  filters: { search?: string; category?: string; employee_id?: string };
  onOpen: (leadId: string) => void;
}> = ({ t, accent, filters, onOpen }) => {
  const [cols, setCols] = useState<Record<string, { rows: Lead[]; total: number }>>({});
  const [loading, setLoading] = useState(true);
  const [over, setOver] = useState<string | null>(null);
  const { search, category, employee_id } = filters;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await Promise.all(PIPELINE.map((c) => fetchLeadList(1, PER_COLUMN, { search, category, employee_id, status: c.statuses.join(','), sort: 'created_at', sort_dir: 'desc' } as never)));
      const next: Record<string, { rows: Lead[]; total: number }> = {};
      PIPELINE.forEach((c, i) => { next[c.key] = { rows: res[i].rows ?? [], total: res[i].total ?? 0 }; });
      setCols(next);
    } catch {
      toast.error('Could not load the pipeline. Try again.');
    } finally {
      setLoading(false);
    }
  }, [search, category, employee_id]);
  useEffect(() => { void load(); }, [load]);

  const move = async (leadId: string, fromKey: string, toKey: string) => {
    if (fromKey === toKey) return;
    const to = PIPELINE.find((c) => c.key === toKey)!;
    const lead = cols[fromKey]?.rows.find((l) => String(l.id) === leadId);
    if (!lead) return;
    const before = cols;
    setCols((c) => ({
      ...c,
      [fromKey]: { rows: c[fromKey].rows.filter((l) => String(l.id) !== leadId), total: c[fromKey].total - 1 },
      [toKey]: { rows: [{ ...lead, status: to.drop }, ...c[toKey].rows], total: c[toKey].total + 1 },
    }));
    try {
      await updateLead(leadId, { status: to.drop } as never);
      toast.success(`${lead.name} → ${LEAD_STATUS_LABELS[to.drop]}`);
    } catch (e: any) {
      setCols(before);
      toast.error(e?.response?.data?.message || 'Could not move the lead.');
    }
  };

  return (
    <div style={{ overflowX: 'auto', paddingBottom: 6 }}>
      <div className="flex gap-3" style={{ width: 'max-content' }}>
        {PIPELINE.map((c) => {
          const col = cols[c.key];
          return (
            <section key={c.key} aria-label={c.title}
              onDragOver={(e) => { e.preventDefault(); setOver(c.key); }}
              onDragLeave={() => setOver((o) => (o === c.key ? null : o))}
              onDrop={(e) => { e.preventDefault(); setOver(null); const [id, from] = e.dataTransfer.getData('text/plain').split('|'); if (id && from) void move(id, from, c.key); }}
              style={{ flex: '0 0 250px', width: 250, minWidth: 0, background: over === c.key ? t.tableRowHover : t.insetBg, border: `1px solid ${over === c.key ? accent : t.surfaceBorder}`, borderRadius: 12, display: 'flex', flexDirection: 'column', maxHeight: '70vh' }}>
              <header className="flex items-center justify-between" style={{ padding: '10px 12px', borderBottom: `1px solid ${t.surfaceBorder}` }}>
                <span style={{ fontSize: 13, fontWeight: 800, color: t.textPrimary }}>{c.title}</span>
                <span style={{ fontSize: 12, fontWeight: 700, color: accent, fontVariantNumeric: 'tabular-nums' }}>{loading ? '…' : col?.total ?? 0}</span>
              </header>
              <div style={{ padding: 8, overflowY: 'auto', display: 'grid', gap: 8 }}>
                {!loading && (col?.rows.length ?? 0) === 0 && <div style={{ fontSize: 12, color: t.textSecondary, padding: '8px 4px' }}>No leads</div>}
                {col?.rows.map((l) => {
                  const cat = l.category ? CATEGORY[l.category] : null;
                  const due = l.next_call_scheduled_at ? new Date(l.next_call_scheduled_at) : null;
                  const late = due && due.getTime() < Date.now();
                  return (
                    <article key={l.id} draggable
                      onDragStart={(e) => { e.dataTransfer.setData('text/plain', `${l.id}|${c.key}`); e.dataTransfer.effectAllowed = 'move'; }}
                      style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 10, padding: '9px 10px', cursor: 'grab', minWidth: 0, overflow: 'hidden' }}>
                      <button type="button" onClick={() => onOpen(String(l.id))}
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', color: t.textPrimary, fontSize: 13, fontWeight: 700, display: 'block', width: '100%' }}>
                        {l.name}
                      </button>
                      <div className="flex items-center gap-1.5 flex-wrap" style={{ marginTop: 4 }}>
                        {cat && <span style={{ background: cat.bg, color: cat.fg, borderRadius: 999, padding: '0 7px', fontSize: 10.5, fontWeight: 700 }}>{cat.label}</span>}
                        {c.statuses.length > 1 && <span style={{ fontSize: 10.5, color: t.textSecondary }}>{LEAD_STATUS_LABELS[l.status]}</span>}
                        {l.budget != null && <span style={{ fontSize: 11, color: t.textSecondary }}>₹{(Number(l.budget) / 100000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} L</span>}
                        {l.looking_for && <span style={{ fontSize: 11, color: t.textSecondary }}>· {l.looking_for}</span>}
                      </div>
                      {due && <div style={{ fontSize: 11, marginTop: 4, fontWeight: late ? 700 : 500, color: late ? '#dc2626' : t.textSecondary }}>{late ? 'Overdue' : 'Next'} · {short(l.next_call_scheduled_at)}</div>}
                      {l.last_call && (
                        <div title={l.last_call.note ?? undefined} style={{ fontSize: 11, marginTop: 3, color: t.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          Last call {ago(l.last_call.at)}{l.last_call.employee ? ` · ${l.last_call.employee}` : ''}{l.last_call.note ? ` · ${l.last_call.note}` : ''}
                        </div>
                      )}
                      <label style={{ display: 'block', marginTop: 6 }}>
                        <span className="sr-only">Move to</span>
                        <select value="" onChange={(e) => e.target.value && void move(String(l.id), c.key, e.target.value)}
                          style={{ width: '100%', fontSize: 11.5, padding: '3px 6px', borderRadius: 7, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.textSecondary }}>
                          <option value="">Move to…</option>
                          {PIPELINE.filter((x) => x.key !== c.key).map((x) => <option key={x.key} value={x.key}>{x.title}</option>)}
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
  );
};

export default LeadPipelineBoard;
