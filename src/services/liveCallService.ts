// src/services/liveCallService.ts
// V_31.0 — call popups on the CRM web (backend modules/callSync/liveCalls.*):
// "your phone is ringing" with the caller's last conversation, and the
// "How was the call?" form after an answered call. Only for the employee
// whose name is picked on the DGCRM Calls phone; the phone app is unchanged.
import axiosInstance from './axiosConfig';
import type { CallOutcome } from './callService';

export type LiveKind = 'ringing' | 'after_call';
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
  call: { id: number; direction: string; duration_sec: number; started_at: string; outcome: CallOutcome | null; contact_name: string | null } | null;
}

export interface LiveState {
  enabled: boolean;
  /** V_31.0 — why popups are off: the call tables are not set up, or this login has no employee record. */
  reason?: 'not_ready' | 'no_employee';
  poll_ms: number;
  events: LiveEvent[];
  projects: { id: number; name: string }[];
}

export interface LiveCallDetails {
  outcome?: CallOutcome;
  next_step?: NextStep;
  next_at?: number | null;
  reason?: NotInterestedReason;
  timeline?: BuyingTimeline;
  note?: string | null;
  lead?: {
    name?: string; project_id?: number | null; budget?: number | null; category?: 'hot' | 'warm' | 'cold';
    looking_for?: string | null; purpose_buying?: string | null; how_will_fund?: string | null;
  };
}

export async function fetchLiveCalls(): Promise<LiveState> {
  const res = await axiosInstance.get('/call-sync/live');
  return res.data as LiveState;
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
