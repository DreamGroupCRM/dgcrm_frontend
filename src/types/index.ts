// ==========================================
// DREAM GROUP CRM - TYPE DEFINITIONS
// ==========================================

// The backend sends the role as lowercase. 'manager' exists in the backend's
// seed data but the frontend has never had a distinct view for it — it's
// left out of this union deliberately, same as before, so it keeps landing
// on the employee view rather than silently gaining admin access.
// 'customer' — Customer First Login: a customer's linked login account
// (see backend's customer.repository.ts's createCustomerWithUser).
export type BaseRole = 'superadmin' | 'admin' | 'employee' | 'customer';

// superadmin is a strict superset of admin (see backend's role.ts middleware
// comment) — anywhere the app decides "does this user get the admin view",
// both roles should pass. Anywhere it decides "does this user get the
// SuperAdmin-only screens" (Role Master, Action & Module, Module Mapping),
// check `role === 'superadmin'` directly instead.
export const isAdminRole = (role: BaseRole | null): boolean => role === 'admin' || role === 'superadmin';

export const isCustomerRole = (role: BaseRole | null): boolean => role === 'customer';

// Detailed role record (comes nested inside user.role from the login API)
export interface RoleInfo {
  id: number;
  company_id: number;
  name: string;
  slug: string;
  base_role: BaseRole;
  description: string | null;
  is_active: boolean;
  is_delete?: boolean;
  created_at?: string;
  updated_at?: string;
  created_by?: number | null;
  updated_by?: number | null;
}

// Logged-in user, exactly as returned by POST /api/auth/login
export interface User {
  id: number;
  company_id: number;
  role_id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  base_role: BaseRole;
  allow_login: boolean;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
  role: RoleInfo;
}

// Module-level permission flags, e.g. permissions.leads.create
export interface ModulePermissions {
  [action: string]: boolean;
}

export interface Permissions {
  [module: string]: ModulePermissions;
}

export interface LoginCredentials {
  email: string;
  password: string;
  // Which login page is asking: 'staff' (/login) or 'customer'
  // (/customer/login). The server refuses an account on the wrong page.
  portal?: 'staff' | 'customer';
}

// POST /api/auth/login (step 1 of 2) response — email+password are verified,
// but no session is issued yet. An OTP was emailed (or logged server-side in
// local dev without SMTP configured); otpToken must be sent back with the
// code to POST /api/auth/verify-otp.
export interface LoginOtpResponse {
  success: boolean;
  otpRequired: true;
  otpToken: string;
  message?: string;
}

export interface VerifyOtpCredentials {
  otpToken: string;
  otp: string;
}

// A real, usable session — either from verify-otp directly, or from
// set-new-password after a forced first-login password reset.
export interface SessionResponse {
  success: boolean;
  message?: string;
  token: string;
  user: User;
  permissions: Permissions;
  // Short-lived, file-only token for building <img src> URLs to protected
  // uploads — see services/fileAccessService.ts. Optional so a client
  // talking to a backend that predates protected file access still types.
  fileToken?: string;
}

// POST /api/auth/verify-otp (step 2) response — either a full session
// (normal case), or, for a first-time login, a resetToken that only
// POST /api/auth/set-new-password can use.
export interface MustChangePasswordResponse {
  success: boolean;
  mustChangePassword: true;
  resetToken: string;
  message?: string;
}

export type VerifyOtpResponse = SessionResponse | MustChangePasswordResponse;

export interface SetNewPasswordCredentials {
  resetToken: string;
  new_password: string;
}

// POST /api/auth/logout response
export interface LogoutResponse {
  success: boolean;
  message?: string;
}

// POST /api/auth/change-password (authenticated) — Change Password
export interface ChangePasswordCredentials {
  old_password: string;
  new_password: string;
  // Sent so the SERVER can re-check that the two entries match, rather
  // than the browser being the only thing that ever verified it. Optional
  // on the wire (ChangePasswordSchema accepts a request without it).
  confirm_password?: string;
}

export interface ChangePasswordResponse {
  success: boolean;
  message?: string;
}

// POST /api/auth/forgot-password (public) — always resolves with the same
// generic message regardless of whether the email matches an account.
export interface ForgotPasswordCredentials {
  email: string;
}

export interface ForgotPasswordResponse {
  success: boolean;
  message?: string;
}

// POST /api/auth/reset-password (public) — consumes the token from the
// emailed reset link.
export interface ResetPasswordCredentials {
  token: string;
  new_password: string;
}

export interface ResetPasswordResponse {
  success: boolean;
  message?: string;
}

// GET /api/auth/profile response
export interface ProfileResponse {
  success: boolean;
  message?: string;
  data: UserProfile;
}

export interface UserProfile {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  base_role: string;
  last_login_at: string | null;
  created_at: string;
  role_name: string;
  role_slug: string;
  company_name: string;
  company_logo: string | null;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
}

// Light/dark UI theme toggle (header sun/moon icon)
export type ThemeMode = 'light' | 'dark';

export interface SidebarItem {
  label: string;
  path: string;
  icon: string;
  children?: SidebarItem[];
}

export interface NotificationState {
  open: boolean;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
}

// ── Company Master ────────────────────────────────────────────────────────────
export interface Company {
  id: string;
  name: string;
  company_code?: string;
  sort_order?: number;
  email: string;
  phone_country_code?: string | null;
  phone: string;
  whatsapp_country_code?: string | null;
  whatsapp_number?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  pincode?: string | null;
  pan?: string | null;
  gst?: string | null;
  logo_url?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}
export interface CompanyListResponse {
  success: boolean;
  message?: string;
  rows: Company[];                 // API uses "rows", not "data"
  total: number;                   // top-level, not inside pagination
  page: number;
  limit: number;
}

