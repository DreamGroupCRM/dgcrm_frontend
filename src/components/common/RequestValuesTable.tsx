// ==========================================
// DGCRM — CHANGE REQUEST VALUES TABLE (shared)
// ==========================================
// V_26.0 — a change request's submitted values: every field (blank ones
// too, so a value being cleared is visible), Current vs Proposed for an
// edit, an Admin's corrections marked, and uploaded documents previewable
// (stored uploads are /api/files/... paths). Used by Admin's Pending
// Approval details and the employee's My Requests.
import React, { useState } from 'react';
import { AppTheme } from '../../styles/theme';
import { ChangeRequestRow } from '../../services/changeRequestsService';
import { toLocalYmd } from '../../utils';

// V_26.0 — plain names for the stored field keys (customer and employee
// forms), so a request reads like the form it came from.
const FIELD_LABELS: Record<string, string> = {
  name: 'First Name', middle_name: 'Middle Name', last_name: 'Last Name',
  mobile_is_whatsapp: 'WhatsApp on this Mobile', whatsapp_country_code: 'WhatsApp Country Code', whatsapp_number: 'WhatsApp Number',
  alternate_contact_country_code: 'Alternate Contact Country Code', alternate_contact_mobile: 'Alternate Contact Mobile',
  aadhar_card_no: 'Aadhaar No', pan_card_no: 'PAN No', aadhaar_card_number: 'Aadhaar No', pan_card_number: 'PAN No',
  has_parking: 'Parking', parking_no: 'Parking No', unit_type: 'Unit Type', unit: 'Unit',
  flat_amount: 'Total Flat Cost', booking_amount: 'Booking Amount', booking_date: 'Booking Date',
  pay_after_booking: 'Remaining Booking Amount', pay_after_booking_date: 'Remaining Booking Date',
  possession_amount: 'Possession Amount', possession_date: 'Possession Date',
  installment_amount: 'Monthly EMI Before', installment_tenure: 'EMI Months Before', installment_date: 'EMI Start Date',
  installment_amount1: 'Monthly EMI After', installment_tenure1: 'EMI Months After',
  annual_amount: 'Booster Before', annual_amount_every_months: 'Booster Before — every (months)',
  annual_amount1: 'Booster After', annual_amount2_every_months: 'Booster After — every (months)',
  customer_image: 'Customer Photo', aadhar_card: 'Aadhaar Card', pan_card: 'PAN Card',
  photo_url: 'Photo', aadhaar_card_img: 'Aadhaar Card', pan_card_img: 'PAN Card', residential_address: 'Address',
  assigned_to: 'Assigned To',
  // Client review — the Joint Owner's details (joint_owner_name is their First Name).
  joint_owner_name: 'Joint Owner First Name', joint_owner_middle_name: 'Joint Owner Middle Name', joint_owner_last_name: 'Joint Owner Last Name',
  joint_owner_country_code: 'Joint Owner Country Code', joint_owner_mobile: 'Joint Owner Mobile',
  joint_owner_mobile_is_whatsapp: 'Joint Owner WhatsApp on this Mobile',
  joint_owner_secondary_country_code: 'Joint Owner Secondary Country Code', joint_owner_secondary_mobile: 'Joint Owner Secondary Mobile',
  joint_owner_secondary_is_whatsapp: 'Joint Owner WhatsApp on Secondary', joint_owner_email: 'Joint Owner Email',
  joint_owner_address: 'Joint Owner Address', joint_owner_dob: 'Joint Owner Date of Birth',
  joint_owner_aadhar: 'Joint Owner Aadhaar No', joint_owner_pan: 'Joint Owner PAN No',
  joint_owner_image: 'Joint Owner Photo', joint_owner_aadhar_card: 'Joint Owner Aadhaar Card', joint_owner_pan_card: 'Joint Owner PAN Card',
};
export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
// Internal ids — the unit is shown by name instead (record_unit).
const HIDDEN_KEYS = new Set(['building_id', 'wing_id', 'flat_id', 'shop_id', 'floor_id', 'company_id', 'project_id', 'customer_id']);
// Lower-case codes shown capitalised (flat → Flat, female → Female).
const CAPITALISE_KEYS = new Set(['unit_type', 'gender']);

