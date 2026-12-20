// src/components/leads/LeadListView.tsx
// Shared Leads list — used by both the Admin (full company view, employee
// filter, CSV import) and Employee (auto-scoped to own assigned leads by
// the backend, see leads.service.ts's resolveEmployeeScope) portals.
import { serverTodayYmd } from '../../utils/serverTime';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useListPageState, useOnChange } from '../../hooks/useListPageState';
import { useNavigate } from 'react-router-dom';
import { toast } from '@/utils/toast';
import {
  MdAdd, MdDownload, MdUpload, MdRefresh, MdSearch, MdContentCopy, MdClose, MdPhoneDisabled,
  MdToday, MdCallMissed, MdForum, MdPendingActions,
  MdVisibility, MdEdit, MdDelete,
} from 'react-icons/md';

import { useAppDispatch } from '../../hooks';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { setPageTitle } from '../../redux/slices/uiSlice';
import { useAppearanceTokens } from '../../styles/appearanceTokens';
import {
  fetchLeadList, fetchLeadStatusCounts, deleteLead, exportLeadsCSV, importLeadsCSV, fetchLeadEmployeeOptions,
} from '../../services/leadService';
import { Lead, LeadStatus } from '../../types/index';
import { LeadStage, STAGE_HINTS, STAGE_LABELS, STAGE_STATUSES, STAGE_TABS } from '../../utils/leadStages';
import DateInput from '../common/DateInput';
import { formatDate, showAlert } from '../../utils';
import SortableTh, { SortDir } from '../../components/masters/SortableTh';
import LeadStageSelect from './LeadStageSelect';
import LeadFollowUpChat from './LeadFollowUpChat';
import { leadCode } from '../../utils/leadCode';
import { LeadAgeBadge, NextFollowUpCell, SourceBadge, SourceFilter, StageTab } from './leadListBits';
import { MAX_FOLLOW_UPS } from './LeadStageSelect';
import AppDownloadButton from './AppDownloadButton';
import { usePendingRequests, usePendingDeletes, RequestReviewModal, RequestTag, PendingRequestsList, reviewFormPath } from '../approvals/RequestReview';
import { ChangeRequestRow } from '../../services/changeRequestsService';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const ACTION_COL_WIDTH = 140;

type SortKey = 'name' | 'mobile_number' | 'status' | 'category' | 'budget' | 'created_at';

interface LeadListViewProps {
  portal: 'admin' | 'employee';
  basePath: string; // e.g. '/admin/crm/leads' or '/employee/leads'
}

// V_31.0 (client review) — the 13 statuses grouped into the client's 7
// stages (utils/leadStages.ts); one tab per stage, and the Status dropdown
// narrows to one status inside it.
type StageKey = 'all' | LeadStage;
const STAGES: { key: StageKey; label: string; hint?: string; statuses: LeadStatus[] }[] = [
  { key: 'all', label: 'All', statuses: [] },
  ...STAGE_TABS.map((k) => ({ key: k as StageKey, label: STAGE_LABELS[k], hint: STAGE_HINTS[k], statuses: STAGE_STATUSES[k] })),
];
// V_32.0 (client review) — the All Status dropdown (in place of All Sources):
// the same stages as the tabs above, and in step with them.
const STATUS_DROPDOWN: { key: StageKey; label: string }[] = [
  { key: 'all', label: 'All Leads' }, { key: 'new', label: 'New Leads' }, { key: 'follow_up', label: 'Follow Up' },
  { key: 'site_visit', label: 'Site Visit' }, { key: 'visited', label: 'Visited' }, { key: 'booked', label: 'Booked' },
  { key: 'not_interested', label: 'Not Interested' },
];
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

