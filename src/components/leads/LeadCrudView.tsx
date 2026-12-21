// src/components/leads/LeadCrudView.tsx
// Shared Add / Edit / View for a single Lead — used by both Admin and
// Employee portals. View/Edit modes also show the assign-employees control
// and the threaded comment/activity timeline (legacy LeadComment.
// ParentCommentId — see leads.service.ts on the backend for how a comment
// row's parent_id makes it a reply).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { fetchRequestRecord, RequestRecord, rejectChangeRequest } from '../../services/changeRequestsService';
import { ReviewBanner } from '../approvals/ReviewBanner';
import { toast } from '@/utils/toast';
import { MdSave, MdArrowBack, MdReply, MdSend, MdPersonAdd } from 'react-icons/md';

import { useAppearanceTokens } from '../../styles/appearanceTokens';
import { usePermission } from '../../hooks/usePermission';
import { getAccordionCardStyle, getAccordionHeaderStyle, getFormInputStyle, FormField } from '../../components/common/MasterListUI';
import { PhoneInput } from '../../components/common/PhoneInput';
import { ValidationErrorSummary } from '../../components/common/ValidationErrorSummary';
import { phoneNumberError } from '../../utils/phoneValidation';
import {
  fetchLeadById, createLead, updateLead, assignLead, fetchLeadActivities, addLeadComment, fetchLeadFollowUps, LeadFollowUps,
} from '../../services/leadService';
import { areaRoleLabel, fetchEmployeesWithArea } from '../../services/accessService';
import { FetchEmployeeDetails } from '../../services/employeeDetailsService';
import { useAccessProfile } from '../../hooks/useAccessProfile';
import { Lead, LeadActivity, LeadStatus, LEAD_STATUSES, LEAD_STATUS_LABELS, CreateLeadPayload } from '../../types/index';
import { toLocalYmd, formatDate, showAlert } from '../../utils';
import LeadStatusBadge from './LeadStatusBadge';
import DateInput from '../common/DateInput';
import CallHistoryCard from '../calls/CallHistoryCard';
import LeadTimeline from './LeadTimeline';
import { fetchLeadCalls, CallLog } from '../../services/callService';
import { useAppSelector } from '../../hooks';
import { canMoveLead } from '../../utils/leadStages';
import { LEAD_SOURCE_OPTIONS, sourceKey } from '../../utils/leadCode';
import { TIME_SLOTS, slotPast, todayYmd, maxFollowUpYmd } from './LeadStageSelect';
import { fetchLeadProjects, changeLeadStage, LeadStageChange } from '../../services/leadService';
import { stageOf } from '../../utils/leadStages';

const STAGE_REASONS: { value: NonNullable<LeadStageChange['reason']>; label: string }[] = [
  { value: 'budget', label: 'Budget too high' }, { value: 'location', label: 'Location not suitable' },
  { value: 'already_bought', label: 'Bought elsewhere' }, { value: 'just_enquiry', label: 'Just enquiring' },
  { value: 'possession', label: 'Wants ready possession' }, { value: 'other', label: 'Other reason' },
];

// V_31.0 (client review) — the Add Lead form keeps only the old screen's
// fields; Edit / View still show every field.
// V_32.0 (client review) — "Lead Category" on the Add Lead form is the
// lead's starting stage.
const ADD_LEAD_CATEGORIES: { value: LeadStatus; label: string }[] = [
  { value: 'new', label: 'New Lead' }, { value: 'follow_up', label: 'Follow up' },
  { value: 'site_visit_scheduled', label: 'Site visit' }, { value: 'visited', label: 'Visited' },
  { value: 'booked', label: 'Booked' }, { value: 'not_booked', label: 'Not Booked' },
  { value: 'not_interested', label: 'Not Interested' },
];

export type LeadCrudMode = 'add' | 'edit' | 'view';

interface Props {
  mode: LeadCrudMode;
  basePath: string; // e.g. '/admin/crm/leads' or '/employee/leads'
}

const EMPTY_FORM: CreateLeadPayload = {
  name: '', mobile_country_code: '+91', mobile_number: '', whatsapp_country_code: '+91', whatsapp_number: '',
  alternate_country_code: '+91', alternate_number: '', email: '',
  address: '', city: '', state: '', pincode: '', occupation: '', company_name: '',
  source: '', category: 'cold', sub_category: '', budget: null, deal_amount: null,
  looking_for: '', carpet_size: '', how_will_fund: '', current_residence: '', purpose_buying: '',
  how_did_you_know: '', preferred_call_time: '', next_call_scheduled_at: '', initial_comment: '', remark: '',
  status: '' as LeadStatus, project_id: '', cp_firm_name: '', cp_name: '', cp_validity: '', channel_partner_id: '',
};

const toDateOnly = (iso: string | null | undefined): string => toLocalYmd(iso);