// V_26.0 — request details: every submitted field (blank ones too, so a
// value being cleared is visible), current vs proposed for an edit, and
// uploaded documents previewable. Stored uploads are /api/files/... paths.
export const isFileValue = (v: unknown): v is string => typeof v === 'string' && v.startsWith('/api/files/');
// V_29.0 (F2) — an empty list ([] or '[]') is blank too, so it never shows as a change.
export const isBlank = (v: unknown) => v === null || v === undefined || v === ''
  || (Array.isArray(v) && v.length === 0) || v === '[]';
// A yes/no stored as 1/0 and sent as true/false is the same answer.
const asBool = (v: unknown): boolean | null =>
  v === true || v === 'true' || v === 1 || v === '1' ? true : v === false || v === 'false' || v === 0 || v === '0' ? false : null;
const isBoolLike = (v: unknown) => typeof v === 'boolean' || v === 'true' || v === 'false';
// V_30.0 — secondary_numbers arrives as an array of {country_code, number,
// is_whatsapp} in old_values (read from customer_phone_numbers) but as a
// JSON string in new_values (the form's raw submission) — normalise both
// to the same shape before formatting or comparing, so a genuinely
// unchanged secondary number doesn't show raw JSON or a false "changed".
type SecondaryPhoneLike = { country_code?: unknown; number?: unknown; is_whatsapp?: unknown };
function parseSecondaryNumbers(v: unknown): { country_code: string; number: string; is_whatsapp: boolean }[] {
  let list: unknown = v;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return (list as SecondaryPhoneLike[])
    .filter((p) => p && typeof p.number === 'string' && p.number.trim() !== '')
    .map((p) => ({
      country_code: typeof p.country_code === 'string' && p.country_code.trim() ? p.country_code : '+91',
      number: String(p.number).trim(),
      is_whatsapp: p.is_whatsapp === true || p.is_whatsapp === 'true',
    }));
}
function displaySecondaryNumbers(v: unknown): string {
  const parsed = parseSecondaryNumbers(v);
  if (parsed.length === 0) return '—';
  return parsed.map((p) => `${p.country_code} ${p.number}${p.is_whatsapp ? ' (WhatsApp)' : ''}`).join('; ');
}
export function displayValue(v: unknown): string {
  if (isBlank(v)) return '—';
  if (typeof v === 'boolean' || v === 'true' || v === 'false') return v === true || v === 'true' ? 'Yes' : 'No';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v)) return toLocalYmd(v).split('-').reverse().join('/');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
// V_26.0 — amounts in ₹ and payment types in the words Payment Received
// uses, so a request reads like the rest of the app (display only).
const MONEY_KEY = /^(amount|maintenance|maintanance\d*)$|_(amount|amnt)\d*$/;
const PAYMENT_TYPE_LABEL: Record<string, string> = {
  BookingAmount: 'Booking Amount', PayAfterbooking: 'Remaining Booking Amount', EMIAmount: 'EMI',
  PossessionAmount: 'Possession Amount', AnnualAmount: 'Booster Before', AnnualAmount1: 'Booster After',
};
const isNumeric = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v));
// For an amount, "500000" and the stored "500000.00" are the same value.
export const sameValue = (a: unknown, b: unknown, key?: string) =>
  (isBlank(a) && isBlank(b))
  || ((isBoolLike(a) || isBoolLike(b)) && asBool(a) !== null && asBool(a) === asBool(b))
  || (key === 'secondary_numbers' ? JSON.stringify(parseSecondaryNumbers(a)) === JSON.stringify(parseSecondaryNumbers(b))
    : key && MONEY_KEY.test(key) && isNumeric(a) && isNumeric(b) ? Number(a) === Number(b) : displayValue(a) === displayValue(b));

