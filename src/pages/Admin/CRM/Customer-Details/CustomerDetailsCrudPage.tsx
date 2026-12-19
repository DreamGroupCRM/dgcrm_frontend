// ==========================================
// DREAM GROUP CRM - CUSTOMER DETAILS CRUD PAGE
// ==========================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams, useLocation, useSearchParams } from 'react-router-dom';
import { fetchDraft, saveDraft } from '../../../../services/draftsService';
import { toast } from '@/utils/toast';
import {
  MdArrowBack, MdSave, MdPerson, MdApartment, MdClose, MdKeyboardArrowDown, MdAdd,
  MdDelete, MdInsertDriveFile, MdCloudUpload, MdOpenInNew,
  MdPayments, MdDescription, MdVisibility, MdDownload, MdRadioButtonChecked, MdRadioButtonUnchecked, MdEventBusy,
} from 'react-icons/md';
import { FaWhatsapp } from 'react-icons/fa';

import { AppTheme } from '../../../../styles/theme';
import { useAppearanceTokens } from '../../../../styles/appearanceTokens';
import { ROUTES } from '../../../../constants';
import {
  fetchCustomerFullDetails, mapCustomerFullDetail, BackendCustomer,
  fetchNextCustomerCode,
  createCustomerWithDetails,
  updateCustomerWithDetails,
  checkDuplicateCustomerContacts,
  fetchTakenParkingNumbers,
  checkSchemeChange, BeforePossessionCheck,
} from '../../../../services/customerDetailsService';
import { FetchBuildingList, ViewBuilding } from '../../../../services/buildingService';
import { Building, ParkingChoice, CustomerFullDetail } from '../../../../types/index';
// Type-only import — never pulls Building2DViewPage's actual module into
// this page's bundle; only the shape of the payload it navigates back with.
import type { SelectedUnitForCustomer } from '../../Building2D/Building2DViewPage';
import { showAlert, resolveFileUrl, formatDate } from '../../../../utils';
import DocumentViewerModal from '../../../../components/common/DocumentViewerModal';
import { previewKindFor, downloadDocument } from '../../../../services/documentService';
import EmiSchemePreviewModal from '../../../../components/common/EmiSchemePreviewModal';
import { readDocumentText, extractAadharNumber, extractPanNumber, notReadMessage } from '../../../../utils/ocr';
import { compressImageFile } from '../../../../utils/imageCompression';
import { DobPicker } from '../../../../components/common/DobPicker';
import { RestrictedDayPicker } from '../../../../components/common/RestrictedDayPicker';
import { PhoneInput } from '../../../../components/common/PhoneInput';
import { phoneNumberError } from '../../../../utils/phoneValidation';
import { aadhaarError, panError, sanitizeDigits, sanitizeAlphanumericUpper } from '../../../../utils/fieldValidation';
import { ValidationErrorSummary } from '../../../../components/common/ValidationErrorSummary';
import { useCanChangeEmail } from '../../../../utils/emailPermission';
import {
  // V_29.0 — customer documents are JPG / PNG / PDF only (previewable).
  PREVIEWABLE_ACCEPT as DOCUMENT_ACCEPT, PREVIEWABLE_IMAGE_ACCEPT as IMAGE_ACCEPT,
  PREVIEWABLE_TYPE_LABELS as DOCUMENT_TYPE_LABELS, PREVIEWABLE_IMAGE_LABELS as IMAGE_TYPE_LABELS,
  DOCUMENT_MAX_MB, IMAGE_MAX_MB, validateFileSelection,
} from '../../../../constants/uploads';
import { AccordionSection } from '../../../../components/common/Accordion';
import './CustomerDetails.css';
import { useRoleBasePath } from '../../../../hooks/useRoleBasePath';
import { useAccessProfile } from '../../../../hooks/useAccessProfile';
import { serverToday, serverTodayYmd } from '../../../../utils/serverTime';
import { cssRect } from '../../../../utils/appZoom';
import DateInput from '../../../../components/common/DateInput';
import CallHistoryCard from '../../../../components/calls/CallHistoryCard';
import { fetchCustomerCalls } from '../../../../services/callService';
import { fetchRequestRecord, RequestRecord, rejectChangeRequest, approveChangeRequest } from '../../../../services/changeRequestsService';
import { fetchCustomerDueGrid } from '../../../../services/paymentService';
import { totalsFromDueGrid, BookingTotals } from '../../../Customer/CustomerPortalUi';
import { ReviewBanner } from '../../../../components/approvals/ReviewBanner';

type Mode = 'add' | 'edit' | 'view';
interface Props {
  mode: Mode;
  /** Opened from Cancelled Booking: Go Back returns there instead of the Customer Details list. */
  from?: 'cancelled';
}
type Theme = AppTheme;

// A file field can be: a freshly-picked File (about to be uploaded), an
// existing URL string (already on the server, from Edit/View's fetch), or
// null (nothing chosen). Every upload control in this page speaks this type.
type FileValue = File | string | null;

const FOOTER_HEIGHT = 76;

// ── module-scope helpers only — nothing defined inside the page component,
// so typing in any field never remounts inputs and never loses focus. ────
// Field/label styling now lives in CustomerDetails.css as .cust-field /
// .cust-label (+ .cust-field-view for the isView background swap) — colors
// come in via the --cust-* CSS vars set on the page's outer wrapper below.
const fieldClassName = (isView: boolean) => (isView ? 'cust-field cust-field-view' : 'cust-field');

// V_23.0 items 8.3/8.7. Kept in step with the backend's own
// MAX_EMI_TENURE_MONTHS / MAX_INSTALLMENT_DAY_OF_MONTH in
// customer.service.ts, which is the authority — this is instant feedback,
// not the control.
const MAX_EMI_TENURE_MONTHS = 60;
const MAX_INSTALLMENT_DAY_OF_MONTH = 15;
// V_23.0 item 2 — Booster Interval (Before/After Possession) must be under
// 60 months, same 2-digit shape as EMI Tenure above; Booster Amount
// (Before/After Possession) is capped at 7 digits, the general limit this
// item asks for on amount/count fields. Kept in step with the backend's
// own MAX_BOOSTER_INTERVAL_MONTHS / MAX_BOOSTER_AMOUNT_DIGITS in
// customer.service.ts, which is the authority — this is instant feedback,
// not the control.
const MAX_BOOSTER_INTERVAL_MONTHS = 59;
const MAX_BOOSTER_AMOUNT_DIGITS = 7;
// Reads the day straight out of a 'yyyy-mm-dd' input value. Deliberately
// NOT `new Date(v).getDate()`: that parses a bare date string as UTC and
// then reports it in local time, which shifts the day by one for anyone
// behind UTC and would make the 15th fail the check for them.
const dayOfMonth = (value: string): number => Number(value.slice(8, 10)) || 0;

// V_24.0 — displayed as "Payment Date" (was "Installment Date"); the
// underlying field/column name (installment_date) is unchanged, only the
// label shown to users. Only ever allowed on the 1st-15th of a month
// (matches the backend's own MAX_INSTALLMENT_DAY_OF_MONTH check in
// customer.service.ts, the real authority). A native <input type="date">
// can't disable individual calendar days, so instead of letting an
// out-of-range pick sit there until submit-time validation catches it,
// this clamps it the instant it's chosen — same net effect as "disabled"
// from the user's point of view, just enforced on change rather than by
// greying out cells in a browser-drawn calendar we don't control.
const clampInstallmentDate = (value: string): string => {
  if (!value || dayOfMonth(value) <= MAX_INSTALLMENT_DAY_OF_MONTH) return value;
  return `${value.slice(0, 8)}${String(MAX_INSTALLMENT_DAY_OF_MONTH).padStart(2, '0')}`;
};

