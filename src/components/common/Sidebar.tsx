// ==========================================
// DREAM GROUP CRM - SIDEBAR COMPONENT
// ==========================================

import React, { useEffect, useState } from 'react';
import logoImg from '../../assets/images/favicon_logo.png';
import { NavLink, useLocation } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../hooks';
import { toggleSidebar } from '../../redux/slices/uiSlice';
import { ROUTES } from '../../constants';
import { useNavigate } from 'react-router-dom';
import { useAppearanceTokens } from '../../styles/appearanceTokens';
import { AppTheme } from '../../styles/theme';
import { isAdminRole } from '../../types';
import { homeRouteForRole, roleLabelFor } from '../../utils';
import { useAccessProfile } from '../../hooks/useAccessProfile';
import { AccessArea } from '../../services/accessService';
import { fetchPendingApprovalCounts, PENDING_APPROVALS_CHANGED } from '../../services/pendingApprovalsService';

import {
  MdDashboard, MdPeople, MdContactPage, MdHistory, MdCalculate, MdPhoneInTalk,
  MdEventAvailable, MdLeaderboard, MdPayment, MdAttachMoney, MdExpandMore, MdExpandLess,
  MdChevronLeft, MdChevronRight, MdPersonAdd, MdSettings, MdAssessment, MdPendingActions,
  MdBeachAccess, MdGridView, MdEventBusy,
  MdHomeRepairService,
} from 'react-icons/md';

// ── Single source of truth for "desktop vs drawer" mode ────────────────────
// Previously desktop/mobile was decided purely by Tailwind's `lg` breakpoint,
// declared separately in Sidebar.tsx (`hidden lg:flex`) and Header.tsx
// (`lg:hidden`). Two independent CSS declarations can visually disagree at
// the exact breakpoint edge (browser zoom, scrollbar width, devtools
// device-toolbar rendering, etc.) — which is exactly how you can get BOTH
// the desktop Collapse button and the mobile hamburger rendered at once,
// with the hamburger wired to drawer state nobody is listening to.
// This hook uses matchMedia at runtime and both components read the exact
// same threshold, so exactly one control is ever mounted — never both.
export const SIDEBAR_DESKTOP_BREAKPOINT = 1024; // matches Tailwind's `lg`

export function useIsDesktopSidebar(breakpoint: number = SIDEBAR_DESKTOP_BREAKPOINT): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth >= breakpoint
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia(`(min-width: ${breakpoint}px)`);
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    if (mql.addEventListener) mql.addEventListener('change', handler);
    else mql.addListener(handler); // Safari <14 fallback
    return () => {
      if (mql.removeEventListener) mql.removeEventListener('change', handler);
      else mql.removeListener(handler);
    };
  }, [breakpoint]);

  return isDesktop;
}

interface NavItem {
  label: string;
  path?: string;
  icon: React.ReactNode;
  children?: NavItem[];
  /** V_26.0 — a count shown beside the label (hidden when 0). */
  badge?: number;
  /** V_26.0 — also highlighted on these pages (e.g. Settings on its sub-pages). */
  activePaths?: string[];
}

