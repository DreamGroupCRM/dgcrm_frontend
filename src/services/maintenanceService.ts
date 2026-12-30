// V_33.0 — Maintenance collections (backend modules/maintenance). Every
// amount is in paise. Maintenance is separate from flat purchase payments.
import axiosInstance from './axiosConfig';

const get = async <T,>(url: string, params?: Record<string, unknown>) => (await axiosInstance.get(`/maintenance${url}`, { params })).data.data as T;
const post = async <T,>(url: string, body?: unknown) => (await axiosInstance.post(`/maintenance${url}`, body)).data.data as T;
const patch = async <T,>(url: string, body?: unknown) => (await axiosInstance.patch(`/maintenance${url}`, body)).data.data as T;

export interface MntAccount {
  id: number; building_id: number; wing_id: number | null; flat_id: number; customer_id: number | null;
  building_name: string; wing_name: string | null; flat_number: string; flat_label: string;
  customer_name: string | null; customer_mobile: string | null;
  possession_date: string; possession_month: string; billing_start_month: string; cutoff_month: string | null; closed_month: string | null;
  status: string; verified: boolean; collector_employee_id: number | null; collector_name: string | null;
  plan_months: number | null; plan_rate_paise: number | null; plan_start_month: string | null; notes: string | null;
}
export interface DueItem { key: string; label: string; month: string | null; amount: number; paid: number; remaining: number; status: 'paid' | 'partial' | 'unpaid'; historical: boolean }
export interface MntSummary {
  outstanding: number; credit: number; balance: number; monthly_rate: number | null; total_received: number;
  last_payment: { id: number; receipt_no: string; amount: number; date: string; mode: string } | null;
  unpaid_months: number; oldest_unpaid_month: string | null; unknown_due: number;
  status: 'paid' | 'partial' | 'unpaid' | 'advance'; age: string | null; verified: boolean;
}
export interface MntTransaction {
  id: number; type: string; amount: number; month: string | null; date: string; note: string | null; reference_only: boolean;
  receipt_id: number | null; receipt_no: string | null; mode: string | null; reference: string | null; receipt_status: string | null;
  historical: boolean; employee: string | null; running_balance: number | null;
}
export interface MntFollowup { id: number; kind: string; note: string | null; next_call_date: string | null; at: string; employee: string | null }
export interface MntCoverage { total: number; received: number; shortfall: number; full: boolean; covered_months: number; first_month: string; last_covered_month: string | null; last_plan_month: string }
export interface MntLedger { account: MntAccount; summary: MntSummary; months: DueItem[]; transactions: MntTransaction[]; followups: MntFollowup[]; plan: MntCoverage | null }
export interface MasterFlat {
  flat_id: number; flat_number: string; wing_id: number; wing_name: string; customer_id: number | null; customer_name: string | null;
  customer_mobile: string | null; possession_granted: boolean;
  account: null | { id: number; possession_date: string; billing_start_month: string; collector_name: string | null; collector_employee_id: number | null;
    plan_months: number | null; plan_rate_paise: number | null; verified: boolean; monthly_rate: number | null; outstanding: number; credit: number };
}
export interface MasterData { buildings: { id: number; name: string; default_rate_paise: number | null }[]; wings: { id: number; name: string }[]; flats: MasterFlat[] }
export interface CollectionRow {
  id: number; flat_label: string; building_name: string; wing_name: string | null; flat_number: string; customer_name: string | null; customer_mobile: string | null;
  collector_name: string | null; verified: boolean; outstanding: number; credit: number; oldest_unpaid_month: string | null; unknown_due: number; unpaid_months: number;
}
export interface CollectPreview {
  old_due: number; old_credit: number; payment: number; new_due: number; new_credit: number; excess: number;
  allocation: { label: string; month: string | null; amount: number }[]; duplicate_reference: { receipt_no: string; date: string; amount: number }[];
}
export interface MntReceipt {
  id: number; receipt_no: string; company: string; account_id: number; customer_name: string | null; flat_label: string;
  building_name: string; wing_name: string | null; flat_number: string; date: string; amount: number; mode: string; reference: string | null; note: string | null;
  allocation: { label: string; month: string | null; amount: number }[]; remaining_due: number; credit: number; collector: string | null;
  historical: boolean; status: string; reverse_reason: string | null;
}
export interface MntDashboard {
  as_of: string; from: string; to: string;
  billing: { last_run_at: string | null; charges_added: number; error: string | null } | null;
  totals: { outstanding: number; collections: number; received?: number; reversed?: number; advance: number; customers: number; pending_customers: number; pending_flats: number; unknown_earlier_due: number };
  ages: Record<string, number>;
  buildings: { building: string; flats: number; pending_flats: number; outstanding: number; credit: number }[];
  employees: { employee_id: number | null; name: string; receipts: number; net: number }[];
  pending: { id: number; flat_label: string; customer_name: string | null; customer_mobile: string | null; collector_name: string | null; outstanding: number;
    oldest_unpaid_month: string | null; unpaid_months: number; unknown_due: number; age: string | null; status: string; verified: boolean }[];
  filters: { buildings: { id: number; name: string }[]; employees: { id: number; name: string }[] };
}
export interface OpeningInput {
  cutoff_month: string; mode: 'net' | 'detailed'; net_paise?: number;
  charges?: { month: string; amount_paise: number; note?: string }[];
  receipts?: { date: string; amount_paise: number; reference?: string; note?: string }[];
  references?: { date: string; amount_paise: number; note?: string }[];
}

