// src/services/userManagementService.ts
// ==========================================
// DGCRM SUPER ADMIN — USER MANAGEMENT SERVICE
// ==========================================
// Talks to /api/user-management/* (see modules/userManagement/ in
// dgcrm_backend). Manages LOGIN ACCOUNTS only — enable/disable/delete/
// set-password never touches the linked Employee/Customer business record
// (see that module's own repository header for why). SuperAdmin-only,
// enforced server-side.
import axiosInstance from './axiosConfig';

export interface UserManagementRow {
  id: number;
  email: string;
  first_name: string;
  last_name: string | null;
  phone_country_code: string | null;
  phone: string | null;
  base_role: string;
  is_active: boolean;
  allow_login: boolean;
  must_change_password: boolean;
  is_locked: boolean;
  locked_at?: string | null;
  failed_login_attempts?: number;
  has_active_session?: boolean;
  session_last_seen_at?: string | null;
  linked_employee_active?: boolean | null;
  last_login_at: string | null;
  created_at: string;
  linked_employee_id: number | null;
  linked_employee_name: string | null;
  linked_customer_id: number | null;
  linked_customer_name: string | null;
  // V_31.0 — bookings on this login (one row per login).
  linked_customer_count?: number;
  // V_31.0 — property on this login's bookings (filters).
  linked_projects?: string[];
  linked_buildings?: string[];
  linked_units?: string[];
  // V_31.0 (client review) — each property on a customer login; the page
  // lists one row per property, each with its own Block / Unblock.
  bookings?: UserBooking[];
}

export interface UserBooking {
  customer_id: number;
  customer_code: string | null;
  customer_name: string;
  project: string | null;
  building: string | null;
  unit: string | null;
  cancelled: boolean;
  portal_blocked: boolean;
}

/** GET /api/user-management/users */
export const fetchUsers = async (): Promise<UserManagementRow[]> => {
  const res = await axiosInstance.get('/user-management/users');
  return res.data.data;
};

/** PATCH /api/user-management/users/:id/active-status */
export const setUserActiveStatus = async (id: number, is_active: boolean): Promise<void> => {
  await axiosInstance.patch(`/user-management/users/${id}/active-status`, { is_active });
};

/** DELETE /api/user-management/users/:id */
export const deleteUser = async (id: number, releaseCustomers = false): Promise<void> => {
  await axiosInstance.delete(`/user-management/users/${id}`, { params: releaseCustomers ? { release_customers: true } : undefined });
};

/** PATCH /api/user-management/users/:id/unlock — clears the lockout and failed attempts. */
export const unlockUser = async (id: number): Promise<void> => {
  await axiosInstance.patch(`/user-management/users/${id}/unlock`);
};

/** PATCH /api/user-management/users/:id/bookings/:customerId/portal-access */
export const setBookingPortalAccess = async (id: number, customerId: number, blocked: boolean): Promise<void> => {
  await axiosInstance.patch(`/user-management/users/${id}/bookings/${customerId}/portal-access`, { blocked });
};

/** PATCH /api/user-management/users/:id/allow-login */
export const setAllowLogin = async (id: number, allow_login: boolean): Promise<void> => {
  await axiosInstance.patch(`/user-management/users/${id}/allow-login`, { allow_login });
};

/** POST /api/user-management/users/:id/end-session — signs the user out everywhere. */
export const endUserSession = async (id: number): Promise<void> => {
  await axiosInstance.post(`/user-management/users/${id}/end-session`);
};

/** POST /api/user-management/users/:id/set-password */
export const adminSetPassword = async (id: number, new_password: string): Promise<void> => {
  await axiosInstance.post(`/user-management/users/${id}/set-password`, { new_password });
};

export interface CreateAdminPayload {
  first_name: string;
  last_name?: string;
  email: string;
  phone_country_code?: string;
  phone?: string;
}

export interface CreateAdminResult {
  id: number;
  email: string;
  temp_password: string;
}

/** POST /api/user-management/users/admin — Super Admin quick action. base_role
 * is always 'admin' server-side; a random temp password is generated and
 * returned exactly once (must_change_password forces reset on first login). */
export const createAdmin = async (payload: CreateAdminPayload): Promise<CreateAdminResult> => {
  const res = await axiosInstance.post('/user-management/users/admin', payload);
  return res.data.data;
};

export interface EditAdminPayload {
  first_name: string;
  last_name?: string;
  email: string;
  phone_country_code?: string;
  phone?: string;
}

/** PATCH /api/user-management/users/:id — first_name/last_name/email/phone
 * only; base_role/role_id/company_id/password each have their own dedicated
 * flow and are never editable here. */
export const updateUser = async (id: number, payload: EditAdminPayload): Promise<void> => {
  await axiosInstance.patch(`/user-management/users/${id}`, payload);
};
