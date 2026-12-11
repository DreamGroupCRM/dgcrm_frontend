// ==========================================
// DREAM GROUP CRM - USER MANAGEMENT PAGE (Super Admin lobby)
// ==========================================
// Manages login accounts — enable/disable, delete, superadmin-set password.
// See userManagementService.ts / modules/userManagement/ in dgcrm_backend
// for why this deliberately never touches the linked Employee/Customer
// business record (Employee/Customer pages already own their own
// activate/deactivate/delete). Super Admin: everything. V_26.0 — Admin: unlock / allow login / sign out / set password for employee and customer logins only. Enforced server-side.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/utils/toast';
import { MdPeople, MdCheckCircle, MdCancel, MdDelete, MdRefresh, MdKey, MdClose, MdLock, MdPersonAddAlt1, MdContentCopy, MdEdit, MdMoreVert, MdLockOpen, MdBlock, MdLogout } from 'react-icons/md';

import { useAppDispatch, useAppSelector } from '../../../hooks';
import { setPageTitle } from '../../../redux/slices/uiSlice';
import { useAppearanceTokens } from '../../../styles/appearanceTokens';
import { RowActionMenu, useRowActionMenu } from '../../../components/common/RowActionMenu';
import StatCard from '../../../components/masters/StatCard';
import { PhoneInput } from '../../../components/common/PhoneInput';
import { ValidationErrorSummary } from '../../../components/common/ValidationErrorSummary';
import { phoneNumberError } from '../../../utils/phoneValidation';
import { showAlert, formatLastLogin } from '../../../utils';
import './UserManagementPage.css';
import { confirmCustomerRelease } from '../../../utils/customerRelease';
import { previewCustomerRelease } from '../../../services/employeeDetailsService';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FieldCheck { field: string; message: string; failed: () => boolean; }
import {
  fetchUsers, setUserActiveStatus, deleteUser, adminSetPassword, createAdmin, updateUser,
  unlockUser, setAllowLogin, endUserSession, setBookingPortalAccess,
  UserManagementRow, UserBooking, CreateAdminResult,
} from '../../../services/userManagementService';

interface ErrLike { response?: { data?: { message?: string } } }
const errMessage = (e: unknown, fallback: string) => (e as ErrLike)?.response?.data?.message || fallback;

const ROLE_LABEL: Record<string, string> = { superadmin: 'Super Admin', admin: 'Admin', manager: 'Manager', employee: 'Employee', customer: 'Customer' };

const UserManagementPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { user: currentUser, role: viewerRole } = useAppSelector((s) => s.auth);
  // V_26.0 — an Admin helps employee / customer logins only (unlock,
  // allow / block login, sign out, set password); Admin accounts, creating,
  // editing, enabling and deleting stay Super Admin's. Same rule as the API.
  const viewerIsSuper = viewerRole === 'superadmin';
  const ADMIN_HELP_ACTIONS = ['unlock', 'login', 'property', 'signout', 'password'];
  const { isDark, t, cssVars } = useAppearanceTokens();

  const [rows, setRows] = useState<UserManagementRow[]>([]);
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'employee' | 'customer'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled' | 'blocked' | 'locked'>('all');
  const [search, setSearch] = useState('');
  // V_31.0 (client review) — find a customer login by its property.
  const [projectFilter, setProjectFilter] = useState('');
  const [buildingFilter, setBuildingFilter] = useState('');
  const [flatSearch, setFlatSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const rowMenu = useRowActionMenu<string>();

  const [pwTarget, setPwTarget] = useState<UserManagementRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({ first_name: '', last_name: '', email: '', phone_country_code: '+91', phone: '' });
  const [createResult, setCreateResult] = useState<CreateAdminResult | null>(null);

  const [editTarget, setEditTarget] = useState<UserManagementRow | null>(null);
  const [editForm, setEditForm] = useState({ first_name: '', last_name: '', email: '', phone_country_code: '+91', phone: '' });
  const [savingEdit, setSavingEdit] = useState(false);

  // ── Create Admin validation ──────────────────────────────────────────
  const createFieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const setCreateFieldRef = (key: string) => (el: HTMLDivElement | null) => { createFieldRefs.current[key] = el; };
  const revealCreateField = (field: string) => {
    const el = createFieldRefs.current[field];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.querySelector<HTMLElement>('input, select, button, textarea')?.focus();
  };
  const createValidationChecks: FieldCheck[] = [
    { field: 'first_name', message: 'Please enter First Name.', failed: () => !createForm.first_name.trim() },
    { field: 'email', message: 'Please enter a valid Email address.', failed: () => !createForm.email.trim() || !EMAIL_RE.test(createForm.email.trim()) },
    { field: 'phone', message: phoneNumberError(createForm.phone_country_code, createForm.phone), failed: () => !!phoneNumberError(createForm.phone_country_code, createForm.phone) },
  ];
  const [createSubmitAttempted, setCreateSubmitAttempted] = useState(false);
  const createActiveErrors = createSubmitAttempted ? createValidationChecks.filter((c) => c.failed()) : [];
  const createErrorFor = (field: string): string | undefined =>
    createSubmitAttempted ? createValidationChecks.find((c) => c.field === field && c.failed())?.message : undefined;

  // ── Edit Admin validation ────────────────────────────────────────────
  const editFieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const setEditFieldRef = (key: string) => (el: HTMLDivElement | null) => { editFieldRefs.current[key] = el; };
  const revealEditField = (field: string) => {
    const el = editFieldRefs.current[field];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.querySelector<HTMLElement>('input, select, button, textarea')?.focus();
  };
  const editValidationChecks: FieldCheck[] = [
    { field: 'first_name', message: 'Please enter First Name.', failed: () => !editForm.first_name.trim() },
    { field: 'email', message: 'Please enter a valid Email address.', failed: () => !editForm.email.trim() || !EMAIL_RE.test(editForm.email.trim()) },
    { field: 'phone', message: phoneNumberError(editForm.phone_country_code, editForm.phone), failed: () => !!phoneNumberError(editForm.phone_country_code, editForm.phone) },
  ];
  const [editSubmitAttempted, setEditSubmitAttempted] = useState(false);
  const editActiveErrors = editSubmitAttempted ? editValidationChecks.filter((c) => c.failed()) : [];
  const editErrorFor = (field: string): string | undefined =>
    editSubmitAttempted ? editValidationChecks.find((c) => c.field === field && c.failed())?.message : undefined;

  useEffect(() => { dispatch(setPageTitle('User Management')); }, [dispatch]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await fetchUsers());
    } catch (e) {
      toast.error(errMessage(e, 'Failed to load users.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleToggleActive = async (row: UserManagementRow) => {
    setBusyId(row.id);
    try {
      await setUserActiveStatus(row.id, !row.is_active);
      toast.success(row.is_active ? 'User disabled.' : 'User enabled.');
      await load();
    } catch (e) {
      toast.error(errMessage(e, 'Failed to update user status.'));
    } finally {
      setBusyId(null);
    }
  };

  // V_25.0 — unblockers: a locked account, a blocked login or a stuck
  // session never needs a database fix.
  const runRowAction = async (row: UserManagementRow, action: () => Promise<void>, done: string, failed: string) => {
    setBusyId(row.id);
    try {
      await action();
      toast.success(done);
      await load();
    } catch (e) {
      toast.error(errMessage(e, failed));
    } finally {
      setBusyId(null);
    }
  };
  const handleUnlock = (row: UserManagementRow) =>
    runRowAction(row, () => unlockUser(row.id), `${row.first_name} is unlocked and can log in again.`, 'Failed to unlock the account.');
  const handleAllowLogin = async (row: UserManagementRow) => {
    if (row.allow_login) {
      const r = await showAlert.confirm(`${row.first_name} ${row.last_name || ''} will not be able to log in until you allow it again.`, 'Block Login?');
      if (!r.isConfirmed) return;
    }
    return runRowAction(row, () => setAllowLogin(row.id, !row.allow_login), row.allow_login ? 'Login blocked.' : 'Login allowed.', 'Failed to change login access.');
  };
  // V_31.0 (client review) — one property of a customer login.
  const handleBookingAccess = async (row: UserManagementRow, b: UserBooking) => {
    if (!b.portal_blocked) {
      const r = await showAlert.confirm(`${b.customer_name} will no longer see ${b.unit || 'this property'} on the customer portal. Their other properties stay as they are.`, 'Block this property?');
      if (!r.isConfirmed) return;
    }
    return runRowAction(row, () => setBookingPortalAccess(row.id, b.customer_id, !b.portal_blocked),
      b.portal_blocked ? 'Property unblocked.' : 'Property blocked.', 'Failed to change access to this property.');
  };
  const handleEndSession = (row: UserManagementRow) =>
    runRowAction(row, () => endUserSession(row.id), `${row.first_name} has been signed out.`, 'Failed to sign the user out.');

  const handleDelete = async (row: UserManagementRow) => {
    const result = await showAlert.confirm(
      // Deleting a login account now also removes the linked Employee, so
      // User Management and Employee Details stop disagreeing about
      // whether that person still exists. A linked Customer is still left
      // alone — for customers, is_active IS the delete flag, so cascading
      // would erase them from the CRM rather than just revoke a login.
      row.linked_employee_name
        ? `This will delete the login account for ${row.first_name} ${row.last_name || ''} and remove ${row.linked_employee_name} from Employee Details.`
        : `This will delete the login account for ${row.first_name} ${row.last_name || ''}. Their Customer record (if any) is not affected.`,
      'Delete User?'
    );
    if (!result.isConfirmed) return;
    // V_29.0 (E4) — its employee's customers / refund cases are shown first.
    let release = false;
    if (row.linked_employee_id) {
      try {
        const impact = await previewCustomerRelease(String(row.linked_employee_id), { deleting: true });
        if (impact) {
          if (!(await confirmCustomerRelease(impact))) return;
          release = true;
        }
      } catch { toast.error('Could not check this employee\'s customers. Please try again.'); return; }
    }
    setBusyId(row.id);
    try {
      await deleteUser(row.id, release);
      toast.success('User deleted.');
      await load();
    } catch (e) {
      toast.error(errMessage(e, 'Failed to delete user.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleSetPassword = async () => {
    if (!pwTarget || newPassword.length < 8) return;
    setSavingPw(true);
    try {
      await adminSetPassword(pwTarget.id, newPassword);
      toast.success('Password updated. The user must set a new password on next login.');
      setPwTarget(null);
      setNewPassword('');
    } catch (e) {
      toast.error(errMessage(e, 'Failed to update password.'));
    } finally {
      setSavingPw(false);
    }
  };

  const closeCreateModal = () => {
    setShowCreate(false);
    setCreateForm({ first_name: '', last_name: '', email: '', phone_country_code: '+91', phone: '' });
    setCreateResult(null);
    setCreateSubmitAttempted(false);
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateSubmitAttempted(true);
    const invalid = createValidationChecks.find((c) => c.failed());
    if (invalid) { revealCreateField(invalid.field); return; }
    setCreating(true);
    try {
      const result = await createAdmin({
        first_name: createForm.first_name.trim(),
        last_name: createForm.last_name.trim() || undefined,
        email: createForm.email.trim(),
        phone_country_code: createForm.phone_country_code,
        phone: createForm.phone.trim() || undefined,
      });
      setCreateResult(result);
      await load();
    } catch (e) {
      toast.error(errMessage(e, 'Failed to create admin account.'));
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (row: UserManagementRow) => {
    setEditTarget(row);
    setEditForm({ first_name: row.first_name, last_name: row.last_name || '', email: row.email, phone_country_code: row.phone_country_code || '+91', phone: row.phone || '' });
    setEditSubmitAttempted(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditSubmitAttempted(true);
    const invalid = editValidationChecks.find((c) => c.failed());
    if (invalid) { revealEditField(invalid.field); return; }
    setSavingEdit(true);
    try {
      await updateUser(editTarget.id, {
        first_name: editForm.first_name.trim(),
        last_name: editForm.last_name.trim() || undefined,
        email: editForm.email.trim(),
        phone_country_code: editForm.phone_country_code,
        phone: editForm.phone.trim() || undefined,
      });
      toast.success('Admin details updated.');
      setEditTarget(null);
      await load();
    } catch (e) {
      toast.error(errMessage(e, 'Failed to update admin details.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopyTempPassword = () => {
    if (!createResult) return;
    navigator.clipboard?.writeText(createResult.temp_password).then(
      () => toast.success('Temporary password copied.'),
      () => toast.error('Could not copy — select and copy manually.')
    );
  };

  // V_26.0 — filters: role, status (the top boxes) and a name / email search.
  const matchesRole = (r: UserManagementRow) => roleFilter === 'all' || (roleFilter === 'admin' ? r.base_role === 'admin' || r.base_role === 'superadmin' : r.base_role === roleFilter);
  // V_31.0 — Blocked (Admin stopped the login) is its own status: such a
  // login is no longer counted or filtered as Active.
  const isBlocked = (r: UserManagementRow) => r.is_active && r.allow_login === false;
  const isActiveRow = (r: UserManagementRow) => r.is_active && r.allow_login !== false && !r.is_locked;
  const matchesStatus = (r: UserManagementRow) => statusFilter === 'all'
    || (statusFilter === 'active' ? isActiveRow(r) : statusFilter === 'disabled' ? !r.is_active : statusFilter === 'blocked' ? isBlocked(r) : r.is_locked);
  const q = search.trim().toLowerCase();
  const matchesSearch = (r: UserManagementRow) => !q || [r.first_name, r.last_name, r.email, r.linked_employee_name, r.linked_customer_name]
    .some((v) => String(v ?? '').toLowerCase().includes(q));
  const fq = flatSearch.trim().toLowerCase();
  const matchesProperty = (r: UserManagementRow) =>
    (!projectFilter || (r.linked_projects ?? []).includes(projectFilter))
    && (!buildingFilter || (r.linked_buildings ?? []).includes(buildingFilter))
    && (!fq || (r.linked_units ?? []).some((u) => u.toLowerCase().includes(fq)));
  const propertyFiltering = Boolean(projectFilter || buildingFilter || fq);
  const projectOptions = Array.from(new Set(rows.flatMap((r) => r.linked_projects ?? []))).sort();
  const buildingOptions = Array.from(new Set(rows.filter((r) => !projectFilter || (r.linked_projects ?? []).includes(projectFilter)).flatMap((r) => r.linked_buildings ?? []))).sort();
  const shownRows = rows.filter((r) => matchesRole(r) && matchesStatus(r) && matchesSearch(r) && matchesProperty(r));
  // V_31.0 (client review) — a customer login is listed once per property
  // (booking); every other login once. Property filters pick the bookings.
  const bookingMatches = (b: UserBooking) =>
    (!projectFilter || b.project === projectFilter) && (!buildingFilter || b.building === buildingFilter)
    && (!fq || (b.unit ?? '').toLowerCase().includes(fq));
  type DisplayRow = { key: string; row: UserManagementRow; booking: UserBooking | null };
  const displayRows: DisplayRow[] = shownRows.flatMap((row): DisplayRow[] => {
    const bs = (row.bookings ?? []).filter(bookingMatches);
    return bs.length > 0 ? bs.map((b) => ({ key: `${row.id}-${b.customer_id}`, row, booking: b })) : [{ key: String(row.id), row, booking: null }];
  });
  const activeCount = rows.filter(isActiveRow).length;
  const blockedCount = rows.filter(isBlocked).length;
  const disabledCount = rows.filter((r) => !r.is_active).length;
  const lockedCount = rows.filter((r) => r.is_locked).length;

  return (
    <div style={{ fontFamily: t.fontFamily, ...cssVars }}>
      <div className="um-stat-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
        <StatCard label="Total Users" value={rows.length} icon={MdPeople} color="#0000FF" bg="" loading={loading}
          compact active={statusFilter === 'all'} onClick={() => setStatusFilter('all')}
          surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
        <StatCard label="Active" value={activeCount} icon={MdCheckCircle} color="#16a34a" bg="" loading={loading}
          compact active={statusFilter === 'active'} onClick={() => setStatusFilter('active')}
          surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
        <StatCard label="Disabled" value={disabledCount} icon={MdCancel} color="#dc2626" bg="" loading={loading}
          compact active={statusFilter === 'disabled'} onClick={() => setStatusFilter('disabled')}
          surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
        <StatCard label="Blocked" value={blockedCount} icon={MdBlock} color="#b91c1c" bg="" loading={loading}
          compact active={statusFilter === 'blocked'} onClick={() => setStatusFilter('blocked')}
          surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
        <StatCard label="Locked" value={lockedCount} icon={MdLock} color="#d97706" bg="" loading={loading}
          compact active={statusFilter === 'locked'} onClick={() => setStatusFilter('locked')}
          surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
      </div>

      <div className="rounded-2xl" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        <div className="um-toolbar flex items-center justify-between gap-3 flex-wrap p-4" style={{ borderBottom: `1px solid ${t.divider}` }}>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 style={{ fontSize: 14, fontWeight: 700, color: t.textPrimary, margin: 0, marginRight: 6 }}>Login Accounts</h3>
            {([['all', 'All'], ['admin', 'Admin'], ['employee', 'Employee'], ['customer', 'Customer']] as const).map(([key, label]) => (
              <button key={key} type="button" onClick={() => setRoleFilter(key)} aria-pressed={roleFilter === key} className="rounded-lg"
                style={{ padding: '5px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                  background: roleFilter === key ? 'var(--brand-gradient)' : t.insetBg, color: roleFilter === key ? '#fff' : t.textPrimary,
                  border: `1px solid ${roleFilter === key ? 'transparent' : t.surfaceBorder}` }}>
                {label} <span style={{ opacity: 0.75 }}>({rows.filter((r) => key === 'all' || (key === 'admin' ? r.base_role === 'admin' || r.base_role === 'superadmin' : r.base_role === key)).length})</span>
              </button>
            ))}
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or email" aria-label="Search users"
              style={{ padding: '6px 10px', fontSize: 12, borderRadius: 8, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.textPrimary, width: 200 }} />
            {/* V_31.0 (client review) — customer logins by property. */}
            <select value={projectFilter} onChange={(e) => { setProjectFilter(e.target.value); setBuildingFilter(''); }} aria-label="Filter by project"
              style={{ padding: '6px 8px', fontSize: 12, borderRadius: 8, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.textPrimary, maxWidth: 170 }}>
              <option value="">All Projects</option>
              {projectOptions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select value={buildingFilter} onChange={(e) => setBuildingFilter(e.target.value)} aria-label="Filter by building"
              style={{ padding: '6px 8px', fontSize: 12, borderRadius: 8, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.textPrimary, maxWidth: 170 }}>
              <option value="">All Buildings</option>
              {buildingOptions.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <input value={flatSearch} onChange={(e) => setFlatSearch(e.target.value)} placeholder="Flat / Shop no." aria-label="Filter by flat or shop number"
              style={{ padding: '6px 10px', fontSize: 12, borderRadius: 8, border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.textPrimary, width: 120 }} />
            {propertyFiltering && (
              <button type="button" onClick={() => { setProjectFilter(''); setBuildingFilter(''); setFlatSearch(''); }}
                style={{ border: 'none', background: 'none', padding: 0, fontSize: 12, fontWeight: 700, color: '#4f46e5', cursor: 'pointer' }}>Clear</button>
            )}
          </div>
          <div className="um-toolbar-actions flex items-center gap-2">
            {viewerIsSuper && <button type="button" onClick={() => setShowCreate(true)}
              className="um-create-btn flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold"
              style={{ background: 'var(--grad-purple)', color: '#fff', border: 'none', cursor: 'pointer' }}>
              <MdPersonAddAlt1 size={15} /> <span className="um-create-btn-text">Create Admin</span>
            </button>}
            <button type="button" onClick={load} title="Refresh"
              className="um-refresh-btn flex items-center justify-center rounded-xl"
              style={{ width: 36, height: 36, background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary, cursor: 'pointer' }}>
              <MdRefresh size={17} />
            </button>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="um-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1000 }}>
            <thead>
              <tr className="master-table-header-gradient" style={{ background: t.tableHeaderBg }}>
                {['Name', 'Email', 'Role', 'Linked To', 'Status', 'Last Login', 'Actions'].map((h) => (
                  <th key={h} style={{ padding: '12px 14px', textAlign: 'left', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center', color: t.textSecondary, fontSize: 12 }}>Loading users...</td></tr>
              ) : displayRows.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center', color: t.textSecondary, fontSize: 12 }}>No users found.</td></tr>
              ) : (
                displayRows.map(({ key: rowKey, row, booking }) => {
                  const isSelf = currentUser?.id === row.id;
                  // The Super Admin account is protected: it is created by
                  // the backend and the whole authorization model leans on
                  // it (requireSuperAdmin), so it is not an ordinary row to
                  // be edited, disabled or deleted here — not even by
                  // another Super Admin. The server enforces this too
                  // (userManagement.service.ts's guardTarget); this is the
                  // matching UI so the action never looks available.
                  const isProtectedSuperAdmin = row.base_role === 'superadmin';
                  // Edit joins Disable/Delete in being blocked for your own
                  // account: changing your own email from this screen is
                  // exactly the lockout the protection exists to prevent.
                  // Your own name/email stay editable via Profile.
                  const locked = isSelf || isProtectedSuperAdmin;
                  const superOnlyRow = !viewerIsSuper && (row.base_role === 'admin' || row.base_role === 'superadmin');
                  const lockReason = isProtectedSuperAdmin
                    ? 'This account is protected'
                    : 'Not available for your own account';
                  // Client review — the person's name is already in the Name
                  // column, so Linked To says only what it is linked to (and
                  // a linked name only when it differs from the login's).
                  const loginName = `${row.first_name} ${row.last_name || ''}`.trim().toLowerCase();
                  const otherName = (n?: string | null) => (n && n.trim().toLowerCase() !== loginName ? `${n.trim()} · ` : '');
                  const linkedTo = booking ? `${otherName(booking.customer_name)}Customer${booking.customer_code ? ` · ${booking.customer_code}` : ''}`
                    : row.linked_employee_name ? `${otherName(row.linked_employee_name)}Employee`
                    : row.linked_customer_name ? `${otherName(row.linked_customer_name)}Customer${(row.linked_customer_count ?? 0) > 1 ? ` · ${row.linked_customer_count} bookings` : ''}` : '—';
                  const blocked = isBlocked(row);
                  return (
                    <tr key={rowKey} style={{ borderTop: `1px solid ${t.divider}`, opacity: row.is_active ? 1 : 0.65 }}>
                      <td style={{ padding: '12px 14px', fontSize: 12, fontWeight: 600, color: isDark ? '#fff' : '#000' }}>
                        {row.first_name} {row.last_name || ''} {isSelf && <span style={{ fontSize: 10, color: t.textSecondary, fontWeight: 500 }}> (you)</span>}
                      </td>
                      <td style={{ padding: '12px 14px', fontSize: 11.5, color: t.textSecondary }}>{row.email}</td>
                      <td style={{ padding: '12px 14px', fontSize: 11.5, color: isDark ? '#fff' : '#000' }}>{ROLE_LABEL[row.base_role] || row.base_role}</td>
                      <td style={{ padding: '12px 14px', fontSize: 11.5, color: t.textSecondary }}>
                        {linkedTo}
                        {booking ? (
                          <div style={{ fontSize: 10.5, color: t.textSecondary, opacity: 0.85 }}>
                            {booking.unit || 'No property'}{booking.cancelled ? ' · Cancelled' : ''}
                          </div>
                        ) : (() => {
                          // Matching flats only while filtering; otherwise the first two and a count.
                          const all = row.linked_units ?? [];
                          const units = propertyFiltering ? all.filter((u) => (!buildingFilter || u.startsWith(`${buildingFilter} ·`)) && (!fq || u.toLowerCase().includes(fq))) : all.slice(0, 2);
                          const more = propertyFiltering ? 0 : all.length - units.length;
                          return (<>
                            {units.map((u) => <div key={u} style={{ fontSize: 10.5, color: t.textSecondary, opacity: 0.85 }}>{u}</div>)}
                            {more > 0 && <div title={all.slice(2).join('\n')} style={{ fontSize: 10.5, color: '#4f46e5', fontWeight: 700 }}>+{more} more</div>}
                          </>);
                        })()}
                      </td>
                      <td style={{ padding: '12px 14px' }}>
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full font-semibold"
                          style={{ background: row.is_active && !blocked ? '#dcfce7' : '#fee2e2', color: !row.is_active ? '#dc2626' : blocked ? '#b91c1c' : '#16a34a', fontSize: 10.5 }}>
                          {!row.is_active ? <><MdCancel size={12} /> Disabled</> : blocked ? <><MdBlock size={12} /> Blocked</> : <><MdCheckCircle size={12} /> Active</>}
                        </span>
                        {row.is_locked && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full font-semibold ml-1.5" style={{ background: '#fef3c7', color: '#b45309', fontSize: 10.5 }}
                            title={row.locked_at ? `Locked on ${formatLastLogin(row.locked_at)}` : 'Locked after too many failed attempts'}>
                            <MdLock size={12} /> Locked
                          </span>
                        )}
                        {booking?.portal_blocked && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full font-semibold ml-1.5" style={{ background: '#fee2e2', color: '#b91c1c', fontSize: 10.5 }}
                            title="Admin blocked this property: the customer does not see it on the portal">
                            <MdBlock size={12} /> Property blocked
                          </span>
                        )}
                        {row.allow_login === false && !blocked && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full font-semibold ml-1.5" style={{ background: '#fee2e2', color: '#b91c1c', fontSize: 10.5 }}>
                            <MdBlock size={12} /> Login blocked
                          </span>
                        )}
                        {!row.is_locked && (row.failed_login_attempts ?? 0) > 0 && (
                          <div style={{ fontSize: 10, color: '#b45309', marginTop: 3 }}>{row.failed_login_attempts} failed attempt{row.failed_login_attempts === 1 ? '' : 's'}</div>
                        )}
                        {row.is_locked && !superOnlyRow && (
                          // One click, right where the problem shows.
                          <button type="button" disabled={busyId === row.id || isSelf} onClick={() => handleUnlock(row)}
                            className="inline-flex items-center gap-1 ml-1.5 px-2 py-1 rounded-full font-semibold"
                            style={{ background: '#16a34a', color: '#fff', border: 'none', fontSize: 10.5, cursor: 'pointer' }}>
                            <MdLockOpen size={12} /> Unlock
                          </button>
                        )}
                      </td>
                      <td style={{ padding: '12px 14px', fontSize: 11.5, color: t.textSecondary, whiteSpace: 'nowrap' }}>{formatLastLogin(row.last_login_at)}</td>
                      <td style={{ padding: '12px 14px' }}>
                        <div className="um-row-actions flex items-center justify-center">
                          <button type="button" title="Actions" className="master-icon-btn"
                            ref={rowMenu.openId === rowKey ? rowMenu.buttonRef : undefined}
                            onClick={rowMenu.toggle(rowKey, 4)}>
                            <MdMoreVert size={15} />
                          </button>
                          {rowMenu.openId === rowKey && rowMenu.pos && (
                            <RowActionMenu t={t} pos={rowMenu.pos} actions={superOnlyRow ? [{
                                key: 'super-only', label: 'No actions available', icon: <MdLock size={14} />, disabled: true,
                                title: 'You cannot change an Admin account', onClick: () => rowMenu.close(),
                              }] : [
                              ...(row.base_role === 'admin' ? [{
                                key: 'edit', label: 'Edit admin details', icon: <MdEdit size={14} color="var(--brand-ink)" />,
                                disabled: locked, title: locked ? lockReason : 'Edit admin details',
                                onClick: () => { rowMenu.close(); if (!locked) openEditModal(row); },
                              }] : []),
                              {
                                key: 'toggle', label: row.is_active ? 'Disable' : 'Enable',
                                icon: row.is_active ? <MdCancel size={14} color="#dc2626" /> : <MdCheckCircle size={14} color="#16a34a" />,
                                disabled: locked || busyId === row.id, title: locked ? lockReason : row.is_active ? 'Disable' : 'Enable',
                                onClick: () => { rowMenu.close(); if (!locked) handleToggleActive(row); },
                              },
                              ...(row.is_locked ? [{
                                key: 'unlock', label: 'Unlock account', icon: <MdLockOpen size={14} color="#16a34a" />,
                                disabled: isSelf || busyId === row.id, title: isSelf ? lockReason : 'Clear the lock and failed attempts',
                                onClick: () => { rowMenu.close(); if (!isSelf) handleUnlock(row); },
                              }] : []),
                              ...(booking ? [{
                                key: 'property', label: booking.portal_blocked ? 'Unblock this property' : 'Block this property',
                                icon: booking.portal_blocked ? <MdCheckCircle size={14} color="#16a34a" /> : <MdBlock size={14} color="#dc2626" />,
                                disabled: busyId === row.id,
                                title: booking.portal_blocked ? 'Show this property on the customer portal again' : 'Hide only this property from the customer portal',
                                onClick: () => { rowMenu.close(); handleBookingAccess(row, booking); },
                              }] : []),
                              {
                                key: 'login', label: row.allow_login ? (booking ? 'Block login (all properties)' : 'Block login') : 'Allow login',
                                icon: row.allow_login ? <MdBlock size={14} color="#dc2626" /> : <MdCheckCircle size={14} color="#16a34a" />,
                                disabled: locked || busyId === row.id, title: locked ? lockReason : row.allow_login ? 'Stop this user from logging in' : 'Let this user log in again',
                                onClick: () => { rowMenu.close(); if (!locked) handleAllowLogin(row); },
                              },
                              ...(row.has_active_session ? [{
                                key: 'signout', label: 'Sign out everywhere', icon: <MdLogout size={14} color="var(--brand-ink)" />,
                                disabled: isSelf || busyId === row.id, title: isSelf ? lockReason : 'End this user\'s current session',
                                onClick: () => { rowMenu.close(); if (!isSelf) handleEndSession(row); },
                              }] : []),
                              // Set-password stays available for your own account
                              // (that's a normal thing to do) but not for the
                              // protected Super Admin.
                              {
                                key: 'password', label: 'Set new password', icon: <MdKey size={14} color="var(--brand-ink)" />,
                                disabled: isProtectedSuperAdmin && !isSelf,
                                title: isProtectedSuperAdmin && !isSelf ? lockReason : 'Set new password',
                                onClick: () => { rowMenu.close(); if (!(isProtectedSuperAdmin && !isSelf)) { setPwTarget(row); setNewPassword(''); } },
                              },
                              {
                                key: 'delete', label: 'Delete', icon: <MdDelete size={14} />, danger: true,
                                disabled: locked || busyId === row.id, title: locked ? lockReason : 'Delete',
                                onClick: () => { rowMenu.close(); if (!locked) handleDelete(row); },
                              },
                            ].filter((a) => viewerIsSuper || ADMIN_HELP_ACTIONS.includes(a.key))} />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pwTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }}>
          <div className="rounded-2xl w-full" style={{ maxWidth: 420, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5" style={{ borderBottom: `1px solid ${t.divider}` }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: t.textPrimary }}>Set New Password</div>
              <button type="button" onClick={() => !savingPw && setPwTarget(null)} disabled={savingPw}
                style={{ background: 'transparent', border: 'none', cursor: savingPw ? 'not-allowed' : 'pointer', color: t.textSecondary, padding: 4, display: 'flex' }}>
                <MdClose size={20} />
              </button>
            </div>
            <div className="p-5">
              <p style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 0 }}>
                Setting a new password for <b style={{ color: t.textPrimary }}>{pwTarget.first_name} {pwTarget.last_name || ''}</b>.
                They will be required to change it on their next login.
              </p>
              <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginTop: 8, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3, color: t.textSecondary }}>
                New Password (min. 8 characters)
              </label>
              <input type="text" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoFocus
                style={{ width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '9px 12px', fontSize: 13, outline: 'none' }} />
              <div className="flex items-center justify-end gap-2.5 mt-5">
                <button type="button" onClick={() => setPwTarget(null)} disabled={savingPw}
                  className="px-4 py-2 rounded-xl text-sm font-semibold" style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary, cursor: savingPw ? 'not-allowed' : 'pointer' }}>
                  Cancel
                </button>
                <button type="button" onClick={handleSetPassword} disabled={newPassword.length < 8 || savingPw}
                  className="px-4 py-2 rounded-xl text-sm font-semibold"
                  style={{ background: newPassword.length >= 8 && !savingPw ? '#1a5c38' : t.insetBg, color: newPassword.length >= 8 && !savingPw ? '#fff' : t.textSecondary, border: 'none', cursor: newPassword.length >= 8 && !savingPw ? 'pointer' : 'not-allowed' }}>
                  {savingPw ? 'Saving…' : 'Set Password'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }}>
          <div className="rounded-2xl w-full" style={{ maxWidth: 440, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5" style={{ borderBottom: `1px solid ${t.divider}` }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: t.textPrimary }}>Edit Admin Details</div>
              <button type="button" onClick={() => !savingEdit && setEditTarget(null)} disabled={savingEdit}
                style={{ background: 'transparent', border: 'none', cursor: savingEdit ? 'not-allowed' : 'pointer', color: t.textSecondary, padding: 4, display: 'flex' }}>
                <MdClose size={20} />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <ValidationErrorSummary
                t={t}
                errors={editActiveErrors.map((c) => ({ field: c.field, message: c.message }))}
                onErrorClick={revealEditField}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div ref={setEditFieldRef('first_name')}>
                  <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3, color: t.textSecondary }}>First Name *</label>
                  <input required value={editForm.first_name} onChange={(e) => setEditForm((f) => ({ ...f, first_name: e.target.value }))} autoFocus
                    style={{ width: '100%', background: t.inputBg, border: `1px solid ${editErrorFor('first_name') ? '#ef4444' : t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '9px 12px', fontSize: 13, outline: 'none' }} />
                  {editErrorFor('first_name') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{editErrorFor('first_name')}</p>}
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3, color: t.textSecondary }}>Last Name</label>
                  <input value={editForm.last_name} onChange={(e) => setEditForm((f) => ({ ...f, last_name: e.target.value }))}
                    style={{ width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '9px 12px', fontSize: 13, outline: 'none' }} />
                </div>
              </div>
              <div ref={setEditFieldRef('email')}>
                <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3, color: t.textSecondary }}>Email *</label>
                <input required type="email" value={editForm.email} onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                  style={{ width: '100%', background: t.inputBg, border: `1px solid ${editErrorFor('email') ? '#ef4444' : t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '9px 12px', fontSize: 13, outline: 'none' }} />
                {editErrorFor('email') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{editErrorFor('email')}</p>}
              </div>
              <div ref={setEditFieldRef('phone')}>
                <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3, color: t.textSecondary }}>Phone</label>
                <PhoneInput theme={t}
                  code={editForm.phone_country_code} onCodeChange={(v) => setEditForm((f) => ({ ...f, phone_country_code: v }))}
                  number={editForm.phone} onNumberChange={(v) => setEditForm((f) => ({ ...f, phone: v }))} />
                {editErrorFor('phone') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{editErrorFor('phone')}</p>}
              </div>
              <div className="flex items-center justify-end gap-2.5 mt-2">
                <button type="button" onClick={() => setEditTarget(null)} disabled={savingEdit}
                  className="px-4 py-2 rounded-xl text-sm font-semibold" style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary, cursor: savingEdit ? 'not-allowed' : 'pointer' }}>
                  Cancel
                </button>
                <button type="submit" disabled={savingEdit || !editForm.first_name.trim() || !editForm.email.trim()}
                  className="px-4 py-2 rounded-xl text-sm font-semibold"
                  style={{ background: '#1a5c38', color: '#fff', border: 'none', cursor: savingEdit ? 'not-allowed' : 'pointer', opacity: savingEdit ? 0.7 : 1 }}>
                  {savingEdit ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.45)' }}>
          <div className="rounded-2xl w-full" style={{ maxWidth: 440, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5" style={{ borderBottom: `1px solid ${t.divider}` }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: t.textPrimary }}>
                {createResult ? 'Admin Account Created' : 'Create Admin'}
              </div>
              <button type="button" onClick={() => !creating && closeCreateModal()} disabled={creating}
                style={{ background: 'transparent', border: 'none', cursor: creating ? 'not-allowed' : 'pointer', color: t.textSecondary, padding: 4, display: 'flex' }}>
                <MdClose size={20} />
              </button>
            </div>

            {createResult ? (
              <div className="p-5">
                <p style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 0 }}>
                  Share this temporary password with <b style={{ color: t.textPrimary }}>{createResult.email}</b> securely.
                  It will not be shown again — they must set a new password on first login.
                </p>
                <div className="flex items-center gap-2 mt-2" style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 10, padding: '9px 12px' }}>
                  <code style={{ fontSize: 13, fontWeight: 700, color: t.textPrimary, flex: 1, letterSpacing: 0.5 }}>{createResult.temp_password}</code>
                  <button type="button" onClick={handleCopyTempPassword} title="Copy"
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textSecondary, display: 'flex' }}>
                    <MdContentCopy size={16} />
                  </button>
                </div>
                <div className="flex items-center justify-end mt-5">
                  <button type="button" onClick={closeCreateModal}
                    className="px-4 py-2 rounded-xl text-sm font-semibold"
                    style={{ background: '#1a5c38', color: '#fff', border: 'none', cursor: 'pointer' }}>
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateAdmin} className="p-5" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <ValidationErrorSummary
                  t={t}
                  errors={createActiveErrors.map((c) => ({ field: c.field, message: c.message }))}
                  onErrorClick={revealCreateField}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div ref={setCreateFieldRef('first_name')}>
                    <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3, color: t.textSecondary }}>First Name *</label>
                    <input required value={createForm.first_name} onChange={(e) => setCreateForm((f) => ({ ...f, first_name: e.target.value }))} autoFocus
                      style={{ width: '100%', background: t.inputBg, border: `1px solid ${createErrorFor('first_name') ? '#ef4444' : t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '9px 12px', fontSize: 13, outline: 'none' }} />
                    {createErrorFor('first_name') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{createErrorFor('first_name')}</p>}
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3, color: t.textSecondary }}>Last Name</label>
                    <input value={createForm.last_name} onChange={(e) => setCreateForm((f) => ({ ...f, last_name: e.target.value }))}
                      style={{ width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '9px 12px', fontSize: 13, outline: 'none' }} />
                  </div>
                </div>
                <div ref={setCreateFieldRef('email')}>
                  <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3, color: t.textSecondary }}>Email *</label>
                  <input required type="email" value={createForm.email} onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))}
                    style={{ width: '100%', background: t.inputBg, border: `1px solid ${createErrorFor('email') ? '#ef4444' : t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '9px 12px', fontSize: 13, outline: 'none' }} />
                  {createErrorFor('email') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{createErrorFor('email')}</p>}
                </div>
                <div ref={setCreateFieldRef('phone')}>
                  <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3, color: t.textSecondary }}>Phone</label>
                  <PhoneInput theme={t}
                    code={createForm.phone_country_code} onCodeChange={(v) => setCreateForm((f) => ({ ...f, phone_country_code: v }))}
                    number={createForm.phone} onNumberChange={(v) => setCreateForm((f) => ({ ...f, phone: v }))} />
                  {createErrorFor('phone') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{createErrorFor('phone')}</p>}
                </div>
                <p style={{ fontSize: 11, color: t.textSecondary, margin: 0 }}>
                  A temporary password is generated automatically — the new admin must set their own password on first login.
                </p>
                <div className="flex items-center justify-end gap-2.5 mt-2">
                  <button type="button" onClick={closeCreateModal} disabled={creating}
                    className="px-4 py-2 rounded-xl text-sm font-semibold" style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary, cursor: creating ? 'not-allowed' : 'pointer' }}>
                    Cancel
                  </button>
                  <button type="submit" disabled={creating || !createForm.first_name.trim() || !createForm.email.trim()}
                    className="px-4 py-2 rounded-xl text-sm font-semibold"
                    style={{ background: '#1a5c38', color: '#fff', border: 'none', cursor: creating ? 'not-allowed' : 'pointer', opacity: creating ? 0.7 : 1 }}>
                    {creating ? 'Creating…' : 'Create Admin'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default UserManagementPage;