// V_26.0 — short admin menu: daily work up top, the rarely used setup pages
// (Masters, Payment Reminders, Call Sync Phones, User Management, Backup,
// and the Super Admin tools) on one Settings page instead of the sidebar.
const SETTINGS_PAGES = [
  '/admin/masters', ROUTES.ADMIN.TASKS, ROUTES.ADMIN.PAYMENT_REMINDERS, ROUTES.ADMIN.CALL_DEVICES, ROUTES.ADMIN.USER_MANAGEMENT,
  ROUTES.ADMIN.BACKUP_DATABASE, ROUTES.ADMIN.DEPARTMENT_SETUP,
];
// V_26.0 — no Pending Approval page: each request is approved on its own
// page, and that page's menu entry shows how many wait there. Tasks moved
// to the Settings page.
type AdminCounts = { customer: number; lead: number; employee: number; payment: number; refunds: number };
const NO_COUNTS: AdminCounts = { customer: 0, lead: 0, employee: 0, payment: 0, refunds: 0 };
const buildAdminNavItems = (c: AdminCounts = NO_COUNTS): NavItem[] => ([
  { label: 'Dashboard', path: ROUTES.ADMIN.DASHBOARD, icon: <MdDashboard /> },
  {
    label: 'CRM', icon: <MdLeaderboard />,
    children: [
      { label: 'Leads', path: ROUTES.ADMIN.LEADS, icon: <MdLeaderboard />, badge: c.lead },
      { label: 'Customer Details', path: ROUTES.ADMIN.CUSTOMER_DETAILS, icon: <MdContactPage />, badge: c.customer },
      { label: 'Payment Dues', path: ROUTES.ADMIN.PAYMENT_DUES, icon: <MdPayment /> },
      // Payment Approval is merged into Payment Received (All/Approved/
      // UnApproved buttons); Payment Upcoming opens from its toolbar button.
      { label: 'Payment Received', path: ROUTES.ADMIN.PAYMENT_RECEIVED, icon: <MdAttachMoney />, badge: c.payment },
      { label: 'Cancelled Booking', path: ROUTES.ADMIN.CANCELLED_BOOKING, icon: <MdEventBusy />, badge: c.refunds },
      { label: 'Customize Scheme', path: ROUTES.ADMIN.CUSTOMIZE_SCHEME, icon: <MdCalculate /> },
      { label: 'Building View', path: ROUTES.ADMIN.BUILDING_2D_VIEW, icon: <MdGridView /> },
    ],
  },
  // V_33.0 — Maintenance collections (one entry; its five screens are tabs).
  { label: 'Maintenance', path: ROUTES.ADMIN.MAINTENANCE, icon: <MdHomeRepairService /> },
  {
    label: 'Employee', icon: <MdPeople />,
    children: [
      { label: 'Employee Details', path: ROUTES.ADMIN.EMPLOYEE_DETAILS, icon: <MdPersonAdd />, badge: c.employee },
      // Leave Requests lives inside the Attendance page (one merged
      // Attendance + Leave experience).
      { label: 'Attendance', path: ROUTES.ADMIN.ATTENDANCE, icon: <MdEventAvailable /> },
    ],
  },
  {
    label: 'Reports', icon: <MdAssessment />,
    children: [
      // Executive Dashboard — the real gate is server-side
      // (checkPermission('reports','view') on GET /api/dashboard/executive).
      { label: 'Executive Dashboard', path: ROUTES.ADMIN.EXECUTIVE_DASHBOARD, icon: <MdAssessment /> },
      // V_27.0 — calls synced from the DGCRM Calls app.
      { label: 'Call Report', path: ROUTES.ADMIN.CALL_REPORT, icon: <MdPhoneInTalk /> },
      { label: 'Audit History', path: ROUTES.ADMIN.AUDIT_HISTORY, icon: <MdHistory /> },
    ],
  },
  { label: 'Settings', path: ROUTES.ADMIN.SETTINGS, icon: <MdSettings />, activePaths: SETTINGS_PAGES },
] as NavItem[]).map((item) => (item.children ? { ...item, badge: item.children.reduce((n, ch) => n + (ch.badge ?? 0), 0) } : item));