export const mnt = {
  master: (p: { building_id?: number; wing_id?: number; search?: string }) => get<MasterData>('/master', p),
  collectors: () => get<{ id: number; name: string }[]>('/collectors'),
  createAccount: (b: Record<string, unknown>) => post<{ id: number }>('/accounts', b),
  updateAccount: (id: number, b: Record<string, unknown>) => patch<MntAccount>(`/accounts/${id}`, b),
  transfer: (id: number, b: Record<string, unknown>) => post<{ id: number }>(`/accounts/${id}/transfer`, b),
  setRate: (b: { building_id: number; flat_id?: number | null; rate_paise: number; effective_from: string }) => post('/rates', b),
  ledger: (id: number, p: { from?: string; to?: string } = {}) => get<MntLedger>(`/accounts/${id}/ledger`, p),
  statement: async (id: number, p: { from?: string; to?: string } = {}) => (await axiosInstance.get(`/maintenance/accounts/${id}/statement.csv`, { params: p, responseType: 'blob' })).data as Blob,
  correction: (id: number, b: { amount_paise: number; reason: string }) => post<MntLedger>(`/accounts/${id}/corrections`, b),
  openingPreview: (id: number, b: OpeningInput) => post<{ problems: string[]; state: { outstanding: number; credit: number; items: DueItem[] }; billing_resumes: string | null }>(`/accounts/${id}/opening/preview`, b),
  openingPost: (id: number, b: OpeningInput) => post<MntLedger>(`/accounts/${id}/opening`, b),
  planPreview: (id: number, b: { months: number; rate_paise: number; start_month: string }) => post<{ coverage: MntCoverage }>(`/accounts/${id}/plan/preview`, b),
  planSave: (id: number, b: { months: number; rate_paise: number; start_month: string }) => post<{ coverage: MntCoverage }>(`/accounts/${id}/plan`, b),
  collection: (p: { search?: string; all?: string }) => get<{ rows: CollectionRow[] }>('/collection', p),
  collectPreview: (b: Record<string, unknown>) => post<CollectPreview>('/collect/preview', b),
  collect: (b: Record<string, unknown>) => post<MntReceipt>('/collect', b),
  receipt: (id: number) => get<MntReceipt>(`/receipts/${id}`),
  reverse: (id: number, reason: string) => post<MntReceipt>(`/receipts/${id}/reverse`, { reason }),
  followup: (id: number, b: { note?: string; next_call_date?: string | null }) => post<MntFollowup[]>(`/accounts/${id}/followups`, b),
  whatsapp: (id: number) => post<{ phone: string; text: string; due: number }>(`/accounts/${id}/whatsapp`),
  dashboard: (p: Record<string, unknown>) => get<MntDashboard>('/dashboard', p),
  runBilling: () => post<{ added: number; skipped_no_rate: number; accounts?: number }>('/billing/run', {}),
  summary: () => get<MntSummary>('/summary'),
  // UAT only (the server refuses anywhere else).
  sampleStatus: () => get<{ available: boolean; accounts: number }>('/sample'),
  loadSample: () => post<{ old_building: string; new_building: string; accounts: number; cases: { case: string; flat: string }[] }>('/sample/load', {}),
  removeSample: () => post<{ removed: number }>('/sample/remove', {}),
};

export const errText = (e: unknown, fallback = 'Something went wrong. Try again.') =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

/** 30 Dec — what is set up yet (first-time guidance on the screens). */
export interface MntSummary { admin: boolean; accounts: number; active_accounts: number; buildings_with_rate: number; assigned_to_me: number | null }
