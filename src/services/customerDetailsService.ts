// src/services/customerDetailsService.ts
// ==========================================
// DREAM GROUP CRM - CUSTOMER DETAILS SERVICE
// ==========================================
// Self-contained, following the same pattern as buildingService.ts /
// employeeService.ts / Department.service.tsx: plain axios calls against a
// `/customers` REST resource (matching the `/buildings`, `/departments`,
// `/employees` convention already used elsewhere in this app).
//
// Building / Wing / Flat and Employee dropdown data are NOT duplicated
// here — CustomerDetailsListPage / CustomerDetailsCrudPage import
// `fetchBuildingList` from `buildingService.ts` and `fetchEmployeeList`
// from `employeeService.ts` directly, reusing those modules as the single
// source of truth instead of inventing parallel customer-side lookups.
//
// ── V_13.0 alignment note ───────────────────────────────────────────────
// The original version of this file guessed at the backend contract (no
// customer/payment module existed on the backend yet). Backend V_13.0 has
// since shipped a real `customers` module (`/api/customers`, legacy-traced
// from FossTech's Booked1Controller — see Customer.entity.ts) and a real
// `payments` module (`/api/payments`, from AmountTransactionsController).
// This file now talks to those real endpoints. To avoid touching any page
// component, form state, or type in `types/index.ts`, every fix lives
// entirely in this file as a translation layer: outgoing requests get the
// extra backend-shaped fields appended alongside the existing ones (so
// nothing already being sent is removed), and incoming responses are
// mapped from the backend's real shape into the Customer/CustomerFullDetail
// shape this app's pages already expect.
//
// V_16.0: booster amounts/intervals and remaining_booking_amount/date now
// map onto real backend columns — annual_amount/annual_amount1/
// annual_amount_every_months/annual_amount2_every_months (booster) and
// pay_after_booking/pay_after_booking_date (remaining booking) already
// existed or were added specifically for this; see
// database/2026-08-24-customer-pay-after-booking-date.sql. company_name
// now has a real column too (database/2026-08-24-customer-company-name.sql)
// — it was always collected by the Create/Edit form but silently dropped
// on save, coming back blank on every Edit. floor_id/floor_label are
// recovered via the flat's own floor relation (Customer has no floor_id
// column of its own — see findCustomerById on the backend) rather than a
// new column, since Floor is already fully determined by which Flat is
// selected. Only project_name has no backend counterpart of its own — it's
// derived instead from the selected Building's own project_name, which
// already round-trips correctly.

import { jointOwnerFullName } from '../utils/jointOwner';
import axiosInstance from './axiosConfig';
import { notifyPendingApprovalsChanged } from './pendingApprovalsService';
import {
  Customer,
  CustomerListResponse,
  CustomerListFilters,
  CustomerSingleResponse,
  CustomerCreateEditResponse,
  CustomerDeleteResponse,
  CreateCustomerPayload,
  UpdateCustomerPayload,
  AssignCustomersPayload,
  AssignCustomersResponse,
  CustomerPaymentHistoryResponse,
  CustomerPaymentRecord,
  CustomerSchemeDetailResponse,
  CustomerFullDetail,
  CustomerFullDetailResponse,
  PaymentReceipt,
} from '../types/index';
import { serverToday } from '../utils/serverTime';
import { toLocalYmd } from '../utils';

// booking_date/installment_date/pay_after_booking_date are `timestamp`
// columns on the backend (not `date`), so they come back as full ISO
// strings like "2026-08-15T00:00:00.000Z" — an HTML <input type="date">
// requires exactly "yyyy-mm-dd" and silently renders BLANK for anything
// else, which is why Edit Customer's Booking Date / Installment Date /
// Remaining Booking Date fields all came back empty despite having been
// saved correctly. date_of_birth doesn't need this — it's a `date` column
// and already comes back as a plain "yyyy-mm-dd" string.
const toDateOnly = (iso: string | null): string => toLocalYmd(iso);