// V_24.0 — the day after a 'yyyy-mm-dd' value, used as the Payment Date
// input's `min` so the browser's own calendar refuses to open on/before
// Booking Date at all, in addition to the submit-time check below (which
// stays as the actual source of truth — this is just earlier feedback).
const dayAfter = (value: string): string => {
  const d = new Date(`${value}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Fires showPicker() on both click AND focus — a plain onClick alone opens
// the calendar when the browser-drawn icon is clicked, but clicking into
// the day/month/year text segments only moves focus between them without
// reopening it. Wrapped in try/catch — showPicker() throws if called
// without an active user gesture or while already open.
const openPicker = (e: React.SyntheticEvent<HTMLInputElement>) => {
  try { e.currentTarget.showPicker?.(); } catch { /* already open / no gesture — ignore */ }
};

const fileDisplayName = (v: FileValue): string => {
  if (v instanceof File) return v.name;
  if (typeof v === 'string' && v) return v.split('/').pop() || v;
  return '';
};

// ── Amount field formatting — Indian comma grouping while typing
// ("400000" reads as "4,00,000") plus the K/L/Cr shorthand shown at the
// end of the box, same pattern as the Customize Scheme page's SliderField/
// compactINR. Every amount/EMI field in Payment Details is a plain numeric
// STRING in this page's state (unlike Customize Scheme, which uses
// numbers) — these helpers work on that string directly so no field's
// underlying value type needs to change.
const formatAmountDisplay = (v: string): string => {
  if (!v) return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : v;
};

const trimDecimal = (x: number): string => x.toFixed(2).replace(/\.?0+$/, '');

const compactINR = (v: string): string => {
  const n = Math.max(0, Number(v) || 0);
  if (n >= 10000000) return `${trimDecimal(n / 10000000)} Cr`;
  if (n >= 100000) return `${trimDecimal(n / 100000)} L`;
  if (n >= 1000) return `${trimDecimal(n / 1000)} K`;
  return '';
};

// Years + months from a yyyy-mm-dd date-of-birth string, matching the
// "34 Years  3 Months" inset shown next to Date of Birth in the design.
const calcAge = (dob: string): { years: number; months: number } | null => {
  if (!dob) return null;
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return null;
  const now = serverToday();
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months < 0) { years -= 1; months += 12; }
  if (years < 0) return null;
  return { years, months };
};

// Full-bleed gradient header bar for each CRUD section (Customer Details /
// Property Booking Details / Payment Details / Document Upload) — same
// visual language as the ResultPanelHeader used on the Scheme pages. The
// negative margins exactly cancel the parent card's own `p-5 sm:p-6`
// padding so this bar reaches the card's edges and top corners without
// needing `overflow-hidden` on the parent (which would risk clipping any
// dropdown — e.g. Select Building/Wing/Floor in Property Booking Details —
// that opens near a section's bottom edge). `rounded-t-2xl` matches the
// parent's own top corner radius instead, and `mb-5` restores the original
// spacing before the fields grid below.
const SectionHeader: React.FC<{ t: Theme; icon: React.ReactNode; title: string; gradient: string; badge?: string }> = ({ icon, title, gradient, badge }) => (
  <div
    className="sec-b-head flex items-center gap-2.5 -mt-5 -mx-5 sm:-mt-6 sm:-mx-6 mb-5 px-5 sm:px-6 py-3.5 rounded-t-2xl"
    style={{ background: gradient }}
  >
    <span className="sec-b-icon flex items-center justify-center rounded-lg flex-shrink-0" style={{ width: 30, height: 30, background: 'rgba(255,255,255,0.22)' }}>
      {icon}
    </span>
    <h2 className="cust-section-title">{title}</h2>
    {badge && (
      <span className="rounded-lg" style={{ fontSize: 10.5, fontWeight: 700, color: '#fff', background: 'rgba(255,255,255,0.22)', padding: '3px 10px' }}>
        {badge}
      </span>
    )}
  </div>
);

const SubHeading: React.FC<{ t: Theme; title: string }> = ({ t, title }) => (
  <p className="cust-subheading">{title}</p>
);

const Field: React.FC<{ t: Theme; label: string; required?: boolean; error?: string; children: React.ReactNode; className?: string; fieldRef?: React.Ref<HTMLDivElement> }> = ({ t, label, required, error, children, className, fieldRef }) => (
  <div className={className} ref={fieldRef}>
    <label className="cust-label">{label}{required && <span className="cust-required"> *</span>}</label>
    {children}
    {error && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4, fontFamily: t.fontFamily }}>{error}</p>}
  </div>
);

// ── View Customer — label-over-value cell, same visual language as
// Employee View's ViewValue. ────────────────────────────────────────────
const ViewValue: React.FC<{ label: string; value: React.ReactNode; className?: string }> = ({ label, value, className }) => (
  <div className={className}>
    <div className="cust-view-label">{label}</div>
    <div className="cust-view-value">
      {value === '' || value == null ? <span style={{ opacity: 0.5 }}>—</span> : value}
    </div>
  </div>
);

// ── View Customer — one uploaded-document card (Aadhar/PAN/Application
// Form/Declaration Form/Allotment Letter). An image renders as a real
// thumbnail, anything else gets an icon block, and the card offers two
// explicit actions: Quick View and Download.
//
// It used to be an <a target="_blank"> around the whole card pointing at
// the raw file URL, which lost the user's place in the record and turned
// into a silent download for DOCX/XLSX. It now opens the shared
// DocumentViewerModal (components/common), which fetches the file over
// the authenticated axios instance — nothing has to be publicly readable
// for the preview to work. Matches Employee View's DocumentCard exactly.
const CustomerDocumentCard: React.FC<{
  t: Theme; label: string; url?: string | null;
  onQuickView: (label: string, url: string) => void;
}> = ({ t, label, url, onQuickView }) => {
  const resolved = url ? resolveFileUrl(url) : '';
  // V_29.0 (I) — Recovery Executives view documents only.
  const viewOnly = Boolean(useAccessProfile().profile?.documents_view_only);
  const isImage = !!resolved && previewKindFor(resolved) === 'image';
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    if (!resolved) return;
    setDownloading(true);
    try {
      await downloadDocument(resolved, label);
    } catch {
      showAlert.error('That file could not be downloaded. It may have been removed.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="cust-doc-card" style={{ border: `1px solid ${t.surfaceBorder}`, background: t.insetBg }}>
      <button
        type="button"
        disabled={!resolved}
        onClick={() => resolved && onQuickView(label, resolved)}
        aria-label={resolved ? `Quick view ${label}` : `${label} not uploaded`}
        className="w-full flex items-center justify-center overflow-hidden"
        style={{
          height: 120, padding: 0, border: 'none',
          cursor: resolved ? 'pointer' : 'default',
          background: isImage ? t.insetBg : resolved ? 'var(--grad-purple)' : t.insetBg,
        }}
      >
        {isImage
          ? <img src={resolved} alt={label} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          : <MdDescription size={34} color={resolved ? '#fff' : t.textMuted} />}
      </button>
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="cust-doc-card-label">{label}</div>
          <div className="cust-doc-card-status">{resolved ? 'Uploaded' : 'Not uploaded'}</div>
        </div>
        {resolved && (
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              type="button" onClick={() => onQuickView(label, resolved)}
              title="Quick View" aria-label={`Quick view ${label}`}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.accentText, display: 'inline-flex', padding: 4 }}
            >
              <MdVisibility size={16} />
            </button>
            {!viewOnly && <button
              type="button" onClick={handleDownload} disabled={downloading}
              title="Download" aria-label={`Download ${label}`}
              style={{ background: 'none', border: 'none', cursor: downloading ? 'wait' : 'pointer', color: t.accentText, display: 'inline-flex', padding: 4, opacity: downloading ? 0.5 : 1 }}
            >
              <MdDownload size={16} />
            </button>}
          </div>
        )}
      </div>
    </div>
  );
};

// Same searchable dropdown as the List page's filters — click to open, type
// to filter, select, or clear. Duplicated locally rather than pulled from a
// new shared file, since only these two pages were part of this deliverable.
const SearchableSelect: React.FC<{
  t: Theme; isView?: boolean;
  placeholder: string; options: string[]; value: string;
  onChange: (v: string) => void; disabled?: boolean;
  // Overrides only the DISPLAYED text of each dropdown option — filtering,
  // the stored value, and what lands in the input box on selection all
  // still work off the plain option string. Used by the Flat No select to
  // show "A-101 · 2 BHK · 850 Sq Mt" per option.
  labelFor?: (opt: string) => string;
  // Item 1.2 — a flat marked Disabled/Unavailable in the Building Master
  // still appears in this list (so it's clear it exists and clear why it
  // can't be picked) but can't actually be selected: no onClick, grayed
  // out, not-allowed cursor. Unused by every other SearchableSelect caller.
  isOptionDisabled?: (opt: string) => boolean;
  // V_22.0 item 9 — overrides the disabled-option suffix text (default
  // ' — Unavailable') so a flat/shop already booked by another customer
  // can say " — Booked by <name>" instead of the generic wording.
  disabledLabelFor?: (opt: string) => string;
}> = ({ t, placeholder, options, value, onChange, disabled, labelFor, isOptionDisabled, disabledLabelFor }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { setQuery(value); }, [value]);
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current && !ref.current.contains(target) && !(target as HTMLElement).closest?.('[data-searchable-select-menu]')) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Item 2: every dropdown inside an accordion section (Property Booking
  // Details, Payment Details, ...) used to render as a plain
  // position:absolute child, which AccordionSection's own overflow:hidden
  // wrapper clips the moment it opens near a section's bottom edge. The
  // menu is now portaled to document.body (position:fixed, computed from
  // the trigger's own bounding rect on open) — same fix already used for
  // the Customer List page's row-action menu (see
  // CustomerDetailsListPage.tsx's RowActionMenu/createPortal) — so it
  // always renders above every container instead of being cut off.
  // Closing on scroll (rather than continuously repositioning) is enough
  // here since the surrounding form is one long scrollable page, not a
  // fixed-height panel the trigger could drift within while staying visible.
  const openDropdown = () => {
    if (disabled) return;
    const r = cssRect(ref.current);
    if (r) setMenuPos({ top: r.bottom + 4, left: r.left, width: r.width });
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const filtered = options.filter((o) => o.toLowerCase().includes(query.toLowerCase()));

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <div
        className="flex items-center gap-1.5 px-3 py-2 rounded-xl"
        style={{ background: disabled ? t.insetBg : t.inputBg, border: `1px solid ${t.inputBorder}`, cursor: disabled ? 'not-allowed' : 'text' }}
        onClick={openDropdown}
      >
        <input
          type="text" placeholder={placeholder} value={query} disabled={disabled}
          onFocus={openDropdown}
          onChange={(e) => { setQuery(e.target.value); onChange(e.target.value); openDropdown(); }}
          style={{ background: 'transparent', border: 'none', outline: 'none', color: t.inputText, fontSize: 12, width: '100%' }}
        />
        {value && !disabled && (
          <button type="button" onClick={(e) => { e.stopPropagation(); onChange(''); setQuery(''); }}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textSecondary, padding: 0, display: 'flex', flexShrink: 0 }}>
            <MdClose size={15} />
          </button>
        )}
        <MdKeyboardArrowDown size={16} style={{ color: t.textSecondary, flexShrink: 0 }} />
      </div>
      {open && !disabled && filtered.length > 0 && menuPos && createPortal(
        <div data-searchable-select-menu style={{
          position: 'fixed', top: menuPos.top, left: menuPos.left, width: menuPos.width, zIndex: 200, maxHeight: 220, overflowY: 'auto',
          background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 10,
          boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: '4px 0',
        }}>
          {filtered.map((opt) => {
            const optDisabled = isOptionDisabled?.(opt) ?? false;
            return (
              <button
                key={opt} type="button" disabled={optDisabled}
                onClick={() => { if (optDisabled) return; onChange(opt); setQuery(opt); setOpen(false); }}
                title={optDisabled ? (disabledLabelFor ? disabledLabelFor(opt) : 'This option has been marked unavailable and cannot be selected.') : undefined}
                className="w-full text-left px-3.5 py-2 text-sm"
                style={{
                  background: 'transparent', border: 'none', fontFamily: t.fontFamily,
                  color: optDisabled ? t.textSecondary : t.textPrimary,
                  cursor: optDisabled ? 'not-allowed' : 'pointer',
                  opacity: optDisabled ? 0.55 : 1,
                }}
              >
                {labelFor ? labelFor(opt) : opt}{optDisabled && (disabledLabelFor ? ` — ${disabledLabelFor(opt)}` : ' — Unavailable')}
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </div>
  );
};


// Compact "chosen file" chip with a trash icon (Aadhar / PAN photo), or an
// upload prompt when nothing is chosen yet — matches "AadharCard.jpg [🗑]".
// V_23.0 item 13.1 — every uploaded document needs a View option. This
// control (Customer Photo, Aadhar Photo, Pancard Photo) previously offered
// only a 28px thumbnail and a delete button, so an uploaded scan could not
// be opened at full size at all — and a PDF, which has no thumbnail, could
// not be opened by any means. `onView` gives it the same quick-view the
// document cards below already have; it is optional so nothing breaks for
// a caller that has no viewer to open.
//
// `accept`'s default was 'image/*,.pdf' — a native <input accept> filter
// string, NOT the '.jpg,.jpeg,...' extension list validateFileSelection()
// below actually parses (it does a plain accept.split(',') then an exact
// match against the file's own extension). Every Aadhar/Pancard Photo
// upload silently fell through to this default (only Customer Photo above
// ever passed an explicit accept), so validateFileSelection compared e.g.
// ".jpg" against ['image/*', '.pdf'], found no match, and rejected every
// JPG/JPEG/PNG/GIF/WEBP client-side with "This file type is not
// supported" — even though the backend (documentUploader) accepts them
// fine. Only a literal .pdf pick happened to match and went through. This
// is the root cause of the reported Customer Aadhaar JPG/JPEG failure.
// DOCUMENT_ACCEPT is a real extension list, so it now works correctly as
// BOTH the native picker filter and the validator's input — the same
// constant Employee's own Aadhar/PAN upload (FileUploadBox) already uses,
// which is why Employee never hit this.
const CompactFileUpload: React.FC<{
  t: Theme; isView?: boolean; accept?: string; value: FileValue;
  onChange: (f: File | null) => void; onView?: (v: string | File) => void;
}> = ({ t, isView, accept = DOCUMENT_ACCEPT, value, onChange, onView }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const displayName = fileDisplayName(value);

  // Real image preview (item 7's "extend real image preview to Add/Edit
  // upload controls, not just View mode") — a freshly-picked File gets an
  // object URL (revoked on unmount/change to avoid leaking memory); an
  // already-uploaded value is just its URL. A .pdf isn't previewable as an
  // image, so it falls back to the plain file icon either way.
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (value instanceof File && value.type.startsWith('image/')) {
      const url = URL.createObjectURL(value);
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    if (typeof value === 'string' && value && !/\.pdf($|\?)/i.test(value)) {
      // V_26.0 — a saved file needs the full address and file token
      // (resolveFileUrl), same as the employee form; the bare stored path
      // was refused, so the thumbnail showed broken.
      setPreviewUrl(resolveFileUrl(value));
    } else {
      setPreviewUrl(null);
    }
  }, [value]);

  return (
    <div>
      <input ref={inputRef} type="file" accept={accept} style={{ display: 'none' }}
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          if (!picked) { onChange(null); return; }
          // Instant feedback on a wrong pick. The server re-validates by
          // extension, mime AND real magic bytes regardless — this only
          // saves uploading a file that would be refused. Clearing the
          // input lets the same file be re-picked after a correction.
          const isImageOnly = accept === IMAGE_ACCEPT;
          const problem = validateFileSelection(
            picked, accept,
            isImageOnly ? IMAGE_TYPE_LABELS : DOCUMENT_TYPE_LABELS,
            isImageOnly ? IMAGE_MAX_MB : DOCUMENT_MAX_MB
          );
          if (problem) { toast.error(problem); e.target.value = ''; return; }
          onChange(picked);
        }} />
      {displayName ? (
        // V_23.0 item 5 — clicking ANYWHERE in this box (not just the tiny
        // "Choose file" state below) re-opens the file picker, so replacing
        // an already-selected/already-saved file doesn't require deleting
        // it first. The View/Delete icon buttons each stop propagation so
        // clicking THEM fires their own action instead of also reopening
        // the picker underneath.
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl" role="button" tabIndex={isView ? -1 : 0}
          onClick={() => !isView && inputRef.current?.click()}
          onKeyDown={(e) => { if (!isView && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); inputRef.current?.click(); } }}
          style={{ background: t.insetBg, border: `1px solid ${t.inputBorder}`, cursor: isView ? 'default' : 'pointer' }}>
          {previewUrl ? (
            <img src={previewUrl} alt="" className="rounded-lg flex-shrink-0" style={{ width: 28, height: 28, objectFit: 'cover' }} />
          ) : (
            <MdInsertDriveFile size={16} style={{ color: 'var(--brand-ink)', flexShrink: 0 }} />
          )}
          <span className="truncate" style={{ fontSize: 11.5, color: t.textPrimary, flex: 1 }}>{displayName}</span>
          {/* V_29.0 (H3) — a saved file, or one picked but not saved yet. */}
          {onView && value && (value instanceof File || typeof value === 'string') && (
            <button type="button" onClick={(e) => { e.stopPropagation(); onView(value as string | File); }}
              title="View" aria-label="View file"
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.accentText, padding: 0, display: 'flex', flexShrink: 0 }}>
              <MdVisibility size={16} />
            </button>
          )}
          {!isView && (
            <button type="button" onClick={(e) => { e.stopPropagation(); onChange(null); }}
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#ef4444', padding: 0, display: 'flex', flexShrink: 0 }}>
              <MdDelete size={16} />
            </button>
          )}
        </div>
      ) : (
        <button type="button" disabled={isView} onClick={() => inputRef.current?.click()}
          className="flex items-center gap-2 px-3 py-2 rounded-xl w-full"
          style={{ background: t.inputBg, border: `1px dashed ${t.inputBorder}`, cursor: isView ? 'not-allowed' : 'pointer', color: t.textSecondary, fontSize: 11.5, fontFamily: t.fontFamily }}>
          <MdInsertDriveFile size={16} /> Choose file
        </button>
      )}
    </div>
  );
};

// Larger dashed drop-card (Application Form / Declaration Form / Allotment Letter).
const DocumentDropCard: React.FC<{ t: Theme; isView?: boolean; label: string; value: FileValue; onChange: (f: File | null) => void; onView?: (v: string | File) => void }> = ({ t, isView, label, value, onChange, onView }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const displayName = fileDisplayName(value);

  // Same real-image-preview treatment as CompactFileUpload above — a PDF
  // (the other accepted type here) has no inline preview, so it just keeps
  // the cloud-upload icon.
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (value instanceof File && value.type.startsWith('image/')) {
      const url = URL.createObjectURL(value);
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    if (typeof value === 'string' && value && !/\.pdf($|\?)/i.test(value)) {
      // V_26.0 — a saved file needs the full address and file token
      // (resolveFileUrl), same as the employee form; the bare stored path
      // was refused, so the thumbnail showed broken.
      setPreviewUrl(resolveFileUrl(value));
    } else {
      setPreviewUrl(null);
    }
  }, [value]);

  return (
    // V_23.0 item 5 — the whole card opens the file picker on click
    // (previously only the "Upload {label}" text-button did, and only in
    // the empty state — once a file was picked there was no way to click
    // the card itself to replace it, only the small delete X). The View/
    // Delete icon buttons stop propagation so they fire their own action
    // instead of also reopening the picker underneath.
    <div className="rounded-xl p-4 text-center" role="button" tabIndex={isView ? -1 : 0}
      onClick={() => !isView && inputRef.current?.click()}
      onKeyDown={(e) => { if (!isView && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); inputRef.current?.click(); } }}
      style={{ border: `1.5px dashed ${t.inputBorder}`, background: t.inputBg, cursor: isView ? 'default' : 'pointer' }}>
      <input ref={inputRef} type="file" accept={DOCUMENT_ACCEPT} style={{ display: 'none' }}
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          if (!picked) { onChange(null); return; }
          const problem = validateFileSelection(picked, DOCUMENT_ACCEPT, DOCUMENT_TYPE_LABELS, DOCUMENT_MAX_MB);
          if (problem) { toast.error(problem); e.target.value = ''; return; }
          onChange(picked);
        }} />
      {previewUrl ? (
        <img src={previewUrl} alt="" className="rounded-lg mx-auto mb-1.5" style={{ width: 48, height: 48, objectFit: 'cover' }} />
      ) : (
        <MdCloudUpload size={26} style={{ color: 'var(--brand-ink)', margin: '0 auto 6px' }} />
      )}
      {displayName ? (
        <div className="flex items-center justify-center gap-2">
          <span className="truncate" style={{ fontSize: 11, color: t.textPrimary, maxWidth: 150 }}>{displayName}</span>
          {/* V_29.0 (H3) — a saved file, or one picked but not saved yet. */}
          {onView && value && (value instanceof File || typeof value === 'string') && (
            <button type="button" onClick={(e) => { e.stopPropagation(); onView(value as string | File); }}
              title="View" aria-label="View file"
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.accentText, padding: 0, display: 'flex' }}>
              <MdVisibility size={15} />
            </button>
          )}
          {!isView && (
            <button type="button" onClick={(e) => { e.stopPropagation(); onChange(null); }}
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#ef4444', padding: 0, display: 'flex' }}>
              <MdDelete size={15} />
            </button>
          )}
        </div>
      ) : (
        <span style={{ color: 'var(--brand-ink)', fontSize: 11, fontWeight: 700, fontFamily: t.fontFamily }}>
          Upload {label}
        </span>
      )}
      <p style={{ fontSize: 10, color: t.textSecondary, margin: '4px 0 0' }}>PDF, JPG, PNG (Max 5MB)</p>
    </div>
  );
};

const RadioOption: React.FC<{ t: Theme; label: string; selected: boolean; onSelect: () => void; disabled?: boolean }> = ({ t, label, selected, onSelect, disabled }) => (
  <button type="button" disabled={disabled} onClick={onSelect}
    className="flex items-center gap-2" style={{ background: 'transparent', border: 'none', cursor: disabled ? 'not-allowed' : 'pointer', padding: 0 }}>
    {selected ? <MdRadioButtonChecked size={18} style={{ color: 'var(--brand-ink)' }} /> : <MdRadioButtonUnchecked size={18} style={{ color: t.textSecondary }} />}
    <span style={{ fontSize: 12, color: t.textPrimary, fontWeight: 600 }}>{label}</span>
  </button>
);

// A ₹-amount input — shared by every currency field in Payment Details.
// Displays the value comma-grouped ("4,00,000") while the underlying state
// stays a plain digit string, and shows the K/L/Cr shorthand at the end of
// the box — same as every ₹ field on the Customize Scheme page.
// `maxDigits` is opt-in (undefined everywhere except the Booster Amount
// fields, which need a 7-digit cap — V_23.0 item 2) — every other caller's
// behavior is unchanged. Caps only the integer part's digit count (a
// decimal point/fraction isn't a "digit" for this rule's purposes).
const AmountField: React.FC<{ t: Theme; isView?: boolean; disabled?: boolean; placeholder: string; value: string; onChange: (v: string) => void; maxDigits?: number }> = ({ t, isView, disabled, placeholder, value, onChange, maxDigits }) => {
  const compact = compactINR(value);
  return (
    <div className={`flex items-center gap-1.5 ${fieldClassName(!!isView || !!disabled)}`} style={{ padding: '0 10px' }}>
      <span style={{ color: t.textSecondary, flexShrink: 0 }}>₹</span>
      <input type="text" inputMode="decimal" placeholder={placeholder} value={formatAmountDisplay(value)} readOnly={isView || disabled} disabled={isView || disabled}
        onChange={(e) => {
          const cleaned = e.target.value.replace(/[^\d.]/g, '');
          if (maxDigits === undefined) { onChange(cleaned); return; }
          const [intPart, ...rest] = cleaned.split('.');
          const trimmedInt = intPart.slice(0, maxDigits);
          onChange(rest.length ? `${trimmedInt}.${rest.join('.')}` : trimmedInt);
        }}
        style={{ border: 'none', outline: 'none', background: 'transparent', padding: '9px 0', width: '100%', minWidth: 0, color: t.inputText, fontSize: 12, fontFamily: t.fontFamily }} />
      {compact && <span style={{ color: 'var(--brand-ink)', fontWeight: 700, fontSize: 10, flexShrink: 0, whiteSpace: 'nowrap' }}>{compact}</span>}
    </div>
  );
};

// A plain-number input — months / tenure fields.
// `max`/`maxLength` are both opt-in: Total EMI Tenure uses a 60-month/
// 2-digit restriction, and Booster Interval Before/After use a 59-month
// (i.e. under 60)/2-digit restriction (V_23.0 item 2) — every other caller
// passes neither, so its behavior is unchanged.
const NumberField: React.FC<{
  t: Theme; isView?: boolean; placeholder: string; value: string; onChange: (v: string) => void;
  max?: number; maxLength?: number;
}> = ({ t, isView, placeholder, value, onChange, max, maxLength }) => (
  <input type="text" inputMode="numeric" placeholder={placeholder} value={value} readOnly={isView} disabled={isView} maxLength={maxLength}
    onChange={(e) => {
      const digitsOnly = e.target.value.replace(/[^\d]/g, '');
      const clamped = max !== undefined && digitsOnly !== '' ? String(Math.min(max, Number(digitsOnly))) : digitsOnly;
      onChange(clamped);
    }} className={fieldClassName(!!isView)} />
);

// ── Preview modal (item 13) — reads straight from the form's current
// (possibly unsaved) state, purely presentational; it never touches the
// form fields themselves, so closing it leaves every entered value intact.
// Grouped into the same 4 sections as the form itself so it reads as a
// professional customer profile/document rather than a raw field dump. ──
const PreviewRow: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div>
    <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--cust-text-secondary)', marginBottom: 2 }}>{label}</div>
    <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--cust-text-primary)', wordBreak: 'break-word' }}>{value || '—'}</div>
  </div>
);

const PreviewSection: React.FC<{ icon: React.ReactNode; title: string; gradient: string; children: React.ReactNode }> = ({ icon, title, gradient, children }) => (
  <div className="rounded-2xl mb-4" style={{ border: '1px solid var(--cust-surface-border)', overflow: 'hidden' }}>
    <div className="flex items-center gap-2 px-4 py-2.5" style={{ background: gradient }}>
      <span className="flex items-center justify-center rounded-lg" style={{ width: 24, height: 24, background: 'rgba(255,255,255,0.22)', color: '#fff' }}>{icon}</span>
      <h3 style={{ fontSize: 12.5, fontWeight: 800, color: '#fff', margin: 0 }}>{title}</h3>
    </div>
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4" style={{ background: 'var(--cust-surface-bg)' }}>
      {children}
    </div>
  </div>
);

interface PreviewData {
  photoUrl: string | null; fullName: string; email: string; mobile: string; secondaryMobile: string;
  aadhar: string; pan: string; address: string; dob: string; age: string;
  altName: string; altMobile: string;
  /** Client review — the Joint Owner's details in one line ('' when none). */
  jointOwner: string;
  companyName: string; projectName: string; buildingName: string; wingName: string; floorLabel: string;
  flatNo: string; flatType: string; flatArea: string; parking: string;
  totalCost: string; bookingDate: string; bookingAmount: string; remainingAmount: string; remainingDate: string;
  possessionAmount: string; installmentDate: string; emiBefore: string; emiAfter: string; tenure: string;
  boosterBefore: string; boosterAfter: string; boosterIntervalBefore: string; boosterIntervalAfter: string;
  documents: { label: string; value: FileValue }[];
}

const CustomerPreviewModal: React.FC<{ data: PreviewData; onClose: () => void }> = ({ data, onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }}>
    <div className="rounded-2xl w-full" style={{ maxWidth: 720, maxHeight: '90vh', overflowY: 'auto', background: 'var(--cust-surface-bg)', border: '1px solid var(--cust-surface-border)' }}
      onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--cust-divider)' }}>
        <div className="flex items-center gap-3">
          {data.photoUrl ? (
            <img src={resolveFileUrl(data.photoUrl)} alt="" className="rounded-full" style={{ width: 44, height: 44, objectFit: 'cover' }} />
          ) : (
            <div className="flex items-center justify-center rounded-full text-white font-bold" style={{ width: 44, height: 44, background: 'var(--grad-purple)' }}>
              {(data.fullName || '—').slice(0, 1).toUpperCase()}
            </div>
          )}
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--cust-text-primary)' }}>{data.fullName || 'Customer Preview'}</div>
            <div style={{ fontSize: 10.5, color: 'var(--cust-text-secondary)' }}>Customer Profile Preview — unsaved</div>
          </div>
        </div>
        <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--cust-text-secondary)' }}>
          <MdClose size={20} />
        </button>
      </div>

      <div className="p-5">
        <PreviewSection icon={<MdPerson size={13} />} title="Personal Details" gradient="var(--grad-green)">
          <PreviewRow label="Full Name" value={data.fullName} />
          <PreviewRow label="Email ID" value={data.email} />
          <PreviewRow label="Mobile Number" value={data.mobile} />
          <PreviewRow label="Secondary Mobile Number" value={data.secondaryMobile} />
          <PreviewRow label="Address" value={data.address} />
          <PreviewRow label="Aadhar Number" value={data.aadhar} />
          <PreviewRow label="PAN Number" value={data.pan} />
          <PreviewRow label="Date of Birth" value={data.dob ? `${data.dob}${data.age ? ` (${data.age})` : ''}` : ''} />
          <PreviewRow label="Alternate Contact" value={data.altName ? `${data.altName}${data.altMobile ? ` · ${data.altMobile}` : ''}` : ''} />
          {data.jointOwner && <PreviewRow label="Joint Owner" value={data.jointOwner} />}
        </PreviewSection>

        <PreviewSection icon={<MdApartment size={13} />} title="Property Booking Details" gradient="var(--grad-green)">
          <PreviewRow label="Company Name" value={data.companyName} />
          <PreviewRow label="Project Name" value={data.projectName} />
          <PreviewRow label="Building" value={data.buildingName} />
          <PreviewRow label="Wing / Floor" value={[data.wingName, data.floorLabel].filter(Boolean).join(' / ')} />
          <PreviewRow label="Flat No" value={data.flatNo} />
          <PreviewRow label="Flat Type" value={data.flatType} />
          <PreviewRow label="Flat Area" value={data.flatArea} />
          <PreviewRow label="Parking" value={data.parking} />
        </PreviewSection>

        <PreviewSection icon={<MdPayments size={13} />} title="Payment Details" gradient="var(--grad-green)">
          <PreviewRow label="Total Cost" value={data.totalCost && `₹ ${data.totalCost}`} />
          <PreviewRow label="Booking Date" value={data.bookingDate} />
          <PreviewRow label="Booking Amount" value={data.bookingAmount && `₹ ${data.bookingAmount}`} />
          <PreviewRow label="Remaining Booking Amount" value={data.remainingAmount && `₹ ${data.remainingAmount}${data.remainingDate ? ` (${data.remainingDate})` : ''}`} />
          <PreviewRow label="Possession Amount" value={data.possessionAmount && `₹ ${data.possessionAmount}`} />
          <PreviewRow label="Payment Date" value={data.installmentDate} />
          <PreviewRow label="Monthly EMI Before" value={data.emiBefore && `₹ ${data.emiBefore}`} />
          <PreviewRow label="Monthly EMI After" value={data.emiAfter && `₹ ${data.emiAfter}`} />
          <PreviewRow label="Total EMI Tenure" value={data.tenure && `${data.tenure} months`} />
          <PreviewRow label="Booster Before" value={data.boosterBefore && `₹ ${data.boosterBefore} / ${data.boosterIntervalBefore || '—'} mo`} />
          <PreviewRow label="Booster After" value={data.boosterAfter && `₹ ${data.boosterAfter} / ${data.boosterIntervalAfter || '—'} mo`} />
        </PreviewSection>

        <PreviewSection icon={<MdDescription size={13} />} title="Uploaded Documents" gradient="var(--grad-green)">
          {data.documents.map((d) => (
            <PreviewRow key={d.label} label={d.label} value={fileDisplayName(d.value) || 'Not uploaded'} />
          ))}
        </PreviewSection>
      </div>

      <div className="flex items-center justify-end gap-3 px-5 py-4" style={{ borderTop: '1px solid var(--cust-divider)' }}>
        <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-xl text-sm font-semibold cust-btn-secondary">
          Close Preview
        </button>
      </div>
    </div>
  </div>
);

// ─────────────────────────────────────────────────────────────────────────
const CustomerDetailsCrudPage: React.FC<Props> = ({ mode, from }) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  // Named routerLocation, not location — this page already has a `location`
  // state variable (the Property Booking Details "Location" field, derived
  // from the selected Building) that a same-named binding would shadow.
  const routerLocation = useLocation();
  const { isDark, t, cssVars: appearanceCssVars } = useAppearanceTokens();
  // This page is mounted under /admin AND /employee, so its own "Back to
  // list" links must follow whichever tree the user is in.
  const paths = useRoleBasePath();
  const backPath = from === 'cancelled' ? paths.cancelledBooking : paths.customerDetails;
  const isView = mode === 'view';
  // V_26.0 — ?review=<request id> (Admin): the form opens filled with an
  // employee's add / edit request; any field can be changed, and saving
  // approves the request with those changes (Reject sends it back).
  const [reviewParams] = useSearchParams();
  const reviewId = paths.isAdmin && !isView ? reviewParams.get('review') : null;
  const [review, setReview] = useState<RequestRecord | null>(null);
  // V_29.0 (F1) — an existing customer's changes are reviewed read-only;
  // a new customer can still be corrected before approval.
  const readOnlyReview = Boolean(reviewId && review?.request.action === 'edit');
  const afterReview = `${paths.customerDetails}?approvals=1`;

  // Quick View — which document the shared viewer is showing, if any. Kept
  // at page level so closing the preview leaves the record exactly where
  // the user left it.
  const [preview, setPreview] = useState<{ label: string; url: string; file?: File } | null>(null);
  // V_26.0 — the viewer loads through the API client, so it needs the full
  // address; the bare stored path became /api/api/files/... and failed.
  const openPreview = useCallback((label: string, v: string | File) => setPreview(
    v instanceof File ? { label, url: v.name, file: v } : { label, url: resolveFileUrl(v) }), []);

  // A customer's email is their portal login credential, so only an Admin
  // may change it on an existing record. Same rule (and same message) as
  // the Employee form; the server enforces it independently — see
  // utils/emailPermission.ts.
  // V_31.0 — whoever may edit this customer (Admin, or the Head it is
  // assigned to) may change the email too. A non-Admin's change, like the
  // rest of their edit, waits for Admin approval before it applies.
  const canEditEmail = useCanChangeEmail();
  const emailNeedsApproval = !isView && mode !== 'add' && !canEditEmail;

  const [fetching, setFetching] = useState(mode !== 'add' || !!reviewId);
  const [saving, setSaving] = useState(false);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [customerCode, setCustomerCode] = useState('');

  // ── Personal Details ──────────────────────────────────────────────────
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [customerPhoto, setCustomerPhoto] = useState<FileValue>(null);
  const [email, setEmail] = useState('');
  const [mobileCountryCode, setMobileCountryCode] = useState('+91');
  const [mobileNumber, setMobileNumber] = useState('');
  // V_22.0 — "this number is also on WhatsApp" checkbox, replacing the old
  // separate WhatsApp Number field.
  const [mobileIsWhatsapp, setMobileIsWhatsapp] = useState(false);
  // Secondary mobile number — exactly one (V_22.0; previously an open-ended
  // "+"-added list), with its own WhatsApp checkbox.
  const [secondaryCountryCode, setSecondaryCountryCode] = useState('+91');
  const [secondaryNumber, setSecondaryNumber] = useState('');
  const [secondaryIsWhatsapp, setSecondaryIsWhatsapp] = useState(false);
  const [aadharNumber, setAadharNumber] = useState('');
  const [aadharPhoto, setAadharPhoto] = useState<FileValue>(null);
  const [pancardNumber, setPancardNumber] = useState('');
  const [pancardPhoto, setPancardPhoto] = useState<FileValue>(null);
  const [address, setAddress] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [alternatePersonName, setAlternatePersonName] = useState('');
  const [alternatePersonCountryCode, setAlternatePersonCountryCode] = useState('+91');
  const [alternatePersonMobile, setAlternatePersonMobile] = useState('');
  // Client review — optional Joint Owner; this customer stays the Primary
  // Owner (login and all customer work).
  const [hasJointOwner, setHasJointOwner] = useState(false);
  const [jointName, setJointName] = useState('');
  const [jointCountryCode, setJointCountryCode] = useState('+91');
  const [jointMobile, setJointMobile] = useState('');
  const [jointEmail, setJointEmail] = useState('');
  const [jointAadhar, setJointAadhar] = useState('');
  const [jointPan, setJointPan] = useState('');
  // Client review — the rest of the Joint Owner's personal details, the same
  // as the Primary Owner's (jointName is their First Name).
  const [jointMiddleName, setJointMiddleName] = useState('');
  const [jointLastName, setJointLastName] = useState('');
  const [jointMobileIsWhatsapp, setJointMobileIsWhatsapp] = useState(false);
  const [jointSecondaryCountryCode, setJointSecondaryCountryCode] = useState('+91');
  const [jointSecondaryNumber, setJointSecondaryNumber] = useState('');
  const [jointSecondaryIsWhatsapp, setJointSecondaryIsWhatsapp] = useState(false);
  const [jointAddress, setJointAddress] = useState('');
  const [jointDob, setJointDob] = useState('');
  const [jointPhoto, setJointPhoto] = useState<FileValue>(null);
  const [jointAadharPhoto, setJointAadharPhoto] = useState<FileValue>(null);
  const [jointPanPhoto, setJointPanPhoto] = useState<FileValue>(null);

  // ── Property Booking Details ──────────────────────────────────────────
  const [companyName, setCompanyName] = useState('');
  // V_24.0 — Company -> Project -> Building strict cascade. This is a pure
  // NARROWING filter over `buildings` (same technique as PaymentReceived/
  // Approvals' Company filter) so a company reusing another company's
  // free-text project name can never leak that other company's buildings
  // into this picker. It is NOT the saved `company_name` (effectiveCompanyName
  // below still derives that from the selected Building, unchanged) — it
  // only exists to scope the Project/Building dropdowns while picking a unit.
  const [companyFilter, setCompanyFilter] = useState('');
  const [projectName, setProjectName] = useState('');
  const [location, setLocation] = useState('');
  const [buildingName, setBuildingName] = useState('');
  const [wingName, setWingName] = useState('');
  const [floorLabel, setFloorLabel] = useState('');
  const [flatNo, setFlatNo] = useState('');
  // V_22.0 item 9 — a building can offer commercial shops alongside (or
  // instead of) its wing/floor/flat hierarchy; unitType picks which one
  // this booking is for. Defaults to 'flat' — the pre-existing, only
  // option before this — and only ever offers 'shop' once the selected
  // building actually has any (see buildingHasShops below).
  const [unitType, setUnitType] = useState<'flat' | 'shop'>('flat');
  const [shopNo, setShopNo] = useState('');
  const [wantsParking, setWantsParking] = useState<ParkingChoice>('yes');
  const [parkingNo, setParkingNo] = useState('');

  // ── Payment Details ───────────────────────────────────────────────────
  const [totalCost, setTotalCost] = useState('');
  const [bookingDate, setBookingDate] = useState('');
  // V_26.0 — the Booking Date as saved: an old record whose saved date is in
  // the future stays editable; only a newly entered future date is refused.
  const savedBookingDate = useRef('');
  const [bookingAmount, setBookingAmount] = useState('');
  const [remainingBookingAmount, setRemainingBookingAmount] = useState('');
  const [remainingBookingDate, setRemainingBookingDate] = useState('');
  const [possessionAmount, setPossessionAmount] = useState('');
  const [installmentDate, setInstallmentDate] = useState('');
  const [monthlyEmiBeforePossession, setMonthlyEmiBeforePossession] = useState('');
  const [monthlyEmiAfterPossession, setMonthlyEmiAfterPossession] = useState('');
  const [totalEmiTenure, setTotalEmiTenure] = useState('');
  // V_23.0 items 8.3/8.7 — the EMI tenure cap (60 months) and the
  // "installment date on or before the 15th" rule are BOTH new, and both
  // fields were previously unconstrained (tenure accepted up to 99, the date
  // picker any day). Live records therefore already sit outside them. These
  // hold what the record was loaded with so an untouched legacy value can be
  // resubmitted by an unrelated edit without being blocked — the same
  // change-aware rule the backend applies in assertEmiLimitsValid. A new
  // booking has empty refs, so everything counts as changed and is fully
  // constrained.
  const loadedEmiTenureRef = useRef('');
  const loadedInstallmentDateRef = useRef('');
  // Plan amounts as loaded on Edit — an existing customer whose plan was
  // saved before the "plan must equal Total Cost" rule stays editable
  // until one of these amounts is changed (same as the backend).
  const loadedPlanKeyRef = useRef<string | null>(null);
  // V_23.0 item 7 — "old records show a Unit Type error when updating".
  // unit_type is NOT a stored column; the backend derives it as
  // `shop_id != null ? 'shop' : 'flat'`. A legacy booking recorded against
  // a building only — no wing, floor, flat or shop — therefore loads as
  // unit_type 'flat', and the (newer) "the booked unit is required" checks
  // below then demand a Wing, Floor and Flat No that this record never had.
  // The record becomes impossible to save, so an unrelated correction to
  // the customer's own phone number is blocked by a rule that did not
  // exist when the booking was made.
  //
  // This records whether the record arrived WITHOUT any unit at all. When
  // it did, the unit fields stop being mandatory — but only while they are
  // ALL still empty: the moment the user starts choosing one, the normal
  // checks come back, so a half-selected unit can never be saved.
  const loadedWithoutUnitRef = useRef(false);
  // The property values the record was loaded with (Edit). A value still
  // equal to it is not re-checked against the dropdown lists below, so an
  // old record whose building/flat can no longer be resolved still saves.
  const loadedPropertyRef = useRef<Record<string, string> | null>(null);
  const [boosterAmountBeforePossession, setBoosterAmountBeforePossession] = useState('');
  const [boosterAmountAfterPossession, setBoosterAmountAfterPossession] = useState('');
  const [boosterIntervalBeforePossession, setBoosterIntervalBeforePossession] = useState('');
  const [boosterIntervalAfterPossession, setBoosterIntervalAfterPossession] = useState('');

  // ── Document Upload ───────────────────────────────────────────────────
  const [applicationForm, setApplicationForm] = useState<FileValue>(null);
  const [declarationForm, setDeclarationForm] = useState<FileValue>(null);
  const [allotmentLetter, setAllotmentLetter] = useState<FileValue>(null);

  const [isActive, setIsActive] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);

  // ── EMI Scheme & Schedule preview (Payment Details section) ─────────
  // A second, separate "Preview" — not to be confused with the footer's
  // whole-form Preview above. This one sits at the end of Payment Details
  // and, on click, shows the EMI Scheme + EMI Schedule those fields would
  // produce (same calculation as the Customize Scheme sidebar page),
  // entirely client-side and without saving anything.
  //
  // Every field in the Payment Details section — including the ones the
  // form itself treats as optional (Remaining Booking Amount/Date, all 4
  // Booster fields) — must be filled before this button enables, per an
  // explicit requirement that this preview never run on a half-filled
  // payment plan. This is intentionally a SEPARATE check from
  // validationChecks above (which still only hard-requires the subset the
  // backend requires) — it does not make any of these fields mandatory to
  // actually save the customer, only to preview the EMI numbers.
  const [emiPreviewOpen, setEmiPreviewOpen] = useState(false);
  const paymentFieldsComplete =
    // V_25.0 (approved change) — only the REQUIRED payment fields gate the
    // preview now. The optional ones (Remaining Booking Amount/Date and the
    // 4 Booster fields) count as 0 / none when left empty, exactly as they
    // do when the customer is saved — before, an empty optional Booster
    // kept Preview disabled for a plan that could already be saved.
    totalCost.trim() !== '' &&
    bookingDate !== '' &&
    bookingAmount.trim() !== '' &&
    possessionAmount.trim() !== '' &&
    installmentDate !== '' &&
    monthlyEmiBeforePossession.trim() !== '' &&
    monthlyEmiAfterPossession.trim() !== '' &&
    totalEmiTenure.trim() !== '';

  // ── V_25.0 — the payment plan must add up to EXACTLY the Total Cost ──
  // Same total the Scheme page shows: Booking + Remaining Booking + EMIs and
  // Boosters before possession + Possession Amount, then the after-
  // possession EMIs cover whatever is left (only if that EMI is above 0).
  // Mirrors the backend's planTotalFor (customer.service.ts).
  const planKey = [totalCost, bookingAmount, remainingBookingAmount, possessionAmount, monthlyEmiBeforePossession,
    totalEmiTenure, monthlyEmiAfterPossession, boosterAmountBeforePossession, boosterIntervalBeforePossession,
    boosterAmountAfterPossession, boosterIntervalAfterPossession].map((v) => Number(v) || 0).join('|');
  const planCheck = useMemo(() => {
    const n = (v: string) => Number(v) || 0;
    const cost = n(totalCost);
    const tenure = Math.max(0, n(totalEmiTenure));
    const boosterBefore = n(boosterAmountBeforePossession);
    const interval = n(boosterIntervalBeforePossession);
    const boosterCount = interval > 0 && boosterBefore > 0 ? Math.floor(tenure / interval) : 0;
    const beforePossession = n(bookingAmount) + n(remainingBookingAmount) + n(monthlyEmiBeforePossession) * tenure
      + boosterBefore * boosterCount + n(possessionAmount);
    const afterPossession = n(monthlyEmiAfterPossession) > 0 ? Math.max(0, cost - beforePossession) : 0;
    const planTotal = beforePossession + afterPossession;
    return { cost, planTotal, diff: planTotal - cost };
  }, [totalCost, bookingAmount, remainingBookingAmount, possessionAmount, monthlyEmiBeforePossession, totalEmiTenure,
    monthlyEmiAfterPossession, boosterAmountBeforePossession, boosterIntervalBeforePossession]);
  const inr = (v: number) => `₹${Math.round(Math.abs(v)).toLocaleString('en-IN')}`;
  const planMismatchMessage = planCheck.diff > 0
    ? `The payment plan total (${inr(planCheck.planTotal)}) is more than the Total Cost (${inr(planCheck.cost)}) by ${inr(planCheck.diff)}. Reduce the Booking, Possession, EMI Before or Booster amounts.`
    : `The payment plan total (${inr(planCheck.planTotal)}) is less than the Total Cost (${inr(planCheck.cost)}) by ${inr(planCheck.diff)}. Enter a Monthly EMI After (or increase the other amounts).`;
  const planMustMatch = loadedPlanKeyRef.current === null || loadedPlanKeyRef.current !== planKey;

  // Client review — once the customer has paid an EMI, a Payment Details
  // change must keep the Total Before Possession (A) at least what it is now
  // (the server works it out with the scheme history; the save runs the
  // same check). Asked again shortly after each change (Update button and
  // the field's error); the popup comes on Update. Edit only.
  const [beforePossession, setBeforePossession] = useState<BeforePossessionCheck | null>(null);
  const schemePlan = () => {
    const v = (x: string) => (x.trim() === '' ? null : x.trim());
    return {
      flat_amount: v(totalCost), booking_date: v(bookingDate), booking_amount: v(bookingAmount),
      pay_after_booking: v(remainingBookingAmount), pay_after_booking_date: v(remainingBookingDate),
      possession_amount: v(possessionAmount), installment_date: v(installmentDate),
      installment_amount: v(monthlyEmiBeforePossession), installment_tenure: v(totalEmiTenure),
      installment_amount1: v(monthlyEmiAfterPossession), annual_amount: v(boosterAmountBeforePossession),
      annual_amount_every_months: v(boosterIntervalBeforePossession), annual_amount1: v(boosterAmountAfterPossession),
      annual_amount2_every_months: v(boosterIntervalAfterPossession),
    };
  };
  useEffect(() => {
    if (mode !== 'edit' || !id || loadedPlanKeyRef.current === null) { setBeforePossession(null); return; }
    const plan = schemePlan();
    let live = true;
    const timer = window.setTimeout(() => {
      checkSchemeChange(id, plan).then((r) => { if (live) setBeforePossession(r); }).catch(() => { if (live) setBeforePossession(null); });
    }, 450);
    return () => { live = false; window.clearTimeout(timer); };
  }, [mode, id, planKey, totalCost, bookingDate, bookingAmount, remainingBookingAmount, remainingBookingDate, possessionAmount,
    installmentDate, monthlyEmiBeforePossession, totalEmiTenure, monthlyEmiAfterPossession, boosterAmountBeforePossession,
    boosterIntervalBeforePossession, boosterAmountAfterPossession, boosterIntervalAfterPossession]);

  // ── Item 2.1/2.2 — collapsible sections + auto-open-and-scroll-to the
  // first invalid field on a failed submit, same pattern as Employee CRUD. ─
  type SectionKey = 'personal' | 'property' | 'payment' | 'documents';
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    personal: true, property: true, payment: true, documents: true,
  });
  const sectionRefs = useRef<Record<SectionKey, HTMLDivElement | null>>({
    personal: null, property: null, payment: null, documents: null,
  });
  const fieldRefs = useRef<Record<string, HTMLElement | null>>({});
  const setFieldRef = (key: string) => (el: HTMLElement | null) => { fieldRefs.current[key] = el; };

  useEffect(() => {
    (async () => {
      try {
        const res = await FetchBuildingList(1, 1000);
        if (res.success) setBuildings(res.rows ?? []);
      } catch { /* dropdowns just stay empty if this fails */ }
    })();
  }, []);

  // Building View "Select Flat" integration — when returning from the
  // picker (see Building2DViewPage's handleConfirmSelect), routerLocation.
  // state.selectedUnit carries the chosen unit's NAMES, not ids: the
  // cascading Company/Project/Building/Wing/Floor/Flat selects below
  // re-resolve the real ids themselves once buildings/buildingDetail load,
  // exactly as if those names had been picked by hand one at a time.
  // Applied once, then cleared from history state so a refresh or
  // back/forward navigation doesn't reapply a stale selection.
  useEffect(() => {
    const selectedUnit = (routerLocation.state as { selectedUnit?: SelectedUnitForCustomer } | null)?.selectedUnit;
    if (!selectedUnit) return;
    setCompanyName(selectedUnit.companyName);
    setProjectName(selectedUnit.projectName);
    setBuildingName(selectedUnit.buildingName);
    if (selectedUnit.unitType === 'shop') {
      setUnitType('shop');
      setShopNo(selectedUnit.no);
      setWingName(''); setFloorLabel(''); setFlatNo('');
    } else {
      setUnitType('flat');
      setWingName(selectedUnit.wingName);
      setFloorLabel(selectedUnit.floorLabel);
      setFlatNo(selectedUnit.no);
      setShopNo('');
    }
    navigate(routerLocation.pathname, { replace: true, state: {} });
    toast.success(`${selectedUnit.unitType === 'shop' ? 'Shop' : 'Flat'} ${selectedUnit.no} selected from Building View.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routerLocation.state]);

  // ── customer code preview (Add) — mirrors EmployeeDetailsCrudPage's own
  // employee code preview. Purely a display hint: it calls the read-only
  // /customers/next-code endpoint (never increments customer_code_seq), so
  // opening, cancelling, or navigating away from this form never burns a
  // code — only a successful POST /customers does that.
  useEffect(() => {
    if (mode !== 'add') return;
    (async () => {
      const code = await fetchNextCustomerCode();
      setCustomerCode(code || ''); // '' -> the "Customer ID - ..." badge stays hidden
    })();
  }, [mode]);

  // Set for a cancelled booking — shown on View Details (reason + documents).
  const [cancellation, setCancellation] = useState<CustomerFullDetail['cancellation']>(null);
  // V_29.0 (style B) — View Customer's financial summary: the same figures
  // as the customer's portal (flat cost, approved paid, pending, awaiting).
  const [dueGrid, setDueGrid] = useState<Parameters<typeof totalsFromDueGrid>[0] | null>(null);
  useEffect(() => {
    if (!isView || !id) return;
    let stale = false;
    fetchCustomerDueGrid(id).then((g) => { if (!stale) setDueGrid(g as Parameters<typeof totalsFromDueGrid>[0]); }).catch(() => {});
    return () => { stale = true; };
  }, [isView, id]);

  useEffect(() => {
    if (!reviewId && (mode === 'add' || !id)) return;
    (async () => {
      setFetching(true);
      try {
        const res = reviewId
          ? await fetchRequestRecord(reviewId).then((rr) => { setReview(rr); return { success: true, data: mapCustomerFullDetail(rr.record as unknown as BackendCustomer) }; })
          : await fetchCustomerFullDetails(id!);
        if (res.success && res.data) {
          const c = res.data;
          setCustomerCode(c.customer_code || '');
          setLoadedIncomplete(!!c.is_incomplete);
          setCancellation(c.cancellation ?? null);
          setFirstName(c.first_name || '');
          setMiddleName(c.middle_name || '');
          setLastName(c.last_name || '');
          setCustomerPhoto(c.customer_photo_url || null);
          setEmail(c.email || '');
          setMobileCountryCode(c.mobile_country_code || '+91');
          setMobileNumber(c.mobile_number || '');
          setMobileIsWhatsapp(c.mobile_is_whatsapp || false);
          const firstSecondary = (c.secondary_numbers || [])[0];
          setSecondaryCountryCode(firstSecondary?.country_code || '+91');
          setSecondaryNumber(firstSecondary?.number || '');
          setSecondaryIsWhatsapp(firstSecondary?.is_whatsapp || false);
          setAadharNumber(c.aadhar_number || '');
          setAadharPhoto(c.aadhar_photo_url || null);
          setPancardNumber(c.pancard_number || '');
          setPancardPhoto(c.pancard_photo_url || null);
          setAddress(c.address || '');
          setDateOfBirth(c.date_of_birth || '');
          setAlternatePersonName(c.alternate_person_name || '');
          setAlternatePersonCountryCode(c.alternate_person_country_code || '+91');
          setAlternatePersonMobile(c.alternate_person_mobile || '');
          setHasJointOwner(!!c.joint_owner);
          {
            const jo = c.joint_owner;
            setJointName(jo?.first_name ?? ''); setJointMiddleName(jo?.middle_name ?? ''); setJointLastName(jo?.last_name ?? '');
            setJointCountryCode(jo?.country_code || '+91'); setJointMobile(jo?.mobile ?? ''); setJointMobileIsWhatsapp(jo?.mobile_is_whatsapp ?? false);
            setJointSecondaryCountryCode(jo?.secondary_country_code || '+91'); setJointSecondaryNumber(jo?.secondary_mobile ?? '');
            setJointSecondaryIsWhatsapp(jo?.secondary_is_whatsapp ?? false);
            setJointEmail(jo?.email ?? ''); setJointAddress(jo?.address ?? ''); setJointDob(jo?.date_of_birth ?? '');
            setJointAadhar(jo?.aadhar ?? ''); setJointPan(jo?.pan ?? '');
            setJointPhoto(jo?.photo_url ?? null); setJointAadharPhoto(jo?.aadhar_card_url ?? null); setJointPanPhoto(jo?.pan_card_url ?? null);
          }

          setCompanyName(c.company_name || '');
          setProjectName(c.project_name || '');
          setLocation(c.location || '');
          setBuildingName(c.building_name || '');
          setWingName(c.wing_name || '');
          setFloorLabel(c.floor_label || '');
          setFlatNo(c.flat_no || '');
          setUnitType(c.unit_type || 'flat');
          setShopNo(c.shop_no || '');
          loadedWithoutUnitRef.current = !c.wing_name && !c.floor_label && !c.flat_no && !c.shop_no;
          loadedPropertyRef.current = {
            projectName: c.project_name || '', buildingName: c.building_name || '', wingName: c.wing_name || '',
            floorLabel: c.floor_label || '', flatNo: c.flat_no || '', shopNo: c.shop_no || '',
          };
          setWantsParking(c.wants_parking || 'yes');
          setParkingNo(c.parking_no || '');

          setTotalCost(c.total_cost != null ? String(c.total_cost) : '');
          setBookingDate(c.booking_date || '');
          savedBookingDate.current = (c.booking_date || '').slice(0, 10);
          setBookingAmount(c.booking_amount != null ? String(c.booking_amount) : '');
          setRemainingBookingAmount(c.remaining_booking_amount != null ? String(c.remaining_booking_amount) : '');
          setRemainingBookingDate(c.remaining_booking_date || '');
          setPossessionAmount(c.possession_amount != null ? String(c.possession_amount) : '');
          setInstallmentDate(c.installment_date || '');
          loadedInstallmentDateRef.current = c.installment_date || '';
          setMonthlyEmiBeforePossession(c.monthly_emi_before_possession != null ? String(c.monthly_emi_before_possession) : '');
          setMonthlyEmiAfterPossession(c.monthly_emi_after_possession != null ? String(c.monthly_emi_after_possession) : '');
          setTotalEmiTenure(c.total_emi_tenure_months != null ? String(c.total_emi_tenure_months) : '');
          loadedEmiTenureRef.current = c.total_emi_tenure_months != null ? String(c.total_emi_tenure_months) : '';
          setBoosterAmountBeforePossession(c.booster_amount_before_possession != null ? String(c.booster_amount_before_possession) : '');
          setBoosterAmountAfterPossession(c.booster_amount_after_possession != null ? String(c.booster_amount_after_possession) : '');
          setBoosterIntervalBeforePossession(c.booster_interval_before_possession_months != null ? String(c.booster_interval_before_possession_months) : '');
          setBoosterIntervalAfterPossession(c.booster_interval_after_possession_months != null ? String(c.booster_interval_after_possession_months) : '');
          loadedPlanKeyRef.current = [c.total_cost, c.booking_amount, c.remaining_booking_amount, c.possession_amount,
            c.monthly_emi_before_possession, c.total_emi_tenure_months, c.monthly_emi_after_possession,
            c.booster_amount_before_possession, c.booster_interval_before_possession_months,
            c.booster_amount_after_possession, c.booster_interval_after_possession_months].map((v) => Number(v) || 0).join('|');

          setApplicationForm(c.application_form_url || null);
          setDeclarationForm(c.declaration_form_url || null);
          setAllotmentLetter(c.allotment_letter_url || null);

          setIsActive(c.is_active);
        } else {
          toast.error('Failed to load customer details.');
        }
      } catch (e) {
        toast.error(reviewId ? (e instanceof Error && /^This request was already/.test(e.message) ? e.message : 'This request could not be opened. It may already be approved or rejected.') : 'Failed to load customer details.');
        if (reviewId) navigate(afterReview);
      } finally {
        setFetching(false);
      }
    })();
  }, [mode, id, reviewId]);

  // ── cascading Project -> Building -> Wing -> Floor -> Flat ──────────────
  // FetchBuildingList (used for Project/Building Name options below) is a
  // LIST endpoint — its wings/floors/flats are placeholder entries sized to
  // match aggregate counts only (empty name/label/flat_no AND non-numeric
  // placeholder ids like "wing_1" on every one of them; see
  // buildingService.ts's fromListRow), never real data. Submitting those
  // placeholder ids as wing_id/floor_id/flat_id would silently save a
  // booking with no real link to any actual wing/floor/flat row. Once a
  // specific building is selected, its real detail is fetched (ViewBuilding)
  // and THAT backs the Wing/Floor/Flat option lists and the ids actually
  // submitted below — not the list row's placeholders.
  // V_24.0 — Company Name (business_company_name) is the top of the
  // cascade. Company Name options are the distinct real Companies among
  // fetched buildings; Project options are scoped to whichever company is
  // picked (same narrowing technique used on Payment Received/Approvals).
  const companyFilterOptions = useMemo(
    () => Array.from(new Set(buildings.map((b) => b.business_company_name).filter((n): n is string => !!n))),
    [buildings]
  );
  const projectNameOptions = useMemo(
    () => Array.from(new Set(
      buildings.filter((b) => !companyFilter || b.business_company_name === companyFilter).map((b) => b.project_name)
    )),
    [buildings, companyFilter]
  );
  // An existing customer's saved building/project was picked before this
  // Company-level filter existed (or the company filter simply hasn't been
  // touched yet on Edit) — auto-fill it from the already-selected building
  // the moment it can be resolved, purely so Project/Building don't end up
  // stuck disabled under a saved record. Never overwrites a value the user
  // already picked.
  useEffect(() => {
    if (companyFilter || !buildingName) return;
    const match = buildings.find((b) => b.building_name === buildingName && b.project_name === projectName);
    if (match?.business_company_name) setCompanyFilter(match.business_company_name);
  }, [buildings, buildingName, projectName, companyFilter]);
  // Changing Company clears Project/Building (and everything under it) —
  // a stale Project from a different company would otherwise silently stay
  // selected and keep scoping Building even though it's no longer visible
  // in the (now company-scoped) dropdown.
  const handleCompanyFilterChange = (v: string) => {
    setCompanyFilter(v); setProjectName(''); setBuildingName(''); setWingName(''); setFloorLabel(''); setFlatNo('');
  };
  // V_23.0 item 4 — Building Name must only populate AFTER a Project is
  // selected. This previously fell back to every building across every
  // project when projectName was empty, so the Building dropdown showed
  // (and let you pick from) the whole company's buildings regardless of
  // Project — an empty list is the correct "nothing selected yet" state,
  // matching the Wing/Floor fields right below, which are already gated
  // the same way on their own parent selection.
  const buildingsForProject = useMemo(
    () => (projectName ? buildings.filter((b) => b.project_name === projectName
      && (!companyFilter || b.business_company_name === companyFilter)) : [])
      .filter((b) => b.is_active || b.building_name === buildingName),
    [buildings, projectName, buildingName, companyFilter]
  );
  const buildingNameOptions = useMemo(() => Array.from(new Set(buildingsForProject.map((b) => b.building_name))), [buildingsForProject]);
  const selectedBuilding = useMemo(() => buildingsForProject.find((b) => b.building_name === buildingName), [buildingsForProject, buildingName]);

  // Item 1 (V_23.0) — Company Name is no longer a manually-picked field on
  // this form; it always follows the selected Building's own linked
  // company (Building Master already requires one on create — see
  // BuildingCrudPage's businessCompanyId check — and buildingService.ts's
  // list mapper already carries business_company_name on every row, so
  // this needs no extra fetch). `companyName` state itself is kept only as
  // the fallback for an existing record whose booked building can no
  // longer be resolved from the (active-only) buildings list, so a stored
  // value is never blanked out from under an old customer.
  const effectiveCompanyName = selectedBuilding?.business_company_name || companyName;

  const [buildingDetail, setBuildingDetail] = useState<Building | null>(null);
  const [loadingBuildingDetail, setLoadingBuildingDetail] = useState(false);
  useEffect(() => {
    if (!selectedBuilding) { setBuildingDetail(null); return; }
    let cancelled = false;
    setLoadingBuildingDetail(true);
    (async () => {
      try {
        const res = await ViewBuilding(selectedBuilding.id);
        if (!cancelled && res.success) setBuildingDetail(res.data);
      } catch { /* Wing/Floor/Flat just stay empty if this fails */ }
      finally { if (!cancelled) setLoadingBuildingDetail(false); }
    })();
    return () => { cancelled = true; };
  }, [selectedBuilding?.id]);

  // ── Parking No dropdown — which numbers in this building are already
  // taken by another customer, so they can be greyed out before a rep even
  // tries one. Re-fetched whenever the selected building changes; on Edit,
  // `id` is passed as exclude_id so the customer's own current slot never
  // shows up as "taken" against themselves. Purely a UI convenience — the
  // real guarantee is server-side (assertParkingAssignmentValid), so a
  // stale/failed fetch here can only ever be over-cautious, never let a
  // duplicate through.
  const [takenParkingNumbers, setTakenParkingNumbers] = useState<string[]>([]);
  useEffect(() => {
    if (!selectedBuilding) { setTakenParkingNumbers([]); return; }
    let cancelled = false;
    (async () => {
      try {
        const taken = await fetchTakenParkingNumbers(selectedBuilding.id, id);
        if (!cancelled) setTakenParkingNumbers(taken);
      } catch { /* dropdown just shows every slot as available if this fails */ }
    })();
    return () => { cancelled = true; };
  }, [selectedBuilding?.id, id]);

  // Parking No dropdown options — 1..parking_count for the selected
  // building, PLUS the customer's own currently-saved value if it doesn't
  // fall in that range. That second part matters on Edit: this field used
  // to be free text, so an existing customer may hold a value like "12A"
  // or a number outside the building's current parking_count (which can
  // itself change later in Building Master). Without this, their Edit
  // form would open with the dropdown showing no selection at all even
  // though they do have a parking slot on file — same "don't silently
  // blank out a value that was never wrong" reasoning as the Employee
  // Holidays dropdown elsewhere in this app.
  const parkingNoOptions = useMemo(() => {
    const base = buildingDetail?.parking_count
      ? Array.from({ length: buildingDetail.parking_count }, (_, i) => String(i + 1))
      : [];
    return parkingNo && !base.includes(parkingNo) ? [...base, parkingNo] : base;
  }, [buildingDetail?.parking_count, parkingNo]);

  // The selected building has no parking at all (Building Master's "Do you
  // have parking?" is No, or 0 slots) — so the Purchase Parking? Yes / No
  // radio is hidden and the booking is saved as "No". Only once that
  // building's detail has actually loaded, and never for a customer who
  // already holds a parking number on file (Edit), so an existing slot is
  // never silently wiped.
  const buildingHasNoParking = !!selectedBuilding && !loadingBuildingDetail
    && buildingDetail?.id === selectedBuilding.id
    && (!buildingDetail.has_parking || !buildingDetail.parking_count);
  const hideParking = buildingHasNoParking && parkingNo === '';
  const parkingAutoNo = useRef(false);
  useEffect(() => {
    if (isView) return;
    if (hideParking) {
      if (wantsParking !== 'no') { parkingAutoNo.current = true; setWantsParking('no'); }
    } else if (parkingAutoNo.current && selectedBuilding && !buildingHasNoParking) {
      // Moved on to a building that does have parking: put back the
      // default this form starts with, since "No" was ours, not the user's.
      parkingAutoNo.current = false;
      setWantsParking('yes');
    }
  }, [hideParking, buildingHasNoParking, wantsParking, selectedBuilding, isView]);

  const wingNameOptions = useMemo(() => (buildingDetail ? buildingDetail.wings.map((w) => w.name) : []), [buildingDetail]);
  const selectedWing = useMemo(() => buildingDetail?.wings.find((w) => w.name === wingName), [buildingDetail, wingName]);
  const floorLabelOptions = useMemo(() => (selectedWing ? selectedWing.floors.map((f) => f.label) : []), [selectedWing]);
  const selectedFloor = useMemo(() => selectedWing?.floors.find((f) => f.label === floorLabel), [selectedWing, floorLabel]);
  const flatNoOptions = useMemo(() => (selectedFloor ? selectedFloor.flats.map((fl) => fl.flat_no) : []), [selectedFloor]);
  const selectedFlat = useMemo(() => selectedFloor?.flats.find((fl) => fl.flat_no === flatNo), [selectedFloor, flatNo]);

  // ── V_22.0 item 9 — commercial shops, sibling of the wing/floor/flat tree
  // above (same buildingDetail fetch, no separate request). Only offered as
  // a choice once the selected building actually has any real shop rows. ──
  const buildingHasShops = !!buildingDetail && (buildingDetail.shops?.length ?? 0) > 0;
  const shopNoOptions = useMemo(() => (buildingDetail?.shops ?? []).map((s) => s.shop_no), [buildingDetail]);
  const selectedShop = useMemo(() => buildingDetail?.shops?.find((s) => s.shop_no === shopNo), [buildingDetail, shopNo]);
  // A building without shops can't back a 'shop' selection at all — once its
  // detail has actually loaded and confirms no shops, fall back to 'flat'.
  // Guarded on `buildingDetail` being non-null so this never fires while a
  // just-loaded Edit/View record's unitType is still waiting on the async
  // building-detail fetch to resolve.
  useEffect(() => {
    if (buildingDetail && !buildingHasShops) { setUnitType('flat'); setShopNo(''); }
  }, [buildingDetail, buildingHasShops]);

  // Item 4 (V_23.0) — Payment Details labels say "Flat" or "Shop" to match
  // what was actually selected, instead of always saying "Flat" even for a
  // shop booking. Purely a display string — the underlying field/column
  // (total_cost) is unchanged.
  const unitLabel = unitType === 'shop' ? 'Shop' : 'Flat';

  // A flat/shop already booked by ANOTHER active customer is unselectable —
  // but not by the customer this Edit screen is currently editing (their
  // own existing booking must stay selectable). `id` (route param) is only
  // set in Edit/View, so a brand-new Create always treats any booked unit
  // as someone else's, exactly as it should.
  const isBookedByOther = (bookedByCustomerId: string | null | undefined): boolean =>
    !!bookedByCustomerId && bookedByCustomerId !== id;

  // Location is informational and auto-filled from the selected Building —
  // it has no dropdown of its own in the design.
  useEffect(() => { if (selectedBuilding) setLocation(selectedBuilding.location || ''); }, [selectedBuilding]);

  const age = useMemo(() => calcAge(dateOfBirth), [dateOfBirth]);

  // ── OCR auto-fill from Aadhar/PAN photo (item 7) — client-side, open-
  // source (Tesseract.js), never auto-submits: it only pre-fills the
  // number field, which stays fully editable so the admin can correct a
  // misread before saving. ────────────────────────────────────────────────
  const [ocrRunning, setOcrRunning] = useState<'aadhar' | 'pancard' | 'jointAadhar' | 'jointPancard' | null>(null);

  const handleAadharPhotoChange = (f: File | null) => {
    setAadharPhoto(f);
    if (!(f instanceof File)) return;
    setOcrRunning('aadhar');
    readDocumentText(f).then(({ text, problem }) => {
      const number = extractAadharNumber(text);
      if (number) { setAadharNumber(number); toast.success('Aadhar number auto-filled from the document — please verify it.'); }
      else toast.info(notReadMessage('an Aadhar', f, problem));
    }).finally(() => setOcrRunning(null));
  };

  const handlePancardPhotoChange = (f: File | null) => {
    setPancardPhoto(f);
    if (!(f instanceof File)) return;
    setOcrRunning('pancard');
    readDocumentText(f).then(({ text, problem }) => {
      const number = extractPanNumber(text);
      if (number) { setPancardNumber(number); toast.success('PAN number auto-filled from the document — please verify it.'); }
      else toast.info(notReadMessage('a PAN', f, problem));
    }).finally(() => setOcrRunning(null));
  };

  // Client review — the same auto-fill for the Joint Owner's Aadhaar / PAN.
  const handleJointAadharPhotoChange = (f: File | null) => {
    setJointAadharPhoto(f);
    if (!(f instanceof File)) return;
    setOcrRunning('jointAadhar');
    readDocumentText(f).then(({ text, problem }) => {
      const number = extractAadharNumber(text);
      if (number) { setJointAadhar(number); toast.success('Joint Owner Aadhar number auto-filled from the document — please verify it.'); }
      else toast.info(notReadMessage('an Aadhar', f, problem));
    }).finally(() => setOcrRunning(null));
  };
  const handleJointPancardPhotoChange = (f: File | null) => {
    setJointPanPhoto(f);
    if (!(f instanceof File)) return;
    setOcrRunning('jointPancard');
    readDocumentText(f).then(({ text, problem }) => {
      const number = extractPanNumber(text);
      if (number) { setJointPan(number); toast.success('Joint Owner PAN number auto-filled from the document — please verify it.'); }
      else toast.info(notReadMessage('a PAN', f, problem));
    }).finally(() => setOcrRunning(null));
  };
  const jointAge = useMemo(() => calcAge(jointDob), [jointDob]);

  // Remaining Booking Amount/Date and the 4 Booster fields were hard-required
  // here even though the backend treats every one of them as optional —
  // pay_after_booking/pay_after_booking_date (CreateCustomerSchema's names
  // for the first two) are .optional().nullable(), and annual_amount/
  // annual_amount1/annual_amount_every_months/annual_amount2_every_months
  // (the 4 booster fields) are likewise optional (the interval pair even
  // carries .default(0), so omitting them just defaults to 0 server-side).
  // That mismatch unconditionally blocked Customer Creation client-side on
  // a form the backend would have happily accepted.
  // Item 7 — the booked unit is required for every NEW booking and for any
  // record that already has one, but NOT for a legacy record that arrived
  // with no unit at all and still has none. See loadedWithoutUnitRef. As
  // soon as any one of the four is filled in, the unit is being chosen and
  // every check applies again, so a half-selected unit still cannot save.
  const pickedValueInvalid = (key: string, value: string, resolved: boolean): boolean => {
    if (value.trim() === '' || resolved) return false;
    return !(mode !== 'add' && loadedPropertyRef.current && loadedPropertyRef.current[key] === value);
  };
  const unitRequired = (): boolean =>
    !loadedWithoutUnitRef.current
    || wingName.trim() !== '' || floorLabel.trim() !== '' || flatNo.trim() !== '' || shopNo.trim() !== '';

  // V_31.0 — `completion` checks are the documents / details an Incomplete
  // Customer may still be missing (the server's customerCompleteness.ts list).
  const validationChecks: { field: string; section: SectionKey; message: string; failed: () => boolean; completion?: true }[] = [
    { field: 'firstName', section: 'personal', message: 'Please enter the First Name.', failed: () => firstName.trim() === '' },
    { field: 'middleName', section: 'personal', message: 'Please enter the Middle Name.', failed: () => middleName.trim() === '' },
    { field: 'lastName', section: 'personal', message: 'Please enter the Last Name.', failed: () => lastName.trim() === '' },
    { field: 'customerPhoto', section: 'personal', message: 'Please upload the Customer Photo.', failed: () => !customerPhoto , completion: true },
    { field: 'email', section: 'personal', message: 'Please enter the Email.', failed: () => email.trim() === '' , completion: true },
    { field: 'mobileNumber', section: 'personal', message: 'Please enter the Mobile Number.', failed: () => mobileNumber.trim() === '' },
    { field: 'mobileNumber', section: 'personal', message: phoneNumberError(mobileCountryCode, mobileNumber), failed: () => !!phoneNumberError(mobileCountryCode, mobileNumber) },
    { field: 'secondaryNumber', section: 'personal', message: phoneNumberError(secondaryCountryCode, secondaryNumber), failed: () => !!phoneNumberError(secondaryCountryCode, secondaryNumber) },
    { field: 'alternatePersonMobile', section: 'personal', message: phoneNumberError(alternatePersonCountryCode, alternatePersonMobile), failed: () => !!phoneNumberError(alternatePersonCountryCode, alternatePersonMobile) },
    { field: 'aadharPhoto', section: 'personal', message: 'Please upload the Aadhar Card.', failed: () => !aadharPhoto , completion: true },
    { field: 'aadharNumber', section: 'personal', message: 'Please enter the Aadhaar number.', failed: () => aadharNumber.trim() === '', completion: true },
    { field: 'aadharNumber', section: 'personal', message: aadhaarError(aadharNumber), failed: () => !!aadhaarError(aadharNumber) },
    { field: 'pancardPhoto', section: 'personal', message: 'Please upload the PAN Card.', failed: () => !pancardPhoto , completion: true },
    { field: 'pancardNumber', section: 'personal', message: panError(pancardNumber), failed: () => !!panError(pancardNumber) },
    // Client review — a Joint Owner: the same checks as the Primary Owner's
    // (the `completion` ones may wait for an Incomplete Customer).
    { field: 'jointName', section: 'personal', message: 'Please enter the Joint Owner First Name (or untick Add Joint Owner).', failed: () => hasJointOwner && jointName.trim() === '' },
    { field: 'jointMiddleName', section: 'personal', message: 'Please enter the Joint Owner Middle Name.', failed: () => hasJointOwner && jointMiddleName.trim() === '' },
    { field: 'jointLastName', section: 'personal', message: 'Please enter the Joint Owner Last Name.', failed: () => hasJointOwner && jointLastName.trim() === '' },
    { field: 'jointPhoto', section: 'personal', message: 'Please upload the Joint Owner Photo.', failed: () => hasJointOwner && !jointPhoto, completion: true },
    { field: 'jointEmail', section: 'personal', message: 'Please enter the Joint Owner Email.', failed: () => hasJointOwner && jointEmail.trim() === '', completion: true },
    { field: 'jointEmail', section: 'personal', message: 'Please enter a valid Joint Owner email.', failed: () => hasJointOwner && jointEmail.trim() !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(jointEmail.trim()) },
    { field: 'jointMobile', section: 'personal', message: 'Please enter the Joint Owner Mobile Number.', failed: () => hasJointOwner && jointMobile.trim() === '' },
    { field: 'jointMobile', section: 'personal', message: phoneNumberError(jointCountryCode, jointMobile), failed: () => hasJointOwner && !!phoneNumberError(jointCountryCode, jointMobile) },
    { field: 'jointSecondaryNumber', section: 'personal', message: phoneNumberError(jointSecondaryCountryCode, jointSecondaryNumber), failed: () => hasJointOwner && !!phoneNumberError(jointSecondaryCountryCode, jointSecondaryNumber) },
    { field: 'jointAddress', section: 'personal', message: 'Please enter the Joint Owner Address.', failed: () => hasJointOwner && jointAddress.trim() === '', completion: true },
    { field: 'jointAadharPhoto', section: 'personal', message: 'Please upload the Joint Owner Aadhar Card.', failed: () => hasJointOwner && !jointAadharPhoto, completion: true },
    { field: 'jointPanPhoto', section: 'personal', message: 'Please upload the Joint Owner PAN Card.', failed: () => hasJointOwner && !jointPanPhoto, completion: true },
    { field: 'jointDob', section: 'personal', message: 'Please select the Joint Owner Date of Birth.', failed: () => hasJointOwner && jointDob === '', completion: true },
    { field: 'jointAadhar', section: 'personal', message: 'Please enter the Joint Owner Aadhaar number.', failed: () => hasJointOwner && jointAadhar.trim() === '', completion: true },
    { field: 'jointAadhar', section: 'personal', message: 'Joint Owner Aadhaar number must be exactly 12 digits.', failed: () => hasJointOwner && jointAadhar !== '' && !/^\d{12}$/.test(jointAadhar) },
    { field: 'jointPan', section: 'personal', message: panError(jointPan), failed: () => hasJointOwner && !!panError(jointPan) },
    { field: 'address', section: 'personal', message: 'Please enter the Address.', failed: () => address.trim() === '' , completion: true },
    { field: 'dateOfBirth', section: 'personal', message: 'Please select the Date of Birth.', failed: () => dateOfBirth === '' , completion: true },
    { field: 'projectName', section: 'property', message: 'Please select the Project Name.', failed: () => projectName.trim() === '' },
    // The booked unit itself was never validated on this form — Building,
    // Wing, Floor, Flat No and Shop No could all be left blank and the
    // customer still saved, producing a booking attached to no property at
    // all (and an empty Building Details column on the list). Each is now
    // required, with the flat-side and shop-side checks gated on unitType
    // so only the fields actually on screen can block the save.
    { field: 'buildingName', section: 'property', message: 'Please select the Building Name.', failed: () => buildingName.trim() === '' },
    { field: 'wingName', section: 'property', message: 'Please select the Wing.', failed: () => unitRequired() && unitType === 'flat' && wingName.trim() === '' },
    { field: 'floorLabel', section: 'property', message: 'Please select the Floor.', failed: () => unitRequired() && unitType === 'flat' && floorLabel.trim() === '' },
    { field: 'flatNo', section: 'property', message: 'Please select the Flat No.', failed: () => unitRequired() && unitType === 'flat' && flatNo.trim() === '' },
    { field: 'shopNo', section: 'property', message: 'Please select the Shop No.', failed: () => unitRequired() && unitType === 'shop' && shopNo.trim() === '' },
    // Typing in a property dropdown sets its text without picking an
    // option; the save then sent no building / flat id and the customer was
    // created with no property at all. Each value must now be one from its
    // list (unless it is the record's own unchanged saved value).
    { field: 'companyFilter', section: 'property', message: 'Please select the Company from the list.', failed: () => companyFilter.trim() !== '' && !companyFilterOptions.includes(companyFilter) },
    { field: 'projectName', section: 'property', message: 'Please select the Project Name from the list.', failed: () => pickedValueInvalid('projectName', projectName, projectNameOptions.includes(projectName)) },
    { field: 'buildingName', section: 'property', message: 'Please select the Building Name from the list.', failed: () => pickedValueInvalid('buildingName', buildingName, !!selectedBuilding) },
    { field: 'wingName', section: 'property', message: 'Please select the Wing from the list.', failed: () => unitType === 'flat' && pickedValueInvalid('wingName', wingName, !!selectedWing) },
    { field: 'floorLabel', section: 'property', message: 'Please select the Floor from the list.', failed: () => unitType === 'flat' && pickedValueInvalid('floorLabel', floorLabel, !!selectedFloor) },
    { field: 'flatNo', section: 'property', message: 'Please select the Flat No from the list.', failed: () => unitType === 'flat' && pickedValueInvalid('flatNo', flatNo, !!selectedFlat) },
    { field: 'shopNo', section: 'property', message: 'Please select the Shop No from the list.', failed: () => unitType === 'shop' && pickedValueInvalid('shopNo', shopNo, !!selectedShop) },
    { field: 'parkingNo', section: 'property', message: 'Please enter the Parking No.', failed: () => wantsParking === 'yes' && parkingNo.trim() === '' },
    { field: 'totalCost', section: 'payment', message: 'Please enter the Total Cost.', failed: () => totalCost.trim() === '' },
    {
      field: 'totalCost', section: 'payment', message: planMismatchMessage,
      failed: () => totalCost.trim() !== '' && planCheck.cost > 0 && planCheck.diff !== 0 && planMustMatch,
    },
    // Client review — an EMI is paid: the Total Before Possession must not go down.
    { field: 'possessionAmount', section: 'payment', message: beforePossession?.message ? `Total Before Possession must stay at least ₹${Math.round(beforePossession.current_total_a).toLocaleString('en-IN')} (₹${Math.round(beforePossession.short_by).toLocaleString('en-IN')} short). Increase the Booster Before or the Possession Amount, or change the EMI months.` : '', failed: () => !!beforePossession?.message },
    { field: 'bookingDate', section: 'payment', message: 'Please select the Booking Date.', failed: () => bookingDate === '' },
    { field: 'bookingDate', section: 'payment', message: 'Booking Date cannot be in the future.',
      failed: () => bookingDate !== '' && bookingDate.slice(0, 10) > serverTodayYmd() && bookingDate.slice(0, 10) !== savedBookingDate.current },
    { field: 'bookingAmount', section: 'payment', message: 'Please enter the Booking Amount.', failed: () => bookingAmount.trim() === '' },
    // V_30.0 — client-reported bug: Remaining Booking Date had no required
    // check, so an amount keyed in without a date silently created a
    // schedule row with no due date at all — generateCustomerSchedule skips
    // dating a row it has no date for, so it never shows on Payment Due,
    // with no way to notice until the client goes looking for it. Only
    // required once a non-zero amount is actually entered (a genuine ₹0/
    // blank Remaining Booking Amount still needs no date, same as before).
    {
      field: 'remainingBookingDate', section: 'payment', message: 'Please select the Remaining Booking Date — it is required whenever a Remaining Booking Amount is entered.',
      failed: () => Number(remainingBookingAmount) > 0 && remainingBookingDate.trim() === '',
    },
    { field: 'possessionAmount', section: 'payment', message: 'Please enter the Possession Amount.', failed: () => possessionAmount.trim() === '' },
    { field: 'installmentDate', section: 'payment', message: 'Please select the Payment Date.', failed: () => installmentDate === '' },
    {
      field: 'installmentDate', section: 'payment',
      message: `The Payment Date must be on or before the ${MAX_INSTALLMENT_DAY_OF_MONTH}th of the month.`,
      failed: () => installmentDate !== '' && dayOfMonth(installmentDate) > MAX_INSTALLMENT_DAY_OF_MONTH
        && installmentDate !== loadedInstallmentDateRef.current,
    },
    { field: 'monthlyEmiBeforePossession', section: 'payment', message: 'Please enter the Monthly EMI Before.', failed: () => monthlyEmiBeforePossession.trim() === '' },
    { field: 'monthlyEmiAfterPossession', section: 'payment', message: 'Please enter the Monthly EMI After.', failed: () => monthlyEmiAfterPossession.trim() === '' },
    { field: 'totalEmiTenure', section: 'payment', message: 'Please enter the Total EMI Tenure.', failed: () => totalEmiTenure.trim() === '' },
    {
      field: 'totalEmiTenure', section: 'payment',
      message: `Total EMI Tenure cannot be more than ${MAX_EMI_TENURE_MONTHS} months.`,
      failed: () => totalEmiTenure.trim() !== '' && Number(totalEmiTenure) > MAX_EMI_TENURE_MONTHS
        && totalEmiTenure.trim() !== loadedEmiTenureRef.current.trim(),
    },
    { field: 'applicationForm', section: 'documents', message: 'Please upload the Application Form.', failed: () => !applicationForm , completion: true },
    { field: 'declarationForm', section: 'documents', message: 'Please upload the Declaration Form.', failed: () => !declarationForm , completion: true },
    { field: 'allotmentLetter', section: 'documents', message: 'Please upload the Allotment Letter.', failed: () => !allotmentLetter , completion: true },
  ];

  const getFirstInvalid = () => validationChecks.find((c) => c.failed()) ?? null;
  const isFormValid = getFirstInvalid() === null;
  // Global validation error summary — validationChecks above already
  // re-evaluates every field fresh on every render (each `failed()` reads
  // live component state), so activeErrors is automatically just "whatever
  // is still wrong right now": a field fixed since the last submit attempt
  // simply stops appearing here and in its own inline message on the very
  // next render, with no separate "clear this error" bookkeeping needed.
  // Gated on submitAttempted so an untouched fresh form doesn't open with
  // every required field already flagged red.
  const [submitAttempted, setSubmitAttempted] = useState(false);
  // V_31.0 — the customer being edited is still an Incomplete Customer.
  const [loadedIncomplete, setLoadedIncomplete] = useState(false);
  const activeErrors = submitAttempted ? validationChecks.filter((c) => c.failed()) : [];
  const errorFor = (field: string): string | undefined =>
    submitAttempted ? validationChecks.find((c) => c.field === field && c.failed())?.message : undefined;

  const revealInvalidField = (field: string, section: SectionKey) => {
    setOpenSections((prev) => ({ ...prev, [section]: true }));
    setTimeout(() => {
      const el = fieldRefs.current[field] ?? sectionRefs.current[section];
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.querySelector<HTMLElement>('input, select, button, textarea')?.focus();
    }, 60);
  };

  const handlePreview = async () => { if (await blockedByBeforePossession()) return; setPreviewOpen(true); };

  // ── V_25.0 — Save as Draft (Add only). Keeps the half-filled form aside
  // with no validation, no Customer ID, no flat booking and no approval;
  // ?draft=<id> resumes it and Create submits it through the normal flow.
  const [searchParams, setSearchParams] = useSearchParams();
  const [draftId, setDraftId] = useState<number | null>(() => {
    const d = Number(searchParams.get('draft'));
    return mode === 'add' && Number.isInteger(d) && d > 0 ? d : null;
  });
  const [savingDraft, setSavingDraft] = useState(false);
  // Every text/choice field of the form, by name — what a draft stores.
  const draftFields: Record<string, [unknown, (v: never) => void]> = {
    firstName: [firstName, setFirstName], middleName: [middleName, setMiddleName], lastName: [lastName, setLastName],
    email: [email, setEmail], mobileCountryCode: [mobileCountryCode, setMobileCountryCode], mobileNumber: [mobileNumber, setMobileNumber],
    mobileIsWhatsapp: [mobileIsWhatsapp, setMobileIsWhatsapp], secondaryCountryCode: [secondaryCountryCode, setSecondaryCountryCode],
    secondaryNumber: [secondaryNumber, setSecondaryNumber], secondaryIsWhatsapp: [secondaryIsWhatsapp, setSecondaryIsWhatsapp],
    aadharNumber: [aadharNumber, setAadharNumber], pancardNumber: [pancardNumber, setPancardNumber], address: [address, setAddress],
    dateOfBirth: [dateOfBirth, setDateOfBirth], alternatePersonName: [alternatePersonName, setAlternatePersonName],
    alternatePersonCountryCode: [alternatePersonCountryCode, setAlternatePersonCountryCode], alternatePersonMobile: [alternatePersonMobile, setAlternatePersonMobile],
    hasJointOwner: [hasJointOwner, setHasJointOwner], jointName: [jointName, setJointName], jointCountryCode: [jointCountryCode, setJointCountryCode],
    jointMobile: [jointMobile, setJointMobile], jointEmail: [jointEmail, setJointEmail], jointAadhar: [jointAadhar, setJointAadhar], jointPan: [jointPan, setJointPan],
    jointMiddleName: [jointMiddleName, setJointMiddleName], jointLastName: [jointLastName, setJointLastName],
    jointMobileIsWhatsapp: [jointMobileIsWhatsapp, setJointMobileIsWhatsapp], jointSecondaryCountryCode: [jointSecondaryCountryCode, setJointSecondaryCountryCode],
    jointSecondaryNumber: [jointSecondaryNumber, setJointSecondaryNumber], jointSecondaryIsWhatsapp: [jointSecondaryIsWhatsapp, setJointSecondaryIsWhatsapp],
    jointAddress: [jointAddress, setJointAddress], jointDob: [jointDob, setJointDob],
    companyName: [companyName, setCompanyName], companyFilter: [companyFilter, setCompanyFilter], projectName: [projectName, setProjectName],
    location: [location, setLocation], buildingName: [buildingName, setBuildingName], wingName: [wingName, setWingName],
    floorLabel: [floorLabel, setFloorLabel], flatNo: [flatNo, setFlatNo], unitType: [unitType, setUnitType], shopNo: [shopNo, setShopNo],
    wantsParking: [wantsParking, setWantsParking], parkingNo: [parkingNo, setParkingNo],
    totalCost: [totalCost, setTotalCost], bookingDate: [bookingDate, setBookingDate], bookingAmount: [bookingAmount, setBookingAmount],
    remainingBookingAmount: [remainingBookingAmount, setRemainingBookingAmount], remainingBookingDate: [remainingBookingDate, setRemainingBookingDate],
    possessionAmount: [possessionAmount, setPossessionAmount], installmentDate: [installmentDate, setInstallmentDate],
    monthlyEmiBeforePossession: [monthlyEmiBeforePossession, setMonthlyEmiBeforePossession],
    monthlyEmiAfterPossession: [monthlyEmiAfterPossession, setMonthlyEmiAfterPossession], totalEmiTenure: [totalEmiTenure, setTotalEmiTenure],
    boosterAmountBeforePossession: [boosterAmountBeforePossession, setBoosterAmountBeforePossession],
    boosterAmountAfterPossession: [boosterAmountAfterPossession, setBoosterAmountAfterPossession],
    boosterIntervalBeforePossession: [boosterIntervalBeforePossession, setBoosterIntervalBeforePossession],
    boosterIntervalAfterPossession: [boosterIntervalAfterPossession, setBoosterIntervalAfterPossession],
    isActive: [isActive, setIsActive],
  };
  // Upload fields: form state ↔ the backend's upload field name.
  const draftFileFields: [string, FileValue, (v: FileValue) => void][] = [
    ['customer_image', customerPhoto, setCustomerPhoto], ['aadhar_card', aadharPhoto, setAadharPhoto],
    ['pan_card', pancardPhoto, setPancardPhoto], ['application_form', applicationForm, setApplicationForm],
    ['declaration_form', declarationForm, setDeclarationForm], ['allotment_letter', allotmentLetter, setAllotmentLetter],
    ['joint_owner_image', jointPhoto, setJointPhoto], ['joint_owner_aadhar_card', jointAadharPhoto, setJointAadharPhoto],
    ['joint_owner_pan_card', jointPanPhoto, setJointPanPhoto],
  ];
  const applyDraftFiles = (files: Record<string, string>) => {
    for (const [field, , setter] of draftFileFields) if (files[field]) setter(files[field]);
  };

  useEffect(() => {
    if (mode !== 'add' || draftId == null) return;
    let alive = true;
    fetchDraft('customer', draftId).then((d) => {
      if (!alive) return;
      for (const [key, value] of Object.entries(d.data)) {
        const entry = draftFields[key];
        if (entry && value !== undefined) entry[1](value as never);
      }
      applyDraftFiles(d.files);
    }).catch(() => {
      toast.error('This draft could not be opened. It may have been submitted or deleted.');
      setDraftId(null);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // No validation on purpose — any partial form can be kept as a draft.
  const handleSaveDraft = async () => {
    setSavingDraft(true);
    try {
      const title = [firstName, middleName, lastName].map((x) => x.trim()).filter(Boolean).join(' ')
        || mobileNumber.trim() || email.trim() || 'Untitled customer';
      const data = Object.fromEntries(Object.entries(draftFields).map(([k, [v]]) => [k, v]));
      const picked = draftFileFields.filter(([, v]) => v instanceof File).map(([field, v]) => [field, v as File] as [string, File]);
      const saved = await saveDraft('customer', draftId, title, data, picked);
      setDraftId(saved.id);
      applyDraftFiles(saved.files); // uploaded now — shown as stored files
      setSearchParams({ draft: String(saved.id) }, { replace: true });
      toast.success('Saved as draft. Resume it any time from Customer Details → Drafts.');
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to save the draft.');
    } finally {
      setSavingDraft(false);
    }
  };

  // V_29.0 (F1) — a change to an existing customer is approved exactly as sent.
  const handleApproveAsSent = async () => {
    if (!reviewId) return;
    setSaving(true);
    try {
      await approveChangeRequest(reviewId);
      showAlert.approved('The customer changes were approved.');
      navigate(afterReview);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to approve the request.');
    } finally {
      setSaving(false);
    }
  };

  const handleRejectReview = async () => {
    if (!reviewId) return;
    const { isConfirmed, note } = await showAlert.confirmWithNote('Reject this request? Nothing is saved; the employee sees your note on My Requests.',
      'Reject Request?', 'Reject', 'Reason for the employee (optional)');
    if (!isConfirmed) return;
    try {
      await rejectChangeRequest(reviewId, note || undefined);
      toast.success('Request rejected.');
      navigate(afterReview);
    } catch (e: any) { toast.error(e?.response?.data?.message || 'Failed to reject the request.'); }
  };

  // Client review — EMI already paid and the change lowers the Total Before
  // Possession: Update and both Preview buttons stop here with a popup
  // (asked afresh, not the last answer). If the check cannot be reached the
  // server still refuses the save.
  const blockedByBeforePossession = async (): Promise<boolean> => {
    if (mode !== 'edit' || !id || loadedPlanKeyRef.current === null) return false;
    const check = await checkSchemeChange(id, schemePlan()).catch(() => null);
    setBeforePossession(check);
    if (!check?.message) return false;
    setSubmitAttempted(true);
    revealInvalidField('possessionAmount', 'payment');
    await showAlert.error(check.message, `Total Before Possession must stay at least ₹${Math.round(check.current_total_a).toLocaleString('en-IN')}`);
    return true;
  };

  const handleSubmit = async () => {
    if (reviewId && !review) return;
    setSubmitAttempted(true);
    if (await blockedByBeforePossession()) return;
    const invalid = validationChecks.find((c) => !c.completion && c.failed()) ?? null;
    if (invalid) {
      revealInvalidField(invalid.field, invalid.section);
      return;
    }
    // V_31.0 — documents / details still missing: a new customer (or one
    // already Incomplete) may be saved as an Incomplete Customer, after
    // confirming. A complete customer's edit still needs everything.
    const missing = validationChecks.filter((c) => c.completion && c.failed());
    let saveIncomplete = false;
    if (missing.length > 0) {
      if (!(mode === 'add' || loadedIncomplete)) { revealInvalidField(missing[0].field, missing[0].section); return; }
      const answer = await showAlert.confirmWithList(
        mode === 'add'
          ? 'These documents / details are not added yet. Do you want to create this as an Incomplete Customer? Payments and receipts can be recorded; the customer gets their login once everything is added.'
          : 'These documents / details are still missing. Save the changes and keep this an Incomplete Customer?',
        mode === 'add' ? 'Create Incomplete Customer?' : 'Still Incomplete',
        missing.map((m) => m.message.replace(/^Please (upload|enter|select) the /, '').replace(/\.$/, '')),
        { confirm: mode === 'add' ? 'Yes, create Incomplete' : 'Yes, save', cancel: 'No, add them now', reverse: true },
      );
      if (!answer.isConfirmed) { revealInvalidField(missing[0].field, missing[0].section); return; }
      saveIncomplete = true;
    }
    // Item 1 (V_23.0): Payment Date must be strictly AFTER Booking
    // Date (not merely "not before" — same-day is now also rejected).
    // Plus the same "paid after booking" reasoning applied to Remaining
    // Booking Date. Backend re-checks both as the source of truth (see
    // customer.service.ts's assertDatesValid); this is just instant
    // feedback without a round trip.
    if (installmentDate && bookingDate && installmentDate <= bookingDate) {
      toast.error('Payment Date must be after the Booking Date.');
      return;
    }
    if (remainingBookingDate && bookingDate && remainingBookingDate < bookingDate) {
      toast.error('Remaining Booking Date cannot be before the Booking Date.');
      return;
    }
    // Item 18: possible-duplicate warn-but-allow popup — Create only (an
    // existing customer editing their own record isn't a "duplicate" of
    // themselves). The admin can still confirm and proceed — this is a
    // warning, not a hard block, since a genuine second booking for the
    // same customer is expected to share their mobile/email.
    if (mode === 'add') {
      try {
        const matches = await checkDuplicateCustomerContacts(mobileNumber.trim(), email.trim());
        if (matches.length > 0) {
          const result = await showAlert.confirmWithList(
            'A customer with this mobile number or email already exists. If this is a genuine second booking for the same customer, you can continue.',
            'Possible Duplicate Customer',
            matches.map((m) => `${m.name || 'Unnamed'} (${m.customer_code})${m.mobile_number ? ` — ${m.mobile_number}` : ''}${m.email ? ` — ${m.email}` : ''}`)
          );
          if (!result.isConfirmed) return;
        }
      } catch { /* lookup failure shouldn't block create — fall through */ }
    }

    setSaving(true);
    try {
      // V_23.0 item 6.2 — shrink the images BEFORE building the request.
      // Saving posts up to six files at once and nothing used to reduce
      // them, so a phone camera's own 3-5 MB JPEGs went up byte for byte;
      // that upload, not any query, is what left Save spinning for up to a
      // minute. compressImageFile returns the ORIGINAL file for a PDF, for
      // an already-small image, or on any failure, so this can only ever
      // make the request smaller — never block a save.
      const [
        customerPhotoToSend, aadharPhotoToSend, pancardPhotoToSend,
        applicationFormToSend, declarationFormToSend, allotmentLetterToSend,
        jointPhotoToSend, jointAadharPhotoToSend, jointPanPhotoToSend,
      ] = await Promise.all([
        customerPhoto instanceof File ? compressImageFile(customerPhoto) : Promise.resolve(customerPhoto),
        aadharPhoto instanceof File ? compressImageFile(aadharPhoto) : Promise.resolve(aadharPhoto),
        pancardPhoto instanceof File ? compressImageFile(pancardPhoto) : Promise.resolve(pancardPhoto),
        applicationForm instanceof File ? compressImageFile(applicationForm) : Promise.resolve(applicationForm),
        declarationForm instanceof File ? compressImageFile(declarationForm) : Promise.resolve(declarationForm),
        allotmentLetter instanceof File ? compressImageFile(allotmentLetter) : Promise.resolve(allotmentLetter),
        hasJointOwner && jointPhoto instanceof File ? compressImageFile(jointPhoto) : Promise.resolve(null),
        hasJointOwner && jointAadharPhoto instanceof File ? compressImageFile(jointAadharPhoto) : Promise.resolve(null),
        hasJointOwner && jointPanPhoto instanceof File ? compressImageFile(jointPanPhoto) : Promise.resolve(null),
      ]);

      const formData = new FormData();

      // Personal Details
      formData.append('first_name', firstName.trim());
      formData.append('middle_name', middleName.trim());
      formData.append('last_name', lastName.trim());
      if (customerPhotoToSend instanceof File) formData.append('customer_photo', customerPhotoToSend);
      formData.append('email', email.trim());
      formData.append('mobile_country_code', mobileCountryCode);
      formData.append('mobile_number', mobileNumber.trim());
      formData.append('mobile_is_whatsapp', String(mobileIsWhatsapp));
      formData.append('secondary_numbers', JSON.stringify(
        secondaryNumber.trim()
          ? [{ country_code: secondaryCountryCode, number: secondaryNumber.trim(), is_whatsapp: secondaryIsWhatsapp }]
          : []
      ));
      formData.append('aadhar_number', aadharNumber.trim());
      if (aadharPhotoToSend instanceof File) formData.append('aadhar_photo', aadharPhotoToSend);
      formData.append('pancard_number', pancardNumber.trim());
      if (pancardPhotoToSend instanceof File) formData.append('pancard_photo', pancardPhotoToSend);
      formData.append('address', address.trim());
      formData.append('date_of_birth', dateOfBirth);
      formData.append('alternate_person_name', alternatePersonName.trim());
      formData.append('alternate_person_country_code', alternatePersonCountryCode);
      formData.append('alternate_person_mobile', alternatePersonMobile.trim());
      // Joint Owner — sent empty when there is none, which clears it on edit.
      formData.append('joint_owner_name', hasJointOwner ? jointName.trim() : '');
      formData.append('joint_owner_country_code', hasJointOwner ? jointCountryCode : '');
      formData.append('joint_owner_mobile', hasJointOwner ? jointMobile.trim() : '');
      formData.append('joint_owner_email', hasJointOwner ? jointEmail.trim() : '');
      formData.append('joint_owner_aadhar', hasJointOwner ? jointAadhar.trim() : '');
      formData.append('joint_owner_pan', hasJointOwner ? jointPan.trim() : '');
      formData.append('joint_owner_middle_name', hasJointOwner ? jointMiddleName.trim() : '');
      formData.append('joint_owner_last_name', hasJointOwner ? jointLastName.trim() : '');
      formData.append('joint_owner_mobile_is_whatsapp', String(hasJointOwner && jointMobileIsWhatsapp));
      formData.append('joint_owner_secondary_country_code', hasJointOwner && jointSecondaryNumber.trim() ? jointSecondaryCountryCode : '');
      formData.append('joint_owner_secondary_mobile', hasJointOwner ? jointSecondaryNumber.trim() : '');
      formData.append('joint_owner_secondary_is_whatsapp', String(hasJointOwner && !!jointSecondaryNumber.trim() && jointSecondaryIsWhatsapp));
      formData.append('joint_owner_address', hasJointOwner ? jointAddress.trim() : '');
      formData.append('joint_owner_dob', hasJointOwner ? jointDob : '');
      if (jointPhotoToSend instanceof File) formData.append('joint_owner_image', jointPhotoToSend);
      if (jointAadharPhotoToSend instanceof File) formData.append('joint_owner_aadhar_card', jointAadharPhotoToSend);
      if (jointPanPhotoToSend instanceof File) formData.append('joint_owner_pan_card', jointPanPhotoToSend);

      // Property Booking Details
      formData.append('company_name', effectiveCompanyName.trim());
      formData.append('project_name', projectName.trim());
      formData.append('location', location.trim());
      // building_id/wing_id/flat_id are genuinely optional (Building/Wing/
      // Flat No have no required-marker on this form) — CreateCustomerSchema's
      // optionalId is z.coerce.number().positive().optional(), which only
      // skips validation when the KEY IS ABSENT. Appending '' for a
      // not-yet-selected id used to send the key anyway, which z.coerce
      // turns into 0 and ".positive()" then rejects with a 400 on every
      // submission that didn't pick a Building/Wing/Flat No.
      if (selectedBuilding?.id) formData.append('building_id', selectedBuilding.id);
      formData.append('building_name', selectedBuilding?.building_name || buildingName.trim());
      // V_22.0 item 9 — tells the backend which side (flat vs shop) to keep
      // and which to null out; see CreateCustomerSchema's unit_type comment.
      formData.append('unit_type', unitType);
      // wing/floor/flat and shop are mutually exclusive:
      // only the fields for whichever unitType is currently selected are
      // sent, so switching from a previously-saved flat to a shop (or vice
      // versa) on Edit actually clears the other side server-side instead
      // of leaving a stale flat_id AND a new shop_id both set.
      if (unitType === 'flat') {
        if (selectedWing?.id) formData.append('wing_id', selectedWing.id);
        formData.append('wing_name', selectedWing?.name || wingName.trim());
        formData.append('floor_id', selectedFloor?.id || '');
        formData.append('floor_label', selectedFloor?.label || floorLabel.trim());
        if (selectedFlat?.id) formData.append('flat_id', selectedFlat.id);
        formData.append('flat_no', selectedFlat?.flat_no || flatNo.trim());
        formData.append('flat_type', selectedFlat?.flat_type || '');
        formData.append('area_sqft', selectedFlat?.area_sqft != null ? String(selectedFlat.area_sqft) : '');
      } else {
        if (selectedShop?.id) formData.append('shop_id', selectedShop.id);
        formData.append('shop_no', selectedShop?.shop_no || shopNo.trim());
        formData.append('shop_area', selectedShop?.area_sqft != null ? String(selectedShop.area_sqft) : '');
      }
      formData.append('wants_parking', wantsParking);
      formData.append('parking_no', wantsParking === 'yes' ? parkingNo.trim() : '');

      // Payment Details
      formData.append('total_cost', totalCost);
      formData.append('booking_date', bookingDate);
      formData.append('booking_amount', bookingAmount);
      formData.append('remaining_booking_amount', remainingBookingAmount);
      formData.append('remaining_booking_date', remainingBookingDate);
      formData.append('possession_amount', possessionAmount);
      formData.append('installment_date', installmentDate);
      formData.append('monthly_emi_before_possession', monthlyEmiBeforePossession);
      formData.append('monthly_emi_after_possession', monthlyEmiAfterPossession);
      formData.append('total_emi_tenure_months', totalEmiTenure);
      formData.append('booster_amount_before_possession', boosterAmountBeforePossession);
      formData.append('booster_amount_after_possession', boosterAmountAfterPossession);
      formData.append('booster_interval_before_possession_months', boosterIntervalBeforePossession);
      formData.append('booster_interval_after_possession_months', boosterIntervalAfterPossession);

      // Document Upload
      if (applicationFormToSend instanceof File) formData.append('application_form', applicationFormToSend);
      if (declarationFormToSend instanceof File) formData.append('declaration_form', declarationFormToSend);
      if (allotmentLetterToSend instanceof File) formData.append('allotment_letter', allotmentLetterToSend);

      formData.append('is_active', String(isActive));
      if (saveIncomplete && mode === 'add') formData.append('create_incomplete', 'true');

      if (reviewId) {
        // V_26.0 — this save approves the employee's request (with any changes made here).
        if (mode === 'edit' && id) await updateCustomerWithDetails(id, formData, reviewId);
        else await createCustomerWithDetails(formData, null, reviewId);
        showAlert.approved(mode === 'edit' ? 'The customer changes were approved.' : 'The new customer was approved and added.');
        navigate(afterReview);
        return;
      }
      if (mode === 'edit' && id) {
        const res = await updateCustomerWithDetails(id, formData);
        if (res.pending) showAlert.pendingApproval('The customer changes were saved successfully.');
        else toast.success('Customer Updated Successfully');
      } else {
        const res = await createCustomerWithDetails(formData, draftId);
        if (res.pending) showAlert.pendingApproval('The customer was created successfully.');
        else toast.success('Customer Created Successfully');
      }
      navigate(paths.customerDetails);
    } catch (e: any) {
      const backendErrors = e?.response?.data?.errors as { field: string; message: string }[] | undefined;
      const detail = backendErrors?.length
        ? backendErrors.map((er) => `${er.field}: ${er.message}`).join('; ')
        : e?.response?.data?.message;
      toast.error(detail || (mode === 'edit' ? 'Failed to update customer.' : 'Failed to create customer.'));
      // Item 8: a server-side (Zod) rejection reuses the SAME accordion
      // auto-expand-and-scroll mechanism client-side validation already
      // has above, instead of leaving the user to hunt for the offending
      // field themselves after a toast-only error. Backend field names are
      // this schema's own snake_case column names; this page's own
      // validationChecks key everything by camelCase, so the mapping is a
      // plain snake_case->camelCase conversion (true for every field here
      // except `name`, aliased below) rather than a hand-maintained table
      // per field — new fields need no update here as long as they follow
      // that same naming convention.
      if (backendErrors?.length) {
        const FIELD_ALIASES: Record<string, string> = { name: 'firstName' };
        const toFrontendField = (f: string) => FIELD_ALIASES[f] ?? f.replace(/_([a-z])/g, (_m, c) => c.toUpperCase());
        for (const er of backendErrors) {
          const frontendField = toFrontendField(er.field);
          const match = validationChecks.find((c) => c.field === frontendField);
          if (match) { revealInvalidField(match.field, match.section); break; }
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const fieldClass = fieldClassName(isView);

  if (fetching) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: 300, color: t.textSecondary, fontFamily: t.fontFamily }}>
        Loading customer details...
      </div>
    );
  }

  // ── CSS custom properties for CustomerDetails.css — set once here from
  // this page's own theme values, consumed by the cust-* classes used
  // throughout this page's form fields/labels/footer below. Also spreads
  // in the appearance system's shared vars (--master-accent etc.) so
  // .cust-btn-primary's gradient — previously a static #4338ca/#4f46e5
  // literal that happens to equal the Existing appearance's own accent/
  // accentFocus — responds to appearance switching like every other
  // primary CTA, with zero change to today's Existing/Current look. ────
  const cssVars = {
    ...appearanceCssVars,
    '--cust-field-bg': t.inputBg, '--cust-field-border': t.inputBorder, '--cust-field-text': t.inputText,
    '--cust-inset-bg': t.insetBg, '--cust-text-primary': t.textPrimary, '--cust-text-secondary': t.textSecondary,
    '--cust-surface-bg': t.surfaceBg, '--cust-surface-border': t.surfaceBorder, '--cust-divider': t.divider,
  } as React.CSSProperties;

  // ── View Customer — read-only "ID card" layout (item 14): 4 professional
  // info boxes (Personal/Customer Details, Property Booking Details,
  // Payment Details, Uploaded Documents) with label-over-value cells,
  // instead of the same editable-looking form with every field disabled.
  // Same visual language as View Employee (ViewValue + real doc previews). ──
  if (isView || readOnlyReview) {
    const fullName = [firstName, middleName, lastName].filter(Boolean).join(' ');
    return (
      <div className="cust-crud-page" style={{ fontFamily: t.fontFamily, paddingBottom: FOOTER_HEIGHT + 16, ...cssVars }}>

        {/* ── Page header ───────────────────────────────────────────────── */}
        <div className="cust-crud-header flex items-center justify-between flex-wrap gap-3 mb-6">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => navigate(readOnlyReview ? afterReview : backPath)}
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textPrimary, padding: 6 }}>
              <MdArrowBack size={20} />
            </button>
            <div>
              <h1 className="cust-crud-title">{readOnlyReview ? 'Review Customer Changes' : 'View Customer'}</h1>
            </div>
          </div>
          {customerCode && (
            <div className="cust-id-badge">
              <span className="cust-id-value">Customer ID - {customerCode}</span>
            </div>
          )}
        </div>

        {/* V_29.0 (F1) — a change to an existing customer: what changed, read-only. */}
        {readOnlyReview && review && <ReviewBanner t={t} isDark={isDark} review={review} noun="customer" readOnly />}

        {/* ── Identity strip — photo + name + email, above the boxes ─────── */}
        <div className="flex items-center gap-3 mb-5">
          {typeof customerPhoto === 'string' && customerPhoto ? (
            <img src={resolveFileUrl(customerPhoto)} alt="" className="rounded-full flex-shrink-0" style={{ width: 56, height: 56, objectFit: 'cover' }} />
          ) : (
            <div className="rounded-full flex items-center justify-center text-white font-bold flex-shrink-0" style={{ width: 56, height: 56, background: 'var(--grad-purple)', fontSize: 18 }}>
              {(firstName[0] || '')}{(lastName[0] || '')}
            </div>
          )}
          <div className="min-w-0">
            <div style={{ fontSize: 16, fontWeight: 800, color: t.textPrimary, wordBreak: 'break-word' }}>{fullName || '—'}</div>
            <div style={{ fontSize: 11.5, color: t.textSecondary }}>{email}</div>
          </div>
          <span className="cust-view-status-badge" style={{ background: isActive ? '#dcfce7' : '#fee2e2', color: isActive ? '#16a34a' : '#dc2626' }}>
            {isActive ? 'Active' : 'Inactive'}
          </span>
        </div>

        {/* ── Row 1: Personal Details + Property Booking Details ─────────── */}
        {/* items-start (item 12) — a grid row's cells default to equal-height
            stretch, which forced the shorter box (Property Booking Details
            has far fewer fields than Personal Details) to stretch into a
            large block of empty space below its last field. Each box now
            sizes to its own content instead. */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-5 items-start">
          <div className="rounded-2xl p-5 sm:p-6" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
            <SectionHeader t={t} icon={<MdPerson size={16} />} title={hasJointOwner && jointName ? 'Primary Owner' : 'Personal Details'} gradient="var(--grad-green)" />
            <div className="cust-view-grid">
              <ViewValue label="First Name" value={firstName} />
              <ViewValue label="Middle Name" value={middleName} />
              <ViewValue label="Last Name" value={lastName} />
              <ViewValue label="Mobile Number" value={mobileNumber ? `${mobileCountryCode} ${mobileNumber}${mobileIsWhatsapp ? ' (WhatsApp)' : ''}` : ''} />
              <ViewValue
                label="Secondary Mobile Number"
                value={secondaryNumber ? `${secondaryCountryCode} ${secondaryNumber}${secondaryIsWhatsapp ? ' (WhatsApp)' : ''}` : ''}
              />
              <ViewValue label="Address" value={address} className="cust-view-field-wide" />
              <ViewValue label="Date of Birth" value={dateOfBirth ? `${dateOfBirth}${age ? ` (${age.years}y ${age.months}m)` : ''}` : ''} />
              {/* V_29.0 — staff see only the last 4 digits; the Admin sees the full number. */}
              <ViewValue label="Aadhar Number" value={paths.isAdmin || !aadharNumber ? aadharNumber
                : `XXXX XXXX ${String(aadharNumber).replace(/\D/g, '').slice(-4)}`} />
              <ViewValue label="PAN Number" value={pancardNumber} />
              <ViewValue label="Alternate Contact" value={alternatePersonName ? `${alternatePersonName}${alternatePersonMobile ? ` · ${alternatePersonCountryCode} ${alternatePersonMobile}` : ''}` : ''} />
            </div>
          </div>

          <div className="rounded-2xl p-5 sm:p-6" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
            <SectionHeader t={t} icon={<MdApartment size={16} />} title="Property Booking Details" gradient="var(--grad-green)" />
            <div className="cust-view-grid">
              <ViewValue label="Company Name" value={effectiveCompanyName} />
              <ViewValue label="Project Name" value={projectName} />
              <ViewValue label="Building" value={buildingName} />
              <ViewValue label="Location" value={location} />
              <ViewValue label="Wing / Floor" value={[wingName, floorLabel].filter(Boolean).join(' / ')} />
              {/* V_22.0 item 9 — Flat No/Type/Area become Shop No/Type/Area
                  when this customer's booking is a shop, not a flat. */}
              <ViewValue label={unitType === 'shop' ? 'Shop No' : 'Flat No'} value={unitType === 'shop' ? (selectedShop?.shop_no || shopNo) : (selectedFlat?.flat_no || flatNo)} />
              <ViewValue label={unitType === 'shop' ? 'Unit Type' : 'Flat Type'} value={unitType === 'shop' ? 'Shop' : selectedFlat?.flat_type} />
              <ViewValue label={unitType === 'shop' ? 'Shop Area' : 'Flat Area'} value={unitType === 'shop'
                ? (selectedShop?.area_sqft != null ? `${selectedShop.area_sqft} Sq Mt` : '')
                : (selectedFlat?.area_sqft != null ? `${selectedFlat.area_sqft} Sq Mt` : '')} />
              <ViewValue label="Parking" value={wantsParking === 'yes' ? `Yes${parkingNo ? ` · ${parkingNo}` : ''}` : 'No'} />
            </div>
          </div>
        </div>

        {/* ── Client review — Joint Owner: the same details as the Primary. ── */}
        {hasJointOwner && jointName && (
          <div className="rounded-2xl p-5 sm:p-6 mb-5" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
            <SectionHeader t={t} icon={<MdPerson size={16} />} title="Joint Owner" gradient="var(--grad-purple)" />
            <div className="flex items-center gap-3 mb-3">
              {typeof jointPhoto === 'string' && jointPhoto ? (
                <img src={resolveFileUrl(jointPhoto)} alt="" className="rounded-full flex-shrink-0" style={{ width: 44, height: 44, objectFit: 'cover' }} />
              ) : (
                <div className="rounded-full flex items-center justify-center text-white font-bold flex-shrink-0" style={{ width: 44, height: 44, background: 'var(--grad-purple)', fontSize: 15 }}>
                  {(jointName[0] || '')}{(jointLastName[0] || '')}
                </div>
              )}
              <div className="min-w-0">
                <div style={{ fontSize: 14, fontWeight: 800, color: t.textPrimary, wordBreak: 'break-word' }}>{[jointName, jointMiddleName, jointLastName].filter(Boolean).join(' ')}</div>
                <div style={{ fontSize: 11, color: t.textSecondary }}>Joint Owner · the Primary Owner ({[firstName, lastName].filter(Boolean).join(' ')}) holds the login</div>
              </div>
            </div>
            <div className="cust-view-grid">
              <ViewValue label="First Name" value={jointName} />
              <ViewValue label="Middle Name" value={jointMiddleName} />
              <ViewValue label="Last Name" value={jointLastName} />
              <ViewValue label="Mobile Number" value={jointMobile ? `${jointCountryCode} ${jointMobile}${jointMobileIsWhatsapp ? ' (WhatsApp)' : ''}` : ''} />
              <ViewValue label="Secondary Mobile Number" value={jointSecondaryNumber ? `${jointSecondaryCountryCode} ${jointSecondaryNumber}${jointSecondaryIsWhatsapp ? ' (WhatsApp)' : ''}` : ''} />
              <ViewValue label="Email ID" value={jointEmail} />
              <ViewValue label="Address" value={jointAddress} className="cust-view-field-wide" />
              <ViewValue label="Date of Birth" value={jointDob ? `${jointDob}${jointAge ? ` (${jointAge.years}y ${jointAge.months}m)` : ''}` : ''} />
              <ViewValue label="Aadhar Number" value={paths.isAdmin || !jointAadhar ? jointAadhar : `XXXX XXXX ${String(jointAadhar).replace(/\D/g, '').slice(-4)}`} />
              <ViewValue label="PAN Number" value={jointPan} />
            </div>
            <div className="cust-doc-grid" style={{ marginTop: 12 }}>
              <CustomerDocumentCard t={t} label="Joint Owner Photo" url={typeof jointPhoto === 'string' ? jointPhoto : null} onQuickView={openPreview} />
              <CustomerDocumentCard t={t} label="Joint Owner Aadhar Card" url={typeof jointAadharPhoto === 'string' ? jointAadharPhoto : null} onQuickView={openPreview} />
              <CustomerDocumentCard t={t} label="Joint Owner Pancard" url={typeof jointPanPhoto === 'string' ? jointPanPhoto : null} onQuickView={openPreview} />
            </div>
          </div>
        )}

        {/* ── Row 2: Payment Details + Uploaded Documents ─────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-5 items-start">
          <div className="rounded-2xl p-5 sm:p-6" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
            <SectionHeader t={t} icon={<MdPayments size={16} />} title="Payment Details" gradient="var(--grad-green)" />
            {dueGrid && (() => {
              const money: BookingTotals = totalsFromDueGrid(dueGrid, totalCost);
              const cost = money.totalCost;
              const pct = cost > 0 ? Math.min(100, (money.paid / cost) * 100) : 0;
              const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
              return (
                <div style={{ marginBottom: 14 }}>
                  <div className="b-money">
                    <div><div className="l">Flat cost</div><div className="v">{inr(cost)}</div></div>
                    <div><div className="l">Paid (approved)</div><div className="v" style={{ color: '#16a34a' }}>{inr(money.paid)}</div></div>
                    <div><div className="l">Pending</div><div className="v" style={{ color: '#dc2626' }}>{inr(Math.max(0, cost - money.paid))}</div></div>
                    {(money.awaiting ?? 0) > 0 && <div><div className="l">Awaiting approval</div><div className="v" style={{ color: '#b45309' }}>{inr(money.awaiting ?? 0)}</div></div>}
                  </div>
                  <div className="b-bar" role="img" aria-label={`${pct.toFixed(1)}% of the flat cost paid`}><i style={{ width: `${pct}%` }} /></div>
                  <div className="b-cap">{pct.toFixed(1)}% paid</div>
                </div>
              );
            })()}
            <div className="cust-view-grid">
              <ViewValue label="Total Cost" value={totalCost && `₹ ${totalCost}`} />
              <ViewValue label="Booking Date" value={bookingDate} />
              <ViewValue label="Booking Amount" value={bookingAmount && `₹ ${bookingAmount}`} />
              <ViewValue label="Remaining Booking Amount" value={remainingBookingAmount && `₹ ${remainingBookingAmount}`} />
              <ViewValue label="Remaining Booking Date" value={remainingBookingDate} />
              <ViewValue label="Possession Amount" value={possessionAmount && `₹ ${possessionAmount}`} />
              <ViewValue label="Payment Date" value={installmentDate} />
              <ViewValue label="Monthly EMI Before" value={monthlyEmiBeforePossession && `₹ ${monthlyEmiBeforePossession}`} />
              <ViewValue label="Monthly EMI After" value={monthlyEmiAfterPossession && `₹ ${monthlyEmiAfterPossession}`} />
              <ViewValue label="Total EMI Tenure" value={totalEmiTenure && `${totalEmiTenure} months`} />
              <ViewValue label="Booster Before" value={boosterAmountBeforePossession && `₹ ${boosterAmountBeforePossession} / ${boosterIntervalBeforePossession || '—'} mo`} />
              <ViewValue label="Booster After" value={boosterAmountAfterPossession && `₹ ${boosterAmountAfterPossession} / ${boosterIntervalAfterPossession || '—'} mo`} />
            </div>
          </div>

          <div className="rounded-2xl p-5 sm:p-6" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
            <SectionHeader t={t} icon={<MdDescription size={16} />} title="Uploaded Documents" gradient="var(--grad-green)" />
            <div className="cust-doc-grid">
              <CustomerDocumentCard t={t} label="Aadhar Card" url={typeof aadharPhoto === 'string' ? aadharPhoto : null} onQuickView={openPreview} />
              <CustomerDocumentCard t={t} label="Pancard" url={typeof pancardPhoto === 'string' ? pancardPhoto : null} onQuickView={openPreview} />
              <CustomerDocumentCard t={t} label="Application Form" url={typeof applicationForm === 'string' ? applicationForm : null} onQuickView={openPreview} />
              <CustomerDocumentCard t={t} label="Declaration Form" url={typeof declarationForm === 'string' ? declarationForm : null} onQuickView={openPreview} />
              <CustomerDocumentCard t={t} label="Allotment Letter" url={typeof allotmentLetter === 'string' ? allotmentLetter : null} onQuickView={openPreview} />
              {preview && (
                <DocumentViewerModal t={t} label={preview.label} url={preview.url} file={preview.file} onClose={() => setPreview(null)} />
              )}
            </div>
          </div>
        </div>

        {/* ── Cancelled booking: reason and the cancellation documents. ── */}
        {cancellation && (
          <div className="rounded-2xl p-5 sm:p-6 mb-5" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
            <SectionHeader t={t} icon={<MdEventBusy size={16} />} title="Cancellation Details" gradient="linear-gradient(135deg, #b91c1c, #ef4444)" />
            <div className="cust-view-grid mb-4">
              <ViewValue label="Cancellation Date" value={cancellation.cancelled_at ? formatDate(cancellation.cancelled_at) : ''} />
              <ViewValue label="Cancellation Reason" value={cancellation.reason || ''} />
              <ViewValue label="Return of Original Documents" value={cancellation.original_documents_returned ? 'Yes' : 'No'} />
            </div>
            <div className="cust-doc-grid">
              <CustomerDocumentCard t={t} label="Cancel Letter" url={cancellation.cancel_letter} onQuickView={openPreview} />
              <CustomerDocumentCard t={t} label="Acceptance Letter" url={cancellation.acceptance_letter} onQuickView={openPreview} />
              <CustomerDocumentCard t={t} label="Cancel Documents" url={cancellation.cancel_documents} onQuickView={openPreview} />
              <CustomerDocumentCard t={t} label="Returned Documents" url={cancellation.returned_documents} onQuickView={openPreview} />
            </div>
          </div>
        )}

        {/* ── Sticky footer — Go Back only, same shared class every other
            CRUD page's footer uses. ────────────────────────────────────── */}
        <div className="master-crud-footer flex items-center justify-center gap-3 z-10" style={{ background: t.surfaceBg, borderColor: t.surfaceBorder }}>
          <button type="button" onClick={() => navigate(readOnlyReview ? afterReview : backPath)} disabled={saving}
            className="px-6 py-2.5 rounded-xl text-sm font-semibold cust-btn-secondary">
            {readOnlyReview ? 'Back' : 'Go Back'}
          </button>
          {readOnlyReview && (
            <>
              <button type="button" onClick={handleRejectReview} disabled={saving}
                className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-sm font-bold"
                style={{ background: t.surfaceBg, color: '#b91c1c', border: '1px solid #fca5a5', cursor: saving ? 'not-allowed' : 'pointer' }}>
                <MdClose size={16} /> Reject
              </button>
              <button type="button" onClick={handleApproveAsSent} disabled={saving}
                className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-sm font-bold text-white cust-btn-primary"
                style={{ background: 'var(--brand-gradient)', cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.8 : 1 }}>
                <MdSave size={17} /> {saving ? 'Approving...' : 'Approve'}
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  // Client review — with only documents / details missing (the Incomplete
  // Customer case), Create stays fully active so the user can go on to save
  // an Incomplete Customer; it only greys out for other errors.
  const onlyCompletionMissing = !isFormValid && (mode === 'add' || loadedIncomplete)
    && validationChecks.filter((c) => c.failed()).every((c) => c.completion);
  return (
    <div className="cust-crud-page" style={{ fontFamily: t.fontFamily, paddingBottom: FOOTER_HEIGHT + 16, ...cssVars }}>

      {/* ── Page header ───────────────────────────────────────────────── */}
      <div className="cust-crud-header flex items-center justify-between flex-wrap gap-3 mb-6">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => navigate(paths.customerDetails)}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textPrimary, padding: 6 }}>
            <MdArrowBack size={20} />
          </button>
          <div>
            <h1 className="cust-crud-title">
              {reviewId ? (mode === 'add' ? 'Review New Customer' : 'Review Customer Changes') : mode === 'add' ? 'Create Customer' : mode === 'edit' ? 'Edit Customer' : 'View Customer'}
              {draftId != null && <span className="draft-badge" style={{ marginLeft: 10, verticalAlign: 'middle' }}>DRAFT</span>}
            </h1>
          </div>
        </div>

        {/* Top-right "Customer ID - C001" badge, at 28px — matches the
            Employee CRUD page's top-right ID badge, sized per item 5's
            spec (Customer ID is shown larger than Employee's 18px). Only
            shown once a code exists (Edit/View — a not-yet-created
            customer has none yet). */}
        {customerCode && (
          <div className="cust-id-badge">
            <span className="cust-id-value">Customer ID - {customerCode}</span>
          </div>
        )}
      </div>

      {review && <ReviewBanner t={t} isDark={isDark} review={review} noun="customer" />}

      <ValidationErrorSummary
        t={t}
        errors={activeErrors.map((c) => ({ field: c.field, message: c.message }))}
        onErrorClick={(field) => {
          const c = validationChecks.find((vc) => vc.field === field);
          if (c) revealInvalidField(c.field, c.section);
        }}
      />

      {/* ── Customer Details (Personal Details) ──────────────────────── */}
      <AccordionSection theme={t} icon={<MdPerson size={16} />} title="Customer Details" gradient="var(--grad-green)"
        open={openSections.personal} onToggle={() => setOpenSections((p) => ({ ...p, personal: !p.personal }))}
        sectionRef={(el) => { sectionRefs.current.personal = el; }}>
        <SubHeading t={t} title={hasJointOwner ? 'Primary Owner — Personal Details' : 'Personal Details'} />

        {/* Row 1 of 3 — Name + Photo */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 mb-4">
          <Field t={t} label="First Name" required error={errorFor('firstName')} fieldRef={setFieldRef('firstName') as React.Ref<HTMLDivElement>}>
            <input type="text" placeholder="Enter first name" value={firstName} readOnly={isView} disabled={isView}
              onChange={(e) => setFirstName(e.target.value)} className={fieldClass} />
          </Field>
          <Field t={t} label="Middle Name" required error={errorFor('middleName')} fieldRef={setFieldRef('middleName') as React.Ref<HTMLDivElement>}>
            <input type="text" placeholder="Enter middle name" value={middleName} readOnly={isView} disabled={isView}
              onChange={(e) => setMiddleName(e.target.value)} className={fieldClass} />
          </Field>
          <Field t={t} label="Last Name" required error={errorFor('lastName')} fieldRef={setFieldRef('lastName') as React.Ref<HTMLDivElement>}>
            <input type="text" placeholder="Enter last name" value={lastName} readOnly={isView} disabled={isView}
              onChange={(e) => setLastName(e.target.value)} className={fieldClass} />
          </Field>
          <Field t={t} label="Email ID" required error={errorFor('email')} fieldRef={setFieldRef('email') as React.Ref<HTMLDivElement>}>
            <input type="email" placeholder="Enter email address" value={email}
              readOnly={isView} disabled={isView}
              onChange={(e) => setEmail(e.target.value)}
              className={fieldClass} />
            {emailNeedsApproval && (
              <div style={{ fontSize: 11, color: t.textSecondary, marginTop: 4 }}>A new email applies after Admin approval; the customer then gets their login details at it.</div>
            )}
          </Field>
          <Field t={t} label="Customer Photo" required error={errorFor('customerPhoto')} fieldRef={setFieldRef('customerPhoto') as React.Ref<HTMLDivElement>}>
            <CompactFileUpload t={t} isView={isView} accept={IMAGE_ACCEPT} value={customerPhoto} onChange={setCustomerPhoto}
              onView={(v) => openPreview('Customer Photo', v)} />
          </Field>
        </div>

        {/* Row 2 of 3 — contact fields + BOTH upload fields together
            (V_23.0 item 3): Mobile Number, Secondary Mobile Number,
            Address, Upload Aadhaar Card Photo, Upload PAN Card Photo.
            "Also on WhatsApp" is a checkbox on each number (V_22.0); there
            is no separate WhatsApp Number field. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 mb-4">
          <Field t={t} label="Mobile Number" required error={errorFor('mobileNumber')} fieldRef={setFieldRef('mobileNumber') as React.Ref<HTMLDivElement>}>
            <PhoneInput theme={t} disabled={isView} code={mobileCountryCode} onCodeChange={setMobileCountryCode} number={mobileNumber} onNumberChange={setMobileNumber} />
            <label className="flex items-center gap-1.5 mt-1.5" style={{ fontSize: 10.5, color: t.textSecondary, cursor: isView ? 'default' : 'pointer' }}>
              <input type="checkbox" checked={mobileIsWhatsapp} disabled={isView}
                onChange={(e) => setMobileIsWhatsapp(e.target.checked)} style={{ width: 13, height: 13, cursor: isView ? 'default' : 'pointer' }} />
              <FaWhatsapp size={12} style={{ color: '#25D366', flexShrink: 0 }} /> Also on WhatsApp
            </label>
          </Field>
          <Field t={t} label="Secondary Mobile Number" error={errorFor('secondaryNumber')} fieldRef={setFieldRef('secondaryNumber') as React.Ref<HTMLDivElement>}>
            <PhoneInput theme={t} disabled={isView}
              code={secondaryCountryCode} onCodeChange={setSecondaryCountryCode} number={secondaryNumber} onNumberChange={setSecondaryNumber} />
            <label className="flex items-center gap-1.5 mt-1.5" style={{ fontSize: 10.5, color: t.textSecondary, cursor: isView ? 'default' : 'pointer' }}>
              <input type="checkbox" checked={secondaryIsWhatsapp} disabled={isView}
                onChange={(e) => setSecondaryIsWhatsapp(e.target.checked)} style={{ width: 13, height: 13, cursor: isView ? 'default' : 'pointer' }} />
              <FaWhatsapp size={12} style={{ color: '#25D366', flexShrink: 0 }} /> Also on WhatsApp
            </label>
          </Field>
          <Field t={t} label="Address" required error={errorFor('address')} fieldRef={setFieldRef('address') as React.Ref<HTMLDivElement>}>
            <textarea placeholder="Enter address" value={address} readOnly={isView} disabled={isView} rows={2}
              onChange={(e) => setAddress(e.target.value)} className={fieldClass} style={{ resize: 'vertical' }} />
          </Field>
          <Field t={t} label="Upload Aadhar Card Photo" required error={errorFor('aadharPhoto')} fieldRef={setFieldRef('aadharPhoto') as React.Ref<HTMLDivElement>}>
            <CompactFileUpload t={t} isView={isView} value={aadharPhoto} onChange={handleAadharPhotoChange}
              onView={(v) => openPreview('Aadhar Card', v)} />
            {ocrRunning === 'aadhar' && <p style={{ fontSize: 10, color: 'var(--brand-ink)', margin: '4px 0 0' }}>Reading Aadhar number from photo...</p>}
          </Field>
          <Field t={t} label="Upload Pancard Photo" required error={errorFor('pancardPhoto')} fieldRef={setFieldRef('pancardPhoto') as React.Ref<HTMLDivElement>}>
            <CompactFileUpload t={t} isView={isView} value={pancardPhoto} onChange={handlePancardPhotoChange}
              onView={(v) => openPreview('Pancard', v)} />
            {ocrRunning === 'pancard' && <p style={{ fontSize: 10, color: 'var(--brand-ink)', margin: '4px 0 0' }}>Reading PAN number from photo...</p>}
          </Field>
        </div>

        {/* Row 3 of 3 — Date of Birth, the alternate CONTACT (a different
            person: their own name plus number, deliberately separate from
            the customer's own Secondary Mobile Number in row 2 above),
            then BOTH ID numbers together (V_23.0 item 3). */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 mb-4">
          <Field t={t} label="Date of Birth" required error={errorFor('dateOfBirth')} fieldRef={setFieldRef('dateOfBirth') as React.Ref<HTMLDivElement>}>
            <div className="flex items-center gap-2">
              <div style={{ flex: 1, minWidth: 0 }}>
                <DobPicker theme={t} value={dateOfBirth} disabled={isView} onChange={setDateOfBirth} />
              </div>
              {age && (
                <div className="rounded-xl px-2 py-2 flex-shrink-0" style={{ background: t.insetBg, border: `1px solid ${t.inputBorder}` }}>
                  <p style={{ fontSize: 9, color: t.textSecondary, margin: 0, fontWeight: 600 }}>Age</p>
                  <p style={{ fontSize: 10.5, color: 'var(--brand-ink)', margin: 0, fontWeight: 700, whiteSpace: 'nowrap' }}>{age.years}y {age.months}m</p>
                </div>
              )}
            </div>
          </Field>
          <Field t={t} label="Alternate Contact Name">
            <input type="text" placeholder="Enter full name" value={alternatePersonName} readOnly={isView} disabled={isView}
              onChange={(e) => setAlternatePersonName(e.target.value)} className={fieldClass} />
          </Field>
          <Field t={t} label="Alternate Contact Mobile" error={errorFor('alternatePersonMobile')} fieldRef={setFieldRef('alternatePersonMobile') as React.Ref<HTMLDivElement>}>
            <PhoneInput theme={t} disabled={isView}
              code={alternatePersonCountryCode} onCodeChange={setAlternatePersonCountryCode}
              number={alternatePersonMobile} onNumberChange={setAlternatePersonMobile} />
          </Field>
          <Field t={t} label="Aadhar Number" required error={errorFor('aadharNumber')} fieldRef={setFieldRef('aadharNumber') as React.Ref<HTMLDivElement>}>
            <input type="text" placeholder="Enter Aadhar number" value={aadharNumber} readOnly={isView} disabled={isView} maxLength={12}
              onChange={(e) => setAadharNumber(sanitizeDigits(e.target.value, 12))} className={fieldClass} />
          </Field>
          <Field t={t} label="Pancard Number" error={errorFor('pancardNumber')} fieldRef={setFieldRef('pancardNumber') as React.Ref<HTMLDivElement>}>
            <input type="text" placeholder="Enter PAN number" value={pancardNumber} readOnly={isView} disabled={isView} maxLength={10}
              onChange={(e) => setPancardNumber(sanitizeAlphanumericUpper(e.target.value, 10))} className={fieldClass} />
          </Field>
        </div>
        {/* Client review — optional Joint Owner. The details above are the
            Primary Owner's: the login and all customer work stay with them. */}
        <div style={{ marginTop: 16, paddingTop: 14, borderTop: `1px dashed ${t.surfaceBorder}` }}>
          <label className="inline-flex items-center gap-2" style={{ fontSize: 13, fontWeight: 700, color: t.textPrimary, cursor: isView ? 'default' : 'pointer' }}>
            <input type="checkbox" checked={hasJointOwner} disabled={isView} onChange={(e) => setHasJointOwner(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--brand-ink)' }} />
            Add Joint Owner
          </label>
          <div style={{ fontSize: 11.5, color: t.textSecondary, margin: '4px 0 10px' }}>The customer above is the <b>Primary Owner</b> — login and all customer work stay with them. Receipts and history show both names.</div>
          {hasJointOwner && (
            <>
              <SubHeading t={t} title="Joint Owner — Personal Details" />
              {/* Client review — the same details as the Primary Owner, in the
                  same three rows. */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 mb-4">
                <Field t={t} label="Joint Owner First Name" required error={errorFor('jointName')} fieldRef={setFieldRef('jointName') as React.Ref<HTMLDivElement>}>
                  <input type="text" placeholder="Enter first name" value={jointName} readOnly={isView} disabled={isView} onChange={(e) => setJointName(e.target.value)} className={fieldClass} />
                </Field>
                <Field t={t} label="Joint Owner Middle Name" required error={errorFor('jointMiddleName')} fieldRef={setFieldRef('jointMiddleName') as React.Ref<HTMLDivElement>}>
                  <input type="text" placeholder="Enter middle name" value={jointMiddleName} readOnly={isView} disabled={isView} onChange={(e) => setJointMiddleName(e.target.value)} className={fieldClass} />
                </Field>
                <Field t={t} label="Joint Owner Last Name" required error={errorFor('jointLastName')} fieldRef={setFieldRef('jointLastName') as React.Ref<HTMLDivElement>}>
                  <input type="text" placeholder="Enter last name" value={jointLastName} readOnly={isView} disabled={isView} onChange={(e) => setJointLastName(e.target.value)} className={fieldClass} />
                </Field>
                <Field t={t} label="Joint Owner Email ID" required error={errorFor('jointEmail')} fieldRef={setFieldRef('jointEmail') as React.Ref<HTMLDivElement>}>
                  <input type="email" placeholder="Enter email address" value={jointEmail} readOnly={isView} disabled={isView} onChange={(e) => setJointEmail(e.target.value)} className={fieldClass} />
                </Field>
                <Field t={t} label="Joint Owner Photo" required error={errorFor('jointPhoto')} fieldRef={setFieldRef('jointPhoto') as React.Ref<HTMLDivElement>}>
                  <CompactFileUpload t={t} isView={isView} accept={IMAGE_ACCEPT} value={jointPhoto} onChange={setJointPhoto}
                    onView={(v) => openPreview('Joint Owner Photo', v)} />
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 mb-4">
                <Field t={t} label="Joint Owner Mobile Number" required error={errorFor('jointMobile')} fieldRef={setFieldRef('jointMobile') as React.Ref<HTMLDivElement>}>
                  <PhoneInput theme={t} disabled={isView} code={jointCountryCode} onCodeChange={setJointCountryCode} number={jointMobile} onNumberChange={setJointMobile} />
                  <label className="flex items-center gap-1.5 mt-1.5" style={{ fontSize: 10.5, color: t.textSecondary, cursor: isView ? 'default' : 'pointer' }}>
                    <input type="checkbox" checked={jointMobileIsWhatsapp} disabled={isView}
                      onChange={(e) => setJointMobileIsWhatsapp(e.target.checked)} style={{ width: 13, height: 13, cursor: isView ? 'default' : 'pointer' }} />
                    <FaWhatsapp size={12} style={{ color: '#25D366', flexShrink: 0 }} /> Also on WhatsApp
                  </label>
                </Field>
                <Field t={t} label="Joint Owner Secondary Mobile" error={errorFor('jointSecondaryNumber')} fieldRef={setFieldRef('jointSecondaryNumber') as React.Ref<HTMLDivElement>}>
                  <PhoneInput theme={t} disabled={isView} code={jointSecondaryCountryCode} onCodeChange={setJointSecondaryCountryCode} number={jointSecondaryNumber} onNumberChange={setJointSecondaryNumber} />
                  <label className="flex items-center gap-1.5 mt-1.5" style={{ fontSize: 10.5, color: t.textSecondary, cursor: isView ? 'default' : 'pointer' }}>
                    <input type="checkbox" checked={jointSecondaryIsWhatsapp} disabled={isView}
                      onChange={(e) => setJointSecondaryIsWhatsapp(e.target.checked)} style={{ width: 13, height: 13, cursor: isView ? 'default' : 'pointer' }} />
                    <FaWhatsapp size={12} style={{ color: '#25D366', flexShrink: 0 }} /> Also on WhatsApp
                  </label>
                </Field>
                <Field t={t} label="Joint Owner Address" required error={errorFor('jointAddress')} fieldRef={setFieldRef('jointAddress') as React.Ref<HTMLDivElement>}>
                  <textarea placeholder="Enter address" value={jointAddress} readOnly={isView} disabled={isView} rows={2}
                    onChange={(e) => setJointAddress(e.target.value)} className={fieldClass} style={{ resize: 'vertical' }} />
                  {!isView && (
                    <label className="flex items-center gap-1.5 mt-1" style={{ fontSize: 10.5, color: t.textSecondary, cursor: 'pointer' }}>
                      <input type="checkbox" checked={address.trim() !== '' && jointAddress === address}
                        onChange={(e) => setJointAddress(e.target.checked ? address : '')} style={{ width: 13, height: 13, cursor: 'pointer' }} />
                      Same as Primary Owner
                    </label>
                  )}
                </Field>
                <Field t={t} label="Joint Owner Aadhar Card Photo" required error={errorFor('jointAadharPhoto')} fieldRef={setFieldRef('jointAadharPhoto') as React.Ref<HTMLDivElement>}>
                  <CompactFileUpload t={t} isView={isView} value={jointAadharPhoto} onChange={handleJointAadharPhotoChange}
                    onView={(v) => openPreview('Joint Owner Aadhar Card', v)} />
                  {ocrRunning === 'jointAadhar' && <p style={{ fontSize: 10, color: 'var(--brand-ink)', margin: '4px 0 0' }}>Reading Aadhar number from photo...</p>}
                </Field>
                <Field t={t} label="Joint Owner Pancard Photo" required error={errorFor('jointPanPhoto')} fieldRef={setFieldRef('jointPanPhoto') as React.Ref<HTMLDivElement>}>
                  <CompactFileUpload t={t} isView={isView} value={jointPanPhoto} onChange={handleJointPancardPhotoChange}
                    onView={(v) => openPreview('Joint Owner Pancard', v)} />
                  {ocrRunning === 'jointPancard' && <p style={{ fontSize: 10, color: 'var(--brand-ink)', margin: '4px 0 0' }}>Reading PAN number from photo...</p>}
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 mb-1">
                <Field t={t} label="Joint Owner Date of Birth" required error={errorFor('jointDob')} fieldRef={setFieldRef('jointDob') as React.Ref<HTMLDivElement>}>
                  <div className="flex items-center gap-2">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <DobPicker theme={t} value={jointDob} disabled={isView} onChange={setJointDob} />
                    </div>
                    {jointAge && (
                      <div className="rounded-xl px-2 py-2 flex-shrink-0" style={{ background: t.insetBg, border: `1px solid ${t.inputBorder}` }}>
                        <p style={{ fontSize: 9, color: t.textSecondary, margin: 0, fontWeight: 600 }}>Age</p>
                        <p style={{ fontSize: 10.5, color: 'var(--brand-ink)', margin: 0, fontWeight: 700, whiteSpace: 'nowrap' }}>{jointAge.years}y {jointAge.months}m</p>
                      </div>
                    )}
                  </div>
                </Field>
                <Field t={t} label="Joint Owner Aadhar Number" required error={errorFor('jointAadhar')} fieldRef={setFieldRef('jointAadhar') as React.Ref<HTMLDivElement>}>
                  <input type="text" placeholder="Enter Aadhar number" value={jointAadhar} readOnly={isView} disabled={isView} maxLength={12} onChange={(e) => setJointAadhar(sanitizeDigits(e.target.value, 12))} className={fieldClass} />
                </Field>
                <Field t={t} label="Joint Owner Pancard Number" error={errorFor('jointPan')} fieldRef={setFieldRef('jointPan') as React.Ref<HTMLDivElement>}>
                  <input type="text" placeholder="Enter PAN number" value={jointPan} readOnly={isView} disabled={isView} maxLength={10} onChange={(e) => setJointPan(sanitizeAlphanumericUpper(e.target.value, 10))} className={fieldClass} />
                </Field>
              </div>
            </>
          )}
        </div>
      </AccordionSection>

      {/* ── Property Booking Details ─────────────────────────────────── */}
      <AccordionSection theme={t} icon={<MdApartment size={16} />} title="Property Booking Details" gradient="var(--grad-green)"
        open={openSections.property} onToggle={() => setOpenSections((p) => ({ ...p, property: !p.property }))}
        sectionRef={(el) => { sectionRefs.current.property = el; }}>

        {/* V_23.0 item 4 — the "Select Flat (Building View)" button that
            used to sit here (opening the 2D Building View in picker mode)
            was removed per explicit request; ordinary flat selection below
            (Project -> Building -> Wing -> Floor -> Flat No, all plain
            dropdowns) is untouched and remains the only way to pick a
            unit here. The routerLocation.state.selectedUnit effect above
            is now unreachable dead code (this button was its only caller)
            but is left in place rather than removed, since it's harmless
            and Building2DViewPage's own pickerMode support is a generic,
            independently-useful capability this change doesn't touch. */}

        {/* ONE 6-column grid, not two stacked grids. Split across two grids
            (6 + 6) this section actually rendered THREE rows: row 1 held
            fields for a flat booking in a building that also has shops
            (Project, Building, Location, Unit Type, Wing, Floor), so an
            extra field would wrap onto a line of its own before row 2 even
            began. Flowing every field through a single grid instead means
            the browser packs them 6-per-row, and every combination fits in
            exactly two rows:
              flat  + shops in building : 11 fields -> 6 + 5
              flat  + no shops          : 10 fields -> 6 + 4
              shop                      :  8 fields -> 6 + 2
            (one less each when Purchase Parking is "No" and Parking No is
            hidden). Nothing here is position-dependent, so the fields keep
            their existing order and behaviour (now 7/6/9-field combos with
            the V_24.0 Company filter below, still packed 6-per-row).
            The SAVED Company Name is still not a manual field — it is
            derived from the selected Building's own linked company (see
            effectiveCompanyName below) and submitted the same as before, so
            every page/report that already filters or displays by
            company_name keeps working unchanged. The "Company" select
            below is a separate, V_24.0 NARROWING filter only — it scopes
            which Projects/Buildings show up, matching the strict
            Company -> Project -> Building -> Unit hierarchy required
            app-wide; it never overrides effectiveCompanyName. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          <Field t={t} label="Company" required error={errorFor('companyFilter')} fieldRef={setFieldRef('companyFilter') as React.Ref<HTMLDivElement>}>
            <SearchableSelect t={t} placeholder="Select company" options={companyFilterOptions} value={companyFilter} disabled={isView}
              onChange={handleCompanyFilterChange} />
          </Field>
          <Field t={t} label="Project Name" required error={errorFor('projectName')} fieldRef={setFieldRef('projectName') as React.Ref<HTMLDivElement>}>
            <SearchableSelect t={t} placeholder={companyFilter ? 'Select project' : 'Select Company'} options={projectNameOptions} value={projectName} disabled={isView || !companyFilter}
              onChange={(v) => { setProjectName(v); setBuildingName(''); setWingName(''); setFloorLabel(''); setFlatNo(''); }} />
          </Field>
          <Field t={t} label="Building Name" required error={errorFor('buildingName')} fieldRef={setFieldRef('buildingName') as React.Ref<HTMLDivElement>}>
            <SearchableSelect t={t} placeholder={projectName ? 'Select building' : 'Select Project'} options={buildingNameOptions} value={buildingName} disabled={isView || !projectName}
              onChange={(v) => { setBuildingName(v); setWingName(''); setFloorLabel(''); setFlatNo(''); setShopNo(''); }} />
          </Field>
          <Field t={t} label="Location">
            <input type="text" readOnly value={location || '—'} className="cust-field cust-field-view" />
          </Field>
          {/* V_22.0 item 9 — only shown once the selected building actually
              has shops; a building with no shops keeps this exact row
              (Wing/Floor unconditionally next) untouched. */}
          {buildingHasShops && (
            <Field t={t} label="Unit Type" required>
              <div className="flex items-center gap-4" style={{ height: 38 }}>
                <RadioOption t={t} label="Flat" selected={unitType === 'flat'} disabled={isView}
                  onSelect={() => { setUnitType('flat'); setShopNo(''); }} />
                <RadioOption t={t} label="Shop" selected={unitType === 'shop'} disabled={isView}
                  onSelect={() => { setUnitType('shop'); setWingName(''); setFloorLabel(''); setFlatNo(''); }} />
              </div>
            </Field>
          )}
          {unitType === 'flat' && (
            <>
              <Field t={t} label="Wing" required error={errorFor('wingName')} fieldRef={setFieldRef('wingName') as React.Ref<HTMLDivElement>}>
                <SearchableSelect
                  t={t} placeholder={loadingBuildingDetail ? 'Loading wings...' : 'Select wing'} options={wingNameOptions} value={wingName}
                  disabled={isView || !selectedBuilding || loadingBuildingDetail}
                  onChange={(v) => { setWingName(v); setFloorLabel(''); setFlatNo(''); }} />
              </Field>
              <Field t={t} label="Floor" required error={errorFor('floorLabel')} fieldRef={setFieldRef('floorLabel') as React.Ref<HTMLDivElement>}>
                <SearchableSelect t={t} placeholder="Select floor" options={floorLabelOptions} value={floorLabel} disabled={isView || !selectedWing}
                  onChange={(v) => { setFloorLabel(v); setFlatNo(''); }} />
              </Field>
            </>
          )}
          {unitType === 'flat' ? (
            <>
              <Field t={t} label="Flat No" required error={errorFor('flatNo')} fieldRef={setFieldRef('flatNo') as React.Ref<HTMLDivElement>}>
                <SearchableSelect
                  t={t} placeholder="Select flat" options={flatNoOptions} value={flatNo} disabled={isView || !selectedFloor}
                  onChange={setFlatNo}
                  labelFor={(no) => {
                    const fl = selectedFloor?.flats.find((f) => f.flat_no === no);
                    if (!fl) return no;
                    return [no, fl.flat_type, fl.area_sqft != null ? `${fl.area_sqft} Sq Mt` : null].filter(Boolean).join(' · ');
                  }}
                  // Item 1.2 — a flat marked Disabled/Unavailable in the
                  // Building Master (is_active: false) still shows in the
                  // list (so it's clear it exists) but can't be selected.
                  // V_22.0 item 9 — same for a flat already booked by
                  // another active customer, shown with their name instead
                  // of the generic "Unavailable" wording.
                  isOptionDisabled={(no) => {
                    const fl = selectedFloor?.flats.find((f) => f.flat_no === no);
                    return !fl ? false : fl.is_active === false || isBookedByOther(fl.booked_by_customer_id);
                  }}
                  disabledLabelFor={(no) => {
                    const fl = selectedFloor?.flats.find((f) => f.flat_no === no);
                    return fl && isBookedByOther(fl.booked_by_customer_id) ? `Booked by ${fl.booked_by_customer_name || 'another customer'}` : 'Unavailable';
                  }}
                />
              </Field>
              <Field t={t} label="Flat Type">
                <input type="text" readOnly value={selectedFlat?.flat_type || '—'} className="cust-field cust-field-view" />
              </Field>
              <Field t={t} label="Flat Area">
                <input type="text" readOnly value={selectedFlat?.area_sqft != null ? `${selectedFlat.area_sqft} Sq Mt` : '—'} className="cust-field cust-field-view" />
              </Field>
            </>
          ) : (
            <>
              <Field t={t} label="Shop No" required error={errorFor('shopNo')} fieldRef={setFieldRef('shopNo') as React.Ref<HTMLDivElement>}>
                <SearchableSelect
                  t={t} placeholder="Select shop number" options={shopNoOptions} value={shopNo} disabled={isView || !selectedBuilding}
                  onChange={setShopNo}
                  labelFor={(no) => {
                    const s = buildingDetail?.shops?.find((x) => x.shop_no === no);
                    if (!s) return no;
                    return [no, s.area_sqft != null ? `${s.area_sqft} Sq Mt` : null].filter(Boolean).join(' · ');
                  }}
                  // Same two guards as Flat No above: disabled in the
                  // Building Master, or already booked by another customer.
                  isOptionDisabled={(no) => {
                    const s = buildingDetail?.shops?.find((x) => x.shop_no === no);
                    return !s ? false : s.is_active === false || isBookedByOther(s.booked_by_customer_id);
                  }}
                  disabledLabelFor={(no) => {
                    const s = buildingDetail?.shops?.find((x) => x.shop_no === no);
                    return s && isBookedByOther(s.booked_by_customer_id) ? `Booked by ${s.booked_by_customer_name || 'another customer'}` : 'Unavailable';
                  }}
                />
              </Field>
              <Field t={t} label="Shop Area">
                <input type="text" readOnly value={selectedShop?.area_sqft != null ? `${selectedShop.area_sqft} Sq Mt` : '—'} className="cust-field cust-field-view" />
              </Field>
            </>
          )}
          {!hideParking && (
            <Field t={t} label="Purchase Parking?" required>
              <div className="flex items-center gap-4" style={{ height: 38 }}>
                <RadioOption t={t} label="Yes" selected={wantsParking === 'yes'} disabled={isView} onSelect={() => { parkingAutoNo.current = false; setWantsParking('yes'); }} />
                <RadioOption t={t} label="No" selected={wantsParking === 'no'} disabled={isView} onSelect={() => { parkingAutoNo.current = false; setWantsParking('no'); setParkingNo(''); }} />
              </div>
            </Field>
          )}
          {!hideParking && wantsParking === 'yes' && (
            <Field t={t} label="Parking No?" required error={errorFor('parkingNo')} fieldRef={setFieldRef('parkingNo') as React.Ref<HTMLDivElement>}>
              {/* A free-text box let two customers end up with the same
                  parking number in the same building. This is now a
                  dropdown bounded by the BUILDING's own parking_count
                  (set once, in Building Master's "Do you have parking?"
                  step) — 1..N, never a number that was never configured —
                  with every slot already taken by another customer greyed
                  out. The frontend list is a convenience only; the actual
                  "can't sell one slot twice" guarantee is re-checked
                  server-side at save time regardless (assertParkingAssignmentValid). */}
              {!selectedBuilding ? (
                <select disabled className={fieldClass} style={{ cursor: 'not-allowed' }}>
                  <option>Select a Building first</option>
                </select>
              ) : loadingBuildingDetail ? (
                <select disabled className={fieldClass} style={{ cursor: 'wait' }}>
                  <option>Loading parking availability...</option>
                </select>
              ) : !buildingDetail?.has_parking || !buildingDetail?.parking_count ? (
                <select disabled className={fieldClass} style={{ cursor: 'not-allowed' }}>
                  <option>This building has no parking configured</option>
                </select>
              ) : (
                <select value={parkingNo} disabled={isView} onChange={(e) => setParkingNo(e.target.value)} className={fieldClass} style={{ cursor: isView ? 'default' : 'pointer' }}>
                  <option value="">Select parking number</option>
                  {parkingNoOptions.map((n) => (
                    // The customer's OWN saved number is never in
                    // takenParkingNumbers (the fetch excludes this
                    // customer's id), so this only ever greys out a slot
                    // someone ELSE holds.
                    <option key={n} value={n} disabled={takenParkingNumbers.includes(n)}>
                      {n}{takenParkingNumbers.includes(n) ? ' — Already Sold' : ''}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
        </div>
      </AccordionSection>

      {/* ── Payment Details ──────────────────────────────────────────── */}
      <AccordionSection theme={t} icon={<MdPayments size={16} />} title="Payment Details" gradient="var(--grad-green)"
        open={openSections.payment} onToggle={() => setOpenSections((p) => ({ ...p, payment: !p.payment }))}
        sectionRef={(el) => { sectionRefs.current.payment = el; }}>

        {/* Row 1 of 3 — Remaining Booking Amount & Date spans 2 columns (its
            own amount+date pair was squeezing into the same 1/5-width slot
            as every other single field here, cramming both inputs). */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-4">
          <Field t={t} label={`Total Cost of ${unitLabel} (₹)`} required error={errorFor('totalCost')} fieldRef={setFieldRef('totalCost') as React.Ref<HTMLDivElement>}>
            <AmountField t={t} isView={isView} placeholder="Enter total cost" value={totalCost} onChange={setTotalCost} />
          </Field>
          <Field t={t} label="Booking Date" required error={errorFor('bookingDate')} fieldRef={setFieldRef('bookingDate') as React.Ref<HTMLDivElement>}>
            <DateInput t={t} value={bookingDate} max={serverTodayYmd()} readOnly={isView} disabled={isView} onChange={(v) => setBookingDate(v)} className={fieldClass} />
          </Field>
          <Field t={t} label="Booking Amount (₹)" required error={errorFor('bookingAmount')} fieldRef={setFieldRef('bookingAmount') as React.Ref<HTMLDivElement>}>
            <AmountField t={t} isView={isView} placeholder="Enter booking amount" value={bookingAmount} onChange={setBookingAmount} />
          </Field>
          <Field t={t} label="Remaining Booking Amount & Date" className="lg:col-span-2"
            error={errorFor('remainingBookingDate')} fieldRef={setFieldRef('remainingBookingDate') as React.Ref<HTMLDivElement>}>
            {/* Amount narrowed to ~half the pair's width (was flex:1 1 auto,
                stretching to fill everything left after the date field —
                unnecessarily wide for what's usually a small remainder). */}
            <div className="flex items-center gap-2">
              <div style={{ flex: '0 1 50%', minWidth: 0 }}>
                <AmountField t={t} isView={isView} placeholder="Amount" value={remainingBookingAmount} onChange={setRemainingBookingAmount} />
              </div>
              <DateInput t={t} value={remainingBookingDate} readOnly={isView} disabled={isView} min={bookingDate || undefined} onChange={(v) => setRemainingBookingDate(v)} className={fieldClass} style={{ flex: '0 1 150px', minWidth: 124 }} />
            </div>
          </Field>
          <Field t={t} label="Possession Amount (₹)" required error={errorFor('possessionAmount')} fieldRef={setFieldRef('possessionAmount') as React.Ref<HTMLDivElement>}>
            <AmountField t={t} isView={isView} placeholder="Possession amount" value={possessionAmount} onChange={setPossessionAmount} />
          </Field>
        </div>

        {/* Row 2 of 3 — Payment Date, EMI Before/After, Total Tenure. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <Field t={t} label="Payment Date" required error={errorFor('installmentDate')} fieldRef={setFieldRef('installmentDate') as React.Ref<HTMLDivElement>}>
            {/* V_24.0 — was a native <input type="date">, which has no way
                to grey out/disable individual days in the browser's own
                calendar popup (see clampInstallmentDate's old comment,
                still kept below as a defensive fallback). RestrictedDayPicker
                renders the 16th-31st as actually disabled/greyed <option>s
                instead of silently snapping an out-of-range pick back to
                the 15th after the fact. */}
            <RestrictedDayPicker theme={t} value={installmentDate} disabled={isView}
              minDate={bookingDate ? dayAfter(bookingDate) : undefined}
              maxDayOfMonth={MAX_INSTALLMENT_DAY_OF_MONTH}
              onChange={(v) => setInstallmentDate(clampInstallmentDate(v))} />
          </Field>
          <Field t={t} label="Monthly EMI Before (₹)" required error={errorFor('monthlyEmiBeforePossession')} fieldRef={setFieldRef('monthlyEmiBeforePossession') as React.Ref<HTMLDivElement>}>
            <AmountField t={t} isView={isView} placeholder="Enter amount" value={monthlyEmiBeforePossession} onChange={setMonthlyEmiBeforePossession} />
          </Field>
          <Field t={t} label="Monthly EMI After (₹)" required error={errorFor('monthlyEmiAfterPossession')} fieldRef={setFieldRef('monthlyEmiAfterPossession') as React.Ref<HTMLDivElement>}>
            <AmountField t={t} isView={isView} placeholder="Enter amount" value={monthlyEmiAfterPossession} onChange={setMonthlyEmiAfterPossession} />
          </Field>
          <Field t={t} label="Total EMI Tenure Before (Months)" required error={errorFor('totalEmiTenure')} fieldRef={setFieldRef('totalEmiTenure') as React.Ref<HTMLDivElement>}>
            {/* 2-digit cap — maxLength blocks typing a 3rd digit, and the
                max clamp inside NumberField covers paste edge cases, so a
                newly-typed value can never exceed the 60-month limit
                (V_23.0 item 8.3; was 99). A legacy record already above it
                still loads and displays its stored value — see
                loadedEmiTenureRef. */}
            <NumberField t={t} isView={isView} placeholder="e.g. 60" value={totalEmiTenure} onChange={setTotalEmiTenure} max={MAX_EMI_TENURE_MONTHS} maxLength={2} />
          </Field>
        </div>

        {/* Row 3 of 3 — all 4 Booster fields (Amount Before, Interval
            Before, Amount After, Interval After), then the EMI Scheme &
            Schedule Preview button right after Booster After —
            the last field group in this section. 5 columns (was 4) to fit
            it in without pushing this to a 4th row. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          <Field t={t} label="Booster Amount Before (₹)">
            <AmountField t={t} isView={isView} placeholder="Enter amount" value={boosterAmountBeforePossession} onChange={setBoosterAmountBeforePossession} maxDigits={MAX_BOOSTER_AMOUNT_DIGITS} />
          </Field>
          <Field t={t} label="Booster Interval Before (Months)">
            <NumberField t={t} isView={isView} placeholder="e.g. 12" value={boosterIntervalBeforePossession} onChange={setBoosterIntervalBeforePossession} max={MAX_BOOSTER_INTERVAL_MONTHS} maxLength={2} />
          </Field>
          <Field t={t} label="Booster Amount After (₹)">
            <AmountField t={t} isView={isView} placeholder="Enter amount" value={boosterAmountAfterPossession} onChange={setBoosterAmountAfterPossession} maxDigits={MAX_BOOSTER_AMOUNT_DIGITS} />
          </Field>
          <Field t={t} label="Booster Interval After (Months)">
            <NumberField t={t} isView={isView} placeholder="e.g. 12" value={boosterIntervalAfterPossession} onChange={setBoosterIntervalAfterPossession} max={MAX_BOOSTER_INTERVAL_MONTHS} maxLength={2} />
          </Field>
          {!isView && (
            // Non-breaking-space label keeps this at the same top offset
            // as every input beside it, without an odd "Preview" caption
            // sitting above a button that already says "Preview".
            <Field t={t} label=" ">
              <button
                type="button"
                onClick={async () => { if (await blockedByBeforePossession()) return; setEmiPreviewOpen(true); }}
                disabled={!paymentFieldsComplete}
                title={paymentFieldsComplete ? 'Preview the EMI Scheme & Schedule for these Payment Details' : 'Fill in the required Payment Details fields to preview the EMI Scheme & Schedule'}
                className={fieldClass}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  fontWeight: 700, color: paymentFieldsComplete ? 'var(--brand-ink)' : t.textMuted,
                  cursor: paymentFieldsComplete ? 'pointer' : 'not-allowed',
                  opacity: paymentFieldsComplete ? 1 : 0.6,
                }}
              >
                <MdVisibility size={15} /> Preview
              </button>
            </Field>
          )}
        </div>

        {/* V_25.0 — live check that the plan adds up to the Total Cost
            exactly (the Save button enforces the same rule). */}
        {!isView && planCheck.cost > 0 && (() => {
          const ok = planCheck.diff === 0;
          const color = ok ? '#16a34a' : '#dc2626';
          return (
            <div role="status" style={{
              marginTop: 12, padding: '8px 12px', borderRadius: 10, display: 'flex', flexWrap: 'wrap',
              alignItems: 'center', gap: '6px 18px', fontSize: 12, fontVariantNumeric: 'tabular-nums',
              border: `1px solid ${color}55`, background: `${color}12`, color: t.textPrimary,
            }}>
              <span>Total Cost: <b>{inr(planCheck.cost)}</b></span>
              <span>Payment Plan Total: <b>{inr(planCheck.planTotal)}</b></span>
              <span style={{ color, fontWeight: 700 }}>
                {ok ? '✓ Plan matches the Total Cost'
                  : planCheck.diff < 0 ? `✗ Short by ${inr(planCheck.diff)}` : `✗ Exceeds by ${inr(planCheck.diff)}`}
              </span>
            </div>
          );
        })()}

      </AccordionSection>

      {/* ── Document Upload ──────────────────────────────────────────── */}
      <AccordionSection theme={t} icon={<MdDescription size={16} />} title="Document Upload" gradient="var(--grad-green)"
        open={openSections.documents} onToggle={() => setOpenSections((p) => ({ ...p, documents: !p.documents }))}
        sectionRef={(el) => { sectionRefs.current.documents = el; }}>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field t={t} label="Application Form" required error={errorFor('applicationForm')} fieldRef={setFieldRef('applicationForm') as React.Ref<HTMLDivElement>}>
            <DocumentDropCard t={t} isView={isView} label="Application Form" value={applicationForm} onChange={setApplicationForm}
              onView={(v) => openPreview('Application Form', v)} />
          </Field>
          <Field t={t} label="Declaration Form" required error={errorFor('declarationForm')} fieldRef={setFieldRef('declarationForm') as React.Ref<HTMLDivElement>}>
            <DocumentDropCard t={t} isView={isView} label="Declaration Form" value={declarationForm} onChange={setDeclarationForm}
              onView={(v) => openPreview('Declaration Form', v)} />
          </Field>
          <Field t={t} label="Allotment Letter" required error={errorFor('allotmentLetter')} fieldRef={setFieldRef('allotmentLetter') as React.Ref<HTMLDivElement>}>
            <DocumentDropCard t={t} isView={isView} label="Allotment Letter" value={allotmentLetter} onChange={setAllotmentLetter}
              onView={(v) => openPreview('Allotment Letter', v)} />
          </Field>
        </div>
      </AccordionSection>

      {/* ── Calls synced by the DGCRM Calls phone app (V_27.0) ─────────── */}
      {isView && id && <CallHistoryCard key={id} load={() => fetchCustomerCalls(id)} />}

      {/* ── Footer — same shared `master-crud-footer` class every other
          CRUD page (Building/Employee/Company/...) uses: a floating card
          inset 16px from the edges, offset past the sidebar's own width
          via --sidebar-w (set by DashboardLayout), instead of the old
          `cust-crud-footer` which was flush to `left:0` — spanning
          underneath the sidebar itself. Center-aligned buttons, matching
          Building/Employee CRUD's footer layout. ─────────────────────── */}
      <div className="master-crud-footer flex items-center justify-center gap-3 z-10"
        style={{ background: t.surfaceBg, borderColor: t.surfaceBorder }}>
        <button type="button" onClick={() => navigate(reviewId ? afterReview : paths.customerDetails)} disabled={saving}
          className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-sm font-semibold cust-btn-secondary">
          <MdClose size={16} /> {reviewId ? 'Back' : 'Cancel'}
        </button>
        {reviewId && review && (
          <button type="button" onClick={handleRejectReview} disabled={saving}
            className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-sm font-bold"
            style={{ background: t.surfaceBg, color: '#b91c1c', border: '1px solid #fca5a5', cursor: saving ? 'not-allowed' : 'pointer' }}>
            <MdClose size={16} /> Reject
          </button>
        )}
        {!isView && (
          <>
            {/* Item 9: same place as Submit — right beside Create/Update,
                not buried inline in the Payment Details grid. */}
            <button type="button" onClick={handlePreview} disabled={saving}
              className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-sm font-semibold"
              style={{ background: t.insetBg, color: 'var(--brand-ink)', border: `1px solid ${t.inputBorder}`, cursor: saving ? 'not-allowed' : 'pointer' }}>
              <MdVisibility size={16} /> Preview
            </button>
            {mode === 'add' && !reviewId && (
              <button type="button" onClick={handleSaveDraft} disabled={saving || savingDraft}
                title="Keep this partly filled form and finish it later — no validation, no approval yet."
                className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-sm font-semibold"
                style={{ background: t.surfaceBg, color: 'var(--brand-ink)', border: '1px solid var(--brand-ink)', cursor: saving || savingDraft ? 'not-allowed' : 'pointer' }}>
                {savingDraft ? 'Saving Draft...' : 'Save as Draft'}
              </button>
            )}
            {/* Client review — the button's colour tells what a click will do:
                grey   = required fields still missing (nothing can be saved),
                orange = only documents / details missing → Incomplete Customer,
                brand  = everything filled → a normal (complete) customer. */}
            <button type="button" onClick={handleSubmit} disabled={saving || savingDraft}
              title={onlyCompletionMissing ? (mode === 'add' ? 'Will be created as an Incomplete Customer — some documents / details are not added yet.' : 'Will stay an Incomplete Customer — some documents / details are still missing.') : undefined}
              className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-sm font-bold text-white cust-btn-primary"
              style={{
                opacity: saving ? 0.8 : 1,
                background: saving ? 'var(--brand-gradient)'
                  : onlyCompletionMissing ? 'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)'
                  : !isFormValid ? '#9ca3af' : 'var(--brand-gradient)',
                cursor: saving ? 'not-allowed' : 'pointer',
              }}>
              <MdSave size={17} /> {saving ? 'Saving...' : reviewId ? (review ? 'Approve' : 'Loading…') : mode === 'edit' ? 'Update Customer' : 'Create Customer'}
            </button>
          </>
        )}
      </div>

      {previewOpen && (
        <CustomerPreviewModal
          onClose={() => setPreviewOpen(false)}
          data={{
            photoUrl: typeof customerPhoto === 'string' ? customerPhoto : null,
            fullName: [firstName, middleName, lastName].filter(Boolean).join(' '),
            email, mobile: mobileNumber ? `${mobileCountryCode} ${mobileNumber}${mobileIsWhatsapp ? ' (WhatsApp)' : ''}` : '',
            secondaryMobile: secondaryNumber ? `${secondaryCountryCode} ${secondaryNumber}${secondaryIsWhatsapp ? ' (WhatsApp)' : ''}` : '',
            aadhar: aadharNumber, pan: pancardNumber, address, dob: dateOfBirth,
            age: age ? `${age.years}y ${age.months}m` : '',
            altName: alternatePersonName, altMobile: alternatePersonMobile ? `${alternatePersonCountryCode} ${alternatePersonMobile}` : '',
            jointOwner: hasJointOwner ? [
              [jointName, jointMiddleName, jointLastName].filter(Boolean).join(' '),
              jointMobile && `${jointCountryCode} ${jointMobile}${jointMobileIsWhatsapp ? ' (WhatsApp)' : ''}`,
              jointEmail, jointDob && `DOB ${jointDob}`, jointAadhar && `Aadhaar ${jointAadhar}`, jointPan && `PAN ${jointPan}`, jointAddress,
            ].filter(Boolean).join(' · ') : '',
            companyName: effectiveCompanyName, projectName, buildingName, wingName, floorLabel,
            // V_22.0 item 9 — these 3 preview rows describe whichever unit
            // type is actually selected, so a shop booking's preview shows
            // its shop no/area instead of blank Flat No/Type/Area rows.
            flatNo: unitType === 'shop' ? (selectedShop?.shop_no || shopNo) : (selectedFlat?.flat_no || flatNo),
            flatType: unitType === 'shop' ? 'Shop' : (selectedFlat?.flat_type || ''),
            flatArea: unitType === 'shop'
              ? (selectedShop?.area_sqft != null ? `${selectedShop.area_sqft} Sq Mt` : '')
              : (selectedFlat?.area_sqft != null ? `${selectedFlat.area_sqft} Sq Mt` : ''),
            parking: wantsParking === 'yes' ? `Yes${parkingNo ? ` · ${parkingNo}` : ''}` : 'No',
            totalCost, bookingDate, bookingAmount, remainingAmount: remainingBookingAmount, remainingDate: remainingBookingDate,
            possessionAmount, installmentDate, emiBefore: monthlyEmiBeforePossession, emiAfter: monthlyEmiAfterPossession, tenure: totalEmiTenure,
            boosterBefore: boosterAmountBeforePossession, boosterAfter: boosterAmountAfterPossession,
            boosterIntervalBefore: boosterIntervalBeforePossession, boosterIntervalAfter: boosterIntervalAfterPossession,
            documents: [
              { label: 'Aadhar Card', value: aadharPhoto },
              { label: 'Pancard', value: pancardPhoto },
              { label: 'Application Form', value: applicationForm },
              { label: 'Declaration Form', value: declarationForm },
              { label: 'Allotment Letter', value: allotmentLetter },
              ...(hasJointOwner ? [
                { label: 'Joint Owner Photo', value: jointPhoto },
                { label: 'Joint Owner Aadhar Card', value: jointAadharPhoto },
                { label: 'Joint Owner Pancard', value: jointPanPhoto },
              ] : []),
            ],
          }}
        />
      )}

      {emiPreviewOpen && (
        <EmiSchemePreviewModal
          t={t}
          onClose={() => setEmiPreviewOpen(false)}
          customerId={mode !== 'add' ? id : undefined}
          inputs={{
            totalCost: Number(totalCost) || 0,
            bookingDate, bookingAmount: Number(bookingAmount) || 0,
            remainingBookingAmount: Number(remainingBookingAmount) || 0, remainingBookingDate,
            possessionAmount: Number(possessionAmount) || 0,
            installmentDate, totalEmiTenure: Number(totalEmiTenure) || 0,
            monthlyEmiBeforePossession: Number(monthlyEmiBeforePossession) || 0,
            monthlyEmiAfterPossession: Number(monthlyEmiAfterPossession) || 0,
            boosterAmountBeforePossession: Number(boosterAmountBeforePossession) || 0,
            boosterIntervalBeforePossession: Number(boosterIntervalBeforePossession) || 0,
            boosterAmountAfterPossession: Number(boosterAmountAfterPossession) || 0,
            boosterIntervalAfterPossession: Number(boosterIntervalAfterPossession) || 0,
          }}
        />
      )}
      {/* V_26.0 — the eye icon on an uploaded document (Add / Edit) opens
          the same preview as View mode; the popup used to exist only there. */}
      {preview && (
        <DocumentViewerModal t={t} label={preview.label} url={preview.url} file={preview.file} onClose={() => setPreview(null)} />
      )}
    </div>
  );
};

export default CustomerDetailsCrudPage;
