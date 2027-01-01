// src/components/leads/LeadListView.tsx
// Shared Leads list — used by both the Admin (full company view, employee
// filter, CSV import) and Employee (auto-scoped to own assigned leads by
// the backend, see leads.service.ts's resolveEmployeeScope) portals.
import { serverTodayYmd } from '../../utils/serverTime';
import { usePermission } from '../../hooks/usePermission';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useListPageState, useOnChange } from '../../hooks/useListPageState';
import { useNavigate } from 'react-router-dom';
import { toast } from '@/utils/toast';
import {
  MdAdd, MdArrowDownward, MdArrowUpward, MdRefresh, MdSearch, MdContentCopy, MdClose, MdPhoneDisabled,
  MdToday, MdCallMissed, MdForum, MdPendingActions,
  MdVisibility, MdEdit, MdDelete, MdPersonAdd,
  MdInsights,
} from 'react-icons/md';

import { useAppDispatch } from '../../hooks';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { setPageTitle } from '../../redux/slices/uiSlice';
import { useAppearanceTokens } from '../../styles/appearanceTokens';
import {
  fetchLeadList, fetchLeadStatusCounts, deleteLead, exportLeadsCSV, importLeadsCSV, fetchLeadEmployeeOptions, assignLead,
} from '../../services/leadService';
import { Lead, LeadStatus } from '../../types/index';
import { LeadStage, STAGE_HINTS, STAGE_LABELS, STAGE_STATUSES, STAGE_TABS } from '../../utils/leadStages';
import DateInput from '../common/DateInput';
import { formatDate, showAlert } from '../../utils';
import SortableTh, { SortDir } from '../../components/masters/SortableTh';
import LeadStageSelect from './LeadStageSelect';
import LeadFollowUpChat from './LeadFollowUpChat';
import { leadCode } from '../../utils/leadCode';
import { AssignToCell, ContactBadges, LeadIdBadge, DateRangeFilter, FollowUpCell, FollowUpFilter, LastCommentCell, LeadBox, SourceBadge, SourceFilter } from './leadListBits';
import { MdAssignmentInd, MdFiberNew, MdHowToReg, MdLocationOn, MdPauseCircleOutline, MdPersonOff, MdPhoneCallback, MdRemoveCircleOutline, MdThumbDown, MdTrendingUp, MdVerified, MdViewList } from 'react-icons/md';
import { MAX_FOLLOW_UPS } from './LeadStageSelect';
import LeadEditModal from './LeadEditModal';
import { usePendingRequests, usePendingDeletes, RequestReviewModal, RequestTag, PendingRequestsList, reviewFormPath } from '../approvals/RequestReview';
import { ChangeRequestRow } from '../../services/changeRequestsService';
import { useAccessProfile } from '../../hooks/useAccessProfile';
import PhonePickRequests from './PhonePickRequests';
import { DataScope, setDataScope } from '../../utils/dataScope';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
// 27 Dec (client) — just the Edit and Delete icons (24 px each), no spare room.
const ACTION_COL_WIDTH = 68;
const CHECK_COL_WIDTH = 40;
/** City, else the address — shown as a badge under the name. */
const placeOf = (l: Lead): string | null => (String(l.city ?? '').trim() || String(l.address ?? '').trim() || null);

type SortKey = 'name' | 'mobile_number' | 'status' | 'category' | 'budget' | 'created_at' | 'recent';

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