export interface CompanySingleResponse {
  success: boolean;
  message?: string;
  data: Company;
}


// ── Department Master (merged with Designation) ─────────────────────────────
// Designations no longer have their own top-level list/CRUD — they're a
// nested collection that lives and is saved entirely alongside their parent
// Department. `id` is present on a designation once it's a real saved
// record (present after fetch, or on an existing row being edited); it's
// omitted for a brand-new row added in the CRUD page before Save. The
// backend upserts by presence/absence of `id` and deletes any of a
// department's existing designations that are no longer present in the
// array — the same "send the whole current state, let the server diff it"
// pattern already used by Building's shops.
export interface Designation {
  id?      : string;
  name     : string;
  is_active: boolean;
}

export interface Department {
  id                    : string;
  name                  : string;
  is_active             : boolean;
  designations          : Designation[];
  total_designations?   : number;   // convenience counts for the list page —
  enabled_designations? : number;   // optional since older/list-row payloads
  disabled_designations?: number;   // may send these instead of full designations[]
  created_at            : string;
  updated_at?           : string;
}

export interface DepartmentListResponse {
  success : boolean;
  message?: string;
  rows    : Department[];
  total   : number;
  page    : number;
  limit   : number;
}

export interface DepartmentSingleResponse {
  success : boolean;
  message?: string;
  data    : Department;
}

export interface DepartmentDeleteResponse {
  success : boolean;
  message?: string;
}

export interface CreateDepartmentPayload {
  name        : string;
  is_active   : boolean;
  designations: Designation[];
}

export interface UpdateDepartmentPayload extends CreateDepartmentPayload {}


