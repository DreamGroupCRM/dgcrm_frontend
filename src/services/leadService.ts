// src/services/leadService.ts
// ==========================================
// DREAM GROUP CRM — LEAD SERVICE
// ==========================================
// Talks to the backend's real `/leads` module (leads.controller.ts) —
// unlike customerDetailsService.ts, no field-renaming translation layer is
// needed here: the backend's Lead entity already uses the same field names
// this app's Lead type does, so this file is a thin, direct pass-through.

import axiosInstance from './axiosConfig';
import {
  Lead,
  LeadListFilters,
  LeadListResponse,
  LeadSingleResponse,
  LeadCreateResponse,
  LeadStatusCountsResponse,
  LeadActivitiesResponse,
  LeadActivity,
  CreateLeadPayload,
  UpdateLeadPayload,
  LeadImportResult,
} from '../types/index';

// ── Fetch list of leads (with optional filters) ─────────────────────────
// employee_id is honored only for admin/superadmin callers — the backend
// force-scopes anyone else to their own assigned leads regardless of what
// is passed here (see leads.service.ts's resolveEmployeeScope).
/** GET /api/leads?page=1&limit=20&... */
export const fetchLeadList = async (
  page: number,
  limit: number,
  filters?: LeadListFilters
): Promise<LeadListResponse> => {
  const params: Record<string, string | number | boolean> = { page, limit };
  if (filters) {
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== '' && value !== null) params[key] = value as string | number | boolean;
    });
  }
  const res = await axiosInstance.get('/leads', { params });
  return res.data as LeadListResponse;
};

/** V_31.0 (client review) — the Leads list's stage dropdown (POST /leads/:id/stage). */
export interface LeadStageChange {
  stage: 'new' | 'follow_up' | 'site_visit' | 'visited' | 'booked' | 'not_booked' | 'not_interested';
  at?: number | null;
  reason?: 'budget' | 'location' | 'already_bought' | 'just_enquiry' | 'possession' | 'other';
  note?: string | null;
  undo?: boolean;
}
export const changeLeadStage = async (id: string | number, body: LeadStageChange): Promise<{ task_id: number | null }> => {
  const res = await axiosInstance.post(`/leads/${id}/stage`, body);
  return res.data;
};

/** 29 Dec (client) — the Complete popup's one-click outcomes (New leads; no call-back needed). */
export const quickCloseLead = async (id: string | number, action: 'existing_customer' | 'wrong_number' | 'personal', note?: string): Promise<{ status: string }> => {
  const res = await axiosInstance.post(`/leads/${id}/quick-close`, { action, ...(note ? { note } : {}) });
  return res.data;
};

/** 29 Dec (client) — WhatsApp details for a lead (the project's brochure message). */
export const fetchLeadWhatsapp = async (id: string | number): Promise<{ phone: string; text: string }> => {
  const res = await axiosInstance.get(`/leads/${id}/whatsapp`);
  return res.data;
};

/** V_31.0 (client review) — a lead with missed calls not returned yet. */
export interface MissedCallLead {
  lead_id: number; name: string; status: string | null; category: string | null; mobile_number: string | null;
  missed_calls: number; last_missed_at: string | null;
  /** Reached the CRM 15+ minutes after the call: the phone app was closed or offline then. */
  synced_late: boolean;
  assigned_to: string | null;
}
/** GET /api/leads/missed-calls — same scope as the list. */
export const fetchMissedCalls = async (employee_id?: string): Promise<MissedCallLead[]> => {
  const res = await axiosInstance.get('/leads/missed-calls', { params: employee_id ? { employee_id } : {} });
  return res.data?.success ? (res.data.data as MissedCallLead[]) : [];
};

/** V_31.0 — "Today's work" on the Leads page. */
export interface TodayWork {
  follow_ups: { id: number; name: string; category: string | null; status: string | null; next_call_at: string; project: string | null; assigned_to: string | null }[];
  missed_calls: { id: number; title: string; lead_id: number | null; lead_name: string | null; category: string | null; due_at: string | null }[];
  visits: { id: number; title: string; lead_id: number | null; lead_name: string | null; category: string | null; due_at: string | null }[];
}

/** GET /api/leads/today — same scope as the list. */
export const fetchTodayWork = async (employee_id?: string): Promise<TodayWork> => {
  const res = await axiosInstance.get('/leads/today', { params: employee_id ? { employee_id } : {} });
  return res.data.data as TodayWork;
};

// ── Pipeline tab counts for the status-chip filter bar ──────────────────
/** GET /api/leads/status-counts */
/** V_32.0 (22 Dec) — with the list's filters, the counts are the rows the list would show. */
export const fetchLeadStatusCounts = async (filters: Record<string, string | boolean | undefined> = {}): Promise<LeadStatusCountsResponse> => {
  const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== '' && v !== false));
  const res = await axiosInstance.get('/leads/status-counts', { params });
  return res.data as LeadStatusCountsResponse;
};