// Employee sidebar — same shape as the admin tree above (a CRM group
// holding the customer/payment pages, then the standalone tools), so the
// two roles navigate the app the same way instead of an employee getting
// a flat list of unrelated links.
//
// Every page here is the SAME component the admin routes use. What differs
// is server-side and not negotiable from the client: Customer Details,
// Payment Dues and Payment Received return only the customers an admin has
// assigned to this employee (customer_assignments). See the backend's
// customerAssignment.repository.ts (resolveCustomerScope).
//
// Attendance and Leave stay below the CRM group — they are the employee's
// own HR pages, not customer work, and both were already self-scoped.
// V_25.0 — the employee sidebar follows the employee's Department(s):
// each page shows only if one of their departments is set up with it on
// the Super Admin "Department Setup" screen. An employee whose department
// is not set up yet keeps exactly the pages every employee had before.
// Dashboard, own Attendance and Leave are always there.
const buildEmployeeNavItems = (has: (area: AccessArea) => boolean): NavItem[] => {
  const crm: NavItem[] = [
    ...(has('leads') ? [{ label: 'Leads', path: ROUTES.EMPLOYEE.LEADS, icon: <MdLeaderboard /> }] : []),
    ...(has('customers') ? [{ label: 'Customer Details', path: ROUTES.EMPLOYEE.CUSTOMER_DETAILS, icon: <MdContactPage /> }] : []),
    ...(has('payment_dues') ? [{ label: 'Payment Dues', path: ROUTES.EMPLOYEE.PAYMENT_DUES, icon: <MdPayment /> }] : []),
    ...(has('payment_received') ? [{ label: 'Payment Received', path: ROUTES.EMPLOYEE.PAYMENT_RECEIVED, icon: <MdAttachMoney /> }] : []),
    // Refund: every cancellation; others: their own customers'.
    ...(has('cancelled_booking') ? [{ label: 'Cancelled Booking', path: ROUTES.EMPLOYEE.CANCELLED_BOOKING, icon: <MdEventBusy /> }] : []),
    // V_26.0 — inside CRM, as on the admin menu.
    ...(has('customize_scheme') ? [{ label: 'Customize Scheme', path: ROUTES.EMPLOYEE.CUSTOMIZE_SCHEME, icon: <MdCalculate /> }] : []),
    ...(has('building_view') ? [{ label: 'Building View', path: ROUTES.EMPLOYEE.BUILDING_2D_VIEW, icon: <MdGridView /> }] : []),
  ];
  const hr: NavItem[] = [
    ...(has('employee_details') ? [{ label: 'Employee Details', path: ROUTES.EMPLOYEE.EMPLOYEE_DETAILS, icon: <MdPersonAdd /> }] : []),
    ...(has('attendance_all') ? [{ label: 'Team Attendance', path: ROUTES.EMPLOYEE.TEAM_ATTENDANCE, icon: <MdEventAvailable /> }] : []),
  ];
  return [
    { label: 'Dashboard', path: ROUTES.EMPLOYEE.DASHBOARD, icon: <MdDashboard /> },
    // A single CRM page (e.g. Sales: just Leads) sits directly in the list.
    ...(crm.length > 1 ? [{ label: 'CRM', icon: <MdLeaderboard />, children: crm }] : crm),
    ...(hr.length ? [{ label: 'HR', icon: <MdPeople />, children: hr }] : []),
    // V_33.0 — Maintenance collections (assigned flats).
    ...(has('maintenance') ? [{ label: 'Maintenance', path: ROUTES.EMPLOYEE.MAINTENANCE, icon: <MdHomeRepairService /> }] : []),
    // Audit History is deliberately NOT here — it stays admin-only.
    { label: 'Attendance', path: ROUTES.EMPLOYEE.ATTENDANCE, icon: <MdEventAvailable /> },
    { label: 'Leave', path: ROUTES.EMPLOYEE.LEAVES, icon: <MdBeachAccess /> },
    // V_26.0 — tasks an Admin assigned to this employee.
    ...(has('leads') ? [{ label: 'Call Report', path: ROUTES.EMPLOYEE.CALL_REPORT, icon: <MdPhoneInTalk /> }] : []),
    // V_26.0 — requests this employee sent for Admin approval.
    { label: 'My Requests', path: ROUTES.EMPLOYEE.MY_REQUESTS, icon: <MdPendingActions /> },
  ];
};