// Role interfaces
export interface Role {
  id: string;
  name: string;
  slug: string;
  base_role: string;
  description: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface RoleListResponse {
  success: boolean;
  rows: Role[];
  total: number;
  page: number;
  limit: number;
}

export interface RoleResponse {
  success: boolean;
  data: Role;
  message?: string;
}

// base_role must be one of the three application roles the backend
// accepts (admin | employee | customer — see CreateRoleSchema's
// APPLICATION_BASE_ROLES). description is optional and nullable.
export interface CreateRolePayload {
  name: string;
  base_role: string;
  description?: string | null;
  is_active: boolean;
}

export interface UpdateRolePayload {
  name: string;
  base_role: string;
  description?: string | null;
  is_active: boolean;
}


// Bank Account interfaces
export interface BankAccount {
  id                  : string;
  company_id          : string;
  company_name        : string;
  name                : string;
  account_holder_name : string;
  branch_name         : string;
  ifsc_code           : string;
  account_number      : string;
  is_active           : boolean;
  sort_order          : number;
  created_at          : string;
  updated_at          : string;
}

export interface BankAccountListResponse {
  success: boolean;
  rows   : BankAccount[];
  total  : number;
  page   : number;
  limit  : number;
}

export interface BankAccountResponse {
  success : boolean;
  data    : BankAccount;
  message?: string;
}

export interface CreateBankAccountPayload {
  company_id          : string;
  name                : string;
  account_holder_name : string;
  account_number      : string;
  branch_name         : string;
  ifsc_code           : string;
  is_active           : boolean;
  sort_order          : number;
}

export interface UpdateBankAccountPayload {
  company_id          : string;
  name                : string;
  account_holder_name : string;
  account_number      : string;
  branch_name         : string;
  ifsc_code           : string;
  is_active           : boolean;
  sort_order          : number;
}

// Designation is now merged into Department — see the Designation and
// Department interfaces above. This section intentionally left removed.


// Action Master interfaces — clean entity keys (getMany), no pagination on the API
export interface ActionMaster {
  id         : string | number;
  name       : string;
  code       : string;
  description: string | null;
  is_active  : boolean;
  created_at : string;
  updated_at : string;
}

export interface ActionMasterListResponse {
  success: boolean;
  rows   : ActionMaster[];
  total  : number;
}

export interface ActionMasterResponse {
  success : boolean;
  data    : ActionMaster;
  message?: string;
}

export interface CreateActionMasterPayload {
  name       : string;
  code?      : string;
  description?: string;
}

export interface UpdateActionMasterPayload {
  name?       : string;
  code?       : string;
  description?: string;
  is_active?  : boolean;
}


// Module Master interfaces — raw aliased keys (m_*), no pagination on the API
export interface ModuleMaster {
  m_id        : string | number;
  m_name      : string;
  m_slug      : string;
  m_sort_order: number;
  m_is_active : boolean;
  m_created_at: string;
  m_updated_at: string;
}

export interface ModuleMasterListResponse {
  success: boolean;
  rows   : ModuleMaster[];
  total  : number;
}

export interface ModuleMasterResponse {
  success : boolean;
  data    : ModuleMaster & { name?: string };
  message?: string;
}

export interface CreateModuleMasterPayload {
  name      : string;
  slug?     : string;
  sort_order: number;
}

export interface UpdateModuleMasterPayload {
  name?     : string;
  slug?     : string;
  sort_order?: number;
  is_active?: boolean;
}

// ── Building Master ────────────────────────────────────────────────────────
// A Building has many Wings -> each Wing has many Floors -> each Floor has many Flats.
export interface BuildingFlat {
  id       : string;
  flat_no  : string;
  flat_type: string;            // '1 BHK' | '2 BHK' | '3 BHK' | 'Studio' | 'Other'
  area_sqft: number | null;
  is_active: boolean;
  // V_22.0 item 9 — which active customer (if any) already booked this
  // flat, so Customer Create/Edit can show it as unselectable with their
  // name instead of just "Unavailable" (that's is_active above, a
  // separate admin-controlled Enabled/Disabled toggle).
  booked_by_customer_id?  : string | null;
  booked_by_customer_name?: string | null;
  /** V_29.0 (G1) — ever booked (cancelled too): may be disabled, never deleted. */
  has_history?: boolean;
}

export interface BuildingFloor {
  id        : string;
  label     : string;           // 'Ground Floor' | '1st Floor' | '2nd Floor' ...
  sort_order: number;
  flats     : BuildingFlat[];
}

export interface BuildingWing {
  id               : string;
  name             : string;    // 'A Wing'
  no_of_floors     : number;    // numbered floors, EXCLUDING ground floor
  with_ground_floor: boolean;
  floors           : BuildingFloor[];
}

// A shop unit on the building's ground/commercial level, independent of
// the wing/floor/flat hierarchy above.
export interface BuildingShop {
  id       : string;
  shop_no  : string;
  area_sqft: number | null;
  is_active: boolean;           // true = Available, false = Booked
  // V_22.0 item 9 — same as BuildingFlat's booked_by_customer_* above.
  booked_by_customer_id?  : string | null;
  booked_by_customer_name?: string | null;
}

export interface Building {
  id           : string;
  project_name : string;
  location     : string;
  building_name: string;
  wings        : BuildingWing[];
  has_shops?   : boolean;
  shops?       : BuildingShop[];
  shop_count?  : number;         // list-row shop count (fromListRow) — shops[] isn't shipped on the list endpoint
  // list-row per-building Enabled/Disabled breakdowns (fromListRow) — the
  // Flats/Shops table columns' sub-columns, distinct from BuildingListSummary's
  // page-wide totals below.
  enabled_flats? : number;
  disabled_flats?: number;
  enabled_shops? : number;
  disabled_shops?: number;
  wing_names?    : string;       // comma-separated wing names, e.g. "A, B, C" (fromListRow)
  has_parking? : boolean;
  parking_count?: number | null;
  // V_22.0 — the business Company master this building is linked to
  // (distinct from tenant scoping, which never surfaces here) — used to
  // auto-derive Add Payment's Company field.
  business_company_id?: number | null;
  business_company_name?: string | null;
  // V_29.0 — current bank account for new payments, and its label.
  bank_id?: number | null;
  bank_name?: string | null;
  is_active    : boolean;
  created_at   : string;
  updated_at?  : string;
}

// Aggregate counts for the Building List page's top summary cards.
export interface BuildingListSummary {
  total_projects : number;
  total_buildings: number;
  total_wings    : number;
  total_flats    : number;
  enabled_flats  : number;
  disabled_flats : number;
  total_shops    : number;
  enabled_shops  : number;
  disabled_shops : number;
  // Flats + shops combined — V_14.0's list page summary cards.
  enabled_units  : number;
  disabled_units : number;
}

export interface BuildingListResponse {
  success : boolean;
  message?: string;
  rows    : Building[];
  total   : number;
  page    : number;
  limit   : number;
  summary?: BuildingListSummary;
}

export interface BuildingSingleResponse {
  success : boolean;
  message?: string;
  data    : Building;
}

export interface BuildingDeleteResponse {
  success : boolean;
  message?: string;
}

export interface CreateBuildingPayload {
  project_name : string;
  location     : string;
  building_name: string;
  wings        : BuildingWing[];
  has_shops    : boolean;
  shops        : BuildingShop[];
  has_parking  : boolean;
  parking_count: number | null;
  business_company_id: number | null;
  bank_id: number | null;
  is_active    : boolean;
}

export interface UpdateBuildingPayload extends CreateBuildingPayload {}

// Module <-> Action mapping matrix (GET /api/module-action/matrix)
export interface MappingModule {
  id  : number;
  name: string;
  slug: string;
}

export interface MappingAction {
  id  : number;
  name: string;
  code: string;
}

export interface MappingPair {
  id              : number; // module_actions.id — needed to DELETE an unchecked cell
  module_id       : number;
  action_master_id: number;
}

export interface MappingMatrix {
  modules : MappingModule[];
  actions : MappingAction[];
  mappings: MappingPair[];
}

export interface MappingMatrixResponse {
  success: boolean;
  data   : MappingMatrix;
}

// ── Customer Details (CRM) ──────────────────────────────────────────────────
// A customer is tied to one flat (building -> wing -> flat), and may be
// assigned to one employee for follow-up. Building/Wing/Flat data is not
// duplicated here — the CRUD/List pages source it live from the existing
// Building module (fetchBuildingList), same as Employee's checkboxes reuse
// Department data conceptually, just live-fetched instead of hardcoded
// since a real Building/Wing/Flat picker needs to cascade correctly.
export type CustomerStatus = 'active' | 'inactive';

export interface Customer {
  id                          : string;
  customer_code?               : string;
  customer_photo_url?          : string | null;
  customer_name               : string;
  mobile_number                : string;
  email                         : string;
  address?                      : string;

  // Free-text Company Name entered on the Customer form (distinct from
  // Building Master's own linked business company) + the Project Name off
  // the customer's booked Building — shown together as one column,
  // immediately before Building Name, on the Customer List.
  company_name?               : string;
  project_name?                : string;

  building_id                    : string;
  building_name                   : string;
  /** V_29.0 (J4) — the booked building's location. */
  location?                       : string;
  wing_id?                         : string;
  wing_name                         : string;
  flat_id?                           : string;
  flat_no                             : string;
  flat_type                            : string;
  area_sqft                             : number | null;

  // V_22.0 item 9 — a shop booking is mutually exclusive with wing/flat
  // above (no wing/floor for a ground-level shop); unit_type/shop_no/
  // shop_area let the List page show shop details instead of blank
  // flat columns for these customers.
  unit_type?                              : 'flat' | 'shop';
  shop_no?                                 : string;
  shop_area?                                : number | null;