// V_31.0 (client review) — Leads page summary: cards, lead journey,
// leads by source and needs-attention counts. GET /api/leads/summary
export interface LeadSummary {
  total: number; created_month: number; created_last_month: number;
  site_visits: number; site_visits_month: number; booked: number; booked_month: number;
  calls: { month: number; last_month: number } | null;
  journey: { new_leads: number; assigned: number; called: number | null; follow_up: number; site_visit: number; booked: number };
  sources: { source: string; count: number }[];
  no_recent_call: number; duplicates: number;
}
/** V_31.0 — with the list's filters, the side panel counts the leads the list shows. */
export const fetchLeadSummary = async (
  employee_id?: string,
  filters: { search?: string; category?: string; source?: string; status?: string; created_from?: string; created_to?: string } = {},
): Promise<LeadSummary | null> => {
  const params: Record<string, string> = {};
  if (employee_id) params.employee_id = employee_id;
  for (const [k, v] of Object.entries(filters)) if (v) params[k] = v;
  const res = await axiosInstance.get('/leads/summary', { params });
  return res.data?.success ? (res.data.data as LeadSummary) : null;
};

// ── Fetch single lead by ID ──────────────────────────────────────────────
/** GET /api/leads/:id */
export const fetchLeadById = async (id: string): Promise<LeadSingleResponse> => {
  const res = await axiosInstance.get(`/leads/${id}`);
  return res.data as LeadSingleResponse;
};

// Every field on CreateLeadSchema/UpdateLeadSchema besides `name` is
// `.optional().nullable()`, but several use z.coerce.date() or
// optionalId (z.coerce.number().int().positive()) — both reject an empty
// string ("" -> Invalid Date, or Number("") -> 0, which fails .positive()).
// An untouched <input type="date">/<select> in this form holds "" by
// default, not null, so every empty string is normalized to null here
// rather than only the date/id fields, since null is always valid wherever
// "" would otherwise 400.
function sanitizeLeadPayload<T extends Partial<CreateLeadPayload>>(payload: T): T {
  const out = { ...payload };
  for (const key of Object.keys(out) as (keyof T)[]) {
    if (key !== 'name' && out[key] === '') (out as Record<string, unknown>)[key as string] = null;
  }
  return out;
}

// ── Create new lead ──────────────────────────────────────────────────────
// Admin/superadmin gets the Lead back immediately; anyone else's request
// is queued for admin review (see ChangeRequestsPage) and comes back as
// `{ pending: true }` with no `data` — callers must check `pending` before
// touching `res.data`.
/** POST /api/leads */
export const createLead = async (payload: CreateLeadPayload, approveRequestId?: string | null): Promise<LeadCreateResponse> => {
  // V_26.0 — approve_request: the Admin's review form approves that request.
  const res = await axiosInstance.post('/leads', sanitizeLeadPayload(payload), { params: approveRequestId ? { approve_request: approveRequestId } : undefined });
  return res.data as LeadCreateResponse;
};

// ── Update existing lead (also used for a pure status change) ───────────
/** PUT /api/leads/:id */
export const updateLead = async (id: string, payload: UpdateLeadPayload): Promise<LeadSingleResponse> => {
  const res = await axiosInstance.put(`/leads/${id}`, sanitizeLeadPayload(payload));
  return res.data as LeadSingleResponse;
};

// ── Delete lead ───────────────────────────────────────────────────────────
/** DELETE /api/leads/:id — 409s with a clear message if the lead has activity/assignment history */
export const deleteLead = async (id: string): Promise<{ success: boolean; message: string }> => {
  const res = await axiosInstance.delete(`/leads/${id}`);
  return res.data;
};

// ── Assign one or more employees to a lead (fully replaces the assignment set) ──
/** POST /api/leads/:id/assign */
export const assignLead = async (id: string, employeeIds: (string | number)[]): Promise<{ success: boolean; message: string }> => {
  const res = await axiosInstance.post(`/leads/${id}/assign`, { employee_ids: employeeIds.map(Number) });
  return res.data;
};

// ── Activity / comment timeline ──────────────────────────────────────────
/** GET /api/leads/:id/activities */
export const fetchLeadActivities = async (id: string): Promise<LeadActivity[]> => {
  const res = await axiosInstance.get<LeadActivitiesResponse>(`/leads/${id}/activities`);
  return res.data.data ?? [];
};

