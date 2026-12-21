// ==========================================
// DREAM GROUP CRM - LEADS REPORT (V_32.0, client review 21 Dec)
// ==========================================
// One page to watch the leads: follow-ups (overdue / today / upcoming),
// leads by group (Active / Booked / Inactive) and stage, New leads (missed
// call / incomplete), leads added (by source, manual vs from calls), missed
// calls per day (office time 10 AM – 8 PM vs after) and each employee's
// work. Data: GET /leads/report (scope as the Leads page).
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MdArrowBack, MdRefresh } from 'react-icons/md';
import axiosInstance from '../../services/axiosConfig';
import { useAppearanceTokens } from '../../styles/appearanceTokens';
import { serverTodayYmd } from '../../utils/serverTime';
import { sourceLabel } from '../../utils/leadCode';
import { DateRangeFilter } from './leadListBits';

interface LeadReport {
  from: string; to: string; office_hours: { from: number; to: number };
  groups: { all: number; active: number; booked: number; inactive: number };
  stages: Record<string, number>;
  follow_ups: { overdue: number; today: number; upcoming: number };
  new_leads: { missed: number; incomplete: number };
  added: { total: number; manual: number; from_calls: number; by_source: { source: string; count: number }[] };
  missed_calls: { total: number; office: number; after_hours: number; by_day: { day: string; office: number; after: number }[] };
  employees: { id: number; name: string; employee_code: string | null; answered: number; missed: number; remarks: number; active: number; overdue: number }[];
}