  booking_date                           : string;
  monthly_emi                             : number | null;
  /** V_31.0 — the booking's Total Flat Cost (shown in the list grid). */
  flat_total?                             : number | null;
  /** V_31.0 — Incomplete Customer (documents still missing). */
  is_incomplete?                          : boolean;
  /** Client review — for an Incomplete Customer, what is still missing. */
  missing_items?                          : string[];
  /** Client review — when the customer became Incomplete. */
  incomplete_since?                       : string | null;
  /** Client review — set when the booking has a Joint Owner. */
  joint_owner_name?                       : string | null;
  monthly_installment_date?               : string | null;
  /** V_26.0 — day of the month the EMI falls on (1–31). */
  installment_day?                        : number | null;

  assigned_employee_id?                    : string;
  assigned_employee_code?                   : string;
  assigned_employee_name?                    : string;
  /** V_25.0 — Admin's assignee (Head) and the Head's sub-assignee (Executive). */
  assigned_head?: { id: number; name: string; code: string | null } | null;
  assigned_sub?: { id: number; name: string; code: string | null } | null;
  assigned_employee_photo_url?                : string | null;

  // An employee's Cancel Booking request is waiting for admin approval.
  cancellation_pending?                        : boolean;

  status                                       : CustomerStatus;
  is_active                                     : boolean;
  created_at                                     : string;
  updated_at?                                     : string;
}

export interface CustomerListSummary {
  total_customers  : number;
  active_customers  : number;
  inactive_customers : number;
  new_this_month       : number;
  assigned_customers   : number;
  unassigned_customers : number;
  /** V_31.0 — saved without all documents (no portal login yet). */
  incomplete_customers?: number;
  /** V_25.0 — employee view only: customers Admin vs a Head assigned. */
  assigned_by_admin?   : number;
  assigned_by_head?    : number;
}

export interface CustomerListFilters {
  /** Client review — Building Details column sort. */
  sort?: 'building_asc' | 'building_desc';
  /** V_31.0 — 'true' = Incomplete Customers only. */
  incomplete?: string;
  /** V_25.0 — employee view: 'by_admin' | 'by_head'. */
  assigned_kind?: string;
  customer_name?: string;
  building_name? : string;
  wing?          : string;
  flat_no?       : string;
  from_date?     : string;
  to_date?       : string;
  // Resolved ids — unlike building_name/wing/flat_no above (display names
  // the backend can't filter by directly), these map straight onto the
  // backend's own building_id/wing_id/flat_id/assignment_status params.
  building_id?      : string;
  wing_id?          : string;
  flat_id?          : string;
  floor_id?         : string;
  assignment_status?: 'assigned' | 'unassigned';
}

export interface CustomerListResponse {
  success : boolean;
  message?: string;
  rows    : Customer[];
  total   : number;
  page    : number;
  limit   : number;
  summary?: CustomerListSummary;
}

export interface CustomerSingleResponse {
  success : boolean;
  message?: string;
  data    : Customer;
}

// POST/PUT /api/customers response — admin/superadmin gets the Customer
// back immediately (pending: false); anyone else's create/edit is queued
// for admin review instead (see modules/changeRequests/ in dgcrm_backend)
// and there's no updated Customer row yet, so no `data`.
export type CustomerCreateEditResponse =
  | { success: boolean; pending: false; message?: string; data: Customer }
  | { success: boolean; pending: true; message?: string };

export interface CustomerDeleteResponse {
  success : boolean;
  message?: string;
}

export interface CreateCustomerPayload {
  customer_name : string;
  mobile_number : string;
  email         : string;
  building_id   : string;
  wing_id?      : string;
  flat_id?      : string;
  flat_type     : string;
  area_sqft     : number | null;
  booking_date  : string;
  monthly_emi   : number | null;
  is_active     : boolean;
}

export interface UpdateCustomerPayload extends CreateCustomerPayload {}

export interface AssignCustomersPayload {
  customer_ids: string[];
  employee_id : string;
}

export interface AssignCustomersResponse {
  success : boolean;
  message?: string;
  // V_26.0 — a Head's assignment change waits for Admin approval.
  pending?: boolean;
}

export interface CustomerPaymentRecord {
  id             : string;
  paid_on        : string;
  // Raw Received Date and entry timestamp — used to flag backdated entries.
  payment_date?  : string | null;
  created_at?    : string;
  inst_date?     : string;
  amount         : number;
  mode?          : string;
  reference_no?  : string;
  cheque_number? : string | null;
  notes?         : string;
  is_approved    : boolean;
  delete_requested?: boolean; // V_26.0 — delete request waiting for Admin
  payment_type   : string;
  // "Extra Pay" for an advance-pay EMI transaction (see backend
  // payment.service.ts's computeAdvancePay) — an Extra Pay transaction still
  // carries payment_type: 'EMIAmount' internally (it's a pre-payment against
  // future EMIs) plus an inst_date pointing at whichever future installment
  // it'll be applied to, but neither should be shown as-is: the Payment
  // History table/PDF check this tag to show "Extra Pay" instead of "Monthly
  // Installment" and blank the Installment Date instead of that future date,
  // which would otherwise misleadingly read as "this payment settled that
  // specific installment."
  payment_tag?   : string | null;
  // V_23.0 item 2 — null until an admin approves the payment.
  receipt_number?: string | null;
  company?       : string;
  maintenance?   : number;
  received_by?   : string | null; // who entered the payment
  is_after_possession_emi?: boolean; // EMI After (true) vs EMI Before
  // V_31.0 — part of a Multiple Payment (one receipt for several Payment
  // Types; deleted together). null = a single payment.
  payment_group?: string | null;
  /** Client review — EMI Before-3 etc. (from the schedule) and the account (HDFC - XXXX1234). */
  installment_no?: number | null;
  /** Client review — every EMI number an EMI payment cleared ("1st, 2nd, 3rd EMI Before"). */
  installment_nos?: number[];
  /** Client review — every EMI date an EMI payment cleared (yyyy-mm-dd). */
  installment_dates?: string[];
  /** Client review — how much went to each of those EMIs (same order as installment_dates). */
  installment_amounts?: number[];
  account_label?: string | null;
}

export interface CustomerPaymentHistoryResponse {
  success : boolean;
  message?: string;
  rows    : CustomerPaymentRecord[];
}

// ── Customer Scheme page (V_16.0) — customer info + EMI Scheme summary +
// EMI Schedule, computed server-side from this customer's own saved
// Payment Details (see backend customer.service.ts's getCustomerScheme /
// scheduleGenerator.ts). Replaces the old CustomerScheme/CustomerSchemeResponse
// "discount scheme" concept, which never had a real backend behind it. ────
export interface CustomerSchemeSummaryRow { label: string; amount: number; }
export interface CustomerScheduleRow { sr: number; date: string | null; label: string; amount: number; }

export interface CustomerSchemeCustomerInfo {
  id             : string;
  customer_code  : string;
  name           : string | null;
  middle_name    : string | null;
  last_name      : string | null;
  email          : string | null;
  mobile_number  : string | null;
  whatsapp_number: string | null;
  address        : string | null;
  customer_image : string | null;
  building_name  : string | null;
  /** V_29.0 (J4) — the booked building's location. */
  building_location?: string | null;
  wing_name      : string | null;
  flat_no        : string | null;
  flat_type      : string | null;
  area_sqft      : number | null;
  booking_date   : string | null;
  flat_amount    : number;
}

export interface CustomerSchemeData {
  customer   : CustomerSchemeCustomerInfo;
  summaryA   : CustomerSchemeSummaryRow[];
  summaryB   : CustomerSchemeSummaryRow[];
  totalA     : number;
  totalB     : number;
  grandTotal : number;
  scheduleA  : CustomerScheduleRow[];
  scheduleB  : CustomerScheduleRow[];
  /** V_31.0 — every scheme version (empty/absent = never changed). */
  versions?  : CustomerSchemeVersion[];
  current_version?: number;
}

/** V_31.0 — one saved version of a customer's scheme (payment plan). */
export interface CustomerSchemeVersion {
  id            : number;
  version_no    : number;
  /** Installments due on/after this day follow this version (yyyy-mm-dd). */
  effective_from: string;
  plan          : Record<string, string | number | null>;
  reason        : string | null;
  created_by_name?: string | null;
  created_at    : string;
  /** This version's own plan total. */
  total         : number;
  /** This version's own schedule, as if it had always been the plan. */
  schedule      : Pick<CustomerSchemeData, 'summaryA' | 'summaryB' | 'totalA' | 'totalB' | 'grandTotal' | 'scheduleA' | 'scheduleB'>;
  is_current    : boolean;
}

export interface CustomerSchemeDetailResponse {
  success : boolean;
  message?: string;
  data    : CustomerSchemeData | null;
}

// ── Customer Details — Full Create/Edit Form ────────────────────────────────
// Mirrors the "Create Customer" screen field-for-field (Personal Details,
// Property Booking Details, Payment Details, Document Upload) so every
// visible input has a matching request param. Submitted as
// multipart/form-data — customer photo, Aadhar/PAN photos and the three
// documents are real files — so this type describes the CRUD page's FORM
// STATE before it's packed into a FormData, not a literal JSON body.
export type ParkingChoice = 'yes' | 'no';

export interface CustomerDetailFormValues {
  // Personal Details
  first_name              : string;
  middle_name              : string;
  last_name                 : string;
  customer_photo             : File | null;
  email                       : string;
  mobile_country_code          : string;
  mobile_number                  : string;
  // V_22.0 — "this number is also on WhatsApp" checkbox, replacing the old
  // separate WhatsApp Number field.
  mobile_is_whatsapp               : boolean;
  // Secondary mobile number (V_22.0: exactly one, previously an open-ended
  // "+"-added list) — still shaped as an array (0 or 1 entries) to match
  // the backend's storage/JSON shape without a wider type change.
  secondary_numbers                    : { country_code: string; number: string; is_whatsapp: boolean }[];
  aadhar_number                        : string;
  aadhar_photo                          : File | null;
  pancard_number                          : string;
  pancard_photo                             : File | null;
  address                                     : string;
  date_of_birth                                 : string;
  alternate_person_name                           : string;
  alternate_person_country_code                     : string;
  alternate_person_mobile                           : string;