/** V_31.0 — tasks linked to the lead and after-call decisions (lead page timeline). */
export interface LeadFollowUps {
  tasks: { id: number; title: string; status: string; priority: string | null; due_at: string | null; created_at: string; call_log_id: number | null; assigned_to: string | null }[];
  decisions: { call_log_id: number; outcome: string | null; next_step: string | null; next_at: string | null; reason: string | null; timeline: string | null; saved_via: string; updated_at: string }[];
}

/** GET /api/leads/:id/follow-ups — empty lists when the call tables are off. */
export const fetchLeadFollowUps = async (id: string): Promise<LeadFollowUps> => {
  try {
    const res = await axiosInstance.get(`/leads/${id}/follow-ups`);
    return res.data.data ?? { tasks: [], decisions: [] };
  } catch {
    return { tasks: [], decisions: [] };
  }
};

// action defaults to 'comment' — the common case from the UI (adding a note
// or replying to one). Status changes are logged automatically by the
// backend when updateLead's payload includes a status field, not through
// this endpoint.
/** POST /api/leads/:id/activity */
export const addLeadComment = async (id: string, remark: string, parentId?: string | null): Promise<LeadActivity> => {
  // parent_id is a number on the backend schema (z.number()) — LeadActivity.id
  // is typed as string throughout this app's frontend, so it must be
  // converted here rather than forwarded as-is.
  const res = await axiosInstance.post(`/leads/${id}/activity`, { action: 'comment', remark, parent_id: parentId ? Number(parentId) : null });
  return res.data.data as LeadActivity;
};

// ── CSV export / import ──────────────────────────────────────────────────
/** GET /api/leads/export — triggers a browser download */
export const exportLeadsCSV = async (): Promise<void> => {
  const res = await axiosInstance.get('/leads/export', { responseType: 'blob' });
  const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `leads_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
};

/** POST /api/leads/import (multipart/form-data) */
export const importLeadsCSV = async (file: File): Promise<LeadImportResult> => {
  const formData = new FormData();
  formData.append('file', file);
  const res = await axiosInstance.post('/leads/import', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data as LeadImportResult;
};

// Grouped export — same convenience pattern as customerDetailsService / buildingService
export const leadService = {
  getAll: fetchLeadList,
  getStatusCounts: fetchLeadStatusCounts,
  getById: fetchLeadById,
  create: createLead,
  update: updateLead,
  remove: deleteLead,
  assign: assignLead,
  activities: fetchLeadActivities,
  addComment: addLeadComment,
  exportCsv: exportLeadsCSV,
  importCsv: importLeadsCSV,
};

// ── V_27.0 — Duplicate Leads screen (Admin) ─────────────────────────────

export interface DuplicateLeadSide {
  id: string;
  name: string;
  mobile_country_code: string | null;
  mobile_number: string | null;
  email: string | null;
  city: string | null;
  source: string;
  category: string;
  status: string;
  created_at: string;
  last_call_at: string | null;
}

export interface DuplicatePair {
  duplicate: DuplicateLeadSide;
  original: DuplicateLeadSide | null;
}

/** GET /api/leads/duplicates — flagged duplicates beside the lead they duplicate. */
export const fetchDuplicateLeads = async (): Promise<DuplicatePair[]> =>
  (await axiosInstance.get<{ data: DuplicatePair[] }>('/leads/duplicates')).data.data ?? [];

/**
 * POST /api/leads/:id/merge — merges the duplicate into its original: the
 * original keeps its values, blank fields are filled, calls / comments /
 * tasks / assignments move, the duplicate is soft-deleted.
 */
export const mergeDuplicateLead = async (duplicateId: string): Promise<{ original_id: number; filled: string[] }> =>
  (await axiosInstance.post<{ data: { original_id: number; filled: string[] } }>(`/leads/${duplicateId}/merge`)).data.data;

export type { Lead };

// ── V_32.0 — Project Name dropdown on the Add / Edit Lead form ──
/** GET /api/leads/project-options — the Projects master plus Buildings' project
 * names (id null: the server makes its Projects row when a lead is saved with it). */
export const fetchLeadProjects = async (): Promise<{ id: string | null; name: string }[]> => {
  const res = await axiosInstance.get('/leads/project-options');
  const rows = (res.data?.data ?? []) as { id: number | string | null; name?: string | null }[];
  return rows.map((p) => ({ id: p.id == null ? null : String(p.id), name: String(p.name ?? '') })).filter((p) => p.name);
};

// ── V_32.0 — Leads page "All Employees": Admin → everyone, Head → their team ──
/** GET /api/leads/employee-options */
export const fetchLeadEmployeeOptions = async (): Promise<{ id: string; name: string; employee_code: string | null; head_name: string | null }[]> => {
  const res = await axiosInstance.get('/leads/employee-options');
  return (res.data?.data ?? []) as { id: string; name: string; employee_code: string | null; head_name: string | null }[];
};