// ── Backend response shapes (V_13.0) — only the fields this file reads ──
// See Customer.entity.ts / Building.entity.ts / Wing.entity.ts /
// Flat.entity.ts / AmountTransaction.entity.ts in dgcrm_backend for the
// authoritative field list.
interface BackendBuilding { id: number | string; name: string; project_name: string | null; location: string | null; }
interface BackendWing { id: number | string; name: string; }
// floor is nested under flat (not a direct customers.floor_id column — see
// customer.repository.ts's findCustomerById on the backend), since Floor
// sits between Wing and Flat in the Building hierarchy and this is the
// only place to recover which floor a customer's flat is on.
interface BackendFloor { id: number | string; name: string; }
interface BackendFlat { id: number | string; flat_number: string; flat_type: string | null; area_sqft: number | string | null; floor: BackendFloor | null; }
// V_22.0 item 9 — commercial shop, sibling of BackendFlat (no floor/wing).
interface BackendShop { id: number | string; shop_no: string; area_sqft: number | string | null; }
export interface BackendCustomer {
  is_incomplete?: boolean | number;
  missing_items?: string[];
  incomplete_since?: string | null;
  id: number | string;
  customer_code: string;
  name: string | null;
  middle_name: string | null;
  last_name: string | null;
  mobile_number: string | null;
  mobile_country_code: string | null;
  mobile_is_whatsapp: boolean;
  whatsapp_number: string | null;
  whatsapp_country_code: string | null;
  secondary_numbers?: { id: number | string; country_code: string; number: string; is_whatsapp: boolean }[];
  email: string | null;
  address: string | null;
  date_of_birth: string | null;
  alternate_contact_name: string | null;
  alternate_contact_country_code: string | null;
  alternate_contact_mobile: string | null;
  joint_owner_name?: string | null; joint_owner_country_code?: string | null; joint_owner_mobile?: string | null;
  joint_owner_email?: string | null; joint_owner_aadhar?: string | null; joint_owner_pan?: string | null;
  joint_owner_middle_name?: string | null; joint_owner_last_name?: string | null;
  joint_owner_mobile_is_whatsapp?: boolean | number | null;
  joint_owner_secondary_country_code?: string | null; joint_owner_secondary_mobile?: string | null;
  joint_owner_secondary_is_whatsapp?: boolean | number | null;
  joint_owner_address?: string | null; joint_owner_dob?: string | null;
  joint_owner_image?: string | null; joint_owner_aadhar_card?: string | null; joint_owner_pan_card?: string | null;
  company_name: string | null;
  has_parking: boolean;
  parking_no: string | null;
  building_id: number | string | null;
  building: BackendBuilding | null;
  wing_id: number | string | null;
  wing: BackendWing | null;
  flat_id: number | string | null;
  flat: BackendFlat | null;
  // V_22.0 item 9 — mutually exclusive with wing/flat above.
  shop_id: number | string | null;
  shop: BackendShop | null;
  assigned_employee_id: number | string | null;
  assigned_employee_code: string | null;
  assigned_employee_name: string | null;
  assigned_employee_photo_url: string | null;
  /** V_25.0 — Admin's assignee (Head) and the Head's sub-assignee (Executive). */
  assigned_head?: { id: number; name: string; code: string | null } | null;
  assigned_sub?: { id: number; name: string; code: string | null } | null;
  cancellation_pending?: boolean;
  customer_image: string | null;
  aadhar_card_no: string;
  pan_card_no: string | null;
  application_form: string | null;
  declaration_form: string | null;
  aadhar_card: string | null;
  pan_card: string | null;
  allotment_letter: string | null;
  flat_amount: number;
  installment_amount: number | null;
  installment_date: string | null;
  installment_amount1: number;
  installment_tenure: number;
  booking_amount: number | null;
  pay_after_booking: number | null;
  pay_after_booking_date: string | null;
  possession_amount: number | null;
  booking_date: string | null;
  annual_amount: number | null;
  annual_amount1: number | null;
  annual_amount_every_months: number;
  annual_amount2_every_months: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
interface BackendAmountTransaction {
  id: number | string;
  // V_23.0 item 2 — null until an admin approves the payment.
  receipt_number: string | null;
  payment_type: string;
  mode_of_payment: string | null;
  date: string | null;
  inst_date: string | null;
  payment_date: string | null;
  cheque_number: string | null;
  emi_amnt: number | null;
  booking_amount: number | null;
  pay_after_booking: number | null;
  possession_amount: number | null;
  annual_amount: number | null;
  annual_amount1: number | null;
  is_approved: boolean;
  delete_requested?: boolean;
  created_at: string;
  company: string | null;
  maintanance1: number | null;
  payment_tag: string | null;
  received_by?: string | null; // who entered the payment (full name snapshot)
}

// V_24.0 — installment_date is the ONE anchor date picked at booking time
// (e.g. 10th) and never changes in the database; the List page's "Monthly
// Installment Date" column was showing that raw, frozen value forever
// instead of rolling forward with the calendar (booked with a 10th Sept
// payment date still showed "10 Sept" the following December, instead of
// "10 Dec"). This projects the next upcoming occurrence of that same
// day-of-month from today — a plain calendar projection, deliberately NOT
// paid/unpaid-aware (Payment Due/Payment Upcoming already own that more
// involved, ledger-based "is this actually paid" calculation; duplicating
// it here for a general overview column isn't worth the extra per-row
// query cost on a plain list page).
// `.slice(0, 10)`/`.slice(8, 10)` read the date directly out of the string
// rather than through `new Date(...).getDate()`, matching
// CustomerDetailsCrudPage's own dayOfMonth() — parsing a bare date string
// with `Date` reads it as UTC and reports it back in local time, which
// shifts the day by one for anyone behind UTC. Works the same whether the
// backend sends a bare 'YYYY-MM-DD' or a full ISO timestamp, since both
// start with the date in that exact position.
export const nextMonthlyInstallmentDate = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const ymd = toLocalYmd(raw);
  const day = Number(ymd.slice(8, 10));
  if (!day) return raw;
  const anchorDatePart = ymd;