  // Property Booking Details
  company_name : string;
  project_name : string;
  location     : string;
  building_id  : string;
  building_name: string;
  wing_id      : string;
  wing_name    : string;
  floor_id     : string;
  floor_label  : string;
  flat_id      : string;
  flat_no      : string;
  flat_type    : string;
  area_sqft    : number | null;
  // V_22.0 item 9 — mutually exclusive with wing_id/floor_id/flat_id above:
  // a booking is for a flat (wing/floor hierarchy) OR a commercial shop,
  // never both. unit_type says which one this booking picked.
  unit_type?   : 'flat' | 'shop';
  shop_id?     : string;
  shop_no?     : string;
  shop_area?   : number | null;
  wants_parking: ParkingChoice;
  parking_no   : string;

  // Payment Details
  total_cost                                : number | null;
  booking_date                               : string;
  booking_amount                             : number | null;
  remaining_booking_amount                   : number | null;
  remaining_booking_date                     : string;
  possession_amount                          : number | null; // auto-calculated (total − booking − remaining), read-only
  installment_date                           : string;
  monthly_emi_before_possession              : number | null;
  monthly_emi_after_possession               : number | null;
  total_emi_tenure_months                    : number | null;
  booster_amount_before_possession           : number | null;
  booster_amount_after_possession            : number | null;
  booster_interval_before_possession_months  : number | null;
  booster_interval_after_possession_months   : number | null;