// V_32.0 (client review) — the tabs in 4 groups: All, Active (being worked
// on), Booked and Inactive (closed: Not Booked, Not Interested).
// 22 Dec (client) — only All | Active | Inactive: a booked lead is done too,
// so Booked sits inside Inactive (its own sub-tab shows how many booked).
type GroupKey = 'all' | 'active' | 'inactive';
const GROUPS: { key: GroupKey; label: string; hint: string; stages: LeadStage[] }[] = [
  { key: 'all', label: 'All', hint: 'Every lead', stages: ['new', 'follow_up', 'site_visit', 'visited', 'booked', 'not_booked', 'not_interested'] },
  { key: 'active', label: 'Active', hint: 'Being worked on: New, Follow-up, Site Visit, Visited', stages: ['new', 'follow_up', 'site_visit', 'visited'] },
  { key: 'inactive', label: 'Inactive', hint: 'Closed: Booked, Not Booked, Not Interested', stages: ['booked', 'not_booked', 'not_interested'] },
];
const groupOf = (k: StageKey): GroupKey => (k === 'all' ? 'all' : GROUPS.slice(1).find((g) => g.stages.includes(k as LeadStage))?.key ?? 'all');
type NewSub = 'missed' | 'incomplete';
type DueKey = 'overdue' | 'today' | 'upcoming' | 'none';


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
.lv-boxes { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 12px; }
@media (min-width: 1100px) { .lv-boxes { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 2px; } }
.lv-box { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: stretch; gap: 5px; padding: 7px 7px 5px; min-height: 60px; text-align: center; border-radius: 10px; cursor: pointer; text-align: left; transition: background .15s, box-shadow .15s; }
.lv-box:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.lv-box-name { display: inline-flex; align-items: center; justify-content: center; gap: 3px; font-size: 12px; font-weight: 800; white-space: nowrap; line-height: 1.2; }
.lv-box-nums { display: grid; grid-template-columns: 1fr auto 1fr; grid-template-rows: auto auto; align-items: end; column-gap: 4px; }
.lv-box-nums > .lv-box-count { grid-column: 2; }
.lv-box-nums > .lv-box-pct { grid-column: 3; grid-row: 2; justify-self: end; line-height: 1; margin-top: 1px; }
.lv-box[aria-pressed="false"] .lv-box-pct { color: #dc2626 !important; }
.lv-box-count { min-width: 24px; padding: 0 6px; border-radius: 999px; font-size: 12.5px; line-height: 20px; font-weight: 800; text-align: center; font-variant-numeric: tabular-nums; }
.lv-box-pct { font-size: 10.5px; font-weight: 700; font-variant-numeric: tabular-nums; }
.lv-tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-start; margin: 0 0 12px; }
.lv-add { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-left: auto; }
.lv-assign { display: flex; gap: 8px; align-items: center; }
.lv-actions { justify-content: flex-start; }
.lv-spacer { flex: 1 1 auto; }
.lv-seg { display: inline-flex; }
.lv-seg > button { border-radius: 0 !important; box-shadow: none !important; margin-left: -1px; min-width: 120px; }
.lv-seg > button:first-child { border-radius: 10px 0 0 10px !important; margin-left: 0; }
.lv-seg > button:last-child { border-radius: 0 10px 10px 0 !important; }
.lv-texttabs { display: flex; gap: 4px; flex-wrap: wrap; margin: 0 0 12px; }
.lv-texttabs > button { background: none; border: 0; padding: 8px 12px 7px; font-size: 14px; font-weight: 700; cursor: pointer; white-space: nowrap; margin-bottom: -1px; }
.lv-quick-sep { width: 1px; align-self: stretch; margin: 2px 4px; }
.lv-quick-label { font-size: 11px; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; }
.lv-assign select { width: 150px; }
@media (min-width: 1100px) { .lv-filters.lv-onerow { flex-wrap: nowrap; gap: 6px; } .lv-onerow > * { flex-shrink: 0; } .lv-onerow .lv-search { flex: 1 1 150px !important; min-width: 110px !important; width: auto !important; } .lv-onerow .lv-search input { font-size: 11.5px; } .lv-onerow .lv-assign select { width: 140px; } }
.lv-icons { display: flex; gap: 8px; align-items: center; }
.lv-filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 10px; }
.lv-search { width: 180px; min-width: 0 !important; flex: 0 0 auto !important; }
.lv-emp { width: 150px; }
.lv-cards { display: grid; gap: 10px; padding: 10px; }
.lv-card { border-radius: 12px; padding: 12px; display: grid; gap: 10px; box-shadow: 0 1px 2px rgba(15,23,42,0.05); }
.lv-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.lv-card-meta { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.lv-card-split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; }
.lv-card-label { font-size: 10.5px; font-weight: 800; letter-spacing: 0.4px; text-transform: uppercase; margin-bottom: 5px; }
.lv-card-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.lv-card-foot .master-icon-btn { width: 36px; height: 36px; }
@media (max-width: 767px) {
  .lv-boxes { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); }
  .lv-box { min-width: 0; }
  .lv-tools { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .lv-tools > * { width: 100%; min-width: 0; justify-content: center; }
  .lv-assign { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 1fr) auto; margin-left: 0 !important; }
  .lv-report-assign { grid-template-columns: minmax(0, 1fr); }
  .lv-quick-label { grid-column: 1 / -1; }
  .lv-quick-sep, .lv-spacer { display: none; }
  .lv-seg { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-column: 1 / -1; }
  .lv-seg > button { min-width: 0; }
  .lv-assign select { width: 100%; min-height: 40px; font-size: 14px !important; }
  .lv-add { display: grid; grid-template-columns: minmax(0, 1fr) auto; margin-left: 0; }
  .lv-add .master-btn-primary { justify-content: center; }
  .lv-filters { display: grid; grid-template-columns: minmax(0, 1fr); }
  .lv-filters > * { min-width: 0 !important; max-width: none !important; width: 100% !important; margin: 0 !important; box-sizing: border-box; }
  .lv-filters select, .lv-filters button[aria-label="Source"], .lv-filters button[aria-label="Created date range"] { min-height: 42px; font-size: 14px !important; }
  .lv-filters > button.master-btn-icon { width: auto !important; justify-self: end; }
  .lv-filters > .lv-add { width: 100% !important; }
}
@media (max-width: 400px) {
  .lv-card-split { grid-template-columns: minmax(0, 1fr); }
}
`;

const LeadListView: React.FC<LeadListViewProps> = ({ portal, basePath }) => {
  const narrow = useNarrow();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { isDark, t, accent, cssVars, duplicateIcon } = useAppearanceTokens();
  const isAdmin = portal === 'admin';
  // 22 Dec (client) — a Head's My Data / Team Data on Leads too (same switch as
  // Payment Due / Received): requests carry X-Data-Scope; leaving the page
  // puts it back to Team.
  const { profile: access } = useAccessProfile();
  const viewerIsHead = !isAdmin && Boolean(access && access.head_of.length > 0);
  const [dataScope, setScopeState] = useState<DataScope>('team');
  useEffect(() => () => setDataScope('team'), []);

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
  // 26 Dec — the Leads Report opens New → Missed calls / Incomplete with ?sub=.
  const [stage, setStage] = useState<StageKey>(() => ((() => { try { const v = new URLSearchParams(window.location.search).get('sub'); return v === 'missed' || v === 'incomplete' ? v : null; } catch { return null; } })() ? 'new' : 'all'));
  // 1 Jan 2027 — the Leads Report's Follow-up Control Center opens one employee's leads (?emp=<id>).
  const [employeeFilter, setEmployeeFilter] = useState(() => {
    try { const v = new URLSearchParams(window.location.search).get('emp'); return v && /^\d+$/.test(v) ? v : ''; } catch { return ''; }
  });
  const [employeeOptions, setEmployeeOptions] = useState<{ id: string; name: string }[]>([]);
  // V_31.0 (client review) — created-date filters, as on the old Leads screen.
  // V_32.0 (client review) — the Source and Temperature filters are gone.
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  // V_32.0 (client review, Leads 3) — Source filter is back, with the new list.
  const [sourceFilter, setSourceFilter] = useState('');
  // V_32.0 (client review) — Missed and Incomplete are inside New only.
  const [group, setGroup] = useState<GroupKey>(() => ((() => { try { const v = new URLSearchParams(window.location.search).get('sub'); return v === 'missed' || v === 'incomplete' ? v : null; } catch { return null; } })() ? 'active' : 'all'));
  const [newSub, setNewSub] = useState<NewSub | null>(() => (() => { try { const v = new URLSearchParams(window.location.search).get('sub'); return v === 'missed' || v === 'incomplete' ? v : null; } catch { return null; } })() as NewSub | null);
  const missedOnly = newSub === 'missed';
  // 1 Jan 2027 (client) — the Assigned / Not Assigned boxes.
  const [assignedFilter, setAssignedFilter] = useState<'yes' | 'no' | null>(null);
  // V_32.0 (client review) — follow-ups by date (open leads only).
  const [dueFilter, setDueFilter] = useState<DueKey | null>(() => {
    // Opened from the Leads Report ("View" on a follow-up tile).
    try { const v = new URLSearchParams(window.location.search).get('due'); return v === 'overdue' || v === 'today' || v === 'upcoming' ? v : null; } catch { return null; }
  });

  // Item 8 (V_23.0) — statusFilter already has its own "All" pill to reset
  // it; search/categoryFilter/employeeFilter had no equivalent, so there was
  // no single control to clear all of them together.
  const anyFilterApplied = !!newSub || !!dueFilter || !!assignedFilter || group !== 'all' || !!search || !!employeeFilter || !!sourceFilter || !!createdFrom || !!createdTo || statusFilter !== 'all' || stage !== 'all';
  const clearAllFilters = () => {
    setNewSub(null); setDueFilter(null); setAssignedFilter(null); setGroup('all'); setSearch(''); setEmployeeFilter(''); setSourceFilter(''); setCreatedFrom(''); setCreatedTo(''); setStatusFilter('all'); setStage('all');
  };
  // V_32.0 (client review) — the Follow-up icon's chat popup.
  const [chatLead, setChatLead] = useState<Lead | null>(null);
  const [editLead, setEditLead] = useState<Lead | null>(null);
  const pickStage = (k: StageKey) => { setAssignedFilter(null); setStage(k); setStatusFilter('all'); setGroup((g) => (k === 'all' ? g : groupOf(k))); if (k !== 'new') setNewSub(null); };
  const pickGroup = (g: GroupKey) => { setAssignedFilter(null); setGroup(g); setStage('all'); setStatusFilter('all'); setNewSub(null); };
  // 29 Dec (client) — a click on the tabs at the top (All / Active / Inactive
  // and the stages under them) starts clean: every filter below is reset.
  const resetLowerFilters = () => { setSearch(''); setEmployeeFilter(''); setSourceFilter(''); setDueFilter(null); setCreatedFrom(''); setCreatedTo(''); setNewSub(null); setPage(1); };
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useListPageState('page', 1);
  const [limit, setLimit] = useListPageState('limit', 20);
  // 26 Dec (client) — latest activity first: an older lead that calls again comes to the top.
  const [sortKey, setSortKey] = useState<SortKey>('created_at');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [importing, setImporting] = useState(false);
  // V_32.0 (client review) — Missed calls, Duplicates and Today's work are
  // filter buttons on the table (no separate panel or page). Each shows its
  // count for the chosen employee.
  const todayYmd = serverTodayYmd();
  const [missedCount, setMissedCount] = useState(0);
  const [incompleteCount, setIncompleteCount] = useState(0);
  const [assignedCounts, setAssignedCounts] = useState({ yes: 0, no: 0 });
  const [dueCounts, setDueCounts] = useState<Record<DueKey, number>>({ overdue: 0, today: 0, upcoming: 0, none: 0 });
  // V_32.0 (22 Dec) — each button's number is exactly what clicking it shows:
  // the same filters as the list (employee, search, source, dates, the tab).
  const baseFilters = useCallback(() => ({
    employee_id: employeeFilter || undefined,
    search: debouncedSearch.trim() || undefined,
    source: sourceFilter || undefined,
    created_from: createdFrom || undefined,
    created_to: createdTo || undefined,
  }), [employeeFilter, debouncedSearch, sourceFilter, createdFrom, createdTo]);
  const tabStatuses = statusFilter !== 'all' && statusFilter !== 'duplicate' && statusFilter !== 'no_recent_call' ? statusFilter
    : stage !== 'all' ? STAGES.find((s) => s.key === stage)!.statuses.join(',')
      : group !== 'all' ? GROUPS.find((g) => g.key === group)!.stages.flatMap((k) => STAGE_STATUSES[k]).join(',') : undefined;
  const loadQuickCounts = useCallback(async () => {
    const base = baseFilters();
    const newStatuses = STAGE_STATUSES.new.join(',');
    // 1 Jan 2027 — only how many (no rows): much lighter for the server.
    const total = (f: Parameters<typeof fetchLeadList>[2]) => fetchLeadList(1, 1, { ...base, ...f, count_only: true }).then((r) => r?.total ?? 0).catch(() => 0);
    const [m, inc, od, td, up, nd, ay, an] = await Promise.all([
      // 26 Dec (client) — each chip's count is for the tab picked, whatever other chip is on.
      total({ missed: true, status: newStatuses }), total({ incomplete: true, status: newStatuses }),
      total({ status: tabStatuses, due: 'overdue' }), total({ status: tabStatuses, due: 'today' }),
      total({ status: tabStatuses, due: 'upcoming' }), Promise.resolve(0),
      // 1 Jan 2027 (client) — Assigned / Not Assigned boxes: out of every lead (as the All Leads box).
      total({ assigned: 'yes' }), total({ assigned: 'no' }),
    ]);
    setAssignedCounts({ yes: ay, no: an });
    setMissedCount(m); setIncompleteCount(inc); setDueCounts({ overdue: od, today: td, upcoming: up, none: nd });
  }, [baseFilters, tabStatuses, dataScope]);
  useEffect(() => { void loadQuickCounts(); }, [loadQuickCounts]);
  // V_32.0 — the after-call popup saved a lead: show it at once.
  useEffect(() => {
    const on = () => { void fetchLeadsRef.current?.(); void loadQuickCounts(); };
    window.addEventListener('dgcrm:leads-changed', on);
    return () => window.removeEventListener('dgcrm:leads-changed', on);
  }, [loadQuickCounts]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchLeadsRef = useRef<(() => Promise<void>) | null>(null);
  const fetchLeads = useCallback(async () => {
    setLoading(true);
    try {
      const listFilters = {
        search: debouncedSearch.trim() || undefined,
        source: sourceFilter || undefined,
        created_from: createdFrom || undefined,
        created_to: createdTo || undefined,
        status: statusFilter !== 'all' && statusFilter !== 'duplicate' && statusFilter !== 'no_recent_call' ? statusFilter
          : statusFilter === 'all' && stage !== 'all' ? STAGES.find((s) => s.key === stage)!.statuses.join(',')
            : group !== 'all' ? GROUPS.find((g) => g.key === group)!.stages.flatMap((k) => STAGE_STATUSES[k]).join(',') : undefined,
      };
      const [listRes, countsRes] = await Promise.all([
        fetchLeadList(page, limit, {
          ...listFilters,
          // The backend keeps a Head to their own team (and others to themselves).
          employee_id: employeeFilter || undefined,
          is_duplicate: statusFilter === 'duplicate' ? true : undefined,
          no_recent_call: statusFilter === 'no_recent_call' ? true : undefined,
          missed: missedOnly || undefined,
          incomplete: newSub === 'incomplete' || undefined,
          assigned: assignedFilter ?? undefined,
          due: dueFilter ?? undefined,
          sort: sortKey,
          sort_dir: sortDir,
        }),
        // Tab counts follow search / employee / source / date only.
        // 26 Dec (client) — the quick chips (Overdue / Due today / Upcoming,
        // Missed / Incomplete) filter only the rows; the tab counts stay.
        fetchLeadStatusCounts({ ...baseFilters() }),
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
  }, [page, limit, missedOnly, newSub, assignedFilter, dueFilter, group, debouncedSearch, employeeFilter, sourceFilter, createdFrom, createdTo, statusFilter, stage, sortKey, sortDir, isAdmin, baseFilters, dataScope]);
  fetchLeadsRef.current = fetchLeads;

  useEffect(() => { fetchLeads(); }, [fetchLeads]);
  useOnChange(() => setPage(1), [newSub, assignedFilter, dueFilter, group, debouncedSearch, employeeFilter, sourceFilter, createdFrom, createdTo, statusFilter, stage]);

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


  // V_32.0 (client review) — tick leads, pick an employee, Assign Employee.
  const legacyAssign = usePermission('leads', 'assign');
  const canBulkAssign = isAdmin || legacyAssign || employeeOptions.length > 0;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [assignTo, setAssignTo] = useState('');
  const [assigningBulk, setAssigningBulk] = useState(false);
  useEffect(() => {
    // Only leads still shown stay ticked (page, filters or a refresh changed the rows).
    setSelectedIds((prev) => { const keep = new Set([...prev].filter((id) => allLeads.some((l) => String(l.id) === id))); return keep.size === prev.size ? prev : keep; });
  }, [allLeads]);
  useEffect(() => { if (selectedIds.size === 0) setAssignTo(''); }, [selectedIds]);
  const toggleSelected = (id: string) => setSelectedIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOnPageSelected = pageRows.length > 0 && pageRows.every((l) => selectedIds.has(String(l.id)));
  const toggleAllOnPage = () => setSelectedIds(allOnPageSelected ? new Set() : new Set(pageRows.map((l) => String(l.id))));
  const handleBulkAssign = async () => {
    if (!assignTo || selectedIds.size === 0) return;
    const who = employeeOptions.find((e) => e.id === assignTo)?.name ?? 'the employee';
    setAssigningBulk(true);
    const ids = [...selectedIds];
    const results = await Promise.allSettled(ids.map((id) => assignLead(id, [assignTo])));
    setAssigningBulk(false);
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed === 0) toast.success(`${ids.length} lead${ids.length === 1 ? '' : 's'} assigned to ${who}.`);
    else toast.error(`${ids.length - failed} assigned, ${failed} could not be assigned.`);
    setSelectedIds(new Set()); setAssignTo('');
    void fetchLeads();
  };

  // V_32.0 (client review) — the row's action icons and markers, shared by
  // the table (desktop) and the cards (phone).
  // V_32.0 (client review, 21 Dec) — the Chat History icon sits next to the
  // Last Comment, so the last talk is one click away.
  const renderChat = (l: Lead) => (
    <>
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
  const renderActions = (l: Lead) => (
    <>
                        {/* V_32.0 (client review) — View, Edit, Delete (Admin only: the
                            API refuses everyone else) and Follow-up, as small icons. */}
                        {/* V_32.0 (client review, 21 Dec) — View and Edit are one small popup. */}
                        <button type="button" className="master-icon-btn" onClick={() => setEditLead(l)}
                          title="Edit" aria-label={`Edit — ${l.name}`}><MdEdit size={15} /></button>
                        {isAdmin && (
                          <button type="button" className="master-icon-btn" onClick={() => handleDelete(l)}
                            title="Delete" aria-label={`Delete — ${l.name}`} style={{ color: '#DC2626' }}><MdDelete size={15} /></button>
                        )}

    </>
  );
  // 26 Dec (client) — "Complete" on New → Incomplete / Missed calls leads.
  const needsCompleting = (l: Lead) => (newSub === 'incomplete' || l.is_incomplete || (l.missed_calls ?? 0) > 0) && STAGE_STATUSES.new.includes(l.status as never);
  // A lead made before its latest call by more than 5 minutes was already in the CRM.
  // `withinDays`: only when that call was in the last N days (the tag on every list).
  const callerExisting = (l: Lead, withinDays?: number) => {
    const callAt = l.last_call?.at ? new Date(l.last_call.at).getTime() : NaN;
    const madeAt = l.created_at ? new Date(l.created_at).getTime() : NaN;
    if (!(Number.isFinite(callAt) && Number.isFinite(madeAt) && callAt - madeAt > 5 * 60_000)) return false;
    return withinDays == null || Date.now() - callAt <= withinDays * 86_400_000;
  };
  const renderFlags = (l: Lead) => (
    <>
                        {pending.rows.filter((r) => String(r.entity_id) === String(l.id)).map((r) => <RequestTag key={r.id} action={r.action} onClick={() => openReview(r)} />)}
                        {pendingDeletes.rows.some((d) => String(d.id) === String(l.id)) && <RequestTag action="delete" onClick={() => setShowRequests(true)} />}
                        {(l.missed_calls ?? 0) > 0 && (
                          <span title="Missed calls not returned yet" style={{ background: '#fff7ed', color: '#9a3412', borderRadius: 999, padding: '0 7px', fontSize: 10.5, fontWeight: 800, whiteSpace: 'nowrap' }}>
                            Missed {l.missed_calls}×
                          </span>
                        )}
                        {/* 26 Dec (client) — on Missed calls / Incomplete: was this number
                            already a lead before its latest call (Existing) or did the call make it (New)? */}
                        {(newSub === 'missed' || newSub === 'incomplete' || callerExisting(l, 7)) && (() => {
                          const existing = callerExisting(l);
                          return (
                            <span title={existing ? 'This number was already a lead before this call' : 'This call made the lead'}
                              style={{ background: existing ? '#dbeafe' : '#dcfce7', color: existing ? '#1e40af' : '#166534', borderRadius: 999, padding: '0 7px', fontSize: 10.5, fontWeight: 800, whiteSpace: 'nowrap' }}>
                              {existing ? 'Existing' : 'New'}
                            </span>
                          );
                        })()}
                        {l.no_recent_call && (
                          <span title="No call in the last 7 days" style={{ color: '#DC2626', display: 'inline-flex' }}>
                            <MdPhoneDisabled size={13} />
                          </span>
                        )}
    </>
  );
  const allStagesCount = STAGES.reduce((n, st) => n + st.statuses.reduce((m, x) => m + (statusCounts[x] ?? 0), 0), 0);
  const onStageChanged = () => { void fetchLeads(); void loadQuickCounts(); };
  const stageCount = (k: LeadStage) => STAGE_STATUSES[k].reduce((n, x) => n + (statusCounts[x] ?? 0), 0);
  const groupCount = (g: GroupKey) => GROUPS.find((x) => x.key === g)!.stages.reduce((n, k) => n + stageCount(k), 0);
  // 1 Jan 2027 (client) — the boxes, in the client's order. Each one is a
  // single filter: it replaces whatever box was picked before.
  type BoxKey = GroupKey | LeadStage | NewSub | 'assigned' | 'unassigned';
  const activeBox: BoxKey | null = assignedFilter === 'yes' ? 'assigned' : assignedFilter === 'no' ? 'unassigned'
    : newSub ? newSub : stage !== 'all' ? stage : statusFilter === 'all' ? group : null;
  const ic = (I: React.ComponentType<{ size?: number }>) => <I size={13} />;
  // 1 Jan 2027 (client) — four calm colours: groups, stages, calls, assignment.
  const GROUP_C = '#4338ca'; const STAGE_C = '#0f766e'; const CALL_C = '#b45309'; const ASSIGN_C = '#475569';
  const stageBox = (k: LeadStage, label: string, color: string, icon: React.ReactNode) => ({ key: k as BoxKey, label, icon, hint: STAGE_HINTS[k], color, count: stageCount(k), pick: () => pickStage(k) });
  const leadBoxes: { key: BoxKey; label: string; icon: React.ReactNode; hint?: string; color: string; count: number; pick: () => void }[] = [
    { key: 'all', label: 'All', icon: ic(MdViewList), hint: 'Every lead', color: GROUP_C, count: allStagesCount, pick: () => pickGroup('all') },
    { key: 'active', label: 'Active', icon: ic(MdTrendingUp), hint: GROUPS[1].hint, color: GROUP_C, count: groupCount('active'), pick: () => pickGroup('active') },
    { key: 'inactive', label: 'Inactive', icon: ic(MdPauseCircleOutline), hint: GROUPS[2].hint, color: GROUP_C, count: groupCount('inactive'), pick: () => pickGroup('inactive') },
    stageBox('new', 'New', STAGE_C, ic(MdFiberNew)),
    stageBox('follow_up', 'Follow Up', STAGE_C, ic(MdPhoneCallback)),
    stageBox('site_visit', 'Site Visit', STAGE_C, ic(MdLocationOn)),
    stageBox('visited', 'Visited', STAGE_C, ic(MdHowToReg)),
    stageBox('booked', 'Booked', STAGE_C, ic(MdVerified)),
    stageBox('not_booked', 'Not Booked', STAGE_C, ic(MdRemoveCircleOutline)),
    stageBox('not_interested', 'Not Interested', STAGE_C, ic(MdThumbDown)),
    { key: 'missed', label: 'Missed Call', icon: ic(MdCallMissed), hint: 'New leads with a missed call not returned yet', color: CALL_C, count: missedCount,
      pick: () => { pickStage('new'); setDueFilter(null); setNewSub('missed'); } },
    { key: 'incomplete', label: 'Incomplete Call', icon: ic(MdPendingActions), hint: 'New leads talked to but left without a remark or next follow-up', color: CALL_C, count: incompleteCount,
      pick: () => { pickStage('new'); setDueFilter(null); setNewSub('incomplete'); } },
    { key: 'assigned', label: 'Assigned', icon: ic(MdAssignmentInd), hint: 'Leads with an employee', color: ASSIGN_C, count: assignedCounts.yes,
      pick: () => { pickGroup('all'); setAssignedFilter('yes'); } },
    { key: 'unassigned', label: 'Not Assigned', icon: ic(MdPersonOff), hint: 'Leads with no employee yet', color: ASSIGN_C, count: assignedCounts.no,
      pick: () => { pickGroup('all'); setAssignedFilter('no'); } },
  ];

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
      <PhonePickRequests />
      {/* 1 Jan 2027 (client) — every filter as a small coloured box in one row
          (no tab opening another): name, its count and its share of all leads.
          A click starts clean (the filters below are reset); All Leads clears. */}
      <div className="lv-boxes" role="group" aria-label="Lead filters">
        {leadBoxes.map((b) => (
          <LeadBox key={b.key} t={t} label={b.label} icon={b.icon} hint={b.hint} count={b.count} total={allStagesCount} color={b.color}
            active={activeBox === b.key} onClick={() => { resetLowerFilters(); b.pick(); }} />
        ))}
      </div>
      {/* Approvals (Admin) and My / Team Data (a Head), when there are any. */}
      {((isAdmin && waitingCount > 0) || viewerIsHead) && (
      <div className="lv-tools lv-actions">
        {isAdmin && waitingCount > 0 && (
          <button type="button" onClick={() => setShowRequests((v) => !v)} aria-pressed={showRequests} title="Lead requests waiting for your approval"
            className="master-btn-primary" style={showRequests ? undefined : { background: t.surfaceBg, color: '#92400e', border: '1px solid #f59e0b' }}>
            <MdPendingActions size={17} /> Approvals
            <span style={{ background: showRequests ? '#fff' : '#f59e0b', color: showRequests ? '#92400e' : '#fff', borderRadius: 999, padding: '0 7px', fontSize: 11, fontWeight: 800, marginLeft: 2 }}>{waitingCount}</span>
          </button>
        )}
        <span className="lv-spacer" aria-hidden="true" />
        {viewerIsHead && (
          <div role="radiogroup" aria-label="Show data" className="flex items-center gap-2" >
            {([['mine', 'My Data', '#2563eb'], ['team', 'Team Data', '#15803d']] as const).map(([key, label, color]) => {
              const on = dataScope === key;
              return (
                <button key={key} type="button" role="radio" aria-checked={on}
                  onClick={() => { if (!on) { setDataScope(key); setScopeState(key); setPage(1); } }}
                  style={{ padding: '7px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', borderRadius: 10,
                    background: on ? color : t.inputBg, color: on ? '#fff' : t.textPrimary, border: `1px solid ${on ? color : t.inputBorder}` }}>
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>
      )}
      {/* 1 Jan 2027 (client) — one row above the table: search, sources, follow-up,
          dates, Lead Report, Upload / Export CSV (icons), Add Lead, Refresh, then one
          employee field: "All Employees" (a filter) until leads are ticked, then
          "Assign … to" with the Assign Employee button. */}
      {/* 1 Jan 2027 (client) — one row, in this order: search, employee (All Employees /
          Assign to once leads are ticked) + Assign, All Sources, Follow-up, dates,
          the reset X, Upload CSV, Download CSV, Refresh, Add Lead, Lead Report. */}
      <div className="lv-filters lv-onerow">
        <div className="master-search-box master-search-box-accent lv-search" style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}` }}>
          <MdSearch size={18} style={{ color: t.textPrimary, flexShrink: 0 }} />
          <input type="text" placeholder="Search: Name, Lead ID, Mobile, Email" value={search} onChange={(e) => setSearch(e.target.value)}
            className="master-search-input" style={{ color: t.inputText }} aria-label="Search leads" />
        </div>
        {(showEmployeeFilter || canBulkAssign) && (() => {
          const assignMode = canBulkAssign && selectedIds.size > 0;
          return (
            <div className="lv-assign">
              <select value={assignMode ? assignTo : employeeFilter} disabled={assigningBulk}
                onChange={(e) => (assignMode ? setAssignTo(e.target.value) : setEmployeeFilter(e.target.value))}
                aria-label={assignMode ? 'Assign employee' : 'Employee'} title={assignMode ? 'Pick who gets the ticked leads' : 'Show one employee\'s leads'}
                style={{ background: assignMode ? `${accent}12` : t.inputBg, border: `1px solid ${assignMode ? accent : t.inputBorder}`, borderRadius: 8, padding: '8px 10px', color: t.inputText, fontSize: 12.5, minWidth: 0, fontWeight: assignMode ? 700 : 400 }}>
                <option value="">{assignMode ? `Assign ${selectedIds.size} lead${selectedIds.size === 1 ? '' : 's'} to…` : 'All Employees'}</option>
                {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
              {canBulkAssign && (
                <button type="button" className="master-btn-primary" onClick={() => void handleBulkAssign()}
                  disabled={!assignMode || !assignTo || assigningBulk} title={assignMode ? undefined : 'Tick leads in the table first'}
                  style={{ whiteSpace: 'nowrap', ...(!assignMode || !assignTo ? { opacity: 0.5, cursor: 'not-allowed' } : {}) }}>
                  <MdPersonAdd size={17} /> {assigningBulk ? 'Assigning…' : 'Assign'}
                </button>
              )}
            </div>
          );
        })()}
        <SourceFilter t={t} value={sourceFilter} onChange={setSourceFilter} style={{ width: 136 }} />
        {/* 26 Dec (client) — Overdue / Due today / Upcoming moved out of the
            chips into one "Follow-up" filter here, beside the other filters
            (it filters the rows only; the tab counts never change with it). */}
        <FollowUpFilter t={t} value={dueFilter === 'none' ? null : dueFilter} counts={dueCounts} style={{ minWidth: 122, flex: '0 0 auto' }}
          onChange={(v) => { setDueFilter(v); if (v) setNewSub(null); }} />
        <DateRangeFilter t={t} from={createdFrom} to={createdTo} today={todayYmd} style={{ width: 184 }}
          onChange={(f, to) => { setCreatedFrom(f); setCreatedTo(to); }} />
        {anyFilterApplied && (
          <button type="button" onClick={clearAllFilters} title="Reset filters" aria-label="Reset Filters" className="master-btn-icon"
            style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
            <MdClose size={18} />
          </button>
        )}
        {isAdmin && (
          <>
            <button type="button" onClick={handleImportClick} disabled={importing} className="master-btn-icon" title="Upload CSV" aria-label="Upload CSV"
              style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
              <MdArrowUpward size={22} className={importing ? 'animate-spin' : ''} />
            </button>
            <input ref={fileInputRef} type="file" accept=".csv" onChange={handleImportFile} style={{ display: 'none' }} />
            {/* V_25.0 — Export CSV is Admin-only (refused server-side too). */}
            <button type="button" onClick={handleExport} className="master-btn-icon" title="Download CSV" aria-label="Download CSV"
              style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
              <MdArrowDownward size={22} />
            </button>
          </>
        )}
        <button type="button" onClick={() => { void fetchLeads(); void loadQuickCounts(); }} title="Refresh" aria-label="Refresh" className="master-btn-icon"
          style={{ background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff' }}>
          <MdRefresh size={18} className={loading ? 'animate-spin' : ''} />
        </button>
        <button type="button" onClick={() => navigate(`${basePath}/add`)} className="master-btn-primary" style={{ whiteSpace: 'nowrap' }}>
          <MdAdd size={18} /> Add Lead
        </button>
        <button type="button" onClick={() => navigate(`${basePath}/report`)} className="master-btn-primary lv-report-btn" title="Open the Lead Report: calls, follow-ups, sources and team"
          style={{ background: 'linear-gradient(135deg, #1e3a8a, #3730a3)', color: '#fff', border: '1px solid #1e3a8a', whiteSpace: 'nowrap' }}>
          <MdInsights size={17} /> Lead Report
        </button>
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
            {canBulkAssign && pageRows.length > 0 && !loading && (
              <label className="flex items-center gap-2" style={{ fontSize: 13, fontWeight: 600, color: t.textPrimary, padding: '0 2px' }}>
                <input type="checkbox" checked={allOnPageSelected} onChange={toggleAllOnPage} style={{ width: 18, height: 18 }} /> Select all on this page
              </label>
            )}
            {loading ? (
              <div style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>Loading leads...</div>
            ) : pageRows.length === 0 ? (
              <div style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>No leads found.</div>
            ) : pageRows.map((l) => (
              <article key={l.id} className="lv-card" style={{ background: t.surfaceBg, border: `1px solid ${selectedIds.has(String(l.id)) ? accent : t.surfaceBorder}` }}>
                <div className="lv-card-top">
                  <div className="flex items-start gap-2" style={{ minWidth: 0 }}>
                    {canBulkAssign && (
                      <input type="checkbox" checked={selectedIds.has(String(l.id))} onChange={() => toggleSelected(String(l.id))}
                        aria-label={`Select ${l.name}`} style={{ width: 18, height: 18, marginTop: 2, flexShrink: 0 }} />
                    )}
                    <div style={{ minWidth: 0, display: 'grid', gap: 5 }}>
                      <span className="flex items-center gap-1.5" style={{ flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, fontSize: 15, color: t.textPrimary, overflowWrap: 'anywhere' }}>{l.name}</span>
                        <LeadIdBadge isDark={isDark} code={leadCode(l.id)} />
                        {renderFlags(l)}
                      </span>
                      <ContactBadges t={t} isDark={isDark} mobile={l.mobile_number} place={placeOf(l)} tel />
                    </div>
                  </div>
                  <div style={{ display: 'grid', justifyItems: 'end', gap: 6, flexShrink: 0 }}>
                    {/* 28 Dec (client) — a lead to complete shows only Complete; its category is set there. */}
                    {needsCompleting(l) ? <LeadStageSelect t={t} lead={l} isAdmin={isAdmin} onChanged={onStageChanged} complete />
                      : <LeadStageSelect t={t} lead={l} isAdmin={isAdmin} onChanged={onStageChanged} />}
                  </div>
                </div>
                <div className="lv-card-meta">
                  <SourceBadge source={l.source} />
                  <span style={{ fontSize: 12, color: t.textSecondary, display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>Assign To: <b style={{ color: t.textPrimary }}><AssignToCell t={t} assignedTo={l.assigned_to} byHead={l.assigned_by_head} /></b></span>
                </div>
                <div className="lv-card-split">
                  <div style={{ background: t.insetBg, borderRadius: 10, padding: '8px 10px', minWidth: 0 }}>
                    <div className="lv-card-label" style={{ color: t.textSecondary }}>Last Comment</div>
                    <div className="flex items-start gap-2">{renderChat(l)}<div style={{ minWidth: 0 }}><LastCommentCell t={t} remark={l.last_remark} /></div></div>
                  </div>
                  <div style={{ background: t.insetBg, borderRadius: 10, padding: '8px 10px', minWidth: 0 }}>
                    <div className="lv-card-label" style={{ color: t.textSecondary }}>Follow-up</div>
                    <FollowUpCell t={t} status={l.status} createdAt={l.created_at} nextAt={l.next_call_scheduled_at} lastRemark={l.last_remark} lastCall={l.last_call} />
                  </div>
                </div>
                <div className="lv-card-foot">
                  <span />
                  <div className="flex items-center gap-2">{renderActions(l)}</div>
                </div>
              </article>
            ))}
          </div>
        ) : (
        <div className="master-table-scroll">
          <table className="master-table" style={{ minWidth: 1100 }}>
            <thead>
              <tr className="master-table-header-gradient" style={{ background: t.insetBg }}>
                {canBulkAssign && (
                  <th className="master-table-header-gradient" style={{ width: CHECK_COL_WIDTH, minWidth: CHECK_COL_WIDTH, maxWidth: CHECK_COL_WIDTH, padding: '0 !important', textAlign: 'center', position: 'sticky', left: 0, zIndex: 3, background: t.insetBg }}>
                    <input type="checkbox" checked={allOnPageSelected} onChange={toggleAllOnPage} aria-label="Select all leads on this page" style={{ width: 16, height: 16, cursor: 'pointer' }} />
                  </th>
                )}
                <th className="master-table-actions-th master-table-header-gradient" style={{
                  width: ACTION_COL_WIDTH, minWidth: ACTION_COL_WIDTH, maxWidth: ACTION_COL_WIDTH, left: canBulkAssign ? CHECK_COL_WIDTH : 0,
                  background: t.insetBg, borderRight: `2px solid ${t.divider}`, boxShadow: '4px 0 8px rgba(0,0,0,0.06)',
                }}>Action</th>
                <SortableTh label="Name" active={sortKey === 'name'} dir={sortDir} onClick={() => toggleSort('name')} />
                <SortableTh label="Category" active={sortKey === 'status'} dir={sortDir} onClick={() => toggleSort('status')} />
                <th className="master-table-th">Source</th>
                <th className="master-table-th">Last Comment</th>
                <th className="master-table-th">Follow-up</th>
                <th className="master-table-th">Assign To</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} style={{ padding: 28, textAlign: 'center' }}>Loading leads...</td></tr>
              ) : pageRows.length === 0 ? (
                <tr><td colSpan={8} style={{ padding: 28, textAlign: 'center' }}>No leads found.</td></tr>
              ) : (
                pageRows.map((l) => (
                  <tr key={l.id} className="master-table-row-hover" style={{ borderTop: `1px solid ${t.divider}`, background: selectedIds.has(String(l.id)) ? `${accent}10` : undefined }}>
                    {canBulkAssign && (
                      <td style={{ width: CHECK_COL_WIDTH, minWidth: CHECK_COL_WIDTH, maxWidth: CHECK_COL_WIDTH, padding: 0, textAlign: 'center', position: 'sticky', left: 0, zIndex: 1, background: t.surfaceBg }}>
                        <input type="checkbox" checked={selectedIds.has(String(l.id))} onChange={() => toggleSelected(String(l.id))}
                          aria-label={`Select ${l.name}`} style={{ width: 16, height: 16, cursor: 'pointer' }} />
                      </td>
                    )}
                    <td className="master-table-actions-td" style={{
                      width: ACTION_COL_WIDTH, minWidth: ACTION_COL_WIDTH, maxWidth: ACTION_COL_WIDTH, left: canBulkAssign ? CHECK_COL_WIDTH : 0,
                      background: t.surfaceBg, borderRight: `2px solid ${t.divider}`, boxShadow: '4px 0 8px rgba(0,0,0,0.06)',
                    }}>
                      <div className="flex items-center justify-center gap-1">
                        {renderActions(l)}
                      </div>
                    </td>
                    <td style={{ minWidth: 240 }}>
                      <div className="flex items-center gap-2">
                        {/* V_32.0 (client review) — no photo/initials circle. Line 1: name, Lead ID,
                            then the missed-call / no-call markers; line 2: mobile and address. */}
                        <span className="flex flex-col" style={{ lineHeight: 1.25, gap: 5, minWidth: 0 }}>
                          <span className="flex items-center gap-1.5" style={{ flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
                            <span style={{ fontWeight: 700 }}>{l.name}</span>
                            <LeadIdBadge isDark={isDark} code={leadCode(l.id)} />
                            {renderFlags(l)}
                          </span>
                          <ContactBadges t={t} isDark={isDark} mobile={l.mobile_number} place={placeOf(l)} />
                        </span>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>
                        {needsCompleting(l) ? <LeadStageSelect t={t} lead={l} isAdmin={isAdmin} onChanged={onStageChanged} complete />
                          : <LeadStageSelect t={t} lead={l} isAdmin={isAdmin} onChanged={onStageChanged} />}
                      </div>
                    </td>
                    <td><SourceBadge source={l.source} /></td>
                    <td style={{ minWidth: 180, maxWidth: 230 }}>
                      <div className="flex items-start gap-2">{renderChat(l)}<div style={{ minWidth: 0 }}><LastCommentCell t={t} remark={l.last_remark} /></div></div>
                    </td>
                    <td style={{ minWidth: 300 }}><FollowUpCell t={t} status={l.status} createdAt={l.created_at} nextAt={l.next_call_scheduled_at} lastRemark={l.last_remark} lastCall={l.last_call} /></td>
                    <td><AssignToCell t={t} assignedTo={l.assigned_to} byHead={l.assigned_by_head} /></td>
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
      {editLead && <LeadEditModal t={t} accent={accent} lead={editLead} onClose={() => setEditLead(null)} onSaved={() => void fetchLeads()} />}
      {chatLead && <LeadFollowUpChat t={t} accent={accent} lead={chatLead} onClose={() => setChatLead(null)} />}
    </div>
  );
};

export default LeadListView;
