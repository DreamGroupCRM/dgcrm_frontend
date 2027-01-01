// ==========================================
// DREAM GROUP CRM - LEADS REPORT (V_32.0, client review 21 Dec)
// ==========================================
// The client's dashboard picture: KPI cards (with the change against the
// same number of days before), lead status donut, team performance,
// follow-up control center, call analytics, top lead sources, recent
// activity, overdue / due-today follow-ups, closed leads by reason and quick
// filters (period, team = a Sales Head and their people). Data: GET /leads/report (scope as the Leads
// page: Admin everyone, a Head their team, others themselves).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppDispatch } from '../../hooks';
import { setPageTitle } from '../../redux/slices/uiSlice';
import {
  MdCalendarMonth, MdGridView, MdViewList, MdClose, MdCallMade, MdCallReceived, MdFiberNew, MdHistory, MdLock, MdPhoneCallback, MdTimer,
  MdArrowBack, MdArrowDownward, MdArrowForward, MdArrowUpward, MdCall, MdCallMissed, MdCheckCircle, MdDownload,
  MdEventAvailable, MdEventBusy, MdEventNote, MdFilterAlt, MdGroups, MdInfo, MdNotificationsActive, MdPhoneInTalk,
  MdRefresh, MdSchedule, MdShoppingBag, MdTimeline, MdWarning, MdCampaign, MdBolt, MdPieChart, MdBarChart,
} from 'react-icons/md';
import { Cell, CartesianGrid, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import axiosInstance from '../../services/axiosConfig';
import { useAppearanceTokens } from '../../styles/appearanceTokens';
import { serverTodayYmd } from '../../utils/serverTime';
import { leadCode, sourceLabel } from '../../utils/leadCode';
import { DateRangeFilter } from './leadListBits';

interface Kpi { value: number; change: number | null }
interface CallRow { id: number; at: string; direction: string; duration_sec: number; employee: string | null; lead_id: number | null; lead: string | null; customer_id: number | null; customer: string | null; tag: 'new' | 'existing' | null; not_called_back?: boolean }
// 1 Jan 2027 (client) — the Calls table: Incoming / Outgoing, then one of their options.
type CallMode = 'incoming' | 'outgoing';
type CallPick = 'in_total' | 'in_existing' | 'in_new' | 'in_missed' | 'out_total' | 'out_follow_up' | 'out_missed';
const isInSide = (c: CallRow) => c.direction === 'incoming' || c.direction === 'missed' || c.direction === 'rejected';
const isMissed = (c: CallRow) => c.direction === 'missed' || c.direction === 'rejected';
const CALL_PICKS: Record<CallMode, { key: CallPick; label: string; match: (c: CallRow) => boolean }[]> = {
  incoming: [
    { key: 'in_total', label: 'Total Incoming Calls', match: isInSide },
    { key: 'in_existing', label: 'Existing Lead', match: (c) => isInSide(c) && c.tag === 'existing' },
    { key: 'in_new', label: 'New Lead', match: (c) => isInSide(c) && c.tag === 'new' },
    { key: 'in_missed', label: 'Missed Call', match: isMissed },
  ],
  outgoing: [
    { key: 'out_total', label: 'Total Outgoing Calls', match: (c) => c.direction === 'outgoing' },
    { key: 'out_follow_up', label: 'Follow-up Calls', match: (c) => c.direction === 'outgoing' && c.lead_id != null && c.tag === 'existing' },
    { key: 'out_missed', label: 'Missed Call', match: isMissed },
  ],
};
/** "01 Jan 2027" */
const dayYear = (ymdStr: string) => new Date(`${ymdStr}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
interface LeadReport {
  from: string; to: string; previous: { from: string; to: string }; office_hours: { from: number; to: number };
  kpis: { total_calls: Kpi; connected_calls: Kpi; missed_calls: Kpi; leads_added: Kpi; follow_ups_done: Kpi; bookings: Kpi };
  groups: { all: number; active: number; booked: number; inactive: number };
  stages: Record<string, number>;
  follow_ups: { overdue: number; today: number; upcoming: number; no_date: number };
  new_leads: { missed: number; incomplete: number };
  added: { total: number; manual: number; from_calls: number; by_source: { source: string; count: number }[] };
  missed_calls: { total: number; office: number; after_hours: number; by_day: { day: string; office: number; after: number }[] };
  calls_by_day: { day: string; total: number; connected: number; missed: number }[];
  employees: { id: number; name: string; employee_code: string | null; answered: number; missed: number; remarks: number; active: number; overdue: number; total_leads: number; visits: number; bookings: number; closure_pct: number; closed?: number; not_booked?: number; missed_office?: number; missed_after?: number }[];
  recent_activity: { at: string; employee: string | null; lead_id: number; lead: string | null; stage: string | null; text: string }[];
  pending: { lead_id: number; name: string; mobile: string | null; last_call: string | null; next_follow_up: string | null; assigned_to: string | null; status: 'overdue' | 'today' }[];
  closure: { total: number; by: { label: string; count: number }[]; not_interested?: { total: number; by: { label: string; count: number }[] }; not_booked?: { total: number; by: { label: string; count: number }[] } };
  /** V_32.0 (22 Dec) — Teams are Sales Heads with the people reporting to them; only the Leads team is listed. */
  teams: { id: number; name: string; members: number; total_leads: number; follow_ups: number; visits: number; bookings: number; closure_pct: number; closed?: number; not_booked?: number; missed_office?: number; missed_after?: number }[];
  /** 1 Jan 2027 (client) — Follow-up Control Center and leads added by hand. */
  follow_up_board?: { from: string | null; to: string | null; overdue: number; today: number; upcoming: number; by_employee: { employee_id: number; employee: string | null; overdue: number; today: number; upcoming: number }[] };
  manual_leads?: number;
  /** 1 Jan 2027 (client) — per employee and day: pending follow-ups, follow-ups done, missed calls. */
  follow_up_days?: { employee_id: number; day: string; pending: number; done: number; missed_office: number; missed_after: number; overdue?: number }[];
  /** 1 Jan 2027 (client) — who missed how many calls on which day. */
  missed_by_employee_day?: { employee_id: number; employee: string | null; day: string; office: number; after: number }[];
  team_options: { id: number; name: string }[];
  employee_options: { id: number; name: string; team_id: number | null }[];
  /** 26 Dec (client) — the period's calls (New / Existing), duplicates and the employee audit. */
  calls?: {
    list: CallRow[];
    new: number; existing: number; talk_sec: number; incoming: number; outgoing: number;
  };
  duplicates?: number;
  /** 1 Jan 2027 (client) — the Incoming / Outgoing Calls sections. */
  call_sections?: {
    incoming: { total: number; existing: number; new: number; new_incomplete: number; missed: number; missed_office: number; missed_after: number; personal: number; talk_sec: number };
    outgoing: { total: number; follow_up: number; missed: number; called_back?: number; not_called_back: number; talk_sec: number };
  };
  employee_audit?: { id: number; name: string; talked: number; incoming: number; outgoing: number; talk_sec: number; left_incomplete: number; missed: number; missed_open: number; remarks: number }[];
}
/** 1 Jan 2027 (client) — talk time as hours, minutes and seconds ("1h 05m 12s", "29m 35s", "45s"). */
const talkFull = (total: number) => {
  const h = Math.floor(total / 3600); const m = Math.floor((total % 3600) / 60); const sec = total % 60;
  const p2 = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}h ${p2(m)}m ${p2(sec)}s` : m > 0 ? `${m}m ${p2(sec)}s` : `${sec}s`;
};
const talkLabel = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const timeOf = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });

const STAGES: { key: string; label: string; color: string }[] = [
  { key: 'new', label: 'New Lead', color: '#3b82f6' }, { key: 'follow_up', label: 'Follow-up', color: '#f59e0b' },
  { key: 'site_visit', label: 'Site Visit', color: '#a855f7' }, { key: 'visited', label: 'Visited', color: '#14b8a6' },
  { key: 'booked', label: 'Booked', color: '#16a34a' }, { key: 'not_booked', label: 'Not Booked', color: '#ef4444' },
  { key: 'not_interested', label: 'Not Interested', color: '#94a3b8' },
];
const CLOSE_COLORS = ['#3b82f6', '#f97316', '#a855f7', '#ef4444', '#14b8a6', '#eab308', '#64748b', '#ec4899'];
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const dayLabel = (ymd: string) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '—');
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${Math.max(m, 1)} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} hr ago` : `${Math.round(h / 24)} days ago`;
};
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const LeadReportView: React.FC<{ basePath: string }> = ({ basePath }) => {
  const { t, accent, cssVars, isDark: isDarkTheme } = useAppearanceTokens();
  const navigate = useNavigate();
  // 1 Jan 2027 (client) — the strip at the top reads "Leads Report" here.
  const dispatch = useAppDispatch();
  useEffect(() => { dispatch(setPageTitle('Leads Report')); }, [dispatch]);
  const today = serverTodayYmd();
  // 26 Dec (client) — today's report by default.
  // 1 Jan 2027 (client) — by default the 1st of this month to today.
  const monthStart = `${today.slice(0, 8)}01`;
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [actEmp, setActEmp] = useState('');
  const [callMode, setCallMode] = useState<CallMode | null>(null);
  const [callPick, setCallPick] = useState<CallPick | null>(null);
  // 1 Jan 2027 (client) — the Calls table's own dates (only that table); null = the page's dates.
  const [callRange, setCallRange] = useState<{ key: 'custom'; from: string; to: string } | null>(null);
  const [callEmp, setCallEmp] = useState<string | null>(null);
  // 1 Jan 2027 (client) — Team Performance's own dates and employee (only that section).
  const [perfRange, setPerfRange] = useState<{ from: string; to: string } | null>(null);
  const [perfEmp, setPerfEmp] = useState<string | null>(null);
  const [perfData, setPerfData] = useState<LeadReport | null>(null);
  const [perfLoading, setPerfLoading] = useState(false);
  // 1 Jan 2027 (client) — Follow-up Control Center: grid / list, its own follow-up dates and employee.
  const [fuView, setFuView] = useState<'grid' | 'list'>('grid');
  const [fuRange, setFuRange] = useState<{ from: string; to: string } | null>(null);
  const [fuEmp, setFuEmp] = useState<string | null>(null);
  const [fuData, setFuData] = useState<LeadReport | null>(null);
  const [fuLoading, setFuLoading] = useState(false);
  const [fuCal, setFuCal] = useState<{ id: number; name: string } | null>(null);
  // 1 Jan 2027 (client) — Recent Activity's own dates and employee.
  const [actRange, setActRange] = useState<{ from: string; to: string } | null>(null);
  const [actData, setActData] = useState<LeadReport | null>(null);
  const [actLoading, setActLoading] = useState(false);
  const [callRows, setCallRows] = useState<CallRow[] | null>(null);
  const [callLoading, setCallLoading] = useState(false);
  const [team, setTeam] = useState('');
  const [emp, setEmp] = useState('');
  const [data, setData] = useState<LeadReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // 1 Jan 2027 (client) — a cleared date filter shows zeros, not the default
  // month: the server is asked for a day with no data. A section's range:
  // null = the page's dates, { from: '', to: '' } = cleared.
  const NO_DAY = '1900-01-01';
  const rng = (r: { from: string; to: string } | null) => {
    const a = r ? r.from || r.to : from || to; const b = r ? r.to || r.from : to || from;
    return { from: a || NO_DAY, to: b || NO_DAY };
  };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await axiosInstance.get('/leads/report', { params: { ...rng(null), team_id: team || undefined, employee_id: emp || undefined } });
      setData(res.data?.data ?? null);
    } catch (e: unknown) {
      setError((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Could not load the report.');
    } finally {
      setLoading(false);
    }
  }, [from, to, team, emp]);
  useEffect(() => { void load(); }, [load]);
  // The page's dates or employee changed: the Calls table follows them again.
  useEffect(() => { setCallRange(null); setCallEmp(null); setPerfRange(null); setPerfEmp(null); setFuRange(null); setFuEmp(null); }, [from, to, emp, team]);
  useEffect(() => {
    if (!actRange && !actEmp) { setActData(null); return; }
    let live = true;
    setActLoading(true);
    axiosInstance.get('/leads/report', { params: { ...rng(null), team_id: team || undefined, employee_id: emp || undefined, activity_employee_id: actEmp || undefined, act_from: actRange ? rng(actRange).from : undefined, act_to: actRange ? rng(actRange).to : undefined } })
      .then((res) => { if (live) setActData((res.data?.data as LeadReport | undefined) ?? null); })
      .catch(() => { if (live) setActData(null); })
      .finally(() => { if (live) setActLoading(false); });
    return () => { live = false; };
  }, [actRange, actEmp, from, to, team, emp]);
  useEffect(() => {
    if (!fuRange && fuEmp === null) { setFuData(null); return; }
    let live = true;
    setFuLoading(true);
    const e = fuEmp ?? emp;
    axiosInstance.get('/leads/report', { params: { ...rng(fuRange), team_id: team || undefined, employee_id: e || undefined, fu_from: fuRange ? rng(fuRange).from : undefined, fu_to: fuRange ? rng(fuRange).to : undefined } })
      .then((res) => { if (live) setFuData((res.data?.data as LeadReport | undefined) ?? null); })
      .catch(() => { if (live) setFuData(null); })
      .finally(() => { if (live) setFuLoading(false); });
    return () => { live = false; };
  }, [fuRange, fuEmp, from, to, team, emp]);
  useEffect(() => {
    if (!callRange && callEmp === null) { setCallRows(null); return; }
    let live = true;
    setCallLoading(true);
    const e = callEmp ?? emp;
    axiosInstance.get('/leads/report', { params: { ...rng(callRange), team_id: team || undefined, employee_id: e || undefined } })
      .then((res) => { if (live) setCallRows((res.data?.data as LeadReport | undefined)?.calls?.list ?? []); })
      .catch(() => { if (live) setCallRows([]); })
      .finally(() => { if (live) setCallLoading(false); });
    return () => { live = false; };
  }, [callRange, callEmp, from, to, team, emp]);
  useEffect(() => {
    if (!perfRange && perfEmp === null) { setPerfData(null); return; }
    let live = true;
    setPerfLoading(true);
    const e = perfEmp ?? emp;
    axiosInstance.get('/leads/report', { params: { ...rng(perfRange), team_id: team || undefined, employee_id: e || undefined } })
      .then((res) => { if (live) setPerfData((res.data?.data as LeadReport | undefined) ?? null); })
      .catch(() => { if (live) setPerfData(null); })
      .finally(() => { if (live) setPerfLoading(false); });
    return () => { live = false; };
  }, [perfRange, perfEmp, from, to, team, emp]);

  // Quick periods.
  const now = new Date(`${today}T00:00:00`);
  const periods = useMemo(() => ([
    { key: 'today', label: 'Today', from: today, to: today },
    { key: 'yesterday', label: 'Yesterday', from: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)) },
    { key: 'this', label: 'This Month', from: `${today.slice(0, 7)}-01`, to: today },
    { key: 'last', label: 'Last Month', from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) },
    { key: '3m', label: 'Last 3 Months', from: ymd(new Date(now.getFullYear(), now.getMonth() - 3, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ]), [today]);

  const exportCsv = () => {
    if (!data) return;
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const k = data.kpis;
    const lines = [
      ['Leads Report', `${data.from} to ${data.to}`].map(q).join(','), '',
      ['Total calls', 'Connected', 'Missed', 'Leads added', 'Follow-ups done', 'Bookings'].map(q).join(','),
      [k.total_calls.value, k.connected_calls.value, k.missed_calls.value, k.leads_added.value, k.follow_ups_done.value, k.bookings.value].map(q).join(','), '',
      ['Employee', 'Employee ID', 'Total leads', 'Follow-ups', 'Visits', 'Bookings', 'Closure %', 'Calls answered', 'Calls missed', 'Overdue'].map(q).join(','),
      ...data.employees.map((e) => [e.name, e.employee_code, e.total_leads, e.remarks, e.visits, e.bookings, e.closure_pct, e.answered, e.missed, e.overdue].map(q).join(',')),
    ];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' }));
    a.download = `Leads_Report_${data.from}_${data.to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const card: React.CSSProperties = { background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 14, padding: 16, minWidth: 0, boxShadow: '0 1px 3px rgba(15,23,42,0.05)' };
  // 1 Jan 2027 (client) — a coloured header bar for a section.
  const banner = (icon: React.ReactNode, text: string, color: string, bg: string, right?: React.ReactNode) => (
    <div className="lr-banner" style={{ background: isDarkTheme ? `${color}26` : bg, border: `1px solid ${color}40` }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 15, fontWeight: 900, color: isDarkTheme ? t.textPrimary : color, whiteSpace: 'nowrap' }}>
        <span style={{ display: 'flex' }}>{icon}</span>{text}
      </span>
      {right && <span className="lr-banner-right">{right}</span>}
    </div>
  );
  // 1 Jan 2027 (client) — every count as a badge, its % small and red.
  const cnt = (n: number | string, color = '#334155') => (
    <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 26, height: 20, padding: '0 7px', borderRadius: 999, fontSize: 11.5, fontWeight: 800, background: isDarkTheme ? `${color}33` : `${color}18`, color: isDarkTheme ? t.textPrimary : color, border: `1px solid ${color}40`, fontVariantNumeric: 'tabular-nums' }}>{n}</span>
  );
  // 1 Jan 2027 (client) — the % is small and red, a little to the right of the count and at its bottom.
  const pcr = (txt: string) => <span style={{ fontSize: 9.5, fontWeight: 800, color: '#dc2626', fontVariantNumeric: 'tabular-nums', minWidth: 32, textAlign: 'left', alignSelf: 'flex-end', lineHeight: 1, marginBottom: -3 }}>{txt}</span>;
  const title = (icon: React.ReactNode, text: string, right?: React.ReactNode) => (
    <div className="flex items-center gap-2" style={{ marginBottom: 12 }}>
      <span style={{ color: accent, display: 'flex' }}>{icon}</span>
      <span style={{ fontSize: 15, fontWeight: 800, color: t.textPrimary }}>{text}</span>
      {right && <span style={{ marginLeft: 'auto' }}>{right}</span>}
    </div>
  );
  const select: React.CSSProperties = { background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: t.inputText, fontSize: 12.5 };
  const d = data;

  const Kpi: React.FC<{ icon: React.ReactNode; label: string; kpi: Kpi; color: string; bg: string; downIsGood?: boolean }> = ({ icon, label, kpi, color, bg, downIsGood }) => {
    const ch = kpi.change;
    const good = ch == null ? null : downIsGood ? ch <= 0 : ch >= 0;
    return (
      <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px' }}>
        <span style={{ width: 46, height: 46, borderRadius: '50%', background: bg, color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{icon}</span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12.5, color: t.textSecondary, fontWeight: 600 }}>{label}</div>
          <div style={{ fontSize: 24, fontWeight: 900, color: t.textPrimary, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{kpi.value.toLocaleString('en-IN')}</div>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: good == null ? t.textSecondary : good ? '#16a34a' : '#dc2626', display: 'flex', alignItems: 'center', gap: 2 }}>
            {ch == null ? 'no earlier data' : <>{ch >= 0 ? <MdArrowUpward size={12} /> : <MdArrowDownward size={12} />}{Math.abs(ch)}%</>}
          </div>
        </div>
      </div>
    );
  };

  const Tile: React.FC<{ icon: React.ReactNode; label: string; value: number; color: string; bg: string; to: string }> = ({ icon, label, value, color, bg, to: link }) => (
    <button type="button" onClick={() => navigate(link)}
      style={{ background: bg, border: `1px solid ${color}55`, borderRadius: 12, padding: '14px 8px', display: 'grid', justifyItems: 'center', gap: 6, cursor: 'pointer', minWidth: 0 }}>
      <span style={{ color, display: 'flex' }}>{icon}</span>
      <span style={{ fontSize: 12.5, fontWeight: 800, color }}>{label}</span>
      <span style={{ fontSize: 28, fontWeight: 900, color, lineHeight: 1 }}>{value}</span>
      <span style={{ fontSize: 12, fontWeight: 700, color, display: 'flex', alignItems: 'center', gap: 2 }}>View <MdArrowForward size={13} /></span>
    </button>
  );

  const th: React.CSSProperties = { textAlign: 'left', padding: '8px 8px', fontSize: 12, color: t.textPrimary, fontWeight: 800, background: t.insetBg, whiteSpace: 'nowrap' };
  const td: React.CSSProperties = { padding: '8px 8px', fontSize: 13, borderTop: `1px solid ${t.divider}`, color: t.textPrimary, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
  const pill = (bg: string, fg: string, text: string) => <span style={{ background: bg, color: fg, borderRadius: 999, padding: '2px 9px', fontSize: 11.5, fontWeight: 800 }}>{text}</span>;

  const stageData = d ? STAGES.map((s) => ({ ...s, value: d.stages[s.key] ?? 0 })).filter((s) => s.value > 0) : [];
  const stageTotal = stageData.reduce((n, s) => n + s.value, 0);
  const sourceTotal = d ? Math.max(1, d.added.total) : 1;
  // 1 Jan 2027 (client) — Not Interested vs Not Booked in the ring; their reasons below.
  const closureData = d ? [{ name: 'Not Interested', value: d.closure.not_interested?.total ?? 0, color: '#ef4444' }, { name: 'Not Booked', value: d.closure.not_booked?.total ?? 0, color: '#f59e0b' }].filter((c) => c.value > 0) : [];
  const leadsLink = (due?: string, empId?: number) => `${basePath}${due ? `?due=${due}${empId ? `&emp=${empId}` : ''}` : ''}`;

  return (
    <div className="master-page" style={cssVars}>
      <style>{`
        .lr-row { display: grid; gap: 14px; }
        .lr-head { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; }
        .lr-head > :first-child { justify-self: start; }
        @media (max-width: 900px) { .lr-head { grid-template-columns: 1fr; } .lr-head > * { justify-self: stretch; } }
        .lr-pair { grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); align-items: start; }
        .lr-pair-fit { align-items: stretch; }
        .lr-pair-fit > .lr-callsec { display: flex; flex-direction: column; min-height: 0; }
        .lr-pair-fit > .lr-callsec .lr-calltable { flex: 1 1 0; min-height: 220px; max-height: none !important; }
        @media (max-width: 1280px) { .lr-pair-fit > .lr-callsec .lr-calltable { flex: none; max-height: 360px !important; } }
        .lr-acts { display: grid; max-height: 460px; overflow-y: auto; }
        .lr-subbadge { display: inline-flex; align-items: center; height: 24px; padding: 0 14px; border-radius: 999px; font-size: 12px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; }
        .lr-act-row { display: flex; align-items: center; gap: 8px; }
        .lr-act-remark { flex: 0 1 42%; min-width: 160px; margin-left: auto; padding: 4px 10px; border-radius: 999px; font-size: 12.5px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        @media (max-width: 900px) { .lr-act-row { flex-wrap: wrap; } .lr-act-remark { flex-basis: 100%; margin-left: 0; } }
        .lr-act { padding: 9px 2px; }
        .lr-callhead { display: flex; align-items: center; gap: 4px; margin-bottom: 8px; flex-wrap: nowrap; }
        @media (max-width: 1280px) { .lr-callhead { flex-wrap: wrap; } }
        .lr-calltable th, .lr-calltable td { font-size: 12px !important; padding: 6px 7px !important; }
        @media (max-width: 767px) { .lr-callhead { flex-wrap: wrap; } }
        @media (max-width: 1280px) { .lr-pair { grid-template-columns: minmax(0, 1fr); } }
        .lr-banner { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 8px 12px; border-radius: 10px; margin-bottom: 12px; }
        .lr-banner-right { margin-left: auto; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .lr-subhead { font-size: 11.5px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; margin: 2px 0 6px; }
        .lr-calls { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; align-items: stretch; }
        .lr-callbox { width: auto; min-width: 0; border-radius: 12px; padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; box-sizing: border-box; min-height: 108px; }
        .lr-callbox-name { display: flex; align-items: center; justify-content: center; text-align: center; font-size: 14.5px; font-weight: 800; line-height: 1.25; min-height: 18px; }
        .lr-callbox-time { flex: 1; display: flex; align-items: center; justify-content: center; text-align: center; font-size: 21px; font-weight: 900; font-variant-numeric: tabular-nums; }
        @media (max-width: 1100px) { .lr-calls { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
        @media (max-width: 767px) { .lr-calls { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        .lr-callbox-lines { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 5px; border-top: 1px dashed; padding-top: 6px; }
        .lr-kpis { grid-template-columns: repeat(6, minmax(0, 1fr)); }
        .lr-3 { grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr) minmax(0, 1fr); }
        .lr-2 { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
        .lr-glance { display: grid; gap: 8px; grid-template-columns: repeat(7, minmax(0, 1fr)); }
        @media (max-width: 1280px) { .lr-2 { grid-template-columns: minmax(0, 1fr); } .lr-glance { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
        @media (max-width: 767px) { .lr-glance { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        @media (max-width: 1280px) { .lr-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } .lr-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        @media (max-width: 767px) { .lr-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } .lr-3 { grid-template-columns: minmax(0, 1fr); } }
      `}</style>
      <div className="lr-head" style={{ marginBottom: 14 }}>
        <button type="button" onClick={() => navigate(basePath)} className="master-btn-primary" style={{ background: '#111827', color: '#fff', border: '1px solid #111827' }}>
          <MdArrowBack size={17} color="#fff" /> Go back
        </button>
        <div className="flex items-center gap-2 flex-wrap" style={{ justifyContent: 'center' }}>
        {/* 1 Jan 2027 (client) — two filters beside Go back: the dates (today by
            default, light blue) and All Employees; Export and Refresh at the right. */}
        <DateRangeFilter t={t} from={from} to={to} today={today} style={{ width: 230 }} align="left"
          buttonBg={isDarkTheme ? 'rgba(56,189,248,0.16)' : '#e0f2fe'} buttonBorder={isDarkTheme ? 'rgba(125,211,252,0.4)' : '#7dd3fc'}
          onChange={(f, tt) => { setFrom(f); setTo(tt); }} />
        <select value={emp} onChange={(e) => setEmp(e.target.value)} style={select} aria-label="Employee">
          <option value="">All Employees</option>
          {d?.employee_options.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        {(from !== monthStart || to !== today || emp || team) && (
          <button type="button" onClick={() => { setFrom(monthStart); setTo(today); setEmp(''); setTeam(''); }} title="Clear filters" aria-label="Clear filters" className="master-btn-icon"
            style={{ background: '#6b7280', border: '1px solid #6b7280', color: '#fff' }}>
            <MdClose size={18} />
          </button>
        )}
        </div>
        <div className="flex items-center gap-2" style={{ justifyContent: 'flex-end' }}>
        <button type="button" onClick={exportCsv} disabled={!d} className="master-btn-primary"><MdDownload size={17} /> Export Report</button>
        <button type="button" onClick={() => void load()} className="master-btn-icon" title="Refresh" aria-label="Refresh"
          style={{ background: 'var(--brand-gradient)', color: '#fff', border: 'none' }}><MdRefresh size={18} className={loading ? 'animate-spin' : ''} /></button>
      </div>
      </div>
      {error && <div role="alert" style={{ color: '#dc2626', fontWeight: 600, marginBottom: 12 }}>{error}</div>}
      {!d ? (
        <div style={{ padding: 40, textAlign: 'center', color: t.textSecondary }}>{loading ? 'Loading report…' : 'No data.'}</div>
      ) : (
        <div className="lr-row">
          {d.call_sections && (() => {
            const inc = d.call_sections.incoming; const out = d.call_sections.outgoing;
            const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 1000) / 10}%` : '0%');
            // 1 Jan 2027 (client) — every box the same width and height; the name (with its
            // icon) in the middle, the count at the left and the percent at the right, and
            // the talk time in the middle as hours, minutes and seconds.
            const sub = (label: string, value: number, color: string, hint?: string, fs = 10.5, inline = false) => (
              <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', alignItems: 'center', gap: 3, fontSize: fs, fontWeight: 700, color }}>
                <span style={{ lineHeight: 1.2, whiteSpace: 'nowrap' }}>{label}{hint && <span style={{ display: inline ? 'inline' : 'block', marginLeft: inline ? 3 : 0, fontSize: inline ? fs - 1.5 : fs - 0.5, fontWeight: 600, opacity: 0.85 }}>{hint}</span>}</span>
                <MdArrowForward size={12} aria-hidden="true" style={{ justifySelf: 'center' }} />
                <span style={{ justifySelf: 'end', fontVariantNumeric: 'tabular-nums' }}>{value}</span>
              </div>
            );
            // 1 Jan 2027 (client) — one background for all Incoming boxes, another for all Outgoing boxes.
            const TONE = { in: { bg: '#eff6ff', dark: 'rgba(37,99,235,0.14)', border: '#bfdbfe' }, out: { bg: '#fff7ed', dark: 'rgba(234,88,12,0.14)', border: '#fed7aa' } };
            const box = (o: { icon: React.ReactNode; label: string; value: React.ReactNode; pct?: string; pctTitle?: string; color: string; bg: string; lines?: React.ReactNode; time?: boolean }) => {
              const tone = o.bg === 'out' ? TONE.out : TONE.in;
              return (
              <div className="lr-callbox" style={{ background: isDarkTheme ? tone.dark : tone.bg, border: `1px solid ${tone.border}` }}>
                <div className="lr-callbox-name" style={{ color: o.color }}>
                  <span><span style={{ display: 'inline-flex', verticalAlign: -3, marginRight: 4 }}>{o.icon}</span>{o.label}</span>
                </div>
                {o.time ? (
                  <div className="lr-callbox-time" style={{ color: o.color }}>{o.value}</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'baseline', gap: 4 }}>
                    <span style={{ gridColumn: 2, fontSize: 30, fontWeight: 900, lineHeight: 1, color: o.color, fontVariantNumeric: 'tabular-nums' }}>{o.value}</span>
                    {o.pct != null && <span title={o.pctTitle} style={{ gridColumn: 3, justifySelf: 'end', fontSize: 11.5, fontWeight: 800, color: '#dc2626', fontVariantNumeric: 'tabular-nums' }}>{o.pct}</span>}
                  </div>
                )}
                {o.lines && <div className="lr-callbox-lines" style={{ borderTopColor: `${o.color}55` }}>{o.lines}</div>}
              </div>
              );
            };
            const head = (icon: React.ReactNode, text: string, color: string) => (
              <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 7, margin: '0 0 10px', padding: '5px 14px', borderRadius: 999, fontSize: 14.5, fontWeight: 900,
                background: isDarkTheme ? `${color}33` : `${color}14`, color: isDarkTheme ? t.textPrimary : color, border: `1px solid ${color}40` }}>
                <span style={{ display: 'flex' }}>{icon}</span>{text}
              </h2>
            );
            const office = d.office_hours;
            return (
              <>
                <section style={{ ...card, padding: 12 }} aria-label="Incoming calls">
                  {head(<MdCallReceived size={20} />, 'Incoming Calls', '#2563eb')}
                  <div className="lr-calls">
                    {box({ icon: <MdCall size={16} />, label: 'Total Incoming Calls', value: inc.total, pct: pct(inc.total, inc.total), color: '#2563eb', bg: 'in' })}
                    {box({ icon: <MdHistory size={16} />, label: 'Existing Lead', value: inc.existing, pct: pct(inc.existing, inc.total), color: '#0d9488', bg: 'in' })}
                    {box({ icon: <MdFiberNew size={16} />, label: 'New Lead', value: inc.new, pct: pct(inc.new, inc.total), color: '#4f46e5', bg: 'in',
                      lines: sub('Incomplete calls', inc.new_incomplete, '#b45309', undefined, 11.5) })}
                    {box({ icon: <MdCallMissed size={16} />, label: 'Missed Call', value: inc.missed, pct: pct(inc.missed, inc.total), color: '#dc2626', bg: 'in',
                      lines: <>{sub('Office hours', inc.missed_office, '#2563eb', `(${hourLabel(office.from)}–${hourLabel(office.to)})`, 11.5, true)}{sub('Non-office hours', inc.missed_after, '#dc2626', `(${hourLabel(office.to)}–${hourLabel(office.from)})`, 11.5, true)}</> })}
                    {box({ icon: <MdLock size={16} />, label: 'Personal Call', value: inc.personal, pct: pct(inc.personal, inc.total), color: '#64748b', bg: 'in' })}
                    {box({ icon: <MdTimer size={16} />, label: 'Incoming Call Talk Time', value: talkFull(inc.talk_sec), color: '#0f766e', bg: 'in', time: true })}
                  </div>
                </section>
                <section style={{ ...card, padding: 12 }} aria-label="Outgoing calls">
                  {head(<MdCallMade size={20} />, 'Outgoing Calls', '#ea580c')}
                  <div className="lr-calls">
                    {box({ icon: <MdCallMade size={16} />, label: 'Total Outgoing Calls', value: out.total, pct: pct(out.total, out.total), color: '#ea580c', bg: 'out' })}
                    {box({ icon: <MdPhoneCallback size={16} />, label: 'Follow-up Calls', value: out.follow_up, pct: pct(out.follow_up, out.total), color: '#7c3aed', bg: 'out' })}
                    {box({ icon: <MdCallMissed size={16} />, label: 'Missed Call', value: out.missed, pct: pct(out.not_called_back, out.missed), pctTitle: 'Share of missed calls not called back yet', color: '#dc2626', bg: 'out',
                      lines: <>{sub('Called back', out.called_back ?? Math.max(0, out.missed - out.not_called_back), '#15803d', undefined, 11.5)}{sub('Not called back', out.not_called_back, '#b91c1c', undefined, 11.5)}</> })}
                    {box({ icon: <MdTimer size={16} />, label: 'Outgoing Call Talk Time', value: talkFull(out.talk_sec), color: '#0f766e', bg: 'out', time: true })}
                  </div>
                </section>
              </>
            );
          })()}
          <div className="lr-row lr-pair lr-pair-fit">
            <section className="lr-callsec" style={card}>
              {(() => {
                const cr = callRange ?? { from, to };
                // The year once when both days are in the same year ("01 Nov – 31 Dec 2026").
                const label = !cr.from ? '' : cr.from === cr.to ? dayYear(cr.from) : cr.from.slice(0, 4) === cr.to.slice(0, 4) ? `${dayLabel(cr.from)} – ${dayYear(cr.to)}` : `${dayYear(cr.from)} – ${dayYear(cr.to)}`;
                const chip = (on: boolean, color = accent): React.CSSProperties => ({ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '5px 8px', borderRadius: 8, fontSize: 11.5, flexShrink: 0, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                  border: `1px solid ${on ? color : `${color}88`}`, background: on ? color : t.surfaceBg, color: on ? '#fff' : color });
                const modeColor = callMode === 'outgoing' ? '#ea580c' : '#2563eb';
                return (
                  <>
                    {/* 1 Jan 2027 (client) — one row: Calls → date at the left; dates, employee, Incoming, Outgoing at the right. */}
                    <div className="lr-callhead">
                      <h2 className="lr-banner" style={{ margin: 0, padding: '6px 10px', flexWrap: 'nowrap', flexShrink: 0, background: isDarkTheme ? 'rgba(37,99,235,0.18)' : '#dbeafe', border: '1px solid #2563eb40', fontSize: 14, fontWeight: 900, color: isDarkTheme ? t.textPrimary : '#1d4ed8', whiteSpace: 'nowrap', gap: 7 }}>
                        <span style={{ display: 'flex' }}><MdCall size={19} /></span> Calls <MdArrowForward size={16} aria-hidden="true" /> {label}
                      </h2>
                      <span style={{ flex: '1 1 8px' }} aria-hidden="true" />
                      <DateRangeFilter t={t} from={callRange ? callRange.from : from} to={callRange ? callRange.to : to} today={today} style={{ width: 140 }}
                        buttonBg={callRange ? (isDarkTheme ? 'rgba(56,189,248,0.16)' : '#e0f2fe') : undefined}
                        onChange={(f, tt) => { setCallRange({ key: 'custom', from: f || tt, to: tt || f }); }} />
                      <select value={callEmp ?? emp} onChange={(e) => setCallEmp(e.target.value)} style={{ ...select, width: 118 }} aria-label="Calls employee">
                        <option value="">All Employees</option>
                        {d.employee_options.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                      <button type="button" aria-pressed={callMode === 'incoming'} onClick={() => { setCallMode('incoming'); setCallPick('in_total'); }} style={chip(callMode === 'incoming', '#2563eb')}><MdCallReceived size={15} /> Incoming Call</button>
                      <button type="button" aria-pressed={callMode === 'outgoing'} onClick={() => { setCallMode('outgoing'); setCallPick('out_total'); }} style={chip(callMode === 'outgoing', '#ea580c')}><MdCallMade size={15} /> Outgoing Call</button>
                    </div>
                    {callMode && (
                      <div className="flex items-center gap-2 flex-wrap" style={{ marginBottom: 10, justifyContent: 'flex-end' }}>
                        {CALL_PICKS[callMode].map((o) => (
                          <button key={o.key} type="button" aria-pressed={callPick === o.key} onClick={() => setCallPick(o.key)} style={chip(callPick === o.key, modeColor)}>{o.label}</button>
                        ))}
                        <button type="button" onClick={() => { setCallMode(null); setCallPick(null); }} title="Remove the calls filter" aria-label="Remove the calls filter" className="master-btn-icon"
                          style={{ width: 30, height: 30, minWidth: 30, background: t.insetBg, border: `1px solid ${t.inputBorder}`, color: t.textPrimary }}><MdClose size={16} /></button>
                      </div>
                    )}
                  </>
                );
              })()}
              <div className="lr-calltable" style={{ overflow: 'auto', maxHeight: 300 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr><th style={th}>Time</th><th style={th}>Employee</th><th style={th}>Call</th><th style={th}>Lead / Customer</th><th style={th}>Tag</th></tr></thead>
                  <tbody>
                    {(() => {
                      const all = callRange || callEmp !== null ? (callRows ?? []) : (d.calls?.list ?? []);
                      const pick = callMode && callPick ? CALL_PICKS[callMode].find((o) => o.key === callPick) : null;
                      const rows = pick ? all.filter(pick.match) : all;
                      if ((callRange || callEmp !== null) && callLoading) return <tr><td colSpan={5} style={{ ...td, textAlign: 'center', color: t.textSecondary }}>Loading calls…</td></tr>;
                      if (!rows.length) return <tr><td colSpan={5} style={{ ...td, textAlign: 'center', color: t.textSecondary }}>No calls.</td></tr>;
                      return rows.map((c) => (
                        <tr key={c.id}>
                          <td style={td}>{timeOf(c.at)}</td>
                          <td style={td}>{c.employee ?? '—'}</td>
                          <td style={td}>{isMissed(c) ? <>{pill('#fee2e2', '#b91c1c', 'Missed')}{c.not_called_back && <span style={{ marginLeft: 6 }}>{pill('#fef3c7', '#92400e', 'Not called back')}</span>}</> : c.direction === 'outgoing' ? `Outgoing · ${c.duration_sec > 0 ? talkLabel(c.duration_sec) : 'not answered'}` : c.direction === 'incoming' ? `Incoming · ${talkLabel(c.duration_sec)}` : c.direction}</td>
                          <td style={{ ...td, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {c.lead_id ? <button type="button" onClick={() => navigate(`${basePath}/view/${c.lead_id}`)} style={{ background: 'none', border: 'none', padding: 0, color: accent, fontWeight: 700, cursor: 'pointer' }}>{c.lead ?? leadCode(c.lead_id)}</button>
                              : c.customer_id ? <span style={{ fontWeight: 700 }}>{c.customer ?? 'Customer'} <span style={{ color: t.textSecondary, fontWeight: 500 }}>(customer)</span></span> : '—'}
                          </td>
                          <td style={td}>{c.tag === 'new' ? pill('#dcfce7', '#166534', 'New') : c.tag === 'existing' ? pill('#dbeafe', '#1e40af', 'Existing') : '—'}</td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              </div>
            </section>
            <div className="lr-row" style={{ alignContent: 'start' }}>
            <section style={card}>
              {banner(<MdPieChart size={19} />, 'Lead Status Overview', '#4f46e5', '#eef2ff')}
              <div className="flex items-center gap-3 flex-wrap">
                <div style={{ width: 170, height: 170, position: 'relative', flexShrink: 0 }}>
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={stageData.length ? stageData : [{ key: 'none', label: 'None', value: 1, color: '#e2e8f0' }]} dataKey="value" nameKey="label" innerRadius={52} outerRadius={80} paddingAngle={1} stroke="none">
                        {(stageData.length ? stageData : [{ color: '#e2e8f0' }]).map((s, i) => <Cell key={i} fill={s.color} />)}
                      </Pie>
                      {stageData.length > 0 && <Tooltip />}
                    </PieChart>
                  </ResponsiveContainer>
                  <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', textAlign: 'center' }}>
                    <div><div style={{ fontSize: 24, fontWeight: 900, color: t.textPrimary }}>{d.groups.all}</div><div style={{ fontSize: 11, color: t.textSecondary }}>Total Leads</div></div>
                  </div>
                </div>
                <div style={{ display: 'grid', gap: 5, flex: 1, minWidth: 150 }}>
                  <div className="flex items-center gap-2" style={{ fontSize: 12.5, paddingBottom: 4, borderBottom: `1px dashed ${t.surfaceBorder}` }}>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', border: `2px solid ${t.textPrimary}`, boxSizing: 'border-box' }} />
                    <span style={{ color: t.textPrimary, flex: 1, fontWeight: 800 }}>All Leads</span>
                    {cnt(stageTotal, '#4338ca')}{pcr(stageTotal ? '100%' : '0%')}
                  </div>
                  {STAGES.map((s) => {
                    const v = d.stages[s.key] ?? 0;
                    return (
                      <div key={s.key} className="flex items-center gap-2" style={{ fontSize: 12.5 }}>
                        <span style={{ width: 9, height: 9, borderRadius: '50%', background: s.color }} />
                        <span style={{ color: t.textPrimary, flex: 1 }}>{s.label}</span>
                        {cnt(v, s.color)}{pcr(`${stageTotal ? ((v / stageTotal) * 100).toFixed(1) : '0.0'}%`)}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
            <section style={{ ...card, padding: 12 }}>
              {banner(<MdBarChart size={19} />, 'Closure Report', '#be123c', '#ffe4e6')}
              <div className="flex items-center gap-3 flex-wrap">
                <div style={{ width: 110, height: 110, position: 'relative', flexShrink: 0 }}>
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={closureData.length ? closureData : [{ name: 'None', value: 1, color: '#e2e8f0' }]} dataKey="value" nameKey="name" innerRadius={34} outerRadius={52} stroke="none">
                        {(closureData.length ? closureData : [{ color: '#e2e8f0' }]).map((c, i) => <Cell key={i} fill={c.color} />)}
                      </Pie>
                      {closureData.length > 0 && <Tooltip />}
                    </PieChart>
                  </ResponsiveContainer>
                  <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', textAlign: 'center' }}>
                    <div><div style={{ fontSize: 18, fontWeight: 900, color: t.textPrimary }}>{d.closure.total}</div><div style={{ fontSize: 11, color: t.textSecondary }}>Closed</div></div>
                  </div>
                </div>
                <div style={{ display: 'grid', gap: 8, flex: 1, minWidth: 190 }}>
                  {([['Not Interested', d.closure.not_interested, '#ef4444'], ['Not Booked', d.closure.not_booked, '#f59e0b']] as const).map(([title, g, color]) => (
                    <div key={title} style={{ display: 'grid', gap: 3 }}>
                      <div className="flex items-center gap-2" style={{ fontSize: 12.5, fontWeight: 800, color: t.textPrimary }}>
                        <span style={{ flex: 1 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', height: 22, padding: '0 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, background: isDarkTheme ? `${color}33` : `${color}18`, color: isDarkTheme ? t.textPrimary : color, border: `1px solid ${color}55` }}>{title}</span>
                        </span>
                        {cnt(g?.total ?? 0, color)}{pcr(`${d.closure.total ? Math.round(((g?.total ?? 0) / d.closure.total) * 100) : 0}%`)}
                      </div>
                      {(g?.by ?? []).map((r) => (
                        <div key={r.label} className="flex items-center gap-2" style={{ fontSize: 12, paddingLeft: 17, color: t.textSecondary }}>
                          <span style={{ flex: 1 }}>{r.label}</span>
                          {cnt(r.count, color)}{pcr(`${g && g.total ? Math.round((r.count / g.total) * 100) : 0}%`)}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </section>
            </div>
          </div>

          <div className="lr-row lr-pair">
            <section style={card}>
              {(() => {
                const p = perfData ?? d;
                const num = (n: number | undefined) => <span style={{ fontVariantNumeric: 'tabular-nums' }}>{n ?? 0}</span>;
                const missedCell = (n: number | undefined, bg: string, fg: string) => (n ? pill(bg, fg, String(n)) : '0');
                const oh = `${hourLabel(d.office_hours.from)}–${hourLabel(d.office_hours.to)}`;
                const noh = `${hourLabel(d.office_hours.to)}–${hourLabel(d.office_hours.from)}`;
                // 1 Jan 2027 (client) — Team Heads and Employees headers in different colours.
                const head = (first: string, hbg: string, hfg: string) => {
                  const th2: React.CSSProperties = { ...th, background: isDarkTheme ? `${hfg}33` : hbg, color: isDarkTheme ? t.textPrimary : hfg };
                  return (
                  <thead><tr>
                    <th style={th2}>{first}</th><th style={th2}>Total Leads</th><th style={th2}>Follow-ups</th><th style={th2}>Visits</th><th style={th2}>Bookings</th>
                    <th style={th2} title="Closed (Booked, Not Booked, Not Interested) out of the leads">Closure</th><th style={th2}>Not Booked</th>
                    <th style={{ ...th2, whiteSpace: 'normal', lineHeight: 1.25 }}>Missed · Office<br /><span style={{ fontWeight: 600 }}>({oh})</span></th><th style={{ ...th2, whiteSpace: 'normal', lineHeight: 1.25 }}>Missed · Non-office<br /><span style={{ fontWeight: 600 }}>({noh})</span></th>
                  </tr></thead>
                  );
                };
                return (
                  <>
                    {banner(<MdGroups size={19} />, 'Team Performance', '#0f766e', '#ccfbf1', (
                      <>
                        <DateRangeFilter t={t} from={perfRange ? perfRange.from : from} to={perfRange ? perfRange.to : to} today={today} style={{ width: 190 }}
                          buttonBg={perfRange ? (isDarkTheme ? 'rgba(56,189,248,0.16)' : '#e0f2fe') : undefined}
                          onChange={(f, tt) => setPerfRange({ from: f || tt, to: tt || f })} />
                        <select value={perfEmp ?? emp} onChange={(e) => setPerfEmp(e.target.value)} style={select} aria-label="Team Performance employee">
                          <option value="">All Employees</option>
                          {d.employee_options.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                      </>
                    ))}
                    {perfLoading && <div style={{ fontSize: 12, color: t.textSecondary, marginBottom: 6 }}>Loading…</div>}
                    <div style={{ display: 'flex', justifyContent: 'center', margin: '2px 0 8px' }}><span className="lr-subbadge" style={{ background: '#e0e7ff', color: '#3730a3', border: '1px solid #c7d2fe' }}>Team Heads</span></div>
                    <div style={{ overflowX: 'auto', marginBottom: 12 }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        {head('Team (Head)', '#e0e7ff', '#3730a3')}
                        <tbody>
                          {p.teams.length === 0 ? <tr><td colSpan={9} style={{ ...td, textAlign: 'center', color: t.textSecondary }}>No team.</td></tr>
                            : p.teams.map((x) => (
                              <tr key={x.id}>
                                <td style={{ ...td, fontWeight: 700 }}>{x.name} <span style={{ fontWeight: 500, color: t.textSecondary }}>· {x.members}</span></td>
                                <td style={td}>{num(x.total_leads)}</td><td style={td}>{num(x.follow_ups)}</td><td style={td}>{num(x.visits)}</td><td style={td}>{num(x.bookings)}</td>
                                <td style={td}><span className="inline-flex items-center gap-1">{num(x.closed)}{pcr(`${x.closure_pct}%`)}</span></td><td style={td}>{num(x.not_booked)}</td>
                                <td style={td}>{missedCell(x.missed_office, '#fee2e2', '#b91c1c')}</td><td style={td}>{missedCell(x.missed_after, '#ede9fe', '#6d28d9')}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'center', margin: '2px 0 8px' }}><span className="lr-subbadge" style={{ background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' }}>Employees</span></div>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        {head('Employee', '#fef3c7', '#92400e')}
                        <tbody>
                          {p.employees.length === 0 ? <tr><td colSpan={9} style={{ ...td, textAlign: 'center', color: t.textSecondary }}>No activity.</td></tr>
                            : p.employees.map((e) => (
                              <tr key={e.id}>
                                <td style={{ ...td, fontWeight: 700 }}>{e.name}</td>
                                <td style={td}>{num(e.total_leads)}</td><td style={td}>{num(e.remarks)}</td><td style={td}>{num(e.visits)}</td><td style={td}>{num(e.bookings)}</td>
                                <td style={td}><span className="inline-flex items-center gap-1">{num(e.closed)}{pcr(`${e.closure_pct}%`)}</span></td><td style={td}>{num(e.not_booked)}</td>
                                <td style={td}>{missedCell(e.missed_office, '#fee2e2', '#b91c1c')}</td><td style={td}>{missedCell(e.missed_after, '#ede9fe', '#6d28d9')}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()}
            </section>
            <div className="lr-row" style={{ alignContent: 'start' }}>
            <section style={card}>
              {(() => {
                const f = (fuData ?? d).follow_up_board;
                const sum = f ? f.overdue + f.today + f.upcoming : 0;
                const pc = (n: number) => `${sum ? Math.round((n / sum) * 1000) / 10 : 0}%`;
                const BOX: { key: 'today' | 'overdue' | 'upcoming'; label: string; icon: React.ReactNode; color: string; bg: string }[] = [
                  { key: 'today', label: 'Due Today', icon: <MdEventNote size={18} />, color: '#1d4ed8', bg: '#dbeafe' },
                  { key: 'overdue', label: 'Overdue', icon: <MdWarning size={18} />, color: '#dc2626', bg: '#fee2e2' },
                  { key: 'upcoming', label: 'Upcoming', icon: <MdSchedule size={18} />, color: '#047857', bg: '#d1fae5' },
                ];
                const viewBtn = (k: 'grid' | 'list', label: string, icon: React.ReactNode) => (
                  <button type="button" aria-pressed={fuView === k} onClick={() => setFuView(k)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 10px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', border: `1px solid ${fuView === k ? '#b45309' : t.inputBorder}`, background: fuView === k ? '#b45309' : t.surfaceBg, color: fuView === k ? '#fff' : t.textPrimary, borderRadius: k === 'grid' ? '8px 0 0 8px' : '0 8px 8px 0', marginLeft: k === 'list' ? -1 : 0 }}>{icon}{label}</button>
                );
                // 1 Jan 2027 (client) — the employee chosen in this section (or the page) limits the rows.
                const fuSel = fuEmp ?? emp;
                // Every employee is listed (zero when they have no follow-ups); "Not assigned" only under All Employees.
                const fuAll = !f ? [] : [
                  ...d.employee_options.map((x) => f.by_employee.find((r) => r.employee_id === Number(x.id)) ?? { employee_id: Number(x.id), employee: x.name, overdue: 0, today: 0, upcoming: 0 })
                    .map((r) => ({ ...r, employee: r.employee ?? d.employee_options.find((x) => Number(x.id) === r.employee_id)?.name ?? null })),
                  ...f.by_employee.filter((r) => !d.employee_options.some((x) => Number(x.id) === r.employee_id) && (r.overdue + r.today + r.upcoming) > 0),
                ];
                const fuRows = fuSel ? fuAll.filter((r) => String(r.employee_id) === String(fuSel)) : fuAll;
                const calBtn = (r: { employee_id: number; employee: string | null }) => r.employee_id > 0 && (
                  <button type="button" onClick={() => setFuCal({ id: r.employee_id, name: r.employee ?? '' })} title="Day by day" aria-label={`Day by day for ${r.employee ?? 'this employee'}`}
                    style={{ display: 'inline-flex', padding: 3, borderRadius: 6, border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: '#b45309', cursor: 'pointer' }}><MdCalendarMonth size={16} /></button>
                );
                return (
                  <>
                    {banner(<MdEventAvailable size={19} />, 'Follow-up Control Center', '#b45309', '#fef3c7')}
                    {/* 1 Jan 2027 (client) — dates, employee, then Grid / List at the right: one row, no background. */}
                    <div className="flex items-center gap-2" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
                        <DateRangeFilter t={t} from={fuRange ? fuRange.from : from} to={fuRange ? fuRange.to : to} today={today} style={{ width: 170 }}
                          buttonBg={fuRange ? (isDarkTheme ? 'rgba(56,189,248,0.16)' : '#e0f2fe') : undefined}
                          onChange={(a, b) => setFuRange({ from: a || b, to: b || a })} />
                        <select value={fuEmp ?? emp} onChange={(e) => setFuEmp(e.target.value)} style={{ ...select, width: 140 }} aria-label="Follow-up employee">
                          <option value="">All Employees</option>
                          {d.employee_options.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                        <span style={{ display: 'inline-flex', marginLeft: 'auto' }}>{viewBtn('grid', 'Grid', <MdGridView size={15} />)}{viewBtn('list', 'List', <MdViewList size={15} />)}</span>
                    </div>
                    {fuLoading && <div style={{ fontSize: 12, color: t.textSecondary, marginBottom: 6 }}>Loading…</div>}
                    {fuRange && fuRange.from && <div style={{ fontSize: 12, color: t.textSecondary, marginBottom: 8 }}>Follow-ups dated {fuRange.from === fuRange.to ? dayYear(fuRange.from) : `${dayYear(fuRange.from)} – ${dayYear(fuRange.to)}`}</div>}
                    {!f ? <div style={{ fontSize: 13, color: t.textSecondary }}>No data.</div> : fuView === 'grid' ? (
                      /* 1 Jan 2027 (client) — one card per employee (the chosen one, or all), each with the three boxes. */
                      <div style={{ display: 'grid', gap: 10, maxHeight: 420, overflowY: 'auto', paddingRight: 2 }}>
                        {fuRows.length === 0 ? <div style={{ fontSize: 13, color: t.textSecondary }}>No follow-ups.</div> : fuRows.map((r) => {
                          const rs = r.overdue + r.today + r.upcoming;
                          const rp = (n: number) => `${rs ? Math.round((n / rs) * 1000) / 10 : 0}%`;
                          return (
                            <div key={r.employee_id} style={{ border: `1px solid ${t.surfaceBorder}`, borderRadius: 12, padding: 8, display: 'grid', gap: 6 }}>
                              <span className="flex items-center gap-2" style={{ fontSize: 13.5, fontWeight: 800 }}>{r.employee ?? 'Not assigned'}{calBtn(r)}</span>
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                                {BOX.map((b) => (
                                  <button key={b.key} type="button" onClick={() => navigate(leadsLink(b.key, r.employee_id || undefined))} title="Open these leads"
                                    style={{ background: isDarkTheme ? `${b.color}22` : b.bg, border: `1px solid ${b.color}55`, borderRadius: 10, padding: '7px 6px', display: 'grid', justifyItems: 'center', gap: 4, cursor: 'pointer', minWidth: 0 }}>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: b.color, fontSize: 12.5, fontWeight: 800 }}>{b.icon}{b.label}</span>
                                    <span style={{ fontSize: 22, fontWeight: 900, lineHeight: 1, color: b.color, fontVariantNumeric: 'tabular-nums' }}>{r[b.key]}</span>
                                    <span style={{ justifySelf: 'end', fontSize: 10.5, fontWeight: 800, color: '#dc2626', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{rp(r[b.key])}</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div style={{ overflowX: 'auto', maxHeight: 320 }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                          <thead><tr><th style={th}>Employee</th>{BOX.map((b) => <th key={b.key} style={{ ...th, color: b.color }}>{b.label}</th>)}</tr></thead>
                          <tbody>
                            {fuRows.length === 0 ? <tr><td colSpan={4} style={{ ...td, textAlign: 'center', color: t.textSecondary }}>No follow-ups.</td></tr>
                              : fuRows.map((r) => (
                                <tr key={r.employee_id}>
                                  <td style={{ ...td, fontWeight: 700 }}>
                                    <span className="flex items-center gap-2">{r.employee ?? 'Not assigned'}{calBtn(r)}</span>
                                  </td>
                                  {BOX.map((b) => <td key={b.key} style={td}><span className="flex items-center gap-1">{cnt(r[b.key], b.color)}{pcr(pc(r[b.key]))}</span></td>)}
                                </tr>
                              ))}
                            {fuRows.length > 1 && (
                              <tr>
                                <td style={{ ...td, fontWeight: 900 }}>Total</td>
                                {BOX.map((b) => <td key={b.key} style={{ ...td, fontWeight: 900 }}><span className="flex items-center gap-1">{cnt(f[b.key], b.color)}{pcr(pc(f[b.key]))}</span></td>)}
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                );
              })()}
            </section>
            <section style={card}>
              {banner(<MdCampaign size={19} />, 'Top Lead Sources', '#7c3aed', '#ede9fe', <span style={{ fontSize: 12, color: t.textSecondary }}>{d.added.manual} walk-in · {d.added.from_calls} from calls</span>)}
              <div style={{ display: 'grid', gap: 10 }}>
                {d.added.by_source.length === 0 ? <span style={{ color: t.textSecondary, fontSize: 13 }}>No leads added.</span>
                  : [...d.added.by_source.filter((x) => String(x.source).toLowerCase().replace(/[^a-z]/g, '') !== 'walkin').slice(0, 7), { source: '__manual', count: d.added.manual }].map((s) => {
                    const pct = Math.round((s.count / sourceTotal) * 100);
                    return (
                      <div key={s.source} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 56px', alignItems: 'center', gap: 10, fontSize: 13 }}>
                        <span title={s.source === '__manual' ? 'Added by hand (Add Lead / CSV), not made by the Calls app' : undefined} style={{ color: t.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 400 }}>{s.source === '__manual' ? 'Walk-in' : sourceLabel(s.source) || s.source}</span>
                        <span style={{ height: 12, borderRadius: 6, background: t.insetBg, overflow: 'hidden' }}>
                          <span style={{ display: 'block', height: '100%', width: `${Math.max(3, pct)}%`, background: '#3b82f6', borderRadius: 6 }} />
                        </span>
                        <span style={{ display: 'grid', justifyItems: 'end', gap: 1 }}>{cnt(s.count, '#2563eb')}{pcr(`${pct}%`)}</span>
                      </div>
                    );
                  })}
              </div>
            </section>
            </div>
          </div>

            <section style={card}>
              {banner(<MdBolt size={19} />, 'Recent Activity', '#c2410c', '#ffedd5', (
                <>
                  <DateRangeFilter t={t} from={actRange ? actRange.from : from} to={actRange ? actRange.to : to} today={today} style={{ width: 230 }}
                    buttonBg={actRange ? (isDarkTheme ? 'rgba(56,189,248,0.16)' : '#e0f2fe') : undefined}
                    onChange={(a, b) => setActRange({ from: a || b, to: b || a })} />
                  <select value={actEmp} onChange={(e) => setActEmp(e.target.value)} aria-label="Recent activity employee" style={{ ...select, width: 170 }}>
                    <option value="">All Employees</option>
                    {d.employee_options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                  {actLoading && <span style={{ fontSize: 12, color: t.textSecondary }}>Loading…</span>}
                </>
              ))}
              {/* 1 Jan 2027 (client) — each entry: when (badge, then date and time), who → which lead,
                  the category change as badges, and the remark in its own box. */}
              <div className="lr-acts">
                {(actData ?? d).recent_activity.length === 0 ? <span style={{ color: t.textSecondary, fontSize: 13 }}>Nothing yet.</span>
                  : (actData ?? d).recent_activity.map((a, i) => {
                    const [fromSt, toSt] = (a.stage ?? '').split(/\s*→\s*/);
                    const closed = /Not Interested|Not Booked/.test(a.stage ?? '');
                    const stBadge = (txt: string, on: boolean) => (
                      <span style={{ display: 'inline-flex', alignItems: 'center', height: 20, padding: '0 8px', borderRadius: 6, fontSize: 11.5, fontWeight: 800, whiteSpace: 'nowrap',
                        background: on ? (closed ? '#fee2e2' : '#dcfce7') : t.insetBg, color: on ? (closed ? '#b91c1c' : '#166534') : t.textPrimary, border: `1px solid ${on ? (closed ? '#fecaca' : '#bbf7d0') : t.surfaceBorder}` }}>{txt}</span>
                    );
                    const dash = <span aria-hidden="true" style={{ color: t.textSecondary, fontWeight: 700 }}>-</span>;
                    return (
                      <div key={i} className="lr-act lr-act-row" style={{ borderBottom: `1px solid ${t.divider}` }}>
                        <div className="flex items-center gap-2 flex-wrap" style={{ fontSize: 12.5, minWidth: 0 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', height: 20, padding: '0 8px', borderRadius: 999, fontSize: 11.5, fontWeight: 800, background: '#ffedd5', color: '#9a3412', border: '1px solid #fed7aa', whiteSpace: 'nowrap' }}>{ago(a.at)}</span>
                          <span style={{ color: '#0369a1', fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{timeOf(a.at)}</span>
                          {dash}
                          <b style={{ color: t.textPrimary, whiteSpace: 'nowrap' }}>{a.employee ?? '—'}</b>
                          {dash}
                          <button type="button" onClick={() => navigate(`${basePath}/view/${a.lead_id}`)} style={{ background: 'none', border: 'none', padding: 0, color: accent, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{a.lead ?? leadCode(a.lead_id)}</button>
                          {a.stage && (toSt
                            ? <span className="flex items-center gap-1">{stBadge(fromSt, false)}<span aria-hidden="true" style={{ color: t.textSecondary }}>→</span>{stBadge(toSt, true)}</span>
                            : stBadge(a.stage, true))}
                        </div>
                        {a.text && (
                          <div className="lr-act-remark" title={a.text} style={{ background: isDarkTheme ? 'rgba(14,165,233,0.12)' : '#f0f9ff', border: '1px solid #bae6fd', color: t.textPrimary }}><b>Remark</b> - {a.text}</div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </section>
        </div>
      )}
      {/* 1 Jan 2027 (client) — Follow-up Control Center: one employee, day by day,
          for the section's dates: calls missed that day and follow-ups left
          overdue at the end of that day. Calendar only — no totals, no filters. */}
      {fuCal && (() => {
        const range = fuRange ?? { from, to };
        const rows = ((fuData ?? d)?.follow_up_days ?? []).filter((x) => x.employee_id === fuCal.id);
        const by = new Map(rows.map((x) => [x.day, x]));
        const start = new Date(`${range.from}T00:00:00`); const endD = new Date(`${range.to}T00:00:00`);
        const days: string[] = [];
        for (let dt = new Date(start); dt <= endD && days.length < 93; dt.setDate(dt.getDate() + 1)) days.push(ymd(dt));
        const lead = (start.getDay() + 6) % 7; // Monday first
        const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const full = (dd: string) => `${Number(dd.slice(8))} ${MON[Number(dd.slice(5, 7)) - 1]} ${dd.slice(0, 4)}`;
        const dk = isDarkTheme;
        // Plain text (no badge): "Calls Missed - 3", wraps inside the day box.
        const line = (label: string, n: number, fg: string) => (
          <span style={{ fontSize: 10.5, fontWeight: 800, color: fg, lineHeight: 1.25, whiteSpace: 'nowrap' }}>
            {label} - <span style={{ fontVariantNumeric: 'tabular-nums' }}>{n}</span>
          </span>
        );
        return (
          <div className="fixed inset-0 flex items-center justify-center" style={{ zIndex: 1300, background: 'rgba(15,23,42,0.45)', padding: 12 }} >
            <div role="dialog" aria-modal="true" aria-label={`Day by day: ${fuCal.name}`}
              style={{ width: 'min(800px, 100%)', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto', background: t.surfaceBg, color: t.textPrimary, borderRadius: 16, boxShadow: '0 24px 64px rgba(15,23,42,0.3)', display: 'grid' }}>
              <div className="flex items-center gap-2 flex-wrap" style={{ padding: '12px 14px', background: 'linear-gradient(90deg, #b45309, #d97706)', color: '#fff', borderRadius: '16px 16px 0 0' }}>
                <MdCalendarMonth size={22} />
                <b style={{ fontSize: 16 }}>{fuCal.name}</b>
                <span style={{ fontSize: 12.5, fontWeight: 800, padding: '3px 10px', borderRadius: 999, background: '#fff', color: '#b45309' }}>
                  {range.from === range.to ? full(range.from) : `${full(range.from)} – ${full(range.to)}`}
                </span>
                <button type="button" onClick={() => setFuCal(null)} aria-label="Close" style={{ marginLeft: 'auto', width: 30, height: 30, display: 'grid', placeItems: 'center', borderRadius: 8, border: '1px solid rgba(255,255,255,0.6)', background: 'rgba(255,255,255,0.18)', color: '#fff', cursor: 'pointer' }}><MdClose size={17} /></button>
              </div>
              <div style={{ padding: 12, display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w, i) => (
                  <div key={w} style={{ textAlign: 'center', fontSize: 11.5, fontWeight: 800, padding: '4px 0', borderRadius: 6,
                    background: i >= 5 ? (dk ? 'rgba(244,63,94,0.18)' : '#ffe4e6') : (dk ? 'rgba(99,102,241,0.2)' : '#e0e7ff'), color: i >= 5 ? (dk ? '#fda4af' : '#be123c') : (dk ? '#a5b4fc' : '#3730a3') }}>{w}</div>
                ))}
                {Array.from({ length: lead }, (_, i) => <div key={`pad${i}`} />)}
                {days.map((day) => {
                  const x = by.get(day);
                  const missed = x?.missed_office ?? 0; // office hours only (client, 1 Jan 2027)
                  const over = x?.overdue ?? 0;
                  const wk = new Date(`${day}T00:00:00`).getDay(); const weekend = wk === 0 || wk === 6;
                  const isToday = day === today;
                  const bg = over || missed ? (dk ? 'rgba(251,191,36,0.08)' : '#fffbeb') : (weekend ? (dk ? 'rgba(244,63,94,0.06)' : '#fff5f7') : t.insetBg);
                  return (
                    <div key={day} style={{ minHeight: 54, borderRadius: 9, padding: '5px', display: 'grid', alignContent: 'start', gap: 3, minWidth: 0, overflow: 'hidden',
                      border: `${isToday ? 2 : 1}px solid ${isToday ? '#2563eb' : over || missed ? (dk ? 'rgba(251,191,36,0.35)' : '#fde68a') : t.surfaceBorder}`, background: bg }}>
                      <span style={{ justifySelf: 'start', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 999, whiteSpace: 'nowrap',
                        background: isToday ? '#2563eb' : weekend ? (dk ? 'rgba(244,63,94,0.22)' : '#ffe4e6') : (dk ? 'rgba(99,102,241,0.22)' : '#e0e7ff'),
                        color: isToday ? '#fff' : weekend ? (dk ? '#fda4af' : '#be123c') : (dk ? '#c7d2fe' : '#3730a3') }}>{full(day)}</span>
                      {missed > 0 && line('Calls Missed', missed, dk ? '#fdba74' : '#c2410c')}
                      {over > 0 && line('Overdue', over, dk ? '#fca5a5' : '#b91c1c')}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default LeadReportView;