/** V_32.0 (client review) — a small filter button with icon, name and count; filled when on. */
const QuickFilter: React.FC<{ t: { surfaceBg: string }; active: boolean; color: string; icon: React.ReactNode; label: string; count: number; onClick: () => void }> = ({ t, active, color, icon, label, count, onClick }) => (
  <button type="button" onClick={onClick} aria-pressed={active}
    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 36, padding: '6px 11px', borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
      border: `1px solid ${color}`, background: active ? color : t.surfaceBg, color: active ? '#fff' : color }}>
    {icon} {label}
    <span style={{ minWidth: 20, padding: '0 6px', borderRadius: 6, fontSize: 11.5, lineHeight: '18px', background: active ? 'rgba(255,255,255,0.25)' : color, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{count}</span>
  </button>
);

/** True on a phone-width screen (the list shows cards instead of the table). */
const NARROW_QUERY = '(max-width: 767px)';
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(NARROW_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(NARROW_QUERY);
    if (!mq) return;
    const on = () => setNarrow(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return narrow;
}
// V_32.0 (client review) — phone-first layout of the tabs, filters and cards.
const LIST_CSS = `
.lv-head { display: flex; align-items: center; gap: 10px 14px; flex-wrap: wrap; margin: 0 0 12px; }
.lv-tabs { display: flex; flex-wrap: wrap; gap: 6px; flex: 1 1 auto; min-width: 0; }
.lv-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; }
.lv-filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 12px; }
.lv-search { width: 210px; min-width: 0 !important; flex: 0 0 auto !important; }
.lv-emp { width: 170px; }
.lv-dates { display: inline-flex; align-items: center; gap: 6px; }
.lv-quick { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.lv-cards { display: grid; gap: 10px; padding: 10px; }
.lv-card { border-radius: 12px; padding: 12px; display: grid; gap: 10px; box-shadow: 0 1px 2px rgba(15,23,42,0.05); }
.lv-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.lv-card-meta { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.lv-card-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.lv-card-foot .master-icon-btn { width: 36px; height: 36px; }
@media (max-width: 767px) {
  .lv-head { display: grid; grid-template-columns: minmax(0, 1fr); }
  .lv-actions { margin-left: 0; }
  .lv-tabs { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); }
  .lv-tabs > button { padding: 7px 8px !important; font-size: 13px !important; }
  .lv-filters { display: grid; grid-template-columns: minmax(0, 1fr); }
  .lv-filters > * { min-width: 0 !important; max-width: none !important; width: 100% !important; margin: 0 !important; box-sizing: border-box; }
  .lv-filters select { min-height: 42px; font-size: 14px !important; }
  .lv-filters button[aria-label="Source"] { min-height: 42px; font-size: 14px !important; }
  .lv-dates { display: grid; grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr); }
  .lv-dates > * { min-width: 0; }
  .lv-dates input { width: 100% !important; min-width: 0; }
  .lv-dates > div { width: 100% !important; min-width: 0 !important; }
  .lv-quick { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .lv-quick > button { width: 100%; }
}
@media (max-width: 400px) {
  .lv-dates { grid-template-columns: 40px minmax(0, 1fr); row-gap: 8px; }
}
`;

const LeadListView: React.FC<LeadListViewProps> = ({ portal, basePath }) => {
  const narrow = useNarrow();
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
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [employeeOptions, setEmployeeOptions] = useState<{ id: string; name: string }[]>([]);
  // V_31.0 (client review) — created-date filters, as on the old Leads screen.
  // V_32.0 (client review) — the Source and Temperature filters are gone.
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  // V_32.0 (client review, Leads 3) — Source filter is back, with the new list.
  const [sourceFilter, setSourceFilter] = useState('');
  const [missedOnly, setMissedOnly] = useState(false);

  // Item 8 (V_23.0) — statusFilter already has its own "All" pill to reset
  // it; search/categoryFilter/employeeFilter had no equivalent, so there was
  // no single control to clear all of them together.
  const anyFilterApplied = missedOnly || !!search || !!employeeFilter || !!sourceFilter || !!createdFrom || !!createdTo || statusFilter !== 'all' || stage !== 'all';
  const clearAllFilters = () => {
    setMissedOnly(false); setSearch(''); setEmployeeFilter(''); setSourceFilter(''); setCreatedFrom(''); setCreatedTo(''); setStatusFilter('all'); setStage('all');
  };
  // V_32.0 (client review) — the Follow-up icon's chat popup.
  const [chatLead, setChatLead] = useState<Lead | null>(null);
  const pickStage = (k: StageKey) => { setStage(k); setStatusFilter('all'); };
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useListPageState('page', 1);
  const [limit, setLimit] = useListPageState('limit', 20);
  const [sortKey, setSortKey] = useState<SortKey>('created_at');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [importing, setImporting] = useState(false);
  // V_32.0 (client review) — Missed calls, Duplicates and Today's work are
  // filter buttons on the table (no separate panel or page). Each shows its
  // count for the chosen employee.
  const todayYmd = serverTodayYmd();
  const todayOn = createdFrom === todayYmd && createdTo === todayYmd;
  const toggleToday = () => { if (todayOn) { setCreatedFrom(''); setCreatedTo(''); } else { setCreatedFrom(todayYmd); setCreatedTo(todayYmd); } };
  const [missedCount, setMissedCount] = useState(0);
  const [todayLeadCount, setTodayLeadCount] = useState(0);
  const loadQuickCounts = useCallback(async () => {
    const emp = employeeFilter || undefined;
    const [m, d] = await Promise.all([
      fetchLeadList(1, 1, { missed: true, employee_id: emp }).catch(() => null),
      fetchLeadList(1, 1, { created_from: todayYmd, created_to: todayYmd, employee_id: emp }).catch(() => null),
    ]);
    setMissedCount(m?.total ?? 0); setTodayLeadCount(d?.total ?? 0);
  }, [employeeFilter, todayYmd]);
  useEffect(() => { void loadQuickCounts(); }, [loadQuickCounts]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    try {
      const listFilters = {
        search: debouncedSearch.trim() || undefined,
        source: sourceFilter || undefined,
        created_from: createdFrom || undefined,
        created_to: createdTo || undefined,
        status: statusFilter !== 'all' && statusFilter !== 'duplicate' && statusFilter !== 'no_recent_call' ? statusFilter
          : statusFilter === 'all' && stage !== 'all' ? STAGES.find((s) => s.key === stage)!.statuses.join(',') : undefined,
      };
      const [listRes, countsRes] = await Promise.all([
        fetchLeadList(page, limit, {
          ...listFilters,
          // The backend keeps a Head to their own team (and others to themselves).
          employee_id: employeeFilter || undefined,
          is_duplicate: statusFilter === 'duplicate' ? true : undefined,
          no_recent_call: statusFilter === 'no_recent_call' ? true : undefined,
          missed: missedOnly || undefined,
          sort: sortKey,
          sort_dir: sortDir,
        }),
        fetchLeadStatusCounts(),
      ]);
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
  }, [page, limit, missedOnly, debouncedSearch, employeeFilter, sourceFilter, createdFrom, createdTo, statusFilter, stage, sortKey, sortDir, isAdmin]);

  useEffect(() => { fetchLeads(); }, [fetchLeads]);
  useOnChange(() => setPage(1), [missedOnly, debouncedSearch, employeeFilter, sourceFilter, createdFrom, createdTo, statusFilter, stage]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  // Employee filter dropdown — V_32.0 (client review): an Admin sees every
  // employee, a Head their own team; each with Employee ID and Head.
  useEffect(() => {
    fetchLeadEmployeeOptions()
      .then((rows) => setEmployeeOptions(rows.map((e) => ({
        id: e.id,
        name: `${e.name}${e.employee_code ? ` (${e.employee_code})` : ''}`,
      }))))
      .catch(() => { /* dropdown staying empty is a harmless degrade */ });
  }, []);
  const showEmployeeFilter = isAdmin || employeeOptions.length > 0;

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


  // V_32.0 (client review) — the row's action icons and markers, shared by
  // the table (desktop) and the cards (phone).
  const renderActions = (l: Lead) => (
    <>
                        {/* V_32.0 (client review) — View, Edit, Delete (Admin only: the
                            API refuses everyone else) and Follow-up, as small icons. */}
                        <button type="button" className="master-icon-btn" onClick={() => navigate(`${basePath}/view/${l.id}`)}
                          title="View" aria-label={`View — ${l.name}`}><MdVisibility size={15} /></button>
                        <button type="button" className="master-icon-btn" onClick={() => navigate(`${basePath}/edit/${l.id}`)}
                          title="Edit" aria-label={`Edit — ${l.name}`}><MdEdit size={15} /></button>
                        {isAdmin && (
                          <button type="button" className="master-icon-btn" onClick={() => handleDelete(l)}
                            title="Delete" aria-label={`Delete — ${l.name}`} style={{ color: '#DC2626' }}><MdDelete size={15} /></button>
                        )}
                        {/* Chat History; the number is how many written remarks the lead has. */}
                        <button type="button" className="master-icon-btn" onClick={() => setChatLead(l)} style={{ position: 'relative' }}
                          title={`Chat History — ${l.remark_count ?? 0} of ${MAX_FOLLOW_UPS} follow-ups`}
                          aria-label={`Chat History — ${l.name}, ${l.remark_count ?? 0} remarks`}>
                          <MdForum size={15} />
                          {(l.remark_count ?? 0) > 0 && (
                            <span aria-hidden="true" style={{
                              position: 'absolute', top: -6, right: -7, minWidth: 16, height: 16, padding: '0 4px', borderRadius: 999,
                              // V_32.0 (client review) — green while more follow-ups can be added (1–9), red at the limit (10).
                              background: (l.remark_count ?? 0) >= MAX_FOLLOW_UPS ? '#DC2626' : '#16a34a', color: '#fff', fontSize: 9.5, fontWeight: 800, lineHeight: '16px', textAlign: 'center',
                              boxShadow: `0 0 0 2px ${t.surfaceBg}`, pointerEvents: 'none',
                            }}>{(l.remark_count ?? 0) > 99 ? '99+' : l.remark_count}</span>
                          )}
                        </button>
    </>
  );
  const renderFlags = (l: Lead) => (
    <>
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
    </>
  );
  const onStageChanged = () => { void fetchLeads(); void loadQuickCounts(); };

  return (
    // cssVars (from useAppearanceTokens) are set here, on this page's own
    // root element only — CSS custom properties cascade to descendants,
    // so .master-btn-primary / .master-search-box-accent / .master-table
    // (all shared classes used by every other list page too) pick up the
    // selected appearance ONLY inside this subtree. No other page sets
    // these variables, so they keep resolving to master.css's unchanged
    // :root-fallback defaults — i.e. today's exact look.
    <div className="master-page" style={cssVars}>
      <style>{LIST_CSS}</style>
      {/* V_32.0 (client review) — one row: the "Leads" heading, the stage
          tabs, then Calls app, Add Lead, Upload, Download, Refresh. */}
      <div className="lv-head">
        <div style={{ fontSize: 20, fontWeight: 800, color: t.textPrimary }}>Leads</div>
        <div className="lv-tabs" role="group" aria-label="Stages">
          {STAGES.map((st) => {
            const count = st.key === 'all' ? total : st.statuses.reduce((n, x) => n + (statusCounts[x] ?? 0), 0);
            const active = stage === st.key && statusFilter === 'all';
            return (
              <StageTab key={st.key} status={st.key === 'all' ? null : st.statuses[0]} label={st.label} hint={st.hint}
                count={st.key === 'all' ? (active ? count : null) : count} active={active} onClick={() => pickStage(st.key)} />
            );
          })}
        </div>
        <div className="lv-actions">
          {isAdmin && waitingCount > 0 && (
            <button type="button" onClick={() => setShowRequests((v) => !v)} aria-pressed={showRequests} title="Lead requests waiting for your approval"
              className="master-btn-primary" style={showRequests ? undefined : { background: t.surfaceBg, color: '#92400e', border: '1px solid #f59e0b' }}>
              <MdPendingActions size={17} /> Approvals
              <span style={{ background: showRequests ? '#fff' : '#f59e0b', color: showRequests ? '#92400e' : '#fff', borderRadius: 999, padding: '0 7px', fontSize: 11, fontWeight: 800, marginLeft: 2 }}>{waitingCount}</span>
            </button>
          )}
          <AppDownloadButton t={t} accent={accent} />
          <button type="button" onClick={() => navigate(`${basePath}/add`)} className="master-btn-primary">
            <MdAdd size={18} /> Add Lead
          </button>
          {isAdmin && (
            <>
              <button type="button" onClick={handleImportClick} title="Import CSV" aria-label="Import CSV" disabled={importing} className="master-btn-icon"
                style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
                <MdUpload size={18} className={importing ? 'animate-spin' : ''} />
              </button>
              <input ref={fileInputRef} type="file" accept=".csv" onChange={handleImportFile} style={{ display: 'none' }} />
              {/* V_25.0 — Export CSV is Admin-only (refused server-side too). */}
              <button type="button" onClick={handleExport} title="Export CSV" aria-label="Export CSV" className="master-btn-icon"
                style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
                <MdDownload size={18} />
              </button>
            </>
          )}
          <button type="button" onClick={() => { void fetchLeads(); void loadQuickCounts(); }} title="Refresh" aria-label="Refresh" className="master-btn-icon"
            style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
            <MdRefresh size={18} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* V_32.0 (client review) — filters: Search, All Employees, All Sources,
          All Leads, From / To, then Missed calls, Duplicates and Today's work
          (each filters this table). */}
      <div className="lv-filters">
        <div className="master-search-box master-search-box-accent lv-search" style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}` }}>
          <MdSearch size={18} style={{ color: t.textPrimary, flexShrink: 0 }} />
          <input type="text" placeholder="Name, mobile, email, Lead ID" value={search} onChange={(e) => setSearch(e.target.value)}
            className="master-search-input" style={{ color: t.inputText }} aria-label="Search leads" />
        </div>
        {showEmployeeFilter && (
          <select className="lv-emp" value={employeeFilter} onChange={(e) => setEmployeeFilter(e.target.value)} aria-label="Employee"
            style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: t.inputText, fontSize: 12.5 }}>
            <option value="">All Employees</option>
            {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        )}
        <SourceFilter t={t} value={sourceFilter} onChange={setSourceFilter} style={{ width: 160 }} />
        <select value={STATUS_DROPDOWN.some((o) => o.key === stage) ? stage : 'all'} aria-label="Category"
          onChange={(e) => pickStage(e.target.value as StageKey)}
          style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: t.inputText, fontSize: 12.5, width: 130 }}>
          {STATUS_DROPDOWN.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
        <span className="lv-dates" style={{ fontSize: 12, color: t.textSecondary }}>
          <span>From</span>
          {/* V_32.0 (client review) — no future dates; From never after To. */}
          <DateInput t={t} value={createdFrom} onChange={setCreatedFrom} max={createdTo && createdTo < serverTodayYmd() ? createdTo : serverTodayYmd()} aria-label="Created from"
            style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '7px 8px', color: t.inputText, fontSize: 12.5, width: 132 }} />
          <span>To</span>
          <DateInput t={t} value={createdTo} onChange={setCreatedTo} min={createdFrom || undefined} max={serverTodayYmd()} aria-label="Created to"
            style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 8, padding: '7px 8px', color: t.inputText, fontSize: 12.5, width: 132 }} />
        </span>
        <div className="lv-quick">
          <QuickFilter t={t} active={missedOnly} color="#c2410c" icon={<MdCallMissed size={16} />} label="Missed calls" count={missedCount}
            onClick={() => setMissedOnly((v) => !v)} />
          <QuickFilter t={t} active={statusFilter === 'duplicate'} color="#7c3aed" icon={<MdContentCopy size={15} />} label="Duplicates" count={duplicateCount}
            onClick={() => { setStage('all'); setStatusFilter(statusFilter === 'duplicate' ? 'all' : 'duplicate'); }} />
          <QuickFilter t={t} active={todayOn} color={accent} icon={<MdToday size={16} />} label="Today's work" count={todayLeadCount}
            onClick={toggleToday} />
          {anyFilterApplied && (
            <button type="button" onClick={clearAllFilters} title="Reset Filters" aria-label="Reset Filters" className="master-btn-icon"
              style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
              <MdClose size={18} />
            </button>
          )}
        </div>
      </div>

      {showRequests && isAdmin && (
        <PendingRequestsList t={t} isDark={isDark} rows={pending.rows} loading={pending.loading} noun="leads"
          deletes={pendingDeletes.rows} onDeleteDecided={() => { pendingDeletes.reload(); fetchLeads(); }}
          onReview={openReview} onShowAll={() => setShowRequests(false)} />
      )}
      {reviewRow && (
        <RequestReviewModal t={t} isDark={isDark} row={reviewRow} onClose={() => setReviewRow(null)} onDecided={() => { pending.reload(); fetchLeads(); }} />
      )}
      <div style={{ display: showRequests && isAdmin ? 'none' : 'block' }}>
      <div className="master-table-card" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, minWidth: 0 }}>
        {narrow ? (
          // V_32.0 (client review) — on a phone each lead is a card: nothing hidden, nothing to scroll sideways.
          <div className="lv-cards">
            {loading ? (
              <div style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>Loading leads...</div>
            ) : pageRows.length === 0 ? (
              <div style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>No leads found.</div>
            ) : pageRows.map((l) => (
              <article key={l.id} className="lv-card" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
                <div className="lv-card-top">
                  <div style={{ minWidth: 0, display: 'grid', gap: 3 }}>
                    <div className="flex items-center gap-1.5" style={{ flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 800, fontSize: 15, color: t.textPrimary, overflowWrap: 'anywhere' }}>{l.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5" style={{ flexWrap: 'wrap', fontSize: 12.5, color: t.textSecondary }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', padding: '0 6px', height: 18, borderRadius: 5, fontSize: 11, fontWeight: 800,
                        background: isDark ? 'rgba(99,102,241,0.2)' : '#eef2ff', color: isDark ? '#c7d2fe' : '#4338ca', border: `1px solid ${isDark ? 'rgba(165,180,252,0.35)' : '#c7d2fe'}` }}>{leadCode(l.id)}</span>
                      {l.mobile_number ? <a href={`tel:${l.mobile_number}`} style={{ color: t.textPrimary, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{l.mobile_number}</a> : '—'}
                      {renderFlags(l)}
                    </div>
                  </div>
                  <div style={{ display: 'grid', justifyItems: 'end', gap: 6, flexShrink: 0 }}>
                    <LeadStageSelect t={t} lead={l} isAdmin={isAdmin} onChanged={onStageChanged} />
                    <LeadAgeBadge createdAt={l.created_at} />
                  </div>
                </div>
                <div className="lv-card-meta">
                  <SourceBadge source={l.source} />
                  <span style={{ fontSize: 12, color: t.textSecondary }}>Assign To: <b style={{ color: t.textPrimary }}>{l.assigned_to || '—'}</b></span>
                </div>
                <div style={{ background: t.insetBg, borderRadius: 10, padding: '8px 10px' }}>
                  <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 0.4, textTransform: 'uppercase', color: t.textSecondary, marginBottom: 5 }}>Next Follow-up</div>
                  <NextFollowUpCell t={t} status={l.status} nextAt={l.next_call_scheduled_at} lastCall={l.last_call} />
                </div>
                <div className="lv-card-foot">
                  <span style={{ fontSize: 11.5, color: t.textSecondary }}>Created {formatDate(l.created_at)}</span>
                  <div className="flex items-center gap-2">{renderActions(l)}</div>
                </div>
              </article>
            ))}
          </div>
        ) : (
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
                <th className="master-table-th">Lead Source</th>
                <th className="master-table-th">Next Follow-up</th>
                <th className="master-table-th">Assign To</th>
                <SortableTh label="Created On" active={sortKey === 'created_at'} dir={sortDir} onClick={() => toggleSort('created_at')} />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center' }}>Loading leads...</td></tr>
              ) : pageRows.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center' }}>No leads found.</td></tr>
              ) : (
                pageRows.map((l) => (
                  <tr key={l.id} className="master-table-row-hover" style={{ borderTop: `1px solid ${t.divider}` }}>
                    <td className="master-table-actions-td" style={{
                      width: ACTION_COL_WIDTH, minWidth: ACTION_COL_WIDTH, maxWidth: ACTION_COL_WIDTH,
                      background: t.surfaceBg, borderRight: `2px solid ${t.divider}`, boxShadow: '4px 0 8px rgba(0,0,0,0.06)',
                    }}>
                      <div className="flex items-center justify-center gap-1.5">
                        {renderActions(l)}
                      </div>
                    </td>
                    <td style={{ minWidth: 300 }}>
                      <div className="flex items-center gap-2">
                        <span className="flex items-center justify-center rounded-full" style={{ width: 30, height: 30, flexShrink: 0, background: isDark ? 'rgba(20,184,166,0.18)' : '#e3f1f0', color: isDark ? '#5eead4' : '#0b5a5c', fontSize: 11, fontWeight: 800 }}>{initials(l.name)}</span>
                        <span className="flex flex-col" style={{ lineHeight: 1.25 }}>
                          <span style={{ fontWeight: 700 }}>{l.name}</span>
                          {/* V_32.0 — the Lead ID ("L0012") as a badge, searchable. */}
                          <span className="flex items-center gap-1.5" style={{ fontSize: 11, color: t.textSecondary, whiteSpace: 'nowrap', marginTop: 2 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', padding: '0 6px', height: 17, borderRadius: 5, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.2,
                              background: isDark ? 'rgba(99,102,241,0.2)' : '#eef2ff', color: isDark ? '#c7d2fe' : '#4338ca', border: `1px solid ${isDark ? 'rgba(165,180,252,0.35)' : '#c7d2fe'}` }}>
                              {leadCode(l.id)}
                            </span>
                            {l.mobile_number || '—'}
                          </span>
                        </span>
                        {renderFlags(l)}
                        {/* V_32.0 (client review) — the lead's age, right-aligned in the Name column. */}
                        <span style={{ marginLeft: 'auto', paddingLeft: 8 }}><LeadAgeBadge createdAt={l.created_at} /></span>
                      </div>
                    </td>
                    <td><LeadStageSelect t={t} lead={l} isAdmin={isAdmin} onChanged={onStageChanged} /></td>
                    <td><SourceBadge source={l.source} /></td>
                    <td style={{ minWidth: 220, maxWidth: 300 }}><NextFollowUpCell t={t} status={l.status} nextAt={l.next_call_scheduled_at} lastCall={l.last_call} /></td>
                    <td>{l.assigned_to || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDate(l.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        )}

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
      </div>
      {chatLead && <LeadFollowUpChat t={t} accent={accent} lead={chatLead} onClose={() => setChatLead(null)} />}
    </div>
  );
};

export default LeadListView;