  // Document Upload
  application_form  : File | null;
  declaration_form  : File | null;
  allotment_letter  : File | null;

  is_active: boolean;
}

// GET /api/customers/:id response shape for this full form (Edit/View).
// Same fields as CustomerDetailFormValues, but every uploaded file comes
// back as an already-hosted URL (or null) instead of a File object, since
// nothing is re-uploaded just from viewing/loading the record.
/** Client review — a booking's Joint Owner (login and customer work stay with the Primary). */
export interface JointOwner {
  /** The full name ("First Middle Last"). */
  name: string;
  first_name: string; middle_name: string; last_name: string;
  country_code: string; mobile: string; mobile_is_whatsapp: boolean;
  secondary_country_code: string; secondary_mobile: string; secondary_is_whatsapp: boolean;
  email: string; address: string; date_of_birth: string; aadhar: string; pan: string;
  photo_url: string | null; aadhar_card_url: string | null; pan_card_url: string | null;
}

export interface CustomerFullDetail extends Omit<
  CustomerDetailFormValues,
  'customer_photo' | 'aadhar_photo' | 'pancard_photo' | 'application_form' | 'declaration_form' | 'allotment_letter'
> {
  id            : string;
  customer_code?: string; // e.g. "C_001", shown as the badge next to "Customer Details"
  customer_photo_url  : string | null;
  aadhar_photo_url    : string | null;
  pancard_photo_url   : string | null;
  application_form_url: string | null;
  declaration_form_url: string | null;
  allotment_letter_url: string | null;
  /** V_31.0 — saved before every document was provided. */
  is_incomplete?: boolean;
  /** Client review — optional Joint Owner (this customer is the Primary Owner). */
  joint_owner?: JointOwner | null;
  created_at : string;
  updated_at?: string;
  // Set only when the booking has been cancelled — reason and the documents
  // uploaded with the cancellation (shown on View Details).
  cancellation?: {
    reason: string | null;
    cancelled_at: string | null;
    cancel_letter: string | null;
    acceptance_letter: string | null;
    cancel_documents: string | null;
    returned_documents: string | null;
    original_documents_returned: boolean;
  } | null;
}

export interface CustomerFullDetailResponse {
  success : boolean;
  message?: string;
  data    : CustomerFullDetail;
}

// ── Payments ─────────────────────────────────────────────────────────────
// Talks to the real backend `payments` module (`/api/payments`, ported
// from legacy AmountTransactionsController — see paymentService.ts).
// `CustomerPaymentRecord`/`CustomerPaymentHistoryResponse` above already
// cover the existing "Payment History" viewer (GET /payments/customer/:id)
// and are untouched; everything below is additive for Collect Payment,
// the Due Report, a customer's due/remaining amounts, and receipts.
export type PaymentFor = 'EMIAmount' | 'BookingAmount' | 'PayAfterbooking' | 'PossessionAmount' | 'AnnualAmount' | 'AnnualAmount1';

// Form payload a page builds before calling collectPayment — mirrors
// CollectPaymentSchema on the backend field-for-field. All but the first
// three fields are optional there; kept optional here too rather than
// forcing the Collect Payment form to always send every one.
export interface CollectPaymentPayload {
  customer_id    : number;
  amount         : number;
  payment_for    : PaymentFor;
  date?          : string;   // ISO date — non-admin callers: server forces "now" regardless
  inst_date?     : string;   // ISO date — which installment this payment counts against
  payment_date?  : string;   // ISO date — same non-admin override as `date`
  cheque_number? : string;
  clearance_date?: string;   // ISO date
  company?       : string;
  mode_of_payment?: string;  // free text — no enum on the backend
  maintenance?   : number;
  is_advance_pay?: boolean;  // only meaningful when payment_for = 'EMIAmount'
}

export interface CollectPaymentResponse {
  success      : boolean;
  transactionId: number;
  // V_23.0 item 2 — always null at collection time now; a receipt number
  // is only assigned once an admin approves the payment.
  receiptNumber: string | null;
  message      : string;
  tag?         : string;     // "Extra Pay" — only present when is_advance_pay was used
}

// One row of the due report — covers only the 4 "simple" payment types
// (EMIAmount/AnnualAmount1 are deliberately not part of this report, see
// paymentService.ts).
export interface DueReportRow {
  customer_id             : number;
  customer_name           : string;
  building_id             : number | null;
  wing_id                 : number | null;
  flat_id                 : number | null;
  booking_amount          : number;
  possession_amount       : number;
  pay_after_booking        : number;
  annual_amount            : number;
  is_booking_amount_due     : boolean;
  is_possession_amount_due  : boolean;
  is_pay_after_booking_due  : boolean;
  is_annual_amount_due      : boolean;
}

export interface DueReportResponse {
  success: boolean;
  rows   : DueReportRow[];
  total  : number;
}

// Every customer who currently owes something, with their total due
// amount — powers the Payment Dues page's default "show everyone with a
// due" list (shown before any customer is searched/selected).
export interface DueListRow {
  customer_id  : number;
  customer_name: string;
  amount_due   : number;
}

export interface DueListResponse {
  success: boolean;
  rows   : DueListRow[];
  total  : number;
}

export interface CustomerDueSummary {
  total_due       : number; // owed per the EMI schedule right now
  remaining_amount: number; // total_due minus what's actually been paid so far
}

export interface CustomerDueResponse {
  success: boolean;
  data   : CustomerDueSummary;
}

// How much is left to collect, per payment type, right now.
export interface CustomerRemainingAmounts {
  customer_id     : number;
  EMIAmount       : number;
  BookingAmount   : number;
  PossessionAmount: number;
  PayAfterbooking : number;
  AnnualAmount    : number;
  AnnualAmount1   : number;
}

export interface CustomerRemainingResponse {
  success: boolean;
  data   : CustomerRemainingAmounts;
}

// Receipt data for one transaction — clean shape mapped from the backend's
// raw AmountTransaction + Customer rows (see paymentService.ts's
// BackendAmountTransaction / BackendReceiptCustomer for the raw shape this
// is mapped from, and its file header for why `customer` only carries
// building_id/wing_id/flat_id, not building/wing/flat names).
export interface PaymentReceiptTransaction {
  id             : string;
  // V_23.0 item 2 — null until an admin approves the payment.
  receipt_number : string | null;
  payment_type   : PaymentFor;
  amount         : number; // whichever type-specific column was non-null
  company        : string | null;
  mode_of_payment: string | null;
  date           : string | null;
  inst_date      : string | null;
  payment_date   : string | null;
  cheque_number  : string | null;
  clearance_date : string | null;
  maintenance    : number | null;
  received_by    : string | null;
  payment_tag    : string | null; // "Extra Pay" for advance-pay EMI transactions
  is_approved    : boolean;
  created_at     : string;
  // V_24.0 — already present on the raw entity this response is built
  // from (getPaymentReceipt returns the AmountTransaction row as-is); now
  // typed so the Payment Type display can split "EMI Before"/"EMI After"
  // the same way Payment Due and the Payment Received/Approval tables do.
  is_after_possession_emi: boolean;
}

export interface PaymentReceiptCustomer {
  /** Client review — the Joint Owner, shown beside the Primary on the receipt. */
  joint_owner_name?: string | null;
  id           : string;
  customer_code: string;
  customer_name: string;
  mobile_number: string;
  email        : string;
  address      : string;
  building_id  : number | null;
  building_name: string | null;
  wing_id      : number | null;
  wing_name    : string | null;
  flat_id      : number | null;
  flat_no      : string | null;
}

// V_29.0 — who the receipt is issued by: the building's company. Dream
// Builders keeps its printed header; another company shows what Company
// Master holds for it (a line is left out when there is nothing).
export interface ReceiptIssuer {
  name         : string;
  gstin        : string | null;
  address_lines: string[];
}

export interface PaymentReceipt {
  /** Client review — UAT only: watermark text from the server (null on live). */
  watermark?: string | null;
  issuer?    : ReceiptIssuer | null;
  transaction: PaymentReceiptTransaction;
  customer   : PaymentReceiptCustomer;
  paid_emis  : number;
  future_emis: number;
  total_emis : number;
  emi_number : number; // only meaningful when transaction.payment_type === 'EMIAmount'
  // V_31.0 — the EMI months this one payment cleared (EMI payments only).
  emi_months?: EmiCoverageMonth[];
  // V_31.0 — Multiple Payment: every Payment Type paid in this one entry
  // (empty for a single payment). The receipt shows them all.
  group_items?: PaymentGroupItem[];
  /** Client review — which EMI / Booster of the schedule this payment is ("2nd Booster Before"). */
  installment_no?: number | null;
}

// V_31.0 — one part of a Multiple Payment (several Payment Types paid in
// one entry, one receipt).
export interface PaymentGroupItem {
  id: string | number;
  payment_type: string;
  payment_tag: string | null;
  is_after_possession_emi: boolean;
  amount: number;
  emi_months: EmiCoverageMonth[];
  /** Client review — the part's own installment date (receipt PAYMENT DATE). */
  inst_date?: string | null;
  /** Client review — which EMI / Booster of the schedule it is ("2nd Booster Before"). */
  installment_no?: number | null;
}

// V_31.0 — one EMI a payment went to (GET /payments, /payments/:id/receipt).
export interface EmiCoverageMonth {
  date       : string | null; // EMI due date, yyyy-mm-dd
  applied    : number;        // part of this payment that went to this EMI
  installment: number;        // the EMI's full amount
  completes  : boolean;       // this payment finished paying this EMI
  /** Client review — which EMI of the schedule this is (1 = first); from GET /payments. */
  no?        : number | null;
}

export interface PaymentReceiptResponse {
  success: boolean;
  data   : PaymentReceipt;
}

// Smart "Record Payment" suggester (GET /payments/customer/:id/default-amount)
// — default amount AND next due date per payment type, phase-aware, plus
// whether maintenance is currently collectible (all pre-possession EMIs
// paid). Distinct from CustomerRemainingAmounts above, which only answers
// "how much is left" with no date or maintenance-eligibility awareness.
export interface DefaultAmountData {
  payment_for     : PaymentFor;
  amount          : number;
  date            : string | null;
  show_maintenance: boolean;
}

export interface DefaultAmountResponse {
  success: boolean;
  data   : DefaultAmountData;
}

// ─── Lead (V_18.0) ──────────────────────────────────────────────────────
// Pipeline lifecycle status — see database/2026-08-29-leads-pipeline-
// status.sql on the backend for why this replaces legacy's ~15 separate
// views with one status column. Hot/Cold lives on `category` below, not
// here; duplicates use is_duplicate, not a status value.
export type LeadStatus =
  | 'new' | 'follow_up' | 'call_back' | 'ringing' | 'switched_off' | 'wrong_number'
  | 'not_interested' | 'site_visit_scheduled' | 'visited' | 'not_booked' | 'booked' | 'cancelled'
  // V_29.0 — already owns a property, not in Customers yet. Own pill; not
  // counted in "All" or the dashboard lead figures (backend leadCounting).
  | 'existing_customer';

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New',
  follow_up: 'Follow-up',
  call_back: 'Call Back',
  ringing: 'Ringing',
  switched_off: 'Switched Off',
  wrong_number: 'Wrong Number',
  not_interested: 'Not Interested',
  site_visit_scheduled: 'Site Visit Scheduled',
  visited: 'Visited',
  not_booked: 'Not Booked',
  booked: 'Booked',
  cancelled: 'Cancelled',
  existing_customer: 'Existing Customer',
};