// Indian comma grouping while typing — same pattern as
// CustomerDetailsCrudPage.tsx's formatAmountDisplay, adapted for Budget/
// Deal Amount's number|null underlying type (Customer's own amount fields
// are plain strings; these two aren't).
const formatAmountDisplay = (n: number | null | undefined): string => (n == null ? '' : n.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const parseAmountInput = (raw: string): number | null => {
  const digits = raw.replace(/[^\d.]/g, '');
  return digits === '' ? null : Number(digits);
};

const LeadCrudView: React.FC<Props> = ({ mode, basePath }) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { isDark, t, accent, duplicateIcon, systemBorder, cssVars } = useAppearanceTokens();
  const isView = mode === 'view';
  const isAdd = mode === 'add';
  const role = useAppSelector((s) => s.auth.role);
  const isAdminUser = role === 'admin' || role === 'superadmin';
  // V_26.0 — ?review=<request id> (Admin, Add): the form opens filled with
  // an employee's lead request; saving approves it with any changes.
  const [reviewParams] = useSearchParams();
  const reviewId = isAdd && basePath.startsWith('/admin') ? reviewParams.get('review') : null;
  const [review, setReview] = useState<RequestRecord | null>(null);
  // V_24.0 — the "Assigned Employees" card is only shown to a caller who
  // actually has the new Leads.assign permission (admin/superadmin
  // always do, per usePermission's own bypass) — matches the backend's
  // now-permission-gated POST /leads/:id/assign route.
  const legacyAssignLeads = usePermission('leads', 'assign');
  // V_25.0 — a Sales Head assigns their team's leads to their own Executives.
  const access = useAccessProfile();
  const leadTeam = !legacyAssignLeads ? (access.profile?.lead_team ?? []) : [];
  const canAssignLeads = legacyAssignLeads || leadTeam.length > 0;

  const [form, setForm] = useState<CreateLeadPayload>(EMPTY_FORM);
  const [lead, setLead] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(!isAdd);
  const [saving, setSaving] = useState(false);

  const [employeeOptions, setEmployeeOptions] = useState<{ id: string; name: string }[]>([]);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [assigning, setAssigning] = useState(false);

  const [activities, setActivities] = useState<LeadActivity[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);
  // V_31.0 — calls and linked tasks shown in the same timeline.
  const [calls, setCalls] = useState<CallLog[]>([]);
  const [followUps, setFollowUps] = useState<LeadFollowUps>({ tasks: [], decisions: [] });
  const [newComment, setNewComment] = useState('');
  const [replyTo, setReplyTo] = useState<LeadActivity | null>(null);
  const [posting, setPosting] = useState(false);

  const set = (field: keyof CreateLeadPayload, value: unknown) => setForm((f) => ({ ...f, [field]: value }));
  // V_32.0 — Add Lead: Project Name list, and the follow-up as a date (today
  // or later) plus an hourly time slot.
  const [projectOptions, setProjectOptions] = useState<{ id: string | null; name: string }[]>([]);
  const [fuDate, setFuDate] = useState('');
  // V_32.0 — a stage change on Edit, like the list's popup, needs a remark (and a reason for Not Interested).
  const [stageRemark, setStageRemark] = useState('');
  const [stageReason, setStageReason] = useState<LeadStageChange['reason'] | ''>('');
  const [fuTime, setFuTime] = useState('');
  // V_32.0 (client review) — Edit Lead uses the same short form as Add Lead.
  const isForm = !isView;
  const isEdit = mode === 'edit';
  const statusChanged = isAdd || (!!lead && form.status !== lead.status);
  const needsFollowUp = isForm && statusChanged && (form.status === 'follow_up' || form.status === 'site_visit_scheduled');
  useEffect(() => {
    if (!isForm) return;
    fetchLeadProjects().then(setProjectOptions).catch(() => { /* the dropdown stays empty — harmless */ });
  }, [isForm]);
  const followUpError = (): string => {
    if (!isForm) return '';
    if (!fuDate && !fuTime) return needsFollowUp ? 'Pick the follow-up date and time.' : '';
    if (!fuDate) return 'Pick the follow-up date.';
    if (!fuTime) return 'Pick the follow-up time.';
    if (slotPast(fuDate, fuTime)) return 'Pick a follow-up date and time from now on.';
    if (fuDate > maxFollowUpYmd()) return 'A follow-up can be at most 2 months ahead.';
    return '';
  };

  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const setFieldRef = (key: string) => (el: HTMLDivElement | null) => { fieldRefs.current[key] = el; };

  // Global validation error summary (item 7) — Lead has almost no required
  // fields server-side (CreateLeadSchema only hard-requires `name`;
  // mobile_number/email are optional but must be valid IF provided), so
  // this list stays intentionally short rather than inventing new
  // required fields the backend doesn't actually enforce.
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const validationChecks: { field: string; message: string; failed: () => boolean }[] = [
    { field: 'name', message: isAdd ? 'Please enter the Full Name.' : 'Please enter the Lead Name.', failed: () => !form.name?.trim() },
    { field: 'mobile_number', message: 'Please enter the Mobile Number.', failed: () => isAdd && !form.mobile_number?.trim() },
    { field: 'mobile_number', message: phoneNumberError(form.mobile_country_code ?? '+91', form.mobile_number ?? ''), failed: () => !!phoneNumberError(form.mobile_country_code ?? '+91', form.mobile_number ?? '') },
    { field: 'whatsapp_number', message: phoneNumberError(form.whatsapp_country_code ?? '+91', form.whatsapp_number ?? ''), failed: () => !!phoneNumberError(form.whatsapp_country_code ?? '+91', form.whatsapp_number ?? '') },
    { field: 'alternate_number', message: phoneNumberError(form.alternate_country_code ?? '+91', form.alternate_number ?? ''), failed: () => !!phoneNumberError(form.alternate_country_code ?? '+91', form.alternate_number ?? '') },
    { field: 'email', message: 'Please enter a valid Email address.', failed: () => !!form.email && !EMAIL_RE.test(form.email) },
    // V_32.0 (client review) — Lead Category, Source and Project Name are needed on Add and Edit.
    { field: 'project_id', message: 'Please select the Project Name.', failed: () => isForm && !form.project_id && !form.project_name?.trim() },
    { field: 'status', message: 'Please select the Lead Category.', failed: () => isForm && !form.status },
    { field: 'source', message: 'Please select the Source.', failed: () => isForm && !String(form.source ?? '').trim() },
    { field: 'follow_up', message: followUpError(), failed: () => !!followUpError() },
    { field: 'stage_reason', message: 'Pick why they are not interested.', failed: () => isEdit && statusChanged && form.status === 'not_interested' && !stageReason },
    { field: 'stage_remark', message: 'Write a remark for the stage change.', failed: () => isEdit && statusChanged && !stageRemark.trim() },
  ];
  const getFirstInvalid = () => validationChecks.find((c) => c.failed()) ?? null;
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const activeErrors = submitAttempted ? validationChecks.filter((c) => c.failed()) : [];
  const errorFor = (field: string): string | undefined =>
    submitAttempted ? validationChecks.find((c) => c.field === field && c.failed())?.message : undefined;
  const revealInvalidField = (field: string) => {
    const el = fieldRefs.current[field];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.querySelector<HTMLElement>('input, select, button, textarea')?.focus();
  };

  const loadLead = useCallback(async () => {
    if (isAdd || !id) return;
    setLoading(true);
    try {
      const res = await fetchLeadById(id);
      if (res.success) {
        const l = res.data;
        setLead(l);
        setForm({
          name: l.name, mobile_country_code: l.mobile_country_code || '+91', mobile_number: l.mobile_number,
          whatsapp_country_code: l.whatsapp_country_code || '+91', whatsapp_number: l.whatsapp_number,
          alternate_country_code: l.alternate_country_code || '+91', alternate_number: l.alternate_number,
          email: l.email, address: l.address, city: l.city,
          state: l.state, pincode: l.pincode, occupation: l.occupation, company_name: l.company_name,
          source: l.source, category: l.category, sub_category: l.sub_category,
          budget: l.budget, deal_amount: l.deal_amount, looking_for: l.looking_for,
          carpet_size: l.carpet_size, how_will_fund: l.how_will_fund, current_residence: l.current_residence,
          purpose_buying: l.purpose_buying, how_did_you_know: l.how_did_you_know,
          preferred_call_time: l.preferred_call_time, next_call_scheduled_at: toDateOnly(l.next_call_scheduled_at),
          initial_comment: l.initial_comment, remark: l.remark, status: l.status,
          project_id: l.project_id, cp_firm_name: l.cp_firm_name, cp_name: l.cp_name,
          cp_validity: toDateOnly(l.cp_validity), channel_partner_id: l.channel_partner_id,
        });
        setSelectedEmployeeIds((l.assigned_employees ?? []).map((e) => e.id));
        // The follow-up already set, when it is still ahead (its time if it is on a slot).
        const at = l.next_call_scheduled_at ? new Date(l.next_call_scheduled_at) : null;
        if (at && !Number.isNaN(at.getTime()) && at.getTime() > Date.now()) {
          const hhmm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
          setFuDate(toLocalYmd(at.toISOString()));
          setFuTime(TIME_SLOTS.some((x) => x.value === hhmm) ? hhmm : '');
        } else { setFuDate(''); setFuTime(''); }
      } else {
        toast.error('Failed to load lead');
      }
    } catch {
      toast.error('Failed to load lead. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [id, isAdd]);

  useEffect(() => { loadLead(); }, [loadLead]);
  useEffect(() => {
    if (!reviewId) return;
    fetchRequestRecord(reviewId).then((rr) => {
      setReview(rr);
      const v = rr.record as Partial<CreateLeadPayload>;
      setForm((f) => ({ ...f, ...Object.fromEntries(Object.entries(v).filter(([k, val]) => k in EMPTY_FORM && val !== undefined)) }));
      // The request's follow-up, when it falls on a slot of the list.
      const at = v.next_call_scheduled_at ? new Date(v.next_call_scheduled_at) : null;
      if (at && !Number.isNaN(at.getTime())) {
        const ymd = toLocalYmd(at.toISOString());
        const hhmm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
        if (ymd >= todayYmd()) { setFuDate(ymd); if (TIME_SLOTS.some((x) => x.value === hhmm)) setFuTime(hhmm); }
      }
    }).catch((e) => {
      toast.error(e instanceof Error && /^This request was already/.test(e.message) ? e.message : 'This request could not be opened. It may already be approved or rejected.');
      navigate(`${basePath}?approvals=1`);
    });
  }, [reviewId]);
  const handleRejectReview = async () => {
    if (!reviewId) return;
    const { isConfirmed, note } = await showAlert.confirmWithNote('Reject this request? Nothing is saved; the employee sees your note on My Requests.',
      'Reject Request?', 'Reject', 'Reason for the employee (optional)');
    if (!isConfirmed) return;
    try { await rejectChangeRequest(reviewId, note || undefined); toast.success('Request rejected.'); navigate(`${basePath}?approvals=1`); }
    catch (e: any) { toast.error(e?.response?.data?.message || 'Failed to reject the request.'); }
  };

  useEffect(() => {
    if (leadTeam.length > 0) {
      setEmployeeOptions(leadTeam.map((m) => ({ id: String(m.id), name: m.name })));
      return;
    }
    // V_26.0 — only employees whose department has Leads (Sales), not e.g.
    // Recovery; if that list can't load, everyone is offered as before.
    // V_29.0 — each name shows the Sales role that gives Leads ("Sales · Head").
    Promise.all([FetchEmployeeDetails(1, 500, undefined, true), fetchEmployeesWithArea('leads').catch(() => null)])
      .then(([res, withLeads]) => {
        if (res.success) setEmployeeOptions(res.rows
          .filter((e) => !withLeads || withLeads.has(String(e.id)))
          .map((e) => {
            const role = areaRoleLabel(withLeads?.get(String(e.id)));
            return { id: e.id, name: `${`${e.first_name} ${e.last_name}`.trim()}${role ? ` — ${role}` : ''}` };
          }));
      })
      .catch(() => { /* dropdown staying empty is a harmless degrade */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadTeam.map((m) => m.id).join(',')]);

  const loadActivities = useCallback(async () => {
    if (isAdd || !id) return;
    setLoadingActivities(true);
    try {
      const [acts, cl, fu] = await Promise.all([fetchLeadActivities(id), fetchLeadCalls(id).catch(() => [] as CallLog[]), fetchLeadFollowUps(id)]);
      setActivities(acts);
      setCalls(cl);
      setFollowUps(fu);
    } catch {
      toast.error('Failed to load activity timeline.');
    } finally {
      setLoadingActivities(false);
    }
  }, [id, isAdd]);

  useEffect(() => { loadActivities(); }, [loadActivities]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    const invalid = getFirstInvalid();
    if (invalid) { revealInvalidField(invalid.field); return; }
    setSaving(true);
    try {
      const followUpAt = fuDate && fuTime ? new Date(`${fuDate}T${fuTime}:00`).toISOString() : '';
      if (reviewId) {
        await createLead({ ...form, next_call_scheduled_at: followUpAt || form.next_call_scheduled_at }, reviewId);
        showAlert.approved('The new lead was approved and added.');
        navigate(`${basePath}?approvals=1`);
        return;
      }
      if (isAdd) {
        const res = await createLead({ ...form, status: form.status || 'new', next_call_scheduled_at: followUpAt });
        if (res.pending) {
          toast.success('Lead submitted for admin approval.');
          navigate(basePath);
          return;
        }
        // Assigned Employees, picked on the same form.
        const ids = leadTeam.length > 0
          ? selectedEmployeeIds.filter((eid) => leadTeam.some((m) => String(m.id) === String(eid)))
          : selectedEmployeeIds;
        if (canAssignLeads && ids.length > 0) {
          try { await assignLead(String(res.data.id), ids); }
          catch (err: any) { toast.error(err?.response?.data?.message || 'Lead created, but it could not be assigned. Assign it from the lead page.'); }
        }
        toast.success(res.data.is_duplicate ? 'Lead created — flagged as a possible duplicate.' : 'Lead created successfully.');
        // V_32.0 — back to the Leads list (newest first), the new lead on top.
        navigate(basePath);
      } else if (id) {
        // A follow-up picked here replaces the saved one; else the saved one stays.
        // A stage change goes through the same rule as the list's popup
        // (follow-up + remark → Chat History), after the other fields save.
        const newStage = statusChanged ? stageOf(form.status) : null;
        await updateLead(id, { ...form, status: newStage ? lead?.status : form.status, next_call_scheduled_at: followUpAt || lead?.next_call_scheduled_at || undefined });
        if (newStage && newStage !== 'existing_customer') {
          await changeLeadStage(id, {
            stage: newStage as LeadStageChange['stage'],
            at: followUpAt ? new Date(followUpAt).getTime() : null,
            reason: form.status === 'not_interested' && stageReason ? stageReason : undefined,
            note: stageRemark.trim(),
          });
        }
        // Assign Employee is on the same form now.
        const before = (lead?.assigned_employees ?? []).map((x) => String(x.id)).sort().join(',');
        const ids = leadTeam.length > 0
          ? selectedEmployeeIds.filter((eid) => leadTeam.some((m) => String(m.id) === String(eid)))
          : selectedEmployeeIds;
        if (canAssignLeads && ids.length > 0 && [...ids].map(String).sort().join(',') !== before) {
          try { await assignLead(id, ids); }
          catch (err: any) { toast.error(err?.response?.data?.message || 'Lead updated, but the assignment could not be saved.'); }
        }
        toast.success('Lead updated successfully.');
        navigate(basePath);
      }
    } catch (err: any) {
      const detail = err?.response?.data?.errors?.[0]?.message || err?.response?.data?.message;
      // V_32.0 — same mobile + email as another lead: say who has it.
      if (err?.response?.data?.code === 'LEAD_EXISTS') { void showAlert.warning(detail, 'Lead already exists'); return; }
      toast.error(detail || (isAdd ? 'Failed to create lead.' : 'Failed to update lead.'));
    } finally {
      setSaving(false);
    }
  };

  const handleAssign = async () => {
    if (!id || selectedEmployeeIds.length === 0) { toast.error('Select at least one employee.'); return; }
    setAssigning(true);
    try {
      // A Head may only pick their Executives (they stay assigned themselves).
      const ids = leadTeam.length > 0
        ? selectedEmployeeIds.filter((eid) => leadTeam.some((m) => String(m.id) === String(eid)))
        : selectedEmployeeIds;
      await assignLead(id, ids);
      toast.success('Lead assigned successfully.');
      loadLead();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to assign lead.');
    } finally {
      setAssigning(false);
    }
  };

  const handlePostComment = async () => {
    if (!id || !newComment.trim()) return;
    setPosting(true);
    try {
      await addLeadComment(id, newComment.trim(), replyTo?.id ?? null);
      setNewComment('');
      setReplyTo(null);
      loadActivities();
    } catch {
      toast.error('Failed to post comment.');
    } finally {
      setPosting(false);
    }
  };

  // Group the flat activity list into top-level entries with their replies
  // nested underneath — status_change entries never have replies.
  const threaded = useMemo(() => {
    const byParent = new Map<string, LeadActivity[]>();
    const top: LeadActivity[] = [];
    for (const a of activities) {
      if (a.parent_id) {
        const list = byParent.get(a.parent_id) ?? [];
        list.push(a);
        byParent.set(a.parent_id, list);
      } else {
        top.push(a);
      }
    }
    return top.map((a) => ({ ...a, replies: (byParent.get(a.id) ?? []).sort((x, y) => x.action_date.localeCompare(y.action_date)) }));
  }, [activities]);

  if (loading) return <div className="master-page" style={{ padding: 40, textAlign: 'center' }}>Loading...</div>;

  const cardStyle = getAccordionCardStyle(t);
  const headerStyle = getAccordionHeaderStyle(t, true);
  const gridStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, padding: 16 };

  return (
    <div className="master-page" style={{ ...cssVars, fontFamily: t.fontFamily }}>
      <div className="flex items-center gap-3" style={{ marginBottom: 16 }}>
        <button type="button" onClick={() => navigate(basePath)} className="master-btn-icon"
          style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary }}>
          <MdArrowBack size={18} />
        </button>
        <div>
          <div style={{ fontSize: 18, fontWeight: 700, color: t.textPrimary }}>
            {reviewId ? 'Review New Lead' : isAdd ? 'Add Lead' : isView ? form.name || 'Lead' : `Edit — ${form.name}`}
          </div>
          {!isAdd && lead && (
            <div className="flex items-center gap-2" style={{ marginTop: 4 }}>
              <LeadStatusBadge status={lead.status} isDark={isDark} />
              {lead.is_duplicate && <span style={{ fontSize: 11, color: duplicateIcon, fontWeight: 600 }}>Possible duplicate</span>}
              {lead.no_recent_call && <span style={{ fontSize: 11, color: '#DC2626', fontWeight: 600 }}>No call in 7 days</span>}
            </div>
          )}
        </div>
      </div>

      <ValidationErrorSummary
        t={t}
        errors={activeErrors.map((c) => ({ field: c.field, message: c.message }))}
        onErrorClick={revealInvalidField}
      />

      {review && <ReviewBanner t={t} isDark={isDark} review={review} noun="lead" />}
      <form onSubmit={handleSubmit}>
        {isForm ? (
        <div style={cardStyle}>
          {/* V_32.0 (client review) — the Add / Edit Lead fields, in this order. */}
          <div style={{ ...gridStyle, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
            <FormField label="Full Name *" t={t} error={errorFor('name')} fieldRef={setFieldRef('name')}>
              <input required value={form.name} onChange={(e) => set('name', e.target.value)} style={getFormInputStyle(t)} />
            </FormField>
            <FormField label={isAdd ? 'Mobile Number *' : 'Mobile Number'} t={t} error={errorFor('mobile_number')} fieldRef={setFieldRef('mobile_number')}>
              <PhoneInput theme={t} placeholder="Enter mobile number"
                code={form.mobile_country_code ?? '+91'} onCodeChange={(v) => set('mobile_country_code', v)}
                number={form.mobile_number ?? ''} onNumberChange={(v) => set('mobile_number', v)} />
            </FormField>
            {/* V_32.0 (client review, 21 Dec) — no Email on Add Lead; an older lead's email still shows on Edit. */}
            {!isAdd && (
              <FormField label="Email" t={t} error={errorFor('email')} fieldRef={setFieldRef('email')}>
                <input type="email" value={form.email ?? ''} onChange={(e) => set('email', e.target.value)} style={getFormInputStyle(t)} placeholder="name@example.com" />
              </FormField>
            )}
            <FormField label="Address" t={t}><input value={form.address ?? ''} onChange={(e) => set('address', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="Project Name *" t={t} error={errorFor('project_id')} fieldRef={setFieldRef('project_id')}>
              {/* V_32.0 — Projects plus the project names on Buildings ("name:…" until the server makes its row). */}
              <select value={form.project_id ? String(form.project_id) : form.project_name ? `name:${form.project_name}` : ''}
                onChange={(e) => {
                  const v = e.target.value;
                  setForm((f) => (v.startsWith('name:') ? { ...f, project_id: '', project_name: v.slice(5) } : { ...f, project_id: v, project_name: '' }));
                }} style={getFormInputStyle(t)}>
                <option value="">Select project</option>
                {projectOptions.map((p) => <option key={p.id ?? `n-${p.name}`} value={p.id ?? `name:${p.name}`}>{p.name}</option>)}
                {!!form.project_id && projectOptions.length > 0 && !projectOptions.some((p) => p.id === String(form.project_id)) && (
                  <option value={form.project_id}>{lead?.project_name || `Project #${form.project_id}`}</option>
                )}
              </select>
            </FormField>
            <FormField label="Lead Category *" t={t} error={errorFor('status')} fieldRef={setFieldRef('status')}>
              <select value={form.status ?? ''} onChange={(e) => set('status', e.target.value as LeadStatus)} style={getFormInputStyle(t)}>
                {!form.status && <option value="">Select lead category</option>}
                {/* On Edit: the lead's own stage, then only the stages it may move to
                    (an Admin may pick any — the only one who can move a lead back). */}
                {isEdit && lead && !ADD_LEAD_CATEGORIES.some((c) => c.value === lead.status) && (
                  <option value={lead.status}>{LEAD_STATUS_LABELS[lead.status] ?? lead.status}</option>
                )}
                {ADD_LEAD_CATEGORIES.filter((c) => !isEdit || !lead || isAdminUser || c.value === lead.status || canMoveLead(lead.status, c.value))
                  .map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </FormField>
            <FormField label="Source *" t={t} error={errorFor('source')} fieldRef={setFieldRef('source')}>
              <select value={form.source ?? ''} onChange={(e) => set('source', e.target.value)} style={getFormInputStyle(t)}>
                {!form.source && <option value="">Select source</option>}
                {LEAD_SOURCE_OPTIONS.map((x) => {
                  // A stored "Channel Partner" stays as written unless another source is picked.
                  const v = form.source && sourceKey(form.source) === x.value ? form.source : x.value;
                  return <option key={x.value} value={v}>{x.label}</option>;
                })}
                {!!form.source && !LEAD_SOURCE_OPTIONS.some((x) => x.value === sourceKey(form.source)) && <option value={form.source}>{form.source}</option>}
              </select>
            </FormField>
            {canAssignLeads && !reviewId && (
              <FormField label="Assign Employee" t={t}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 120, overflowY: 'auto' }}>
                  {employeeOptions.map((e) => {
                    const checked = selectedEmployeeIds.includes(e.id);
                    return (
                      <label key={e.id} className="flex items-center gap-1.5" style={{
                        padding: '4px 9px', borderRadius: 16, fontSize: 12, cursor: 'pointer',
                        background: checked ? accent : t.insetBg, color: checked ? '#fff' : t.textPrimary,
                        border: `1px solid ${checked ? accent : t.surfaceBorder}`,
                      }}>
                        <input type="checkbox" checked={checked} className="sr-only"
                          onChange={() => setSelectedEmployeeIds((prev) => checked ? prev.filter((x) => x !== e.id) : [...prev, e.id])} />
                        {e.name}
                      </label>
                    );
                  })}
                  {employeeOptions.length === 0 && <span style={{ fontSize: 12, color: t.textSecondary }}>No employees found.</span>}
                </div>
              </FormField>
            )}
            <FormField label={`Follow-up Date & Time${needsFollowUp ? ' *' : ''}`} t={t} error={errorFor('follow_up')} fieldRef={setFieldRef('follow_up')}>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: '1 1 60%', minWidth: 0 }}>
                  <DateInput t={t} value={fuDate} min={todayYmd()} max={maxFollowUpYmd()} aria-label="Follow-up date"
                    onChange={(v) => { setFuDate(v); if (v && fuTime && slotPast(v, fuTime)) setFuTime(''); }} style={getFormInputStyle(t)} />
                </div>
                <select aria-label="Follow-up time" value={fuTime} onChange={(e) => setFuTime(e.target.value)} style={{ ...getFormInputStyle(t), flex: '1 1 40%', minWidth: 0 }}>
                  <option value="">Time</option>
                  {TIME_SLOTS.map((x) => <option key={x.value} value={x.value} disabled={!!fuDate && slotPast(fuDate, x.value)}>{x.label}</option>)}
                </select>
              </div>
            </FormField>
            <FormField label="Initial Comment" t={t}><input value={form.initial_comment ?? ''} onChange={(e) => set('initial_comment', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            {isEdit && statusChanged && form.status === 'not_interested' && (
              <FormField label="Why not interested? *" t={t} error={errorFor('stage_reason')} fieldRef={setFieldRef('stage_reason')}>
                <select value={stageReason ?? ''} onChange={(e) => setStageReason(e.target.value as LeadStageChange['reason'])} style={getFormInputStyle(t)}>
                  <option value="">Select reason</option>
                  {STAGE_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </FormField>
            )}
            {isEdit && statusChanged && (
              <div style={{ gridColumn: '1 / -1' }}>
                <FormField label="Remark for the stage change *" t={t} error={errorFor('stage_remark')} fieldRef={setFieldRef('stage_remark')}>
                  <textarea value={stageRemark} onChange={(e) => setStageRemark(e.target.value)} maxLength={500} rows={2}
                    placeholder="What did the customer say? (shows in Chat History)" style={{ ...getFormInputStyle(t), resize: 'vertical' as const }} />
                </FormField>
              </div>
            )}
          </div>
        </div>
        ) : (<>
        <div style={cardStyle}>
          <div style={headerStyle}><span style={{ fontWeight: 700, fontSize: 13.5, color: t.textPrimary }}>Basic Info</span></div>
          <div style={gridStyle}>
            <FormField label="Name *" t={t} error={errorFor('name')} fieldRef={setFieldRef('name')}>
              <input required disabled={isView} value={form.name} onChange={(e) => set('name', e.target.value)} style={getFormInputStyle(t)} />
            </FormField>
            <FormField label="Mobile Number" t={t} error={errorFor('mobile_number')} fieldRef={setFieldRef('mobile_number')}>
              <PhoneInput theme={t} disabled={isView} placeholder="Enter mobile number"
                code={form.mobile_country_code ?? '+91'} onCodeChange={(v) => set('mobile_country_code', v)}
                number={form.mobile_number ?? ''} onNumberChange={(v) => set('mobile_number', v)} />
            </FormField>
            <FormField label="WhatsApp Number" t={t} error={errorFor('whatsapp_number')} fieldRef={setFieldRef('whatsapp_number')}>
              <PhoneInput theme={t} disabled={isView}
                code={form.whatsapp_country_code ?? '+91'} onCodeChange={(v) => set('whatsapp_country_code', v)}
                number={form.whatsapp_number ?? ''} onNumberChange={(v) => set('whatsapp_number', v)} />
            </FormField>
            <FormField label="Alternate Number" t={t} error={errorFor('alternate_number')} fieldRef={setFieldRef('alternate_number')}>
              <PhoneInput theme={t} disabled={isView}
                code={form.alternate_country_code ?? '+91'} onCodeChange={(v) => set('alternate_country_code', v)}
                number={form.alternate_number ?? ''} onNumberChange={(v) => set('alternate_number', v)} />
            </FormField>
            <FormField label="Email" t={t} error={errorFor('email')} fieldRef={setFieldRef('email')}>
              <input type="email" disabled={isView} value={form.email ?? ''} onChange={(e) => set('email', e.target.value)} style={getFormInputStyle(t)} />
            </FormField>
            <FormField label="Occupation" t={t}><input disabled={isView} value={form.occupation ?? ''} onChange={(e) => set('occupation', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="Company Name" t={t}><input disabled={isView} value={form.company_name ?? ''} onChange={(e) => set('company_name', e.target.value)} style={getFormInputStyle(t)} /></FormField>
          </div>
        </div>

        <div style={cardStyle}>
          <div style={headerStyle}><span style={{ fontWeight: 700, fontSize: 13.5, color: t.textPrimary }}>Address</span></div>
          <div style={gridStyle}>
            <FormField label="Address" t={t}><input disabled={isView} value={form.address ?? ''} onChange={(e) => set('address', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="City" t={t}><input disabled={isView} value={form.city ?? ''} onChange={(e) => set('city', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="State" t={t}><input disabled={isView} value={form.state ?? ''} onChange={(e) => set('state', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="Pincode" t={t}><input disabled={isView} value={form.pincode ?? ''} onChange={(e) => set('pincode', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="Current Residence" t={t}><input disabled={isView} value={form.current_residence ?? ''} onChange={(e) => set('current_residence', e.target.value)} style={getFormInputStyle(t)} /></FormField>
          </div>
        </div>

        <div style={cardStyle}>
          <div style={headerStyle}><span style={{ fontWeight: 700, fontSize: 13.5, color: t.textPrimary }}>Requirement & Pipeline</span></div>
          <div style={gridStyle}>
            <FormField label="Source" t={t}>
              <select disabled={isView} value={form.source ?? 'other'} onChange={(e) => set('source', e.target.value)} style={getFormInputStyle(t)}>
                {/* V_32.0 — same list as Add Lead; an older value (e.g. "Walk-in") still shows. */}
                {LEAD_SOURCE_OPTIONS.map((x) => {
                  // A stored "Channel Partner" stays as written unless another source is picked.
                  const v = form.source && sourceKey(form.source) === x.value ? form.source : x.value;
                  return <option key={x.value} value={v}>{x.label}</option>;
                })}
                {!!form.source && !LEAD_SOURCE_OPTIONS.some((x) => x.value === sourceKey(form.source)) && <option value={form.source}>{form.source}</option>}
              </select>
            </FormField>
            <FormField label="Temperature" t={t}>
              <select disabled={isView} value={form.category ?? 'cold'} onChange={(e) => set('category', e.target.value)} style={getFormInputStyle(t)}>
                {['hot', 'warm', 'cold'].map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}
              </select>
            </FormField>
            <FormField label="Pipeline Status" t={t}>
              <select disabled={isView || isAdd} value={form.status ?? 'new'} onChange={(e) => set('status', e.target.value as LeadStatus)} style={getFormInputStyle(t)}>
                {/* V_31.0 — a stage only moves forward; an admin may also correct it backwards. */}
                {LEAD_STATUSES.filter((s) => isAdminUser || s === lead?.status || canMoveLead(lead?.status, s)).map((s) => (
                  <option key={s} value={s}>{LEAD_STATUS_LABELS[s]}{lead && !canMoveLead(lead.status, s) ? ' (move back)' : ''}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Sub-category" t={t}><input disabled={isView} value={form.sub_category ?? ''} onChange={(e) => set('sub_category', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="Budget (₹)" t={t}><input type="text" inputMode="decimal" disabled={isView} value={formatAmountDisplay(form.budget)} onChange={(e) => set('budget', parseAmountInput(e.target.value))} style={getFormInputStyle(t)} /></FormField>
            <FormField label="Deal Amount (₹)" t={t}><input type="text" inputMode="decimal" disabled={isView} value={formatAmountDisplay(form.deal_amount)} onChange={(e) => set('deal_amount', parseAmountInput(e.target.value))} style={getFormInputStyle(t)} /></FormField>
            <FormField label="Looking For" t={t}><input disabled={isView} value={form.looking_for ?? ''} onChange={(e) => set('looking_for', e.target.value)} style={getFormInputStyle(t)} placeholder="e.g. 2BHK" /></FormField>
            <FormField label="Carpet Size" t={t}><input disabled={isView} value={form.carpet_size ?? ''} onChange={(e) => set('carpet_size', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="How Will Fund" t={t}><input disabled={isView} value={form.how_will_fund ?? ''} onChange={(e) => set('how_will_fund', e.target.value)} style={getFormInputStyle(t)} placeholder="e.g. Home Loan" /></FormField>
            <FormField label="Purpose of Buying" t={t}><input disabled={isView} value={form.purpose_buying ?? ''} onChange={(e) => set('purpose_buying', e.target.value)} style={getFormInputStyle(t)} placeholder="Self-use / Investment" /></FormField>
            <FormField label="How Did You Know" t={t}><input disabled={isView} value={form.how_did_you_know ?? ''} onChange={(e) => set('how_did_you_know', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="Preferred Call Time" t={t}><input disabled={isView} value={form.preferred_call_time ?? ''} onChange={(e) => set('preferred_call_time', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="Next Call / Site Visit Date" t={t}><DateInput t={t} disabled={isView} value={toDateOnly(form.next_call_scheduled_at)} onChange={(v) => set('next_call_scheduled_at', v)} style={getFormInputStyle(t)} /></FormField>
          </div>
        </div>

        <div style={cardStyle}>
          <div style={headerStyle}><span style={{ fontWeight: 700, fontSize: 13.5, color: t.textPrimary }}>Channel Partner (if any)</span></div>
          <div style={gridStyle}>
            <FormField label="CP Firm Name" t={t}><input disabled={isView} value={form.cp_firm_name ?? ''} onChange={(e) => set('cp_firm_name', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="CP Name" t={t}><input disabled={isView} value={form.cp_name ?? ''} onChange={(e) => set('cp_name', e.target.value)} style={getFormInputStyle(t)} /></FormField>
            <FormField label="CP Validity" t={t}><DateInput t={t} disabled={isView} value={toDateOnly(form.cp_validity)} onChange={(v) => set('cp_validity', v)} style={getFormInputStyle(t)} /></FormField>
          </div>
        </div>

        <div style={cardStyle}>
          <div style={headerStyle}><span style={{ fontWeight: 700, fontSize: 13.5, color: t.textPrimary }}>Remark</span></div>
          <div style={{ padding: 16 }}>
            <textarea disabled={isView} value={form.remark ?? ''} onChange={(e) => set('remark', e.target.value)} rows={3} style={{ ...getFormInputStyle(t), resize: 'vertical' as const }} />
          </div>
        </div>

        </>)}

        {!isView && (
          <div className="flex items-center justify-center gap-2" style={{ marginBottom: 24 }}>
            <button type="submit" disabled={saving} className="master-btn-primary">
              <MdSave size={17} /> {saving ? 'Saving...' : reviewId ? 'Approve' : isAdd ? 'Create Lead' : 'Update Lead'}
            </button>
            {reviewId && (
              <button type="button" onClick={handleRejectReview} disabled={saving} className="master-btn-icon"
                style={{ background: t.surfaceBg, border: '1px solid #fca5a5', color: '#b91c1c', padding: '9px 16px', fontWeight: 700 }}>
                Reject
              </button>
            )}
            <button type="button" onClick={() => navigate(basePath)} className="master-btn-icon"
              style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary, padding: '9px 16px' }}>
              Cancel
            </button>
          </div>
        )}
      </form>

      {isView && (
        <>
          {/* ── Assign Employees — hidden entirely (not just disabled) for a
              caller without the Leads.assign permission, same reasoning as
              Customer List's own "Assign to Employee" toolbar. ──────────── */}
          {canAssignLeads && (
            <div style={cardStyle}>
              <div style={headerStyle}><span style={{ fontWeight: 700, fontSize: 13.5, color: t.textPrimary }}>Assigned Employees</span></div>
              <div style={{ padding: 16 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  {employeeOptions.map((e) => {
                    const checked = selectedEmployeeIds.includes(e.id);
                    return (
                      <label key={e.id} className="flex items-center gap-1.5" style={{
                        padding: '5px 10px', borderRadius: 16, fontSize: 12, cursor: 'pointer',
                        background: checked ? accent : t.insetBg, color: checked ? '#fff' : t.textPrimary,
                        border: `1px solid ${checked ? accent : t.surfaceBorder}`,
                      }}>
                        <input type="checkbox" checked={checked} style={{ display: 'none' }}
                          onChange={() => setSelectedEmployeeIds((prev) => checked ? prev.filter((id2) => id2 !== e.id) : [...prev, e.id])} />
                        {e.name}
                      </label>
                    );
                  })}
                  {employeeOptions.length === 0 && <span style={{ fontSize: 12, color: t.textSecondary }}>No employees found.</span>}
                </div>
                <button type="button" onClick={handleAssign} disabled={assigning} className="master-btn-primary">
                  <MdPersonAdd size={16} /> {assigning ? 'Assigning...' : 'Save Assignment'}
                </button>
              </div>
            </div>
          )}

          {/* ── Activity / Comment timeline (threaded) ───────────────────── */}
          <div style={cardStyle}>
            <div style={headerStyle}><span style={{ fontWeight: 700, fontSize: 13.5, color: t.textPrimary }}>Timeline</span></div>
            <div style={{ padding: 16 }}>
              <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                <input
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder={replyTo ? `Replying to "${replyTo.remark.slice(0, 40)}..."` : 'Add a comment...'}
                  style={{ ...getFormInputStyle(t), flex: 1 }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handlePostComment(); } }}
                />
                {replyTo && (
                  <button type="button" onClick={() => setReplyTo(null)} className="master-btn-icon"
                    style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary }}>✕</button>
                )}
                <button type="button" onClick={handlePostComment} disabled={posting || !newComment.trim()} className="master-btn-primary">
                  <MdSend size={15} /> {posting ? 'Posting...' : 'Post'}
                </button>
              </div>

              {loadingActivities ? (
                <div style={{ textAlign: 'center', padding: 20, color: t.textSecondary }}>Loading timeline...</div>
              ) : (
                <LeadTimeline t={t} accent={accent} systemBorder={systemBorder} activities={threaded} calls={calls} followUps={followUps} onReply={setReplyTo} />
              )}
            </div>
          </div>

          {/* ── Calls synced by the DGCRM Calls phone app (V_27.0) ───────── */}
          {id && <CallHistoryCard key={id} load={() => fetchLeadCalls(id)} />}
        </>
      )}
    </div>
  );
};

export default LeadCrudView;