export function displayFieldValue(key: string, v: unknown): string {
  if (key === 'secondary_numbers') return displaySecondaryNumbers(v);
  if (isBlank(v)) return '—';
  if (MONEY_KEY.test(key) && v !== true && v !== false && v !== '' && Number.isFinite(Number(v))) {
    return `₹${Number(v).toLocaleString('en-IN')}`;
  }
  if ((key === 'payment_type' || key === 'payment_for') && typeof v === 'string') return PAYMENT_TYPE_LABEL[v] ?? v;
  if (CAPITALISE_KEYS.has(key) && typeof v === 'string') return v.charAt(0).toUpperCase() + v.slice(1);
  return displayValue(v);
}

/**
 * V_30.0 — unit_type is never stored on the Customer record itself (only
 * wing_id/flat_id vs shop_id are), so old_values never has it; derive the
 * customer's current unit type from its own ids for a fair compare.
 * V_31.0 — shared by every view of a request (table, form view, list).
 */
export function withOldUnitType(rawOld: Record<string, unknown>): Record<string, unknown> {
  return 'unit_type' in rawOld ? rawOld : { ...rawOld, unit_type: rawOld.shop_id ? 'shop' : rawOld.flat_id ? 'flat' : undefined };
}

/**
 * V_31.0 — a customer edit that moves the booking to another unit: the
 * unit before and as proposed, by name (null when the unit is not changed
 * or the server did not send the names).
 */
export function unitChange(row: ChangeRequestRow): { from: string | null; to: string | null } | null {
  if (row.module !== 'customer' || row.action !== 'edit' || row.old_unit === undefined) return null;
  const sent = { ...(row.new_values ?? {}), ...(row.admin_values ?? {}) };
  if (!['building_id', 'wing_id', 'flat_id', 'shop_id'].some((k) => k in sent)) return null;
  const from = row.old_unit ?? null; const to = row.new_unit ?? null;
  return from === to ? null : { from, to };
}

/**
 * The rows a request shows (and which of them change on approval). Shared
 * by the table below and the review banner's "N fields changed", so the
 * two can never disagree.
 */
export function requestEntries(row: ChangeRequestRow) {
  // A reassignment reads like an edit: Assigned To, current vs proposed.
  const isEdit = row.action === 'edit' || row.action === 'reassign';
  // A delete request shows the record being deleted.
  const adminValues = row.admin_values ?? {};
  const source = row.action === 'delete' ? (row.old_values ?? {}) : { ...(row.new_values ?? {}), ...adminValues };
  const rawOld = row.old_values ?? {};
  // V_30.0 — unit_type is never stored on the Customer record itself (only
  // wing_id/flat_id vs shop_id are), so old_values never has this key —
  // every edit falsely showed it as "changed". Derive the customer's actual
  // current unit type from old_values' own shop_id/flat_id for a fair compare.
  const oldBase: Record<string, unknown> = withOldUnitType(rawOld);
  // V_31.0 — a customer edit that moves the booking (another flat / wing /
  // building / shop) used to show NOTHING: the unit's ids are internal
  // (HIDDEN_KEYS) and the unit by name was only shown for a new customer,
  // so the banner said "3 fields changed" over "Nothing changes on
  // approval". The unit is now one row, by name, current vs proposed.
  const unitKeys = ['building_id', 'wing_id', 'flat_id', 'shop_id'];
  const showUnit = row.module === 'customer' && row.action === 'edit' && row.old_unit !== undefined
    && unitKeys.some((k) => k in source);
  const old: Record<string, unknown> = showUnit ? { ...oldBase, unit: row.old_unit ?? null } : oldBase;
  // V_26.0 — a new record: only what was filled in (no blanks, ₹0 or "No"),
  // with the unit by name instead of its ids. A payment's customer is named
  // in the popup header instead of by id.
  const isCreate = row.action === 'create';
  const unitEntry: [string, unknown][] = isCreate && row.record_unit ? [['unit', row.record_unit]]
    : showUnit ? [['unit', row.new_unit ?? null]] : [];
  const all = [...unitEntry, ...Object.entries(source).filter(([k, v]) => !HIDDEN_KEYS.has(k)
    && (isEdit || !isBlank(v) || k in old)
    && !(isCreate && (v === false || v === 'false' || (isNumeric(v) && Number(v) === 0)))
    && (row.action !== 'reassign' || k === 'assigned_to'))];
  // An edit: what changes comes first; the rest only on "Show all fields".
  const isChanged = ([k, v]: [string, unknown]) => isEdit && !sameValue(old[k], v, k);
  const changedEntries = all.filter(isChanged);
  return { isEdit, isCreate, source, old, all, adminValues, isChanged, changedEntries };
}