export const LEAD_STATUSES = Object.keys(LEAD_STATUS_LABELS) as LeadStatus[];

export interface Lead {
  id: string;
  name: string;
  mobile_country_code: string;
  mobile_number: string;
  whatsapp_country_code: string;
  whatsapp_number: string;
  alternate_country_code: string;
  alternate_number: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  occupation: string;
  company_name: string;
  source: string;
  category: string; // temperature — hot/warm/cold
  sub_category: string;
  budget: number | null;
  deal_amount: number | null;
  looking_for: string;
  carpet_size: string;
  how_will_fund: string;
  current_residence: string;
  purpose_buying: string;
  how_did_you_know: string;
  preferred_call_time: string;
  next_call_scheduled_at: string;
  initial_comment: string;
  remark: string;
  status: LeadStatus;
  is_duplicate: boolean;
  /** V_27.0 — last call synced by the DGCRM Calls app, and the "no call in 7 days" flag (open leads only). */
  last_call_at?: string | null;
  /** V_31.0 — the lead's last synced call (Leads list only). */
  last_call?: { at: string; direction: string; duration_sec: number; outcome: string | null; note: string | null; employee: string | null } | null;
  no_recent_call?: boolean;
  duplicate_of_lead_id: string | null;
  project_id: string;
  project_name: string;
  cp_firm_name: string;
  cp_name: string;
  cp_validity: string;
  channel_partner_id: string;
  imported_from_csv: boolean;
  assigned_to: string; // comma-joined employee names, from the list endpoint's join
  /** 1 Jan 2027 — the Head who gave this lead to someone in their team (list endpoint). */
  assigned_by_head?: string | null;
  assigned_employees: { id: string; name: string }[]; // from the single-lead endpoint's join
  is_active: boolean;
  created_at: string;
  updated_at: string;
  /** V_31.0 — missed calls from this lead since its last connected call. */
  missed_calls?: number;
  /** 28 Dec — talked to on a call, no remark / next follow-up yet (server rule). */
  is_incomplete?: boolean;
  /** V_32.0 — written remarks (the number on the Follow-up chat icon). */
  remark_count?: number;
  /** V_32.0 — the latest written remark (list's Last Comment column). */
  last_remark?: { text: string; at: string; employee: string | null } | null;
}

