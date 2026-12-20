// V_31.0 (client review) — the Leads page shows 7 stages; each of the 13
// lead statuses belongs to one stage. Same rules as the backend's
// shared/leadStages.ts, which enforces them on save: a stage only moves
// forward, Not Interested leaves only to Follow-up, Booked only to
// Cancelled, and only an admin may move a lead back.
import type { LeadStatus } from '../types/index';

export type LeadStage = 'new' | 'follow_up' | 'site_visit' | 'visited' | 'booked' | 'not_booked' | 'not_interested' | 'existing_customer';

export const STAGE_STATUSES: Record<LeadStage, LeadStatus[]> = {
  new: ['new', 'ringing', 'switched_off'],
  follow_up: ['follow_up', 'call_back'],
  site_visit: ['site_visit_scheduled'],
  visited: ['visited'],
  booked: ['booked'],
  not_booked: ['not_booked', 'cancelled'],
  not_interested: ['not_interested', 'wrong_number'],
  existing_customer: ['existing_customer'],
};

export const STAGE_LABELS: Record<LeadStage, string> = {
  new: 'New', follow_up: 'Follow-up', site_visit: 'Site Visit', visited: 'Visited',
  booked: 'Booked', not_booked: 'Not Booked', not_interested: 'Not Interested', existing_customer: 'Existing Customer',
};

/** What each tab holds, for its tooltip. */
export const STAGE_HINTS: Record<LeadStage, string> = {
  new: 'Missed call or social media lead, no conversation yet (also Ringing / Switched off)',
  follow_up: 'Interested, "batata hu", call back',
  site_visit: 'Agreed to visit the site',
  visited: 'Came to the site',
  booked: 'Booked — now a customer',
  not_booked: 'Did not turn up for booking (also Cancelled)',
  not_interested: 'Said not interested, no follow-up (also Wrong number)',
  existing_customer: 'Already owns a property',
};

/** The Leads page tabs, in order (existing customers show only under All). */
export const STAGE_TABS: LeadStage[] = ['new', 'follow_up', 'site_visit', 'visited', 'booked', 'not_booked', 'not_interested'];

export function stageOf(status: string | null | undefined): LeadStage | null {
  const s = String(status ?? '');
  for (const [stage, list] of Object.entries(STAGE_STATUSES) as [LeadStage, LeadStatus[]][]) {
    if ((list as string[]).includes(s)) return stage;
  }
  return null;
}

// V_32.0 (client review) — where an employee may move a lead, stage by
// stage (an admin may move it anywhere, back included). Same table as the
// backend's shared/leadStages.ts, which enforces it on save.
//   New        → Follow-up, Site Visit, Visited, Not Interested
//   Follow-up  → Site Visit, Visited, Not Interested
//   Site Visit → Visited, Not Interested
//   Visited    → Booked, Not Booked
//   Booked, Not Booked, Not Interested → nowhere (admin only)
export const EMPLOYEE_NEXT_STAGES: Record<LeadStage, LeadStage[]> = {
  new: ['follow_up', 'site_visit', 'visited', 'not_interested', 'existing_customer'],
  follow_up: ['site_visit', 'visited', 'not_interested', 'existing_customer'],
  site_visit: ['visited', 'not_interested'],
  visited: ['booked', 'not_booked'],
  booked: [],
  not_booked: [],
  not_interested: [],
  existing_customer: ['follow_up'],
};

/** Whether a non-admin may change a lead's status from `from` to `to`. */
export function canMoveLead(from: string | null | undefined, to: string): boolean {
  if (String(from ?? '') === to) return true;
  const a = stageOf(from);
  const b = stageOf(to);
  if (!a || !b) return true;
  if (a === b) return true;
  return EMPLOYEE_NEXT_STAGES[a].includes(b);
}
