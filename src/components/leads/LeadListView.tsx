// src/components/leads/LeadListView.tsx
// Shared Leads list — used by both the Admin (full company view, employee
// filter, CSV import) and Employee (auto-scoped to own assigned leads by
// the backend, see leads.service.ts's resolveEmployeeScope) portals.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useListPageState, useOnChange } from '../../hooks/useListPageState';
import { useNavigate } from 'react-router-dom';
import { toast } from '@/utils/toast';
import {
  MdAdd, MdDownload, MdUpload, MdRefresh, MdSearch, MdContentCopy, MdClose, MdPhoneDisabled, MdMergeType,
  MdToday, MdViewList, MdViewKanban, MdCallMissed,
} from 'react-icons/md';

import { useAppDispatch } from '../../hooks';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { setPageTitle } from '../../redux/slices/uiSlice';
import { useAppearanceTokens } from '../../styles/appearanceTokens';
import {
  fetchLeadList, fetchLeadStatusCounts, deleteLead, exportLeadsCSV, importLeadsCSV, fetchLeadSummary, LeadSummary,
} from '../../services/leadService';
import { FetchEmployeeDetails } from '../../services/employeeDetailsService';
import { Lead, LeadStatus, LEAD_STATUSES, LEAD_STATUS_LABELS } from '../../types/index';
import { LeadStage, STAGE_HINTS, STAGE_LABELS, STAGE_STATUSES, STAGE_TABS } from '../../utils/leadStages';
import DateInput from '../common/DateInput';
import { formatDate, showAlert } from '../../utils';
import MasterIconButtons from '../../components/masters/MasterIconButtons';
import SortableTh, { SortDir } from '../../components/masters/SortableTh';
import LeadStageSelect from './LeadStageSelect';
import LeadTodayPanel, { todayCount } from './LeadTodayPanel';
import LeadPipelineBoard from './LeadPipelineBoard';
import { fetchTodayWork, TodayWork, fetchMissedCalls, MissedCallLead } from '../../services/leadService';
import LeadMissedCallsPanel from './LeadMissedCallsPanel';
import AppDownloadButton from './AppDownloadButton';
import { usePendingRequests, usePendingDeletes, RequestReviewModal, RequestTag, PendingRequestsList, reviewFormPath } from '../approvals/RequestReview';
import { ChangeRequestRow } from '../../services/changeRequestsService';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const ACTION_COL_WIDTH = 72;

type SortKey = 'name' | 'mobile_number' | 'status' | 'category' | 'budget' | 'created_at';

interface LeadListViewProps {
  portal: 'admin' | 'employee';
  basePath: string; // e.g. '/admin/crm/leads' or '/employee/leads'
}

const CATEGORY_OPTIONS = ['hot', 'warm', 'cold'];

// V_31.0 (client review) — the 13 statuses grouped into the client's 7
// stages (utils/leadStages.ts); one tab per stage, and the Status dropdown
// narrows to one status inside it.
type StageKey = 'all' | LeadStage;
const STAGES: { key: StageKey; label: string; hint?: string; statuses: LeadStatus[] }[] = [
  { key: 'all', label: 'All', statuses: [] },
  ...STAGE_TABS.map((k) => ({ key: k as StageKey, label: STAGE_LABELS[k], hint: STAGE_HINTS[k], statuses: STAGE_STATUSES[k] })),
];
const SOURCE_COLORS: Record<string, string> = {
  instagram: '#c13584', facebook: '#1877f2', website: '#0284c7', 'walk-in': '#64748b', walkin: '#64748b',
  'channel partner': '#a16207', call: '#0f766e', 'phone call': '#0f766e', 'call app': '#0f766e',
};
const sourceColor = (s?: string | null) => SOURCE_COLORS[String(s ?? '').trim().toLowerCase()] ?? '#475569';
const sourceIcon = (s?: string | null) => {
  const v = String(s ?? '').trim();
  if (!v) return '—';
  const words = v.split(/[\s-]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : v.slice(0, 2)).toUpperCase();
};
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const formatNext = (iso?: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
};