export interface LeadListFilters {
  search?: string;
  category?: string;
  /** V_32.0 — leads with missed calls not returned yet. */
  missed?: boolean;
  /** V_32.0 (client review) — New leads talked to but left without a remark / next follow-up. */
  incomplete?: boolean;
  /** 1 Jan 2027 (client) — leads with an employee ('yes') or with none ('no'). */
  assigned?: 'yes' | 'no';
  /** 1 Jan 2027 — only the total, no rows. */
  count_only?: boolean;
  /** V_32.0 (client review) — follow-ups past their date, due today, or later. */
  due?: 'overdue' | 'today' | 'upcoming' | 'none';
  source?: string;
  status?: LeadStatus | '' | string; // V_31.0 — or a comma-separated stage
  project_id?: string;
  employee_id?: string;
  is_duplicate?: boolean;
  /** V_27.0 — open leads with no call in 7 days. */
  no_recent_call?: boolean;
  sort?: 'name' | 'mobile_number' | 'status' | 'category' | 'budget' | 'created_at' | 'recent';
  sort_dir?: 'asc' | 'desc';
  /** V_31.0 — created between these dates (YYYY-MM-DD, inclusive). */
  created_from?: string;
  created_to?: string;
  /** V_31.0 — Follow up board: call or task due within 0–3 days (overdue included). */
  due_within_days?: number;
}

export interface LeadListResponse {
  success: boolean;
  rows: Lead[];
  total: number;
  page: number;
  limit: number;
}

export interface LeadSingleResponse {
  success: boolean;
  data: Lead;
}

// POST /api/leads response — admin/superadmin gets the created Lead
// immediately (pending: false); anyone else's submission is queued for
// admin review instead (see modules/changeRequests/ in dgcrm_backend) and
// there's no Lead row yet, so no `data`.
export type LeadCreateResponse =
  | { success: boolean; pending: false; data: Lead }
  | { success: boolean; pending: true; message: string };

export interface LeadStatusCountsResponse {
  success: boolean;
  data: Partial<Record<LeadStatus, number>>;
  duplicateCount: number;
}

// A comment is a lead_activities row with action='comment'; a reply sets
// parent_id to the comment it replies to. System entries (action=
// 'status_change') never set parent_id — see leads.service.ts on the backend.
export interface LeadActivity {
  id: string;
  lead_id: string;
  employee_id: string | null;
  employee_name: string | null;
  action: string;
  remark: string;
  parent_id: string | null;
  action_date: string;
}

export interface LeadActivitiesResponse {
  success: boolean;
  data: LeadActivity[];
}

export interface CreateLeadPayload extends Partial<Omit<Lead, 'id' | 'assigned_to' | 'assigned_employees' | 'project_name' | 'is_duplicate' | 'duplicate_of_lead_id' | 'is_active' | 'created_at' | 'updated_at' | 'imported_from_csv'>> {
  name: string;
  /** V_32.0 — a project picked by name (a Building's project); the server makes it project_id. */
  project_name?: string;
}

export type UpdateLeadPayload = Partial<CreateLeadPayload>;

export interface LeadImportResult {
  success: boolean;
  message: string;
  batch_id: string;
  total: number;
  success_count: number;
  failed_count: number;
  errors: { row: number; error: string }[];
}
