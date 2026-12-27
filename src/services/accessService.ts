// src/services/accessService.ts
// ==========================================
// DGCRM — DEPARTMENT / DESIGNATION / REPORTING HEAD ACCESS (V_25.0)
// ==========================================
// Talks to /api/access/* (dgcrm_backend modules/access). An employee's
// pages and data follow their Department + Designation + Reporting Head;
// a Super Admin sets departments up on the "Department Setup" screen.
import axiosInstance from './axiosConfig';

export const ACCESS_AREAS = [
  'leads', 'customers', 'payment_dues', 'payment_received', 'cancelled_booking',
  'customize_scheme', 'building_view', 'employee_details', 'attendance_all',
  'maintenance',
] as const;
export type AccessArea = (typeof ACCESS_AREAS)[number];

// Labels shown on the Department Setup screen (what the employee will see).
export const ACCESS_AREA_LABELS: Record<AccessArea, string> = {
  leads: 'Leads',
  customers: 'Customer Details',
  payment_dues: 'Payment Dues',
  payment_received: 'Payment Received',
  cancelled_booking: 'Cancelled Booking (all cancellations)',
  customize_scheme: 'Customize Scheme',
  building_view: 'Building View',
  employee_details: 'Employee Details (add/edit via Admin approval)',
  attendance_all: "All employees' Attendance & Leave (view)",
  maintenance: 'Maintenance collections (assigned flats)',
};

export type DesignationLevel = 'head' | 'executive' | null;

export interface TeamMember { id: number; name: string; employee_code: string | null; inactive?: boolean }

export interface AccessDepartment {
  department_id: number;
  department_name: string;
  areas: AccessArea[] | null;
  designation_id: number | null;
  designation_name: string | null;
  level: DesignationLevel;
  reporting_head_id: number | null;
  /** V_29.0 (E2) — the reporting head's name ('Admin' when none). */
  reports_to?: string | null;
}

export interface AccessProfile {
  full: boolean;
  legacy: boolean;
  employee_id: number | null;
  areas: AccessArea[];
  departments: AccessDepartment[];
  head_of: number[];
  can_add_customer: boolean;
  customer_team: TeamMember[];
  lead_team: TeamMember[];
  /** V_29.0 — a Recovery Executive: customer documents are view-only (no download). */
  documents_view_only?: boolean;
  /** V_26.0 — the logged-in employee (name, code, photo), for the strip on every page. */
  me?: { name: string; employee_code: string | null; photo_url: string | null } | null;
}

export interface ConfigDesignation { id: number; name: string; level: DesignationLevel; is_active: boolean }
export interface ConfigDepartment {
  id: number;
  name: string;
  /** null = not set up yet: employees keep the access they had before. */
  access_areas: AccessArea[] | null;
  designation_required: boolean;
  /** V_25.0 — Sales: fixed pages and rules (set in code, not by Department Setup). */
  is_sales?: boolean;
  /** V_25.0 — Recovery: fixed pages and rules (set in code). */
  is_recovery?: boolean;
  /** Pages an employee here actually gets (server rule; null = not set up yet). */
  effective_areas?: AccessArea[] | null;
  designations: ConfigDesignation[];
  /** V_25.0 — designations the Employee form may offer here (server rule). */
  offered_designation_ids?: number[];
}

export async function fetchMyAccess(): Promise<AccessProfile> {
  const res = await axiosInstance.get('/access/me');
  return res.data.data;
}

// Active Heads of the department. includeId — the employee's already-saved
// Head — comes back too even if since deactivated (flagged `inactive`).
export async function fetchDepartmentHeads(departmentId: number, includeId?: number | null): Promise<TeamMember[]> {
  const res = await axiosInstance.get('/access/heads', { params: { department_id: departmentId, ...(includeId ? { include_id: includeId } : {}) } });
  return res.data.data;
}

/** V_26.0 — ids of active employees whose department gives `area` (assign pickers). */
export async function fetchEmployeeIdsWithArea(area: AccessArea): Promise<Set<string>> {
  const res = await axiosInstance.get('/access/employees', { params: { area } });
  return new Set(((res.data.data ?? []) as (number | string)[]).map(String));
}

/**
 * V_29.0 — the employees `area` is open to, each with the department that
 * opens it (and the designation held there), for picker labels such as
 * "Recovery · Executive" on Customer Details instead of a first department.
 */
export interface AreaMember { id: number | string; department: string | null; designation: string | null; level: 'head' | 'executive' | null }

export async function fetchEmployeesWithArea(area: AccessArea): Promise<Map<string, AreaMember>> {
  const res = await axiosInstance.get('/access/employees', { params: { area, detail: 1 } });
  return new Map(((res.data.data ?? []) as AreaMember[]).map((m) => [String(m.id), m]));
}

/** "Recovery · Executive", "Sales · Head", "Refund · Refund Executive"; '' when unknown. */
export function areaRoleLabel(m: AreaMember | null | undefined): string {
  if (!m?.department) return '';
  const role = m.level === 'head' ? 'Head' : m.level === 'executive' ? 'Executive' : m.designation;
  return [m.department, role].filter(Boolean).join(' · ');
}

export async function fetchAccessConfig(): Promise<ConfigDepartment[]> {
  const res = await axiosInstance.get('/access/config');
  return res.data.data.departments;
}

export async function saveDepartmentSetup(id: number, body: { access_areas: AccessArea[] | null; designation_required: boolean }): Promise<void> {
  await axiosInstance.put(`/access/config/department/${id}`, body);
}

export async function saveDesignationLevel(id: number, level: DesignationLevel): Promise<void> {
  await axiosInstance.put(`/access/config/designation/${id}`, { level });
}
