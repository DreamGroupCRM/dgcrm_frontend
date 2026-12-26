// src/services/liveCallService.ts
// V_31.0 — call popups on the CRM web (backend modules/callSync/liveCalls.*):
// "your phone is ringing" with the caller's last conversation, and the
// "How was the call?" form after an answered call. Only for the employee
// whose name is picked on the DGCRM Calls phone; the phone app is unchanged.
import axiosInstance from './axiosConfig';
import type { CallOutcome } from './callService';

// 26 Dec — 'dialing': an outgoing call from the office phone (app 0.9.2+).
export type LiveKind = 'ringing' | 'dialing' | 'after_call';
export type NextStep = 'call_again' | 'site_visit' | 'whatsapp' | 'booking';
export type NotInterestedReason = 'budget' | 'location' | 'already_bought' | 'just_enquiry' | 'possession' | 'other';
export type BuyingTimeline = 'immediate' | '1_3_months' | '3_6_months' | 'later';

export interface LiveCard {
  kind: 'none' | 'new' | 'customer' | 'lead';
  lead_id?: number;
  customer_id?: number;
  name?: string | null;
  category?: string | null;
  status?: string | null;
  project_id?: number | null;
  project?: string | null;
  budget?: number | null;
  last_call_at?: string | null;
  next_call_at?: string | null;
  assigned_to?: string[];
}

export interface LivePastCall {
  at: string; direction: string; duration_sec: number; outcome: CallOutcome | null; employee: string | null; note: string | null;
}

export interface LiveHistory {
  calls: LivePastCall[];
  comments: { at: string; employee: string | null; remark: string | null }[];
  open_tasks: { title: string | null; due_at: string | null }[];
  source: string | null;
  lead_since: string | null;
}

export interface LiveEvent {
  id: number;
  kind: LiveKind;
  at: string;
  expires_at: string;
  number_last4: string | null;
  lead_id: number | null;
  customer_id: number | null;
  card: LiveCard;
  /** full = notes and comments may be shown; basic = name and progress only. */
  access: 'full' | 'basic' | 'none';
  history: LiveHistory | null;
  /** 22 Dec — the lead is assigned to this employee (no "Already in the system" note then). */
  assigned_to_me?: boolean;
  call: {
    id: number; direction: string; duration_sec: number; started_at: string; outcome: CallOutcome | null; contact_name: string | null;
    /** V_32.0 — true when this call made the lead (else it was already in the CRM). */
    lead_created?: boolean;
    /** V_32.0 — the caller's number, on the after-call form of the employee's own call. */
    phone_number?: string | null;
  } | null;
}

export interface LiveState {
  enabled: boolean;
  /** V_31.0 — why popups are off: the call tables are not set up, or this login has no employee record. */
  reason?: 'not_ready' | 'no_employee' | 'no_leads';
  poll_ms: number;
  events: LiveEvent[];
  /** 22 Dec — the Add Lead project list: Projects (id) plus Buildings' project names (id null). */
  projects: { id: number | null; name: string }[];
  /** 26 Dec — the server waited for a new popup (?wait=1): ask again at once. */
  waited?: boolean;
}

export interface LiveCallDetails {
  /** V_32.0 (client review, 21 Dec) — category + next follow-up + remark, like Add Lead. */
  stage?: 'new' | 'follow_up' | 'site_visit' | 'visited' | 'booked' | 'not_booked' | 'not_interested';
  outcome?: CallOutcome;
  next_step?: NextStep;
  next_at?: number | null;
  reason?: NotInterestedReason;
  timeline?: BuyingTimeline;
  note?: string | null;
  lead?: {
    name?: string; project_id?: number | null; budget?: number | null; category?: 'hot' | 'warm' | 'cold';
    looking_for?: string | null; purpose_buying?: string | null; how_will_fund?: string | null;
    address?: string | null;
    /** 22 Dec — a Building's project by name (the server makes its Projects row). */
    project_name?: string;
  };
}

/**
 * 26 Dec (client) — with `wait`, the server answers as soon as a popup newer
 * than `after` is saved (or after ~25 s), so the popup shows at once.
 */
export async function fetchLiveCalls(opts: { wait?: boolean; after?: number } = {}): Promise<LiveState> {
  const res = opts.wait
    ? await axiosInstance.get('/call-sync/live', { params: { wait: 1, after: opts.after ?? 0 }, timeout: 40_000 })
    : await axiosInstance.get('/call-sync/live');
  return res.data as LiveState;
}

/** V_32.0 (client review) — "Personal call": nothing of this call stays in the CRM. */
export async function markLiveCallPersonal(id: number): Promise<{ lead_removed: boolean }> {
  const res = await axiosInstance.post(`/call-sync/live/${id}/personal`);
  return { lead_removed: Boolean(res.data?.lead_removed) };
}

/** V_32.0 (client review) — the project's brochure message for this call's lead. */
export async function fetchLiveCallWhatsapp(id: number): Promise<{ phone: string; text: string }> {
  const res = await axiosInstance.get(`/call-sync/live/${id}/whatsapp`);
  return { phone: String(res.data?.phone ?? ''), text: String(res.data?.text ?? '') };
}

export async function closeLiveCall(id: number): Promise<void> {
  await axiosInstance.post(`/call-sync/live/${id}/close`);
}

export async function saveLiveCallDetails(id: number, details: LiveCallDetails): Promise<{ lead_id: number | null; task_id: number | null }> {
  const res = await axiosInstance.post(`/call-sync/live/${id}/details`, details);
  return res.data;
}

// ── V_31.0 (client review) — connection status for the header's "Live" dot ──
// LiveCallWatcher publishes it; the header shows it. A tiny store, so the
// header does not poll the server a second time.
export type LiveStatus = { state: 'starting' | 'live' | 'reconnecting' | 'off'; reason?: LiveState['reason'] };
let liveStatus: LiveStatus = { state: 'starting' };
const statusListeners = new Set<(s: LiveStatus) => void>();
export const getLiveStatus = (): LiveStatus => liveStatus;
export function setLiveStatus(next: LiveStatus): void {
  if (next.state === liveStatus.state && next.reason === liveStatus.reason) return;
  liveStatus = next;
  statusListeners.forEach((fn) => fn(next));
}
export function subscribeLiveStatus(fn: (s: LiveStatus) => void): () => void {
  statusListeners.add(fn);
  return () => { statusListeners.delete(fn); };
}

// 26 Dec (client) — the name picked on a DGCRM Calls phone, waiting for the
// Admin or the employee's Sales Head to approve it.
export interface PhonePick {
  id: number; device_id: number; employee_id: number; employee_name: string;
  device_label: string | null; current_name: string | null; requested_at: string;
}

export async function fetchPhonePicks(): Promise<{ can_approve: boolean; picks: PhonePick[] }> {
  const res = await axiosInstance.get('/call-sync/device-picks');
  return { can_approve: !!res.data?.can_approve, picks: res.data?.picks ?? [] };
}

export async function decidePhonePick(id: number, approve: boolean): Promise<void> {
  await axiosInstance.post(`/call-sync/device-picks/${id}/${approve ? 'approve' : 'reject'}`);
}