// ── NavItemComponent ───────────────────────────────────────────────────────
// `t` and the nav-active-state colors are computed once in the Sidebar shell
// (via useAppearanceTokens()) and passed down, rather than each item
// recomputing its own — also means a new appearance's nav highlight only
// ever needs new values in appearanceTokens.ts's palettes, not an edit here.
const NavItemComponent: React.FC<{
  item: NavItem;
  collapsed: boolean;
  t: AppTheme;
  navActiveBg: string;
  navActiveText: string;
  navActiveBorder: string;
}> = ({ item, collapsed, t, navActiveBg, navActiveText, navActiveBorder }) => {
  const location = useLocation();
  const [open, setOpen] = useState(() =>
    !!item.children?.some((c) => c.path && location.pathname.startsWith(c.path))
  );
  const [hovered, setHovered] = useState(false);

  if (item.children?.length) {
    return (
      <div>
        <button
          type="button"
          onClick={() => !collapsed && setOpen((v) => !v)}
          title={collapsed ? item.label : undefined}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-150"
          style={{
            background: open ? navActiveBg : hovered ? t.sidebarHoverBg : 'transparent',
            color: open ? navActiveText : hovered ? t.sidebarHoverText : t.sidebarText,
            fontFamily: t.fontFamily, border: 'none', cursor: 'pointer',
          }}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          {/* Explicit fontSize (not the shared text-xl/text-sm Tailwind
              classes) so the sidebar can be sized independently from the
              rest of the app — ~90% of the previous 17.5px/12.5px sizes. */}
          <span className="flex-shrink-0" style={{ fontSize: 16 }}>{item.icon}</span>
          {!collapsed && (
            <>
              <span className="flex-1 text-left font-medium" style={{ fontSize: 12 }}>{item.label}</span>
              {!open && !!item.badge && (
                <span aria-label={`${item.badge} waiting`} className="rounded-full text-center"
                  style={{ minWidth: 18, padding: '1px 6px', fontSize: 10, fontWeight: 700, lineHeight: '16px', background: '#dc2626', color: '#fff' }}>
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
              <span style={{ color: t.sidebarTextMuted }}>
                {open ? <MdExpandLess size={16} /> : <MdExpandMore size={16} />}
              </span>
            </>
          )}
        </button>
        {!collapsed && open && (
          <div className="ml-4 mt-0.5 space-y-0.5 pl-3" style={{ borderLeft: `1px solid ${t.sidebarBorder}` }}>
            {item.children.map((child) => (
              <NavItemComponent key={child.path} item={child} collapsed={false} t={t}
                navActiveBg={navActiveBg} navActiveText={navActiveText} navActiveBorder={navActiveBorder} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <NavLink
      to={item.path!}
      title={collapsed ? item.label : undefined}
      className="flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-150 no-underline"
      style={({ isActive: linkActive }) => {
        const isActive = linkActive || !!item.activePaths?.some((p) => location.pathname.startsWith(p));
        return {
          background: isActive ? navActiveBg : 'transparent',
          color: isActive ? navActiveText : t.sidebarText,
          fontFamily: t.fontFamily, fontWeight: isActive ? 600 : 400,
          borderLeft: isActive ? `3px solid ${navActiveBorder}` : '3px solid transparent',
        };
      }}
      onMouseEnter={(e) => {
        const el = e.currentTarget as HTMLElement;
        if (!location.pathname.startsWith(item.path ?? '__') && !item.activePaths?.some((p) => location.pathname.startsWith(p))) {
          el.style.background = t.sidebarHoverBg;
          el.style.color = t.sidebarHoverText;
        }
      }}
      onMouseLeave={(e) => {
        const el = e.currentTarget as HTMLElement;
        if (!location.pathname.startsWith(item.path ?? '__') && !item.activePaths?.some((p) => location.pathname.startsWith(p))) {
          el.style.background = 'transparent';
          el.style.color = t.sidebarText;
        }
      }}
    >
      <span className="relative flex-shrink-0" style={{ fontSize: 16 }}>
        {item.icon}
        {collapsed && !!item.badge && (
          <span aria-hidden className="absolute rounded-full" style={{ top: -2, right: -3, width: 7, height: 7, background: '#dc2626' }} />
        )}
      </span>
      {!collapsed && (
        <span className="flex-1 font-medium" style={{ fontFamily: t.fontFamily, fontSize: 12 }}>
          {item.label}
        </span>
      )}
      {!collapsed && !!item.badge && (
        <span aria-label={`${item.badge} pending`} className="rounded-full text-center"
          style={{ minWidth: 18, padding: '1px 6px', fontSize: 10, fontWeight: 700, lineHeight: '16px', background: '#dc2626', color: '#fff' }}>
          {item.badge > 99 ? '99+' : item.badge}
        </span>
      )}
    </NavLink>
  );
};

// ── Sidebar shell ──────────────────────────────────────────────────────────
interface SidebarProps {
  mobileOpen: boolean;
  onMobileClose: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onMobileClose }) => {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { sidebarCollapsed } = useAppSelector((s) => s.ui);
  const { role } = useAppSelector((s) => s.auth);
  const location = useLocation();

  const { isDark, t, navActiveBg, navActiveText, navActiveBorder } = useAppearanceTokens();
  const roleLabel = roleLabelFor(role);
  const dashboardRoute = homeRouteForRole(role);

  // Authoritative desktop/drawer switch — see useIsDesktopSidebar above.
  const isDesktop = useIsDesktopSidebar();

  // If the viewport crosses into desktop width while the mobile drawer
  // happens to be open, close it — you should never be able to land in a
  // state where the drawer is open AND the desktop rail is showing.
  useEffect(() => {
    if (isDesktop && mobileOpen) onMobileClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDesktop]);

  // V_26.0 — Masters moved to the Settings page (which honours the
  // header's "Enable Master" switch).

  // ── ROOT-CAUSE FIXES for mobile drawer behavior ────────────────────────
  // 1) Auto-close the mobile drawer whenever the route changes, so
  //    navigating to a page never leaves a "dead" open drawer behind.
  useEffect(() => {
    if (mobileOpen) onMobileClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // 2) Close on Escape — standard drawer/overlay behavior.
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onMobileClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileOpen, onMobileClose]);

  // 3) Lock body scroll while the drawer is open so the page behind it
  //    doesn't scroll along with the overlay.
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);

  const access = useAccessProfile();
  // V_26.0 — requests waiting on the Admin, per page: reloaded on every page
  // change, when the browser tab is focused again, and right after an
  // approve/reject.
  const [counts, setCounts] = useState<AdminCounts>(NO_COUNTS);
  const isAdmin = isAdminRole(role);
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    const load = () => {
      fetchPendingApprovalCounts()
        .then((c) => { if (alive) setCounts({
          customer: c.changes_by_module.customer ?? 0,
          lead: (c.changes_by_module.lead ?? 0) + (c.deletes_by_type.lead ?? 0),
          employee: (c.changes_by_module.employee ?? 0) + (c.deletes_by_type.employee ?? 0),
          payment: c.changes_by_module.payment ?? 0,
          // V_29.0 — pending refunds and pending Cancel Booking requests
          // (the latter also counted on Customer Details, where they start).
          refunds: c.refunds + c.cancel_requests,
        }); })
        .catch(() => { /* badge only — never block the sidebar */ });
    };
    load();
    window.addEventListener(PENDING_APPROVALS_CHANGED, load);
    window.addEventListener('focus', load);
    return () => {
      alive = false;
      window.removeEventListener(PENDING_APPROVALS_CHANGED, load);
      window.removeEventListener('focus', load);
    };
  }, [isAdmin, location.pathname]);

  const navItems = isAdmin ? buildAdminNavItems(counts) : buildEmployeeNavItems(access.has);

  const shellStyle: React.CSSProperties = {
    background: t.sidebarBg,
    borderRight: `1px solid ${t.sidebarBorder}`,
  };

  // NOTE on the fix:
  // Previously a single `SidebarContent` closure read `sidebarCollapsed`
  // directly from Redux, so BOTH the desktop rail AND the mobile drawer
  // shrank together whenever "Collapse" was clicked. The mobile drawer's
  // outer <aside> kept a hardcoded width of 260px, but the inner content
  // shrank to 70px — leaving the empty strip of dead space seen in the
  // screenshot. The fix: `collapsed` and `showCollapseToggle` are now
  // explicit parameters. The mobile drawer always renders fully expanded
  // (collapsed = false) and never shows the collapse control — on mobile,
  // "collapsing" isn't a real interaction; the whole drawer opens or closes.
  const renderSidebarContent = (collapsed: boolean, showCollapseToggle: boolean) => (
    <div className="flex flex-col h-full" style={{ width: collapsed ? 70 : 260 }}>

      {/* Brand */}
      <div className="flex items-center gap-2.5 px-4 flex-shrink-0"
        style={{ minHeight: 64, borderBottom: `1px solid ${t.sidebarBorder}` }}>
        <img src={logoImg} alt="Dream Group"
          style={{ width: collapsed ? 28 : 34, height: collapsed ? 28 : 34, objectFit: 'contain', mixBlendMode: isDark ? 'screen' : 'multiply', flexShrink: 0 }} />
        {!collapsed && (
          <button type="button" onClick={() => navigate(dashboardRoute)}
            style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', outline: 'none' }}>
            <span style={{ fontFamily: t.fontFamily, fontSize: 19, fontWeight: 700, letterSpacing: '0.02em', color: t.textPrimary, whiteSpace: 'nowrap' }}>
              Dream Group
            </span>
          </button>
        )}
      </div>

      {/* Role badge */}
      {!collapsed && (
        <div className="px-4 py-2.5 flex-shrink-0">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-semibold"
            style={{ background: isDark ? '#141414' : '#efebe9', color: isDark ? '#ffffff' : 'var(--brand-gradient)', fontFamily: t.fontFamily, fontSize: 9.5 }}>
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            {roleLabel} Panel
          </span>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-0.5">
        {navItems.map((item, i) => (
          <NavItemComponent key={i} item={item} collapsed={collapsed} t={t}
            navActiveBg={navActiveBg} navActiveText={navActiveText} navActiveBorder={navActiveBorder} />
        ))}
      </nav>

      {/* Collapse toggle — DESKTOP ONLY. Mobile closes via the ✕ button
          or by tapping the backdrop, never by "collapsing". */}
      {showCollapseToggle && (
        <div className="px-3 pb-4 pt-2 flex-shrink-0" style={{ borderTop: `1px solid ${t.sidebarBorder}` }}>
          <button
            type="button"
            onClick={() => dispatch(toggleSidebar())}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl transition-all duration-150"
            style={{ background: 'transparent', color: t.textPrimary, border: 'none', cursor: 'pointer', fontFamily: t.fontFamily, fontSize: 12 }}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.background = t.sidebarHoverBg;
              (e.currentTarget as HTMLElement).style.color = t.sidebarHoverText;
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.background = 'transparent';
              (e.currentTarget as HTMLElement).style.color = t.textPrimary;
            }}
          >
            {collapsed ? <MdChevronRight size={28} /> : (
              <><MdChevronLeft size={28} /><span>Collapse</span></>
            )}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* ===================== DESKTOP sidebar =====================
          Mounted ONLY when isDesktop is true (JS-gated, not CSS-gated).
          In-flow, collapsible via the "Collapse" button. Unchanged design.
          Because this is a real conditional render (not `hidden lg:flex`),
          the Collapse button and the mobile hamburger can never both be
          mounted in the DOM at the same time. */}
      {isDesktop && (
        <aside
          className="flex flex-col flex-shrink-0 h-screen overflow-hidden transition-all duration-300"
          style={{ width: sidebarCollapsed ? 70 : 260, ...shellStyle }}
        >
          {renderSidebarContent(sidebarCollapsed, true)}
        </aside>
      )}

      {/* ================= TABLET / MOBILE drawer =================
          Mounted ONLY when !isDesktop, using the exact same boolean the
          Header uses to decide whether to render its hamburger. */}
      {!isDesktop && (
        <>
          {/* Backdrop — starts BELOW the header (top-16 = header's h-16), so
              the header (and the hamburger button inside it) is never
              dimmed, hidden, or made unclickable while the drawer is open.
              Fix for "sometimes the hamburger blurs/hides the whole screen". */}
          {mobileOpen && (
            <div
              className="fixed top-16 left-0 right-0 bottom-0 z-30"
              style={{ background: 'rgba(0,0,0,0.4)' }}
              onClick={onMobileClose}
              aria-hidden="true"
            />
          )}

          {/* Drawer — same top-16 offset as the backdrop, always renders
              fully expanded (never partially collapsed), and slides fully
              off-screen (translateX(-100%)) when closed, so there is never
              leftover empty width. */}
          <aside
            className="fixed top-16 left-0 h-[calc(100%-4rem)] z-40 flex flex-col transition-transform duration-300"
            style={{
              width: 260,
              transform: mobileOpen ? 'translateX(0)' : 'translateX(-100%)',
              ...shellStyle,
            }}
            aria-hidden={!mobileOpen}
          >
            <button
              type="button"
              onClick={onMobileClose}
              aria-label="Close menu"
              className="absolute top-3 right-3 z-10"
              style={{ color: t.sidebarTextMuted, background: 'none', border: 'none', cursor: 'pointer', fontSize: 16 }}
            >
              ✕
            </button>
            {renderSidebarContent(false, false)}
          </aside>
        </>
      )}
    </>
  );
};

export default Sidebar;