const STAGE_LABEL: Record<string, string> = {
  new: 'New', follow_up: 'Follow-up', site_visit: 'Site Visit', visited: 'Visited', booked: 'Booked', not_booked: 'Not Booked', not_interested: 'Not Interested',
};
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const dayLabel = (ymd: string) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const LeadReportView: React.FC<{ basePath: string }> = ({ basePath }) => {
  const { t, accent, cssVars } = useAppearanceTokens();
  const navigate = useNavigate();
  const today = serverTodayYmd();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<LeadReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await axiosInstance.get('/leads/report', { params: { from: from || undefined, to: to || undefined } });
      setData(res.data?.data ?? null);
    } catch (e: unknown) {
      setError((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Could not load the report.');
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  const card: React.CSSProperties = { background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 14, padding: 16 };
  const h: React.CSSProperties = { fontSize: 14, fontWeight: 800, color: t.textPrimary, margin: '0 0 12px' };
  const Stat: React.FC<{ label: string; value: number; color: string; hint?: string }> = ({ label, value, color, hint }) => (
    <div title={hint} style={{ ...card, padding: '12px 14px', borderTop: `3px solid ${color}` }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: t.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 900, color, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>{value.toLocaleString('en-IN')}</div>
    </div>
  );
  const Bar: React.FC<{ label: string; value: number; max: number; color: string }> = ({ label, value, max, color }) => (
    <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr 44px', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
      <span style={{ color: t.textPrimary, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      <span style={{ height: 10, borderRadius: 6, background: t.insetBg, overflow: 'hidden' }}>
        <span style={{ display: 'block', height: '100%', width: `${max ? Math.max(2, (value / max) * 100) : 0}%`, background: color, borderRadius: 6 }} />
      </span>
      <span style={{ textAlign: 'right', fontWeight: 800, color: t.textPrimary, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
    </div>
  );

  const d = data;
  const stageMax = d ? Math.max(1, ...Object.values(d.stages)) : 1;
  const sourceMax = d ? Math.max(1, ...d.added.by_source.map((s) => s.count)) : 1;
  const dayMax = d ? Math.max(1, ...d.missed_calls.by_day.map((x) => x.office + x.after)) : 1;
  const th: React.CSSProperties = { textAlign: 'left', padding: '8px 10px', fontSize: 11.5, color: t.textSecondary, fontWeight: 800, borderBottom: `1px solid ${t.divider}`, whiteSpace: 'nowrap' };
  const td: React.CSSProperties = { padding: '8px 10px', fontSize: 13, borderBottom: `1px solid ${t.divider}`, color: t.textPrimary, fontVariantNumeric: 'tabular-nums' };

  return (
    <div className="master-page" style={cssVars}>
      <div className="flex items-center gap-2 flex-wrap" style={{ marginBottom: 14 }}>
        <button type="button" onClick={() => navigate(basePath)} className="master-btn-primary" style={{ background: t.surfaceBg, color: accent, border: `1px solid ${accent}` }}>
          <MdArrowBack size={17} /> Leads
        </button>
        <span style={{ fontSize: 18, fontWeight: 900, color: t.textPrimary, marginRight: 'auto' }}>Leads Report</span>
        <DateRangeFilter t={t} from={from} to={to} today={today} style={{ width: 230 }} onChange={(f, tt) => { setFrom(f); setTo(tt); }} />
        <button type="button" onClick={() => void load()} className="master-btn-icon" title="Refresh" aria-label="Refresh"
          style={{ background: 'var(--brand-gradient)', color: '#fff', border: 'none' }}><MdRefresh size={18} className={loading ? 'animate-spin' : ''} /></button>
      </div>
      {error && <div role="alert" style={{ color: '#dc2626', fontWeight: 600, marginBottom: 12 }}>{error}</div>}
      {!d ? (
        <div style={{ padding: 40, textAlign: 'center', color: t.textSecondary }}>{loading ? 'Loading report…' : 'No data.'}</div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          <section>
            <h2 style={h}>Follow-ups</h2>
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
              <Stat label="Overdue" value={d.follow_ups.overdue} color="#dc2626" hint="Follow-up date has gone by" />
              <Stat label="Due today" value={d.follow_ups.today} color={accent} />
              <Stat label="Upcoming" value={d.follow_ups.upcoming} color="#047857" />
              <Stat label="New · Missed calls" value={d.new_leads.missed} color="#c2410c" hint="New leads with missed calls not returned yet" />
              <Stat label="New · Incomplete" value={d.new_leads.incomplete} color="#b45309" hint="Talked to, but no remark / next follow-up written" />
            </div>
          </section>

          <section>
            <h2 style={h}>Leads</h2>
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
              <Stat label="All leads" value={d.groups.all} color="#334155" />
              <Stat label="Active" value={d.groups.active} color="#2563eb" hint="New, Follow-up, Site Visit, Visited" />
              <Stat label="Booked" value={d.groups.booked} color="#059669" />
              <Stat label="Inactive" value={d.groups.inactive} color="#64748b" hint="Not Booked, Not Interested" />
            </div>
          </section>

          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
            <section style={card}>
              <h2 style={h}>By category</h2>
              <div style={{ display: 'grid', gap: 8 }}>
                {Object.entries(d.stages).map(([k, v]) => <Bar key={k} label={STAGE_LABEL[k] ?? k} value={v} max={stageMax} color={k === 'booked' ? '#059669' : k === 'not_booked' || k === 'not_interested' ? '#94a3b8' : '#2563eb'} />)}
              </div>
            </section>
            <section style={card}>
              <h2 style={h}>Leads added · {dayLabel(d.from)} – {dayLabel(d.to)}</h2>
              <div className="flex gap-4 flex-wrap" style={{ marginBottom: 12, fontSize: 13, color: t.textPrimary }}>
                <span><b style={{ fontSize: 18 }}>{d.added.total}</b> total</span>
                <span><b style={{ fontSize: 18, color: '#7c3aed' }}>{d.added.manual}</b> manual</span>
                <span><b style={{ fontSize: 18, color: '#0f766e' }}>{d.added.from_calls}</b> from calls</span>
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                {d.added.by_source.length === 0 ? <span style={{ color: t.textSecondary, fontSize: 13 }}>No leads added.</span>
                  : d.added.by_source.map((s) => <Bar key={s.source} label={sourceLabel(s.source) || s.source} value={s.count} max={sourceMax} color="#7c3aed" />)}
              </div>
            </section>
          </div>

          <section style={card}>
            <h2 style={h}>Missed calls · {d.missed_calls.total} ({d.missed_calls.office} in office time {hourLabel(d.office_hours.from)}–{hourLabel(d.office_hours.to)}, {d.missed_calls.after_hours} outside)</h2>
            {d.missed_calls.by_day.length === 0 ? <span style={{ color: t.textSecondary, fontSize: 13 }}>No missed calls.</span> : (
              <div style={{ overflowX: 'auto' }}>
                <div className="flex items-end gap-2" style={{ minHeight: 140, padding: '4px 2px 0' }}>
                  {d.missed_calls.by_day.map((x) => (
                    <div key={x.day} title={`${dayLabel(x.day)}: ${x.office} in office time, ${x.after} outside`} style={{ display: 'grid', justifyItems: 'center', gap: 4, minWidth: 34 }}>
                      <span style={{ fontSize: 11, fontWeight: 800, color: t.textPrimary }}>{x.office + x.after}</span>
                      <div style={{ width: 22, display: 'flex', flexDirection: 'column-reverse', height: 100 }}>
                        <span style={{ height: `${(x.office / dayMax) * 100}%`, background: '#dc2626', borderRadius: '0 0 4px 4px' }} />
                        <span style={{ height: `${(x.after / dayMax) * 100}%`, background: '#fca5a5', borderRadius: '4px 4px 0 0' }} />
                      </div>
                      <span style={{ fontSize: 10.5, color: t.textSecondary, whiteSpace: 'nowrap' }}>{dayLabel(x.day)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-4" style={{ fontSize: 12, color: t.textSecondary, marginTop: 8 }}>
                  <span><span style={{ display: 'inline-block', width: 10, height: 10, background: '#dc2626', borderRadius: 2, marginRight: 4 }} />Office time</span>
                  <span><span style={{ display: 'inline-block', width: 10, height: 10, background: '#fca5a5', borderRadius: 2, marginRight: 4 }} />Outside office time</span>
                </div>
              </div>
            )}
          </section>

          <section style={card}>
            <h2 style={h}>By employee</h2>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={th}>Employee</th><th style={th}>Calls answered</th><th style={th}>Calls missed</th>
                    <th style={th}>Remarks written</th><th style={th}>Active leads</th><th style={th}>Overdue follow-ups</th>
                  </tr>
                </thead>
                <tbody>
                  {d.employees.length === 0 ? (
                    <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: t.textSecondary }}>No activity.</td></tr>
                  ) : d.employees.map((e) => (
                    <tr key={e.id}>
                      <td style={{ ...td, fontWeight: 700 }}>{e.name}{e.employee_code ? <span style={{ color: t.textSecondary, fontWeight: 500 }}> · {e.employee_code}</span> : null}</td>
                      <td style={td}>{e.answered}</td>
                      <td style={{ ...td, color: e.missed ? '#dc2626' : t.textPrimary, fontWeight: e.missed ? 800 : 400 }}>{e.missed}</td>
                      <td style={td}>{e.remarks}</td>
                      <td style={td}>{e.active}</td>
                      <td style={{ ...td, color: e.overdue ? '#dc2626' : t.textPrimary, fontWeight: e.overdue ? 800 : 400 }}>{e.overdue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default LeadReportView;