  const now = serverToday();
  const daysInThisMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const rolledForward = Math.min(day, daysInThisMonth) < now.getDate();
  const targetMonthFirst = new Date(now.getFullYear(), now.getMonth() + (rolledForward ? 1 : 0), 1);
  const daysInTargetMonth = new Date(targetMonthFirst.getFullYear(), targetMonthFirst.getMonth() + 1, 0).getDate();
  const targetDay = Math.min(day, daysInTargetMonth);
  const candidate = `${targetMonthFirst.getFullYear()}-${String(targetMonthFirst.getMonth() + 1).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;

  // The customer's very first installment can itself still be in the
  // future (Payment Date is always required to be after Booking Date, and
  // could be next month or even next year for a phased project) — never
  // project something EARLIER than that real anchor date.
  return candidate < anchorDatePart ? raw : candidate;
};

// Backend Customer (+ building/wing/flat relations) -> the flat `Customer`
// shape the List page already renders. assigned_employee_* now comes from
// a real backend join (customer.repository.ts's findCustomerList) — the
// "Assign to Employee" button was always saving the assignment correctly,
// it just never came back on the list response for the Employee Name
// column to show; this fixes the read side, not the write side.
const mapCustomerRow = (bc: BackendCustomer): Customer => ({
  id: String(bc.id),
  customer_code: bc.customer_code,
  customer_photo_url: bc.customer_image,
  customer_name: [bc.name, bc.middle_name, bc.last_name].filter(Boolean).join(' '),
  mobile_number: bc.mobile_number ?? '',
  email: bc.email ?? '',
  address: bc.address ?? '',
  company_name: bc.company_name ?? '',
  project_name: bc.building?.project_name ?? '',
  building_id: bc.building_id != null ? String(bc.building_id) : '',
  building_name: bc.building?.name ?? '',
  location: bc.building?.location ?? '',
  wing_id: bc.wing_id != null ? String(bc.wing_id) : undefined,
  wing_name: bc.wing?.name ?? '',
  flat_id: bc.flat_id != null ? String(bc.flat_id) : undefined,
  flat_no: bc.flat?.flat_number ?? '',
  flat_type: bc.flat?.flat_type ?? '',
  area_sqft: bc.flat?.area_sqft != null ? Number(bc.flat.area_sqft) : null,
  unit_type: bc.shop_id != null ? 'shop' : 'flat',
  shop_no: bc.shop?.shop_no ?? '',
  shop_area: bc.shop?.area_sqft != null ? Number(bc.shop.area_sqft) : null,
  booking_date: bc.booking_date ?? '',
  monthly_emi: bc.installment_amount,
  flat_total: bc.flat_amount != null ? Number(bc.flat_amount) : null,
  is_incomplete: Boolean(Number(bc.is_incomplete ?? 0)),
  missing_items: bc.missing_items,
  joint_owner_name: jointOwnerFullName(bc),
  incomplete_since: bc.incomplete_since ?? null,
  monthly_installment_date: nextMonthlyInstallmentDate(bc.installment_date),
  // V_26.0 — the EMI's own day of the month (the next date can be clamped to a shorter month).
  installment_day: bc.installment_date ? Number(String(bc.installment_date).slice(8, 10)) || null : null,
  assigned_employee_id: bc.assigned_employee_id != null ? String(bc.assigned_employee_id) : undefined,
  assigned_employee_code: bc.assigned_employee_code ?? undefined,
  assigned_employee_name: bc.assigned_employee_name ?? undefined,
  assigned_head: bc.assigned_head ?? null,
  assigned_sub: bc.assigned_sub ?? null,
  assigned_employee_photo_url: bc.assigned_employee_photo_url,
  cancellation_pending: !!bc.cancellation_pending,
  status: bc.is_active ? 'active' : 'inactive',
  is_active: bc.is_active,
  created_at: bc.created_at,
  updated_at: bc.updated_at,
});

// Backend Customer -> the full Create/Edit form shape (CustomerFullDetail).
// Every field that has a clear backend counterpart is populated for real;
// fields with no backend counterpart (see file header) are left null/''
// exactly as this form has always defaulted them, not guessed at.
// The cancellation fields come straight from the customers row.
const mapCancellation = (bc: BackendCustomer): CustomerFullDetail['cancellation'] => {
  const c = bc as unknown as Record<string, unknown>;
  if (!c.is_customer_deleted) return null;
  const str = (k: string) => (c[k] ? String(c[k]) : null);
  return {
    reason: str('cancellation_reason'), cancelled_at: str('cancelled_at'),
    cancel_letter: str('cancel_letter'), acceptance_letter: str('acceptance_letter'),
    cancel_documents: str('cancel_documents'), returned_documents: str('returned_documents'),
    original_documents_returned: !!Number(c.original_documents_returned ?? 0) || c.original_documents_returned === true,
  };
};

export const mapCustomerFullDetail = (bc: BackendCustomer): CustomerFullDetail => ({
  cancellation: mapCancellation(bc),
  joint_owner: bc.joint_owner_name ? {
    name: jointOwnerFullName(bc) ?? '',
    first_name: bc.joint_owner_name, middle_name: bc.joint_owner_middle_name ?? '', last_name: bc.joint_owner_last_name ?? '',
    country_code: bc.joint_owner_country_code || '+91', mobile: bc.joint_owner_mobile ?? '',
    mobile_is_whatsapp: Boolean(Number(bc.joint_owner_mobile_is_whatsapp ?? 0)),
    secondary_country_code: bc.joint_owner_secondary_country_code || '+91', secondary_mobile: bc.joint_owner_secondary_mobile ?? '',
    secondary_is_whatsapp: Boolean(Number(bc.joint_owner_secondary_is_whatsapp ?? 0)),
    email: bc.joint_owner_email ?? '', address: bc.joint_owner_address ?? '', date_of_birth: bc.joint_owner_dob ? String(bc.joint_owner_dob).slice(0, 10) : '',
    aadhar: bc.joint_owner_aadhar ?? '', pan: bc.joint_owner_pan ?? '',
    photo_url: bc.joint_owner_image ?? null, aadhar_card_url: bc.joint_owner_aadhar_card ?? null, pan_card_url: bc.joint_owner_pan_card ?? null,
  } : null,
  is_incomplete: Boolean(Number(bc.is_incomplete ?? 0)),
  id: String(bc.id),
  customer_code: bc.customer_code,
  first_name: bc.name ?? '',
  middle_name: bc.middle_name ?? '',
  last_name: bc.last_name ?? '',
  customer_photo_url: bc.customer_image,
  email: bc.email ?? '',
  mobile_country_code: bc.mobile_country_code || '+91',
  mobile_number: bc.mobile_number ?? '',
  mobile_is_whatsapp: bc.mobile_is_whatsapp ?? false,
  secondary_numbers: (bc.secondary_numbers ?? []).map((p) => ({ country_code: p.country_code || '+91', number: p.number, is_whatsapp: p.is_whatsapp ?? false })),
  aadhar_number: bc.aadhar_card_no ?? '',
  aadhar_photo_url: bc.aadhar_card,
  pancard_number: bc.pan_card_no ?? '',
  pancard_photo_url: bc.pan_card,
  address: bc.address ?? '',
  date_of_birth: bc.date_of_birth ?? '',
  alternate_person_name: bc.alternate_contact_name ?? '',
  alternate_person_country_code: bc.alternate_contact_country_code || '+91',
  alternate_person_mobile: bc.alternate_contact_mobile ?? '',

  company_name: bc.company_name ?? '',
  project_name: bc.building?.project_name ?? '',
  location: bc.building?.location ?? '',
  building_id: bc.building_id != null ? String(bc.building_id) : '',
  building_name: bc.building?.name ?? '',
  wing_id: bc.wing_id != null ? String(bc.wing_id) : '',
  wing_name: bc.wing?.name ?? '',
  // Customer has no floor_id column of its own — recovered via the flat's
  // own floor relation instead (see BackendFloor/BackendFlat above).
  floor_id: bc.flat?.floor?.id != null ? String(bc.flat.floor.id) : '',
  floor_label: bc.flat?.floor?.name ?? '',
  flat_id: bc.flat_id != null ? String(bc.flat_id) : '',
  flat_no: bc.flat?.flat_number ?? '',
  flat_type: bc.flat?.flat_type ?? '',
  area_sqft: bc.flat?.area_sqft != null ? Number(bc.flat.area_sqft) : null,
  // V_22.0 item 9 — unit_type is inferred from which of shop_id/flat_id
  // this customer actually has (no separate backend column for it).
  unit_type: bc.shop_id != null ? 'shop' : 'flat',
  shop_id: bc.shop_id != null ? String(bc.shop_id) : '',
  shop_no: bc.shop?.shop_no ?? '',
  shop_area: bc.shop?.area_sqft != null ? Number(bc.shop.area_sqft) : null,
  wants_parking: bc.has_parking ? 'yes' : 'no',
  parking_no: bc.parking_no ?? '',

  total_cost: bc.flat_amount,
  booking_date: toDateOnly(bc.booking_date),
  booking_amount: bc.booking_amount,
  remaining_booking_amount: bc.pay_after_booking,
  remaining_booking_date: toDateOnly(bc.pay_after_booking_date),
  possession_amount: bc.possession_amount,
  installment_date: toDateOnly(bc.installment_date),
  monthly_emi_before_possession: bc.installment_amount,
  monthly_emi_after_possession: bc.installment_amount1,
  total_emi_tenure_months: bc.installment_tenure,
  booster_amount_before_possession: bc.annual_amount,
  booster_amount_after_possession: bc.annual_amount1,
  booster_interval_before_possession_months: bc.annual_amount_every_months,
  booster_interval_after_possession_months: bc.annual_amount2_every_months,

  application_form_url: bc.application_form,
  declaration_form_url: bc.declaration_form,
  allotment_letter_url: bc.allotment_letter,

  is_active: bc.is_active,
  created_at: bc.created_at,
  updated_at: bc.updated_at,
});

// AmountTransaction -> CustomerPaymentRecord. Legacy stores the collected
// amount on a type-specific column (see AmountTransaction.entity.ts)
// rather than one generic "amount" column — this picks whichever one this
// transaction's payment_type actually populated.
const mapTransactionToPaymentRecord = (t: BackendAmountTransaction): CustomerPaymentRecord => ({
  id: String(t.id),
  paid_on: t.payment_date ?? t.date ?? t.created_at,
  payment_date: t.payment_date,
  created_at: t.created_at,
  inst_date: t.inst_date ?? undefined,
  amount: t.emi_amnt ?? t.booking_amount ?? t.pay_after_booking ?? t.possession_amount ?? t.annual_amount ?? t.annual_amount1 ?? 0,
  mode: t.mode_of_payment ?? undefined,
  reference_no: t.receipt_number || t.cheque_number || undefined,
  cheque_number: t.cheque_number ?? null,
  is_approved: t.is_approved,
  delete_requested: Boolean(t.delete_requested),
  payment_type: t.payment_type,
  payment_tag: t.payment_tag,
  receipt_number: t.receipt_number || undefined,
  company: t.company ?? undefined,
  maintenance: t.maintanance1 ?? undefined,
  received_by: t.received_by ?? null,
  is_after_possession_emi: !!(t as { is_after_possession_emi?: boolean | number }).is_after_possession_emi,
  payment_group: (t as { payment_group?: string | null }).payment_group ?? null,
  installment_no: (t as { installment_no?: number | null }).installment_no ?? null,
  installment_nos: (t as { installment_nos?: number[] }).installment_nos ?? [],
  installment_dates: (t as { installment_dates?: string[] }).installment_dates ?? [],
  installment_amounts: (t as { installment_amounts?: number[] }).installment_amounts ?? [],
  account_label: (t as { account_label?: string | null }).account_label ?? null,
});

// Text-field renames from this app's form-field names to the backend's
// real column names — see Customer.entity.ts / CreateCustomerSchema.
// Fields not listed here already share the same name on both sides
// (middle_name, last_name, email, mobile_number, mobile_country_code,
// whatsapp_country_code, secondary_numbers, address, date_of_birth,
// building_id, wing_id, flat_id, booking_date, booking_amount,
// possession_amount, installment_date, parking_no, is_active) or have no
// backend counterpart at all and are deliberately left unmapped (see file
// header) — those extra keys are harmless: CreateCustomerSchema/
// UpdateCustomerSchema are plain (non-strict) Zod objects, so unknown
// fields are silently ignored server-side rather than rejected.
const CUSTOMER_TEXT_FIELD_RENAMES: ReadonlyArray<readonly [string, string]> = [
  ['first_name', 'name'],
  ['aadhar_number', 'aadhar_card_no'],
  ['pancard_number', 'pan_card_no'],
  ['alternate_person_name', 'alternate_contact_name'],
  ['alternate_person_country_code', 'alternate_contact_country_code'],
  ['alternate_person_mobile', 'alternate_contact_mobile'],
  ['total_cost', 'flat_amount'],
  ['monthly_emi_before_possession', 'installment_amount'],
  ['monthly_emi_after_possession', 'installment_amount1'],
  ['total_emi_tenure_months', 'installment_tenure'],
  // V_16.0 — these were always collected by the form but silently dropped
  // on save (see the file header note above).
  ['remaining_booking_amount', 'pay_after_booking'],
  ['remaining_booking_date', 'pay_after_booking_date'],
  ['booster_amount_before_possession', 'annual_amount'],
  ['booster_amount_after_possession', 'annual_amount1'],
  ['booster_interval_before_possession_months', 'annual_amount_every_months'],
  ['booster_interval_after_possession_months', 'annual_amount2_every_months'],
];

const CUSTOMER_FILE_FIELD_RENAMES: ReadonlyArray<readonly [string, string]> = [
  ['customer_photo', 'customer_image'],
  ['aadhar_photo', 'aadhar_card'],
  ['pancard_photo', 'pan_card'],
];

// Builds the FormData actually sent to the backend: every entry the page
// already put in `formData` is carried over unchanged (nothing is
// removed), plus the backend-named duplicates it needs to actually be
// understood by CreateCustomerSchema/UpdateCustomerSchema.
//
// File fields are the one exception to "carried over unchanged": Multer's
// upload.fields([...]) on the backend rejects ANY file field name that
// isn't in its declared list with a hard 500 ("Unexpected field") — for
// the whole request, not just that one field — so forwarding customer_photo/
// aadhar_photo/pancard_photo under their ORIGINAL names as well as their
// renamed ones (customer_image/aadhar_card/pan_card) broke every single
// Create/Update Customer submission that included a photo, which is all of
// them (Customer Photo, Aadhar Photo and Pancard Photo are mandatory).
// Text fields don't have this problem — multer puts unrecognized text
// fields straight into req.body with no rejection — so only file fields
// need to be excluded from the unchanged copy-through.
const CUSTOMER_FILE_FIELD_RENAME_FROM_KEYS = new Set(CUSTOMER_FILE_FIELD_RENAMES.map(([from]) => from));
const toBackendCustomerFormData = (formData: FormData): FormData => {
  const out = new FormData();
  formData.forEach((value, key) => {
    if (CUSTOMER_FILE_FIELD_RENAME_FROM_KEYS.has(key)) return; // re-appended under its backend name below
    out.append(key, value as string | Blob);
  });

  for (const [from, to] of CUSTOMER_TEXT_FIELD_RENAMES) {
    const v = formData.get(from);
    if (v != null) out.append(to, v as string);
  }
  for (const [from, to] of CUSTOMER_FILE_FIELD_RENAMES) {
    const v = formData.get(from);
    if (v != null) out.append(to, v as Blob);
  }

  // wants_parking ('yes'/'no') -> has_parking (boolean, via CreateCustomerSchema's
  // z.coerce.boolean()). z.coerce.boolean() is `Boolean(value)`, so ANY
  // non-empty string — including the literal text "false" — coerces to
  // true; the only string that coerces to false is an empty one.
  const wantsParking = formData.get('wants_parking');
  if (wantsParking != null) out.append('has_parking', wantsParking === 'yes' ? 'true' : '');

  return out;
};

// ── Fetch list of all customers (with optional filters) ────────────────────
/** GET /api/customers?page=1&limit=10&name=...&date_from=...&date_to=...&building_id=...&wing_id=...&flat_id=...&assignment_status=... */
export const fetchAllCustomerDetails = async (
  page: number,
  limit: number,
  filters?: CustomerListFilters
): Promise<CustomerListResponse> => {
  const params: Record<string, string | number> = { page, limit };
  if (filters) {
    // customer_name/from_date/to_date map to the backend's name/date_from/
    // date_to; building_id/wing_id/flat_id/assignment_status already share
    // the backend's own param names, so they pass through unchanged.
    // building_name/wing/flat_no (display names, not ids) are deliberately
    // NOT in this map — the backend can only filter buildings/wings/flats
    // by id, so callers resolve a selected name to its id (via the
    // Building list/detail they already have) before calling this, rather
    // than sending a name the backend would silently ignore.
    const RENAME: Record<string, string> = { customer_name: 'name', from_date: 'date_from', to_date: 'date_to' };
    Object.entries(filters).forEach(([key, value]) => {
      if (value && String(value).trim()) params[RENAME[key] ?? key] = value;
    });
  }
  const res = await axiosInstance.get('/customers', { params });
  return {
    success: res.data.success,
    message: res.data.message,
    rows: (res.data.rows as BackendCustomer[]).map(mapCustomerRow),
    total: res.data.total,
    page: res.data.page,
    limit: res.data.limit,
    summary: res.data.summary,
  };
};

// ── Fetch single customer by ID (View) ──────────────────────────────────────
/** GET /api/customers/:id */
export const fetchCustomerById = async (id: string): Promise<CustomerSingleResponse> => {
  const res = await axiosInstance.get(`/customers/${id}`);
  return { success: res.data.success, message: res.data.message, data: mapCustomerRow(res.data.data as BackendCustomer) };
};

// ── Fetch single customer by ID, full Create-Customer-form shape (Edit/View) ──
/** GET /api/customers/:id — same endpoint as fetchCustomerById, richer shape */
export const fetchCustomerFullDetails = async (id: string): Promise<CustomerFullDetailResponse> => {
  const res = await axiosInstance.get(`/customers/${id}`);
  return { success: res.data.success, message: res.data.message, data: mapCustomerFullDetail(res.data.data as BackendCustomer) };
};

// ── Duplicate mobile/email check (item 18) — the Create Customer form's
// warn-but-allow popup: called just before final submit, so the admin can
// still confirm and create a genuine second booking anyway. ────────────────
export interface DuplicateContactMatch {
  id: number | string;
  name: string | null;
  customer_code: string;
  mobile_number: string | null;
  email: string | null;
}
/** GET /api/customers/duplicate-check?mobile=...&email=... */
export const checkDuplicateCustomerContacts = async (mobile: string, email: string): Promise<DuplicateContactMatch[]> => {
  const params: Record<string, string> = {};
  if (mobile.trim()) params.mobile = mobile.trim();
  if (email.trim()) params.email = email.trim();
  if (!params.mobile && !params.email) return [];
  const res = await axiosInstance.get('/customers/duplicate-check', { params });
  return (res.data.rows ?? []) as DuplicateContactMatch[];
};

// ── Parking availability — powers the Parking No dropdown ────────────────
// Which numbers in this building are already assigned to another active
// customer, so the dropdown can grey them out before a rep even tries one.
// The actual "can't buy the same slot twice" guarantee is enforced
// server-side at save time regardless (see customer.service.ts's
// assertParkingAssignmentValid) — this is purely for a helpful UI; a stale
// list here can never let a duplicate through.
/** GET /api/customers/parking-availability?building_id=...&exclude_id=... */
export const fetchTakenParkingNumbers = async (buildingId: string, excludeId?: string): Promise<string[]> => {
  if (!buildingId) return [];
  const params: Record<string, string> = { building_id: buildingId };
  if (excludeId) params.exclude_id = excludeId;
  const res = await axiosInstance.get('/customers/parking-availability', { params });
  return (res.data.data?.taken ?? []) as string[];
};

// ── Preview the next auto-generated customer code (optional) ───────────────
/** GET /api/customers/next-code — returns { success: true, code: 'C014' } */
export const fetchNextCustomerCode = async (): Promise<string | null> => {
  try {
    const res = await axiosInstance.get('/customers/next-code');
    return res.data?.code ?? null;
  } catch {
    return null; // backend may not have this endpoint yet — caller falls back gracefully
  }
};

// ── Create new customer ──────────────────────────────────────────────────────
// NOTE: kept as originally written. CreateCustomerPayload has no
// aadhar_card_no field, which CreateCustomerSchema requires (the one
// [Required] field on the legacy model this was traced from) — so a call
// through this plain-JSON path will still 400 on the backend. It isn't
// called from any page today (CustomerDetailsCrudPage uses
// createCustomerWithDetails below, which IS fixed); left as-is rather than
// reshaping CreateCustomerPayload for a caller that doesn't exist yet.
/** POST /api/customers */
export const createCustomer = async (payload: CreateCustomerPayload): Promise<CustomerSingleResponse> => {
  const res = await axiosInstance.post('/customers', payload);
  return { success: res.data.success, message: res.data.message, data: res.data.data as Customer };
};

// ── Update existing customer ────────────────────────────────────────────────
// NOTE: same as createCustomer above — kept as originally written, not
// currently called from any page.
/** PUT /api/customers/:id */
export const updateCustomer = async (id: string, payload: UpdateCustomerPayload): Promise<CustomerSingleResponse> => {
  const res = await axiosInstance.put(`/customers/${id}`, payload);
  return { success: res.data.success, message: res.data.message, data: res.data.data as Customer };
};

// ── Create new customer — full Create-Customer form, multipart/form-data ─────
// Used by the new CustomerDetailsCrudPage: every field on the Create Customer
// screen (Personal / Property Booking / Payment Details) plus the six file
// uploads (customer photo, Aadhar photo, PAN photo, Application Form,
// Declaration Form, Allotment Letter) travels in one FormData body, since
// createCustomer()/updateCustomer() above only send plain JSON and can't
// carry files.
// Admin/superadmin gets the Customer back immediately; anyone else's
// submission is queued for admin review (see ChangeRequestsPage) and comes
// back as `{ pending: true }` with no `data` — callers must check
// `pending` before touching the response's `data`.
/** POST /api/customers (multipart/form-data) */
export const createCustomerWithDetails = async (formData: FormData, draftId?: number | null, approveRequestId?: string | null): Promise<CustomerCreateEditResponse> => {
  const res = await axiosInstance.post('/customers', toBackendCustomerFormData(formData), {
    headers: { 'Content-Type': 'multipart/form-data' },
    // V_25.0 — submitting a saved draft: its uploaded files are re-used
    // server-side and the draft is removed once this succeeds.
    // V_26.0 — approve_request: the Admin's review form approves that request.
    params: { ...(draftId ? { draft_id: draftId } : {}), ...(approveRequestId ? { approve_request: approveRequestId } : {}) },
  });
  // The review form approved a request: no customer row comes back (shaped like pending).
  if (res.data.approved) return { success: true, pending: true, message: res.data.message };
  if (res.data.pending) return { success: res.data.success, pending: true, message: res.data.message };
  return { success: res.data.success, pending: false, message: res.data.message, data: mapCustomerRow(res.data.data as BackendCustomer) };
};

// ── Update existing customer — full Create-Customer form, multipart/form-data ─
/** PUT /api/customers/:id (multipart/form-data) */
export const updateCustomerWithDetails = async (id: string, formData: FormData, approveRequestId?: string | null): Promise<CustomerCreateEditResponse> => {
  const res = await axiosInstance.put(`/customers/${id}`, toBackendCustomerFormData(formData), {
    headers: { 'Content-Type': 'multipart/form-data' },
    params: approveRequestId ? { approve_request: approveRequestId } : undefined,
  });
  // The review form approved a request: no customer row comes back (shaped like pending).
  if (res.data.approved) return { success: true, pending: true, message: res.data.message };
  if (res.data.pending) return { success: res.data.success, pending: true, message: res.data.message };
  return { success: res.data.success, pending: false, message: res.data.message, data: mapCustomerRow(res.data.data as BackendCustomer) };
};

// ── Delete customer ──────────────────────────────────────────────────────────
/** DELETE /api/customers/:id */
export const deleteCustomer = async (id: string): Promise<CustomerDeleteResponse> => {
  const res = await axiosInstance.delete(`/customers/${id}`);
  return res.data;
};

// ── Cancelled Booking module ────────────────────────────────────────────────
// Same row shape as the Customer Details list (the backend returns the same
// joins + assigned employee), plus cancellation details and refund figures.
export interface CancelledCustomerRow extends Customer {
  flat_amount: number;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  cancel_letter: string | null;
  acceptance_letter: string | null;
  cancel_documents: string | null;
  returned_documents: string | null;
  original_documents_returned: boolean;
  total_paid: number;       // approved payments received — what's refundable
  total_refunded: number;
  last_refund_date: string | null;
  last_refund_mode: string | null;
  pending_refund: number;   // refunds entered, awaiting admin approval
  /** Approved refunds' cancelled receipts (C_FY_MM_n), oldest first. */
  cancelled_receipts: { refund_id: string; receipt_number: string }[];
  /** V_26.0 — the Refund employee handling this refund. */
  refund_employee_id: string | null;
  refund_employee_name: string | null;
  refund_employee_code: string | null;
}

type RawCancelledCustomer = BackendCustomer & {
  flat_amount: number | string | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  cancel_letter: string | null;
  acceptance_letter: string | null;
  cancel_documents: string | null;
  returned_documents: string | null;
  original_documents_returned: boolean | number | null;
  total_paid: number | string | null;
  total_refunded: number | string | null;
  last_refund_date: string | null;
  last_refund_mode: string | null;
  pending_refund?: number | string | null;
  cancelled_receipts?: { refund_id: string; receipt_number: string }[] | null;
  refund_employee_id?: number | string | null;
  refund_employee_name?: string | null;
  refund_employee_code?: string | null;
};

export interface CancelBookingPayload {
  reason: string;
  original_documents_returned: boolean;
  cancel_letter?: File | null;
  acceptance_letter?: File | null;
  cancel_documents?: File | null;
  returned_documents?: File | null;
}

/** POST /api/customers/:id/cancel-booking — admin: cancels now; employee: pending admin approval (202). */
export const cancelCustomerBooking = async (
  id: string, payload: CancelBookingPayload,
): Promise<{ success: boolean; pending?: boolean; message: string }> => {
  const fd = new FormData();
  fd.append('reason', payload.reason);
  fd.append('original_documents_returned', String(payload.original_documents_returned));
  (['cancel_letter', 'acceptance_letter', 'cancel_documents', 'returned_documents'] as const).forEach((key) => {
    const file = payload[key];
    if (file) fd.append(key, file);
  });
  const res = await axiosInstance.post(`/customers/${id}/cancel-booking`, fd);
  return res.data;
};

export interface CancelledCustomerFilters {
  customer_name?: string;
  building_id?: string;
  wing_id?: string;
  flat_id?: string;
  refund_amount?: string;
  refund_date?: string;
  mode_of_payment?: string;
  employee_id?: string;
  customer_id?: string;
  /** Top-box filter: paid something / had a refund / still has a refund balance. */
  box?: '' | 'paid' | 'refunded' | 'balance';
}

/** GET /api/customers/cancelled — scoped to assigned customers for an employee. */
export const fetchCancelledCustomers = async (
  page: number, limit: number, filters: CancelledCustomerFilters = {},
): Promise<{ success: boolean; rows: CancelledCustomerRow[]; total: number }> => {
  const params: Record<string, string | number> = { page, limit };
  Object.entries(filters).forEach(([k, v]) => { if (v) params[k] = v; });
  const res = await axiosInstance.get('/customers/cancelled', { params });
  const rows: RawCancelledCustomer[] = res.data.rows ?? [];
  return {
    success: res.data.success,
    total: res.data.total ?? 0,
    rows: rows.map((c) => ({
      ...mapCustomerRow(c),
      flat_amount: Number(c.flat_amount ?? 0),
      cancellation_reason: c.cancellation_reason,
      cancelled_at: c.cancelled_at,
      cancel_letter: c.cancel_letter ?? null,
      acceptance_letter: c.acceptance_letter ?? null,
      cancel_documents: c.cancel_documents ?? null,
      returned_documents: c.returned_documents ?? null,
      original_documents_returned: !!Number(c.original_documents_returned ?? 0) || c.original_documents_returned === true,
      total_paid: Number(c.total_paid ?? 0),
      total_refunded: Number(c.total_refunded ?? 0),
      last_refund_date: c.last_refund_date,
      last_refund_mode: c.last_refund_mode,
      pending_refund: Number(c.pending_refund ?? 0),
      cancelled_receipts: c.cancelled_receipts ?? [],
      refund_employee_id: c.refund_employee_id != null ? String(c.refund_employee_id) : null,
      refund_employee_name: c.refund_employee_name ?? null,
      refund_employee_code: c.refund_employee_code ?? null,
    })),
  };
};

export interface RefundEmployee { id: string; name: string; code: string | null }

/** V_26.0 — GET /api/customers/refund-employees (Admin): who can be given a refund. */
export const fetchRefundEmployees = async (): Promise<RefundEmployee[]> => {
  const res = await axiosInstance.get('/customers/refund-employees');
  return (res.data.data ?? []).map((e: { id: number | string; name: string; code: string | null }) => ({ id: String(e.id), name: e.name, code: e.code }));
};

/** V_26.0 — PUT /api/customers/:id/refund-assignee (Admin). null removes it. */
export const setRefundAssignee = async (customerId: string, employeeId: string | null): Promise<void> => {
  await axiosInstance.put(`/customers/${customerId}/refund-assignee`, { employee_id: employeeId });
};

export interface CancelledBookingSummary {
  total_cancelled: number;
  total_cancelled_amount: number;
  total_refund_paid: number;
  total_refund_balance: number;
}

/** GET /api/customers/cancelled/summary — admin only. */
export const fetchCancelledBookingSummary = async (): Promise<CancelledBookingSummary> => {
  const res = await axiosInstance.get('/customers/cancelled/summary');
  return res.data.data;
};

export interface RefundEntry {
  id: string;
  refunded_amount: number;
  refund_date: string;
  mode_of_payment: string | null;
  notes: string | null;
  created_at: string;
  created_by_name: string | null;
  status: 'pending' | 'approved' | 'rejected';
  receipt_number: string | null; // cancelled receipt, set on admin approval
  approved_at: string | null;
}
export interface RefundSummary {
  total_paid: number;
  total_refunded: number;       // approved refunds only
  pending_refund: number;       // awaiting admin approval
  remaining_refundable: number; // paid - approved - pending
  refunds: RefundEntry[];
}

/** GET /api/customers/:id/refunds */
export const fetchRefundSummary = async (customerId: string): Promise<RefundSummary> => {
  const res = await axiosInstance.get(`/customers/${customerId}/refunds`);
  return res.data.data;
};

/** POST /api/customers/:id/refunds */
export const createRefund = async (
  customerId: string,
  payload: { refunded_amount: number; refund_date?: string; notes?: string; mode_of_payment?: string }
): Promise<RefundSummary> => {
  const res = await axiosInstance.post(`/customers/${customerId}/refunds`, payload);
  return res.data.data;
};

/** POST /api/customers/:id/revert-cancellation — admin: undo a cancellation made by mistake. */
export const revertCancellation = async (customerId: string): Promise<{ success: boolean; message: string }> => {
  const res = await axiosInstance.post(`/customers/${customerId}/revert-cancellation`);
  return res.data;
};

// ── Refund approval (admin) + cancelled receipt ────────────────────────────
export interface PendingRefundRow {
  id: string;
  customer_id: string;
  customer_name: string;
  customer_code: string | null;
  building_name: string | null;
  wing_name: string | null;
  flat_no: string | null;
  shop_no: string | null;
  refunded_amount: number;
  refund_date: string;
  mode_of_payment: string | null;
  notes: string | null;
  created_at: string;
  created_by_name: string | null;
}

/** GET /api/customers/refunds/pending — admin only. */
export const fetchPendingRefunds = async (): Promise<PendingRefundRow[]> => {
  const res = await axiosInstance.get('/customers/refunds/pending');
  return res.data.data ?? [];
};
// ── Refund Details page — every refund given (approved), date-wise ──────
export interface GivenRefundRow {
  id: string; customer_id: string; refunded_amount: number; refund_date: string; receipt_number: string | null;
  mode_of_payment: string | null; created_by_name: string | null; approved_by_name: string | null; approved_at: string | null;
  status?: 'approved' | 'pending' | 'rejected';
  customer_name: string; customer_code: string | null; mobile_number: string | null;
  building_name: string | null; wing_name: string | null; flat_no: string | null; shop_no: string | null;
  /** V_29.0 — the booking's balance still to refund (approved payments − approved refunds). */
  customer_total_paid?: number; customer_total_refunded?: number; balance_refund?: number;
}
/** GET /api/customers/refunds/given — admin only. */
export interface GivenRefundsResult {
  rows: GivenRefundRow[]; total_refunded: number; pending_amount: number;
  approved_count: number; pending_count: number; rejected_count: number;
}
export const fetchGivenRefunds = async (filters: { date_from?: string; date_to?: string; search?: string; status?: 'approved' | 'pending' | 'rejected' | 'all' }): Promise<GivenRefundsResult> => {
  const params: Record<string, string> = {};
  if (filters.status) params.status = filters.status;
  if (filters.date_from) params.date_from = filters.date_from;
  if (filters.date_to) params.date_to = filters.date_to;
  if (filters.search?.trim()) params.search = filters.search.trim();
  const res = await axiosInstance.get('/customers/refunds/given', { params });
  const d = res.data;
  return {
    rows: d.data ?? [], total_refunded: Number(d.total_refunded ?? 0), pending_amount: Number(d.pending_amount ?? 0),
    approved_count: Number(d.approved_count ?? 0), pending_count: Number(d.pending_count ?? 0), rejected_count: Number(d.rejected_count ?? 0),
  };
};
/** PUT /api/customers/refunds/:id/approve — admin only; assigns the cancelled receipt number. */
export const approveRefund = async (refundId: string): Promise<RefundSummary> => {
  const res = await axiosInstance.put(`/customers/refunds/${refundId}/approve`);
  notifyPendingApprovalsChanged();
  return res.data.data;
};
/** PUT /api/customers/refunds/:id/reject — admin only. */
export const rejectRefund = async (refundId: string): Promise<RefundSummary> => {
  const res = await axiosInstance.put(`/customers/refunds/${refundId}/reject`);
  notifyPendingApprovalsChanged();
  return res.data.data;
};

/**
 * GET /api/customers/refunds/:id/receipt — an approved refund's cancelled
 * receipt, shaped like a payment receipt so the same receipt sheet renders
 * it (view + PDF).
 */
export const fetchCancelledReceipt = async (refundId: string): Promise<PaymentReceipt> => {
  const res = await axiosInstance.get(`/customers/refunds/${refundId}/receipt`);
  return toCancelledReceipt(res.data.data);
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const toCancelledReceipt = ({ refund: r, customer, issuer, watermark }: { refund: any; customer: PaymentReceipt['customer']; issuer?: PaymentReceipt['issuer']; watermark?: string | null }): PaymentReceipt => {
  return {
    watermark: watermark ?? null,
    transaction: {
      id: String(r.id), receipt_number: r.receipt_number, payment_type: 'Refund' as PaymentReceipt['transaction']['payment_type'],
      amount: Number(r.refunded_amount), company: null, mode_of_payment: r.mode_of_payment,
      date: r.refund_date, inst_date: r.refund_date, payment_date: r.refund_date,
      cheque_number: null, clearance_date: null, maintenance: null,
      received_by: r.created_by_name, payment_tag: null, is_approved: true,
      created_at: r.approved_at ?? r.refund_date, is_after_possession_emi: false,
    },
    customer,
    paid_emis: 0, future_emis: 0, total_emis: 0, emi_number: 0,
    issuer: issuer ?? null,
  };
};

// ── Assign one or more customers to an employee ─────────────────────────────
// Real backend path is /customers/assign-employees (not /customers/assign),
// and it wants `employee_ids: number[]` (plural, array) rather than a
// single `employee_id`. AssignCustomersPayload itself is untouched — this
// just builds the correct backend body from it.
/** POST /api/customers/assign-employees */
// V_29.0 — employee_id null = Unassigned (Admin); assign_to_me = a Head
// taking the customers back from their Executives.
export const assignCustomersToEmployee = async (
  payload: Omit<AssignCustomersPayload, 'employee_id'> & { employee_id: AssignCustomersPayload['employee_id'] | null; assign_to_me?: boolean },
): Promise<AssignCustomersResponse> => {
  const res = await axiosInstance.post('/customers/assign-employees', {
    customer_ids: payload.customer_ids.map(Number),
    employee_ids: payload.employee_id == null ? [] : [Number(payload.employee_id)],
    ...(payload.assign_to_me ? { assign_to_me: true } : {}),
  });
  return res.data;
};

// ── Payment History ──────────────────────────────────────────────────────────
// Real backend path is under the payments module, not nested under
// /customers/:id — see payment.routes.ts (GET /api/payments/customer/:customerId).
/** GET /api/payments/customer/:customerId */
export const fetchCustomerPaymentHistory = async (customerId: string): Promise<CustomerPaymentHistoryResponse> => {
  const res = await axiosInstance.get(`/payments/customer/${customerId}`);
  return { success: res.data.success, message: res.data.message, rows: ((res.data.rows ?? []) as BackendAmountTransaction[]).map(mapTransactionToPaymentRecord) };
};

// ── Scheme (V_16.0) ─────────────────────────────────────────────────────
// Now a real, working endpoint (backend customer.controller.ts's
// getCustomerScheme) — customer info + EMI Scheme summary + EMI Schedule,
// computed from this customer's own saved Payment Details. Powers the
// Customer Scheme view page.
/** GET /api/customers/:id/scheme */
export const fetchCustomerScheme = async (customerId: string): Promise<CustomerSchemeDetailResponse> => {
  const res = await axiosInstance.get(`/customers/${customerId}/scheme`);
  return { success: res.data.success, message: res.data.message, data: res.data.data ?? null };
};

// Grouped export — same convenience pattern as buildingService / departmentService / employeeService
export const customerDetailsService = {
  getAll             : fetchAllCustomerDetails,
  getById            : fetchCustomerById,
  getFullDetails     : fetchCustomerFullDetails,
  create             : createCustomer,
  update             : updateCustomer,
  createWithDetails  : createCustomerWithDetails,
  updateWithDetails  : updateCustomerWithDetails,
  remove             : deleteCustomer,
  assign             : assignCustomersToEmployee,
  paymentHistory     : fetchCustomerPaymentHistory,
  scheme             : fetchCustomerScheme,
};

// ── V_25.0 — Cancel Booking belongs to Refund ──────────────────────────────
export interface CancellableCustomer {
  id: string | number; customer_code: string | null;
  name: string | null; middle_name: string | null; last_name: string | null;
  mobile_number: string | null; building_name: string | null; wing_name: string | null; flat_no: string | null;
  shop_no?: string | null;
}
/** GET /api/customers/cancellable?search= — active customers Refund/Admin may start a cancellation for. */
export const fetchCancellableCustomers = async (search: string): Promise<CancellableCustomer[]> => {
  const res = await axiosInstance.get('/customers/cancellable', { params: search.trim() ? { search: search.trim() } : undefined });
  return res.data.data;
};

/** Client review — does a Payment Details change keep the Total Before Possession (A)? Same check the save runs; nothing is saved. */
export interface BeforePossessionCheck {
  emi_payments: number;
  current_total_a: number;
  new_total_a: number;
  short_by: number;
  lowered: string[];
  message: string | null;
}
export async function checkSchemeChange(id: string, plan: Record<string, string | number | null>): Promise<BeforePossessionCheck | null> {
  const res = await axiosInstance.post(`/customers/${id}/scheme-check`, plan);
  return (res.data?.data ?? null) as BeforePossessionCheck | null;
}