export const RequestValuesTable: React.FC<{
  t: AppTheme; isDark: boolean; row: ChangeRequestRow; onPreview: (doc: { label: string; url: string }) => void;
}> = ({ t, isDark, row, onPreview }) => {
  const [showAll, setShowAll] = useState(false);
  const { isEdit, old, all, adminValues, isChanged, changedEntries } = requestEntries(row);
  const unchangedCount = isEdit ? all.length - changedEntries.length : 0;
  const entries = isEdit ? (showAll ? [...changedEntries, ...all.filter((e) => !isChanged(e))] : changedEntries) : all;
  const cellStyle: React.CSSProperties = { padding: '7px 8px', fontSize: 12, borderTop: `1px solid ${t.divider}`, verticalAlign: 'top', wordBreak: 'break-word' };
  // V_31.0 — the booked unit reads like the form's own fields.
  const rowLabel = (key: string, value: unknown) => (key === 'unit'
    ? (/\bShop\b/.test(`${value ?? ''} ${old.unit ?? ''}`) ? 'Building / Shop' : 'Building / Wing / Flat') : fieldLabel(key));
  const valueCell = (v: unknown, label: string, key: string) => isFileValue(v)
    ? <button type="button" onClick={() => onPreview({ label, url: v })} className="master-icon-btn" style={{ fontSize: 12, padding: '2px 8px', width: 'auto' }}>View document</button>
    : <span>{displayFieldValue(key, v)}</span>;
  return (
    <div className="master-table-scroll">
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ color: t.textSecondary, fontSize: 11, textAlign: 'left' }}>
            <th style={{ padding: '6px 8px' }}>Field</th>
            {isEdit && <th style={{ padding: '6px 8px' }}>Current</th>}
            <th style={{ padding: '6px 8px' }}>{isEdit ? 'Proposed' : 'Value'}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([key, value]) => {
            const changed = isEdit && !sameValue(old[key], value, key);
            const cleared = changed && isBlank(value) && !isBlank(old[key]);
            return (
              <tr key={key} style={{ background: changed ? (isDark ? 'rgba(234,179,8,0.12)' : '#fefce8') : undefined, color: t.textPrimary }}>
                <td style={{ ...cellStyle, color: t.textSecondary, fontWeight: 600, whiteSpace: 'nowrap' }}>{rowLabel(key, value)}</td>
                {isEdit && <td style={cellStyle}>{valueCell(old[key], fieldLabel(key), key)}</td>}
                <td style={{ ...cellStyle, fontWeight: changed ? 700 : 400 }}>
                  {cleared ? <span style={{ color: '#dc2626' }}>(cleared)</span> : valueCell(value, fieldLabel(key), key)}
                  {key in adminValues && (
                    <div style={{ fontSize: 10.5, fontWeight: 400, color: '#2563eb', marginTop: 2 }}>
                      Edited by Admin{isFileValue(row.new_values?.[key]) ? '' : ` · employee sent: ${displayFieldValue(key, row.new_values?.[key])}`}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {isEdit && (
        <div className="flex items-center justify-between flex-wrap gap-2" style={{ fontSize: 11, color: t.textSecondary, marginTop: 6 }}>
          <span>{changedEntries.length === 0 ? 'Nothing changes on approval.' : `${changedEntries.length} field${changedEntries.length === 1 ? '' : 's'} change on approval (highlighted).`}</span>
          {unchangedCount > 0 && (
            <button type="button" onClick={() => setShowAll((v) => !v)}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--brand-ink)', fontWeight: 700, fontSize: 11 }}>
              {showAll ? 'Show changed fields only' : `Show all fields (${unchangedCount} unchanged)`}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