const LeadListView: React.FC<LeadListViewProps> = ({ portal, basePath }) => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { isDark, t, accent, cssVars, duplicateIcon } = useAppearanceTokens();
  const isAdmin = portal === 'admin';

  useEffect(() => { dispatch(setPageTitle('Leads')); }, [dispatch]);

  // V_26.0 — Admin approves lead add / edit / delete requests here.
  const pending = usePendingRequests('lead', isAdmin);
  const pendingDeletes = usePendingDeletes('lead', isAdmin);
  const [showRequests, setShowRequests] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('approvals') === '1'; } catch { return false; }
  });
  const [reviewRow, setReviewRow] = useState<ChangeRequestRow | null>(null);
  // Add / edit requests open in the real form; the rest in the review popup.
  const openReview = (r: ChangeRequestRow) => { const to = reviewFormPath(r); if (to) navigate(to); else setReviewRow(r); };
  const waitingCount = pending.rows.length + pendingDeletes.rows.length;

  const [allLeads, setAllLeads] = useState<Lead[]>([]);
  const [statusCounts, setStatusCounts] = useState<Partial<Record<LeadStatus, number>>>({});
  const [duplicateCount, setDuplicateCount] = useState(0);
  // Also drives the "All" pill's count — matches the pre-migration behavior,
  // where the same fetch's total already fed both the pill and (via the
  // capped-1000 row count) pagination, so this stays scoped to whatever
  // non-status filters (search/category/employee) are currently active.
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  // Debounced so typing a search term doesn't fire a real backend request
  // on every keystroke.
  const debouncedSearch = useDebouncedValue(search, 400);
  const [statusFilter, setStatusFilter] = useState<LeadStatus | 'all' | 'duplicate' | 'no_recent_call'>('all');
  const [stage, setStage] = useState<StageKey>('all');
  const [summary, setSummary] = useState<LeadSummary | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [employeeOptions, setEmployeeOptions] = useState<{ id: string; name: string }[]>([]);
  // V_31.0 (client review) — Source and created-date filters, as on the old Leads screen.
  const [sourceFilter, setSourceFilter] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');

  // Item 8 (V_23.0) — statusFilter already has its own "All" pill to reset
  // it; search/categoryFilter/employeeFilter had no equivalent, so there was
  // no single control to clear all of them together.
  const anyFilterApplied = !!search || !!categoryFilter || !!employeeFilter || !!sourceFilter || !!createdFrom || !!createdTo || statusFilter !== 'all' || stage !== 'all';
  const clearAllFilters = () => {
    setSearch(''); setCategoryFilter(''); setEmployeeFilter(''); setSourceFilter(''); setCreatedFrom(''); setCreatedTo(''); setStatusFilter('all'); setStage('all');
  };
  const pickStage = (k: StageKey) => { setStage(k); setStatusFilter('all'); };
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useListPageState('page', 1);
  const [limit, setLimit] = useListPageState('limit', 20);
  const [sortKey, setSortKey] = useState<SortKey>('created_at');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [importing, setImporting] = useState(false);
  // V_31.0 — list or pipeline view (remembered per browser), and "Today's work".
  const [view, setView] = useState<'list' | 'pipeline'>(() => {
    try { return localStorage.getItem('leads.view') === 'pipeline' ? 'pipeline' : 'list'; } catch { return 'list'; }
  });
  const pickView = (v: 'list' | 'pipeline') => { setView(v); try { localStorage.setItem('leads.view', v); } catch { /* private mode */ } };
  const [showToday, setShowToday] = useState(false);
  const [today, setToday] = useState<TodayWork | null>(null);
  const [todayLoading, setTodayLoading] = useState(false);
  const loadToday = useCallback(async () => {
    setTodayLoading(true);
    try { setToday(await fetchTodayWork(isAdmin ? (employeeFilter || undefined) : undefined)); } catch { setToday(null); } finally { setTodayLoading(false); }
  }, [isAdmin, employeeFilter]);
  useEffect(() => { void loadToday(); }, [loadToday]);
  // V_31.0 (client review) — missed calls not returned yet.
  const [showMissed, setShowMissed] = useState(false);
  const [missed, setMissed] = useState<MissedCallLead[]>([]);
  const [missedLoading, setMissedLoading] = useState(false);
  const loadMissed = useCallback(async () => {
    setMissedLoading(true);
    try { setMissed(await fetchMissedCalls(isAdmin ? (employeeFilter || undefined) : undefined)); } catch { setMissed([]); } finally { setMissedLoading(false); }
  }, [isAdmin, employeeFilter]);
  useEffect(() => { void loadMissed(); }, [loadMissed]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    try {
      const listFilters = {
        search: debouncedSearch.trim() || undefined,
        category: categoryFilter || undefined,
        source: sourceFilter || undefined,
        created_from: createdFrom || undefined,
        created_to: createdTo || undefined,
        status: statusFilter !== 'all' && statusFilter !== 'duplicate' && statusFilter !== 'no_recent_call' ? statusFilter
          : statusFilter === 'all' && stage !== 'all' ? STAGES.find((s) => s.key === stage)!.statuses.join(',') : undefined,
      };
      const [listRes, countsRes] = await Promise.all([
        fetchLeadList(page, limit, {
          ...listFilters,
          employee_id: isAdmin ? (employeeFilter || undefined) : undefined,
          is_duplicate: statusFilter === 'duplicate' ? true : undefined,
          no_recent_call: statusFilter === 'no_recent_call' ? true : undefined,
          sort: sortKey,
          sort_dir: sortDir,
        }),
        fetchLeadStatusCounts(),
      ]);
      // The summary is extra: if it fails the list still shows.
      // V_31.0 (client review) — the side panel counts the leads the list shows.
      fetchLeadSummary(isAdmin ? (employeeFilter || undefined) : undefined, listFilters).then(setSummary).catch(() => setSummary(null));
      if (listRes.success) {
        setAllLeads(listRes.rows ?? []);
        setTotal(listRes.total ?? 0);
      } else {
        toast.error('Failed to fetch leads');
      }
      if (countsRes.success) {
        setStatusCounts(countsRes.data ?? {});
        setDuplicateCount(countsRes.duplicateCount ?? 0);
      }
    } catch {
      toast.error('Failed to fetch leads. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [page, limit, debouncedSearch, categoryFilter, employeeFilter, sourceFilter, createdFrom, createdTo, statusFilter, stage, sortKey, sortDir, isAdmin]);

  useEffect(() => { fetchLeads(); }, [fetchLeads]);
  useOnChange(() => setPage(1), [debouncedSearch, categoryFilter, employeeFilter, sourceFilter, createdFrom, createdTo, statusFilter, stage]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  // Employee filter dropdown — admin only.
  useEffect(() => {
    if (!isAdmin) return;
    FetchEmployeeDetails(1, 500, undefined, true)
      .then((res) => { if (res.success) setEmployeeOptions(res.rows.map((e) => ({ id: e.id, name: `${e.first_name} ${e.last_name}`.trim() }))); })
      .catch(() => { /* dropdown staying empty is a harmless degrade */ });
  }, [isAdmin]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const pageRows = allLeads;

  const pageBtns = () => {
    const start = Math.max(1, Math.min(safePage - 2, totalPages - 4));
    const end = Math.min(totalPages, start + 4);
    const arr: number[] = [];
    for (let i = start; i <= end; i++) arr.push(i);
    return arr;
  };

  // V_21.0 — Lead delete now follows the same pending-delete pattern as
  // Product/Supplier/etc (see leads.service.ts's remove() in dgcrm_backend):
  // admin/superadmin still delete immediately, anyone else's delete is
  // flagged pending_delete for admin review on the Pending Approvals page
  // instead. Both outcomes are real deletes from this page's point of
  // view (the lead disappears from the list either way), so the
  // confirmation dialog and success toast are worded generically and the
  // actual outcome ("Lead deleted" vs "submitted for admin approval")
  // comes straight from the backend's own response message.
  const handleDelete = async (lead: Lead) => {
    const result = await showAlert.confirm(`Delete "${lead.name}"?`, 'Delete Lead?');
    if (!result.isConfirmed) return;
    try {
      const res = await deleteLead(lead.id);
      toast.success(res.message || 'Lead deleted.');
      fetchLeads();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to delete lead.');
    }
  };

  const handleExport = async () => {
    try {
      await exportLeadsCSV();
    } catch {
      toast.error('Failed to export leads.');
    }
  };

  const handleImportClick = () => fileInputRef.current?.click();
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const res = await importLeadsCSV(file);
      toast.success(res.message || `Import complete: ${res.success_count} succeeded, ${res.failed_count} failed`);
      fetchLeads();
    } catch {
      toast.error('Failed to import CSV.');
    } finally {
      setImporting(false);
    }
  };

  const pillStyle = (active: boolean): React.CSSProperties => ({
    display: 'inline-flex', alignItems: 'center', gap: 6,
    padding: '6px 12px', borderRadius: 20, fontSize: 11.5, fontWeight: 600,
    cursor: 'pointer', whiteSpace: 'nowrap', border: `1px solid ${active ? accent : t.surfaceBorder}`,
    background: active ? accent : t.insetBg, color: active ? '#fff' : t.textPrimary,
  });

  return (
    // cssVars (from useAppearanceTokens) are set here, on this page's own
    // root element only — CSS custom properties cascade to descendants,
    // so .master-btn-primary / .master-search-box-accent / .master-table
    // (all shared classes used by every other list page too) pick up the
    // selected appearance ONLY inside this subtree. No other page sets
    // these variables, so they keep resolving to master.css's unchanged
    // :root-fallback defaults — i.e. today's exact look.
    <div className="master-page" style={cssVars}>
      {/* V_31.0 (client review) — Option D: title, cards, lead journey,
          stage tabs; the list with leads by source / needs attention. */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 800, color: t.textPrimary }}>Leads</div>
          <div style={{ fontSize: 12, color: t.textSecondary }}>Every call from the Lead app becomes a lead — assigned, followed up, closed.</div>
        </div>
        <div className="master-actions" style={{ flexWrap: 'wrap' }}>
          <div className="master-search-box master-search-box-accent" style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, minWidth: 240 }}>
            <MdSearch size={18} style={{ color: t.textPrimary, flexShrink: 0 }} />
            <input
              type="text"
              placeholder="Search by name, mobile, or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="master-search-input"
              style={{ color: t.inputText }}
            />
          </div>
          <button type="button" onClick={() => setShowToday((v) => !v)} aria-pressed={showToday} className="master-btn-primary"
            title="Follow-ups due, missed calls to return and site visits today"
            style={showToday ? undefined : { background: t.surfaceBg, color: accent, border: `1px solid ${accent}` }}>
            <MdToday size={17} /> Today's work
            {todayCount(today) > 0 && <span style={{ background: '#DC2626', color: '#fff', borderRadius: 999, padding: '0 7px', fontSize: 11, fontWeight: 800, marginLeft: 2 }}>{todayCount(today)}</span>}
          </button>
          <button type="button" onClick={() => setShowMissed((v) => !v)} aria-pressed={showMissed} className="master-btn-primary"
            title="Leads with missed calls not returned yet"
            style={showMissed ? { background: '#c2410c', border: '1px solid #c2410c' } : { background: t.surfaceBg, color: '#c2410c', border: '1px solid #c2410c' }}>
            <MdCallMissed size={17} /> Missed calls
            {missed.length > 0 && <span style={{ background: showMissed ? '#fff' : '#c2410c', color: showMissed ? '#c2410c' : '#fff', borderRadius: 999, padding: '0 7px', fontSize: 11, fontWeight: 800, marginLeft: 2 }}>{missed.length}</span>}
          </button>
          <AppDownloadButton t={t} accent={accent} />
          <button type="button" onClick={() => navigate(`${basePath}/add`)} className="master-btn-primary">
            <MdAdd size={18} /> Add Lead
          </button>
          {isAdmin && (
            <>
              <button type="button" onClick={handleImportClick} title="Import CSV" disabled={importing} className="master-btn-icon"
                style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
                <MdUpload size={18} className={importing ? 'animate-spin' : ''} />
              </button>
              <input ref={fileInputRef} type="file" accept=".csv" onChange={handleImportFile} style={{ display: 'none' }} />
            </>
          )}
          {/* V_25.0 — Export CSV is Admin-only (refused server-side too). */}
          {isAdmin && (
          <button type="button" onClick={handleExport} title="Export CSV" className="master-btn-icon"
            style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
            <MdDownload size={18} />
          </button>
          )}
          <button type="button" onClick={() => { void fetchLeads(); void loadMissed(); void loadToday(); }} title="Refresh" className="master-btn-icon"
            style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
            <MdRefresh size={18} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* V_31.0 (client review) — the count cards and "Lead journey" are gone: the stage tabs carry the counts. */}
      {showMissed && <LeadMissedCallsPanel t={t} rows={missed} loading={missedLoading} onOpen={(id) => navigate(`${basePath}/view/${id}`)} />}
      {showToday && <LeadTodayPanel t={t} accent={accent} work={today} loading={todayLoading} onOpen={(id) => navigate(`${basePath}/view/${id}`)} />}

      {/* ── Stage tabs + filters ─────────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '0 0 12px' }}>
        {view === 'list' && STAGES.map((st) => {
          const count = st.key === 'all' ? null : st.statuses.reduce((n, x) => n + (statusCounts[x] ?? 0), 0);
          return (
            <button type="button" key={st.key} style={{ ...pillStyle(stage === st.key && statusFilter === 'all'), border: undefined, borderWidth: 1, borderStyle: 'solid', borderColor: stage === st.key && statusFilter === 'all' ? accent : t.surfaceBorder }} onClick={() => pickStage(st.key)}>
              <span title={st.hint}>{st.label}</span> {count != null && <span style={{ opacity: 0.75 }}>({count})</span>}
              {st.key === 'all' && stage === 'all' && statusFilter === 'all' && <span style={{ opacity: 0.75 }}>({total})</span>}
            </button>
          );
        })}
        <span style={{ flex: 1 }} />
        {/* V_31.0 — list or pipeline. */}
        <div role="group" aria-label="View" className="flex" style={{ border: `1px solid ${t.inputBorder}`, borderRadius: 8, overflow: 'hidden' }}>
          {([['list', 'List', MdViewList], ['pipeline', 'Follow up', MdViewKanban]] as const).map(([v, label, Icon]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => pickView(v)} className="flex items-center gap-1"
              style={{ padding: '7px 11px', fontSize: 12.5, fontWeight: 600, border: 'none', cursor: 'pointer', background: view === v ? accent : t.inputBg, color: view === v ? '#fff' : t.textPrimary }}>
              <Icon size={15} /> {label}
            </button>
          ))}
        </div>
        {view === 'list' && (
        <select value={LEAD_STATUSES.includes(statusFilter as LeadStatus) ? statusFilter : ''} aria-label="Status"
          onChange={(e) => setStatusFilter((e.target.value || 'all') as LeadStatus | 'all')}
          style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: t.inputText, fontSize: 12.5 }}>
          <option value="">All statuses</option>
          {(stage === 'all' ? LEAD_STATUSES : STAGES.find((x) => x.key === stage)!.statuses).map((x) => (
            <option key={x} value={x}>{LEAD_STATUS_LABELS[x]} ({statusCounts[x] ?? 0})</option>
          ))}
        </select>
        )}
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Temperature"
          style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: t.inputText, fontSize: 12.5 }}>
          <option value="">All Temperatures</option>
          {CATEGORY_OPTIONS.map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}
        </select>
        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} aria-label="Source"
          style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: t.inputText, fontSize: 12.5, textTransform: 'capitalize' }}>
          <option value="">All Sources</option>
          {(summary?.sources ?? []).map((x) => <option key={x.source} value={x.source}>{x.source}</option>)}
        </select>
        {view === 'list' && (
          <span className="flex items-center gap-1.5" style={{ fontSize: 12, color: t.textSecondary }}>
            <span>From</span>
            <DateInput t={t} value={createdFrom} onChange={setCreatedFrom} max={createdTo || undefined} aria-label="Created from"
              style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '7px 8px', color: t.inputText, fontSize: 12.5, width: 140 }} />
            <span>To</span>
            <DateInput t={t} value={createdTo} onChange={setCreatedTo} min={createdFrom || undefined} aria-label="Created to"
              style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '7px 8px', color: t.inputText, fontSize: 12.5, width: 140 }} />
          </span>
        )}
        {isAdmin && (
          <select value={employeeFilter} onChange={(e) => setEmployeeFilter(e.target.value)} aria-label="Employee"
            style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: t.inputText, fontSize: 12.5 }}>
            <option value="">All Employees</option>
            {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        )}
        {anyFilterApplied && (
          <button type="button" onClick={clearAllFilters} title="Reset Filters" aria-label="Reset Filters" className="master-btn-icon"
            style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
            <MdClose size={18} />
          </button>
        )}
        {statusFilter === 'duplicate' && (
          <span style={pillStyle(true)}><MdContentCopy size={13} /> Duplicates ({duplicateCount})</span>
        )}
        {statusFilter === 'no_recent_call' && (
          <span style={pillStyle(true)}><MdPhoneDisabled size={13} /> No call 7 days</span>
        )}
        {isAdmin && statusFilter === 'duplicate' && duplicateCount > 0 && (
          <button type="button" className="master-btn-primary" onClick={() => navigate(`${basePath}/duplicates`)}>
            <MdMergeType size={15} /> Review &amp; merge
          </button>
        )}
      </div>

      {showRequests && isAdmin && (
        <PendingRequestsList t={t} isDark={isDark} rows={pending.rows} loading={pending.loading} noun="leads"
          deletes={pendingDeletes.rows} onDeleteDecided={() => { pendingDeletes.reload(); fetchLeads(); }}
          onReview={openReview} onShowAll={() => setShowRequests(false)} />
      )}
      {reviewRow && (
        <RequestReviewModal t={t} isDark={isDark} row={reviewRow} onClose={() => setReviewRow(null)} onDecided={() => { pending.reload(); fetchLeads(); }} />
      )}
      <div style={{ display: showRequests && isAdmin ? 'none' : 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
      {view === 'pipeline' ? (
        <div style={{ flex: '999 1 640px', minWidth: 0 }}>
          <LeadPipelineBoard t={t} accent={accent} isAdmin={isAdmin} filters={{ search: debouncedSearch.trim() || undefined, category: categoryFilter || undefined, source: sourceFilter || undefined, employee_id: isAdmin ? (employeeFilter || undefined) : undefined }} onOpen={(id) => navigate(`${basePath}/view/${id}`)} />
        </div>
      ) : (
      <div className="master-table-card" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, flex: '999 1 640px', minWidth: 0 }}>
        <div className="master-table-scroll">
          <table className="master-table" style={{ minWidth: 900 }}>
            <thead>
              <tr className="master-table-header-gradient" style={{ background: t.insetBg }}>
                <th className="master-table-actions-th master-table-header-gradient" style={{
                  width: ACTION_COL_WIDTH, minWidth: ACTION_COL_WIDTH, maxWidth: ACTION_COL_WIDTH,
                  background: t.insetBg, borderRight: `2px solid ${t.divider}`, boxShadow: '4px 0 8px rgba(0,0,0,0.06)',
                }}>Action</th>
                <SortableTh label="Name" active={sortKey === 'name'} dir={sortDir} onClick={() => toggleSort('name')} />
                <SortableTh label="Stage" active={sortKey === 'status'} dir={sortDir} onClick={() => toggleSort('status')} />
                <th className="master-table-th">Source</th>
                <th className="master-table-th">Property interest</th>
                <th className="master-table-th">Next step</th>
                <SortableTh label="Temperature" active={sortKey === 'category'} dir={sortDir} onClick={() => toggleSort('category')} />
                <SortableTh label="Budget" active={sortKey === 'budget'} dir={sortDir} onClick={() => toggleSort('budget')} />
                <th className="master-table-th">Owner</th>
                <SortableTh label="Created On" active={sortKey === 'created_at'} dir={sortDir} onClick={() => toggleSort('created_at')} />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={10} style={{ padding: 28, textAlign: 'center' }}>Loading leads...</td></tr>
              ) : pageRows.length === 0 ? (
                <tr><td colSpan={10} style={{ padding: 28, textAlign: 'center' }}>No leads found.</td></tr>
              ) : (
                pageRows.map((l) => (
                  <tr key={l.id} className="master-table-row-hover" style={{ borderTop: `1px solid ${t.divider}` }}>
                    <td className="master-table-actions-td" style={{
                      width: ACTION_COL_WIDTH, minWidth: ACTION_COL_WIDTH, maxWidth: ACTION_COL_WIDTH,
                      background: t.surfaceBg, borderRight: `2px solid ${t.divider}`, boxShadow: '4px 0 8px rgba(0,0,0,0.06)',
                    }}>
                      <MasterIconButtons
                        onView={() => navigate(`${basePath}/view/${l.id}`)}
                        onEdit={() => navigate(`${basePath}/edit/${l.id}`)}
                        // V_25.0 — deleting a lead is Admin-only (the API
                        // refuses everyone else), so employees get no button.
                        onDelete={isAdmin ? () => handleDelete(l) : undefined}
                      />
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <span className="flex items-center justify-center rounded-full" style={{ width: 30, height: 30, flexShrink: 0, background: isDark ? 'rgba(20,184,166,0.18)' : '#e3f1f0', color: isDark ? '#5eead4' : '#0b5a5c', fontSize: 11, fontWeight: 800 }}>{initials(l.name)}</span>
                        <span className="flex flex-col" style={{ lineHeight: 1.25 }}>
                          <span style={{ fontWeight: 700 }}>{l.name}</span>
                          <span style={{ fontSize: 11, color: t.textSecondary, whiteSpace: 'nowrap' }}>{l.mobile_number || '—'}</span>
                        </span>
                        {pending.rows.filter((r) => String(r.entity_id) === String(l.id)).map((r) => <RequestTag key={r.id} action={r.action} onClick={() => openReview(r)} />)}
                        {pendingDeletes.rows.some((d) => String(d.id) === String(l.id)) && <RequestTag action="delete" onClick={() => setShowRequests(true)} />}
                        {l.is_duplicate && (
                          <span title="Possible duplicate lead" style={{ color: duplicateIcon, display: 'inline-flex' }}>
                            <MdContentCopy size={13} />
                          </span>
                        )}
                        {(l.missed_calls ?? 0) > 0 && (
                          <span title="Missed calls not returned yet" style={{ background: '#fff7ed', color: '#9a3412', borderRadius: 999, padding: '0 7px', fontSize: 10.5, fontWeight: 800, whiteSpace: 'nowrap' }}>
                            Missed {l.missed_calls}×
                          </span>
                        )}
                        {l.no_recent_call && (
                          <span title="No call in the last 7 days" style={{ color: '#DC2626', display: 'inline-flex' }}>
                            <MdPhoneDisabled size={13} />
                          </span>
                        )}
                      </div>
                    </td>
                    <td><LeadStageSelect t={t} lead={l} isAdmin={isAdmin} onChanged={() => { void fetchLeads(); void loadToday(); }} /></td>
                    <td>
                      {l.source ? (
                        <span className="inline-flex items-center gap-1.5" style={{ textTransform: 'capitalize', whiteSpace: 'nowrap' }}>
                          <span className="inline-flex items-center justify-center rounded-md" style={{ width: 22, height: 22, background: sourceColor(l.source), color: '#fff', fontSize: 9.5, fontWeight: 800 }}>{sourceIcon(l.source)}</span>
                          {l.source}
                        </span>
                      ) : '—'}
                    </td>
                    <td>{[l.looking_for, l.project_name].filter(Boolean).join(' · ') || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap', maxWidth: 260 }}>
                      {formatNext(l.next_call_scheduled_at) ? (
                        <span style={new Date(l.next_call_scheduled_at).getTime() < Date.now() && !['booked', 'not_interested', 'wrong_number', 'cancelled', 'not_booked', 'visited'].includes(l.status) ? { color: '#DC2626', fontWeight: 600 } : undefined}>
                          Call {formatNext(l.next_call_scheduled_at)}
                        </span>
                      ) : '—'}
                      {/* V_31.0 — last call: when, who, what was said. */}
                      {l.last_call && (
                        <div title={l.last_call.note ?? undefined} style={{ fontSize: 11, color: t.textSecondary, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          Last call {formatNext(l.last_call.at)}{l.last_call.employee ? ` · ${l.last_call.employee}` : ''}{l.last_call.note ? ` · ${l.last_call.note}` : ''}
                        </div>
                      )}
                    </td>
                    <td style={{ textTransform: 'capitalize' }}>{l.category || '—'}</td>
                    <td>{l.budget != null ? `₹${Number(l.budget).toLocaleString('en-IN')}` : '—'}</td>
                    <td>{l.assigned_to || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDate(l.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="master-pagination" style={{ borderTop: `1px solid ${t.divider}` }}>
          <div className="flex items-center gap-2" style={{ fontSize: 11.5, color: t.textSecondary }}>
            <span>Rows per page:</span>
            <select
              value={limit}
              onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
              style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '4px 8px', color: t.inputText, fontSize: 11.5 }}
            >
              {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>

          <div style={{ fontSize: 11.5, color: t.textSecondary }}>
            Showing {total === 0 ? 0 : (safePage - 1) * limit + 1}–{Math.min(safePage * limit, total)} of {total}
          </div>

          <div className="flex items-center gap-1.5">
            <button type="button" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg text-sm font-medium"
              style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary, cursor: safePage <= 1 ? 'not-allowed' : 'pointer', opacity: safePage <= 1 ? 0.5 : 1 }}>
              Prev
            </button>
            {pageBtns().map((n) => (
              <button key={n} type="button" onClick={() => setPage(n)}
                className="px-3 py-1.5 rounded-lg text-sm font-medium"
                style={{
                  background: n === safePage ? accent : t.insetBg,
                  color: n === safePage ? '#fff' : t.textPrimary,
                  border: `1px solid ${n === safePage ? accent : t.surfaceBorder}`, cursor: 'pointer',
                }}>
                {n}
              </button>
            ))}
            <button type="button" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg text-sm font-medium"
              style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary, cursor: safePage >= totalPages ? 'not-allowed' : 'pointer', opacity: safePage >= totalPages ? 0.5 : 1 }}>
              Next
            </button>
          </div>
        </div>
      </div>
      )}

      <aside className="rounded-xl" style={{ flex: '1 1 250px', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {summary && summary.sources.length > 0 && (
          <>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: t.textPrimary }}>Leads by source</div>
            {summary.sources.map((s) => {
              const max = Math.max(1, ...summary.sources.map((x) => x.count));
              return (
                <div key={s.source} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div className="flex justify-between" style={{ fontSize: 12 }}>
                    <span style={{ color: t.textPrimary, textTransform: 'capitalize' }}>{s.source}</span>
                    <span style={{ fontWeight: 700, color: t.textPrimary }}>{s.count}</span>
                  </div>
                  <div style={{ height: 6, borderRadius: 999, background: t.insetBg }}>
                    <div style={{ height: 6, borderRadius: 999, width: `${Math.round((s.count / max) * 100)}%`, background: accent }} />
                  </div>
                </div>
              );
            })}
          </>
        )}
        <div style={{ fontSize: 13.5, fontWeight: 800, color: t.textPrimary, borderTop: summary && summary.sources.length > 0 ? `1px solid ${t.divider}` : undefined, paddingTop: summary && summary.sources.length > 0 ? 10 : 0 }}>Needs attention</div>
        <button type="button" onClick={() => { setStage('all'); setStatusFilter('no_recent_call'); }} title="Open leads with no call in the last 7 days"
          className="flex items-center gap-2 rounded-lg" style={{ border: 'none', cursor: 'pointer', padding: '7px 10px', fontSize: 12, fontWeight: 600, textAlign: 'left', background: isDark ? 'rgba(220,38,38,0.15)' : '#fef2f2', color: isDark ? '#fca5a5' : '#b91c1c' }}>
          <MdPhoneDisabled size={14} /> {summary ? `${summary.no_recent_call} leads · ` : ''}No call in 7 days
        </button>
        {isAdmin && (
          <button type="button" onClick={() => setShowRequests((v) => !v)} title="Lead requests waiting for your approval"
            className="flex items-center gap-2 rounded-lg" style={{ border: 'none', cursor: 'pointer', padding: '7px 10px', fontSize: 12, fontWeight: 600, textAlign: 'left', background: isDark ? 'rgba(245,158,11,0.15)' : '#fffbeb', color: isDark ? '#fcd34d' : '#92400e' }}>
            {waitingCount} · Waiting for your approval
          </button>
        )}
        <button type="button" onClick={() => { setStage('all'); setStatusFilter('duplicate'); }} title="Possible duplicate leads"
          className="flex items-center gap-2 rounded-lg" style={{ border: 'none', cursor: 'pointer', padding: '7px 10px', fontSize: 12, fontWeight: 600, textAlign: 'left', background: t.insetBg, color: t.textPrimary }}>
          <MdContentCopy size={13} /> {summary?.duplicates ?? duplicateCount} · Possible duplicates
        </button>
      </aside>
      </div>
    </div>
  );
};

export default LeadListView;
