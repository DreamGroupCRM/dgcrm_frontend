// ==========================================
// DREAM GROUP CRM — SHARED PHONE NUMBER VALIDATION
// ==========================================
// One place every mobile/phone/WhatsApp/contact field validates against,
// instead of each form hand-rolling its own regex.
//
// V_22.0's global validation pass made every number validate at exactly 10
// digits app-wide regardless of the selected country — reported live
// (Dec 2026) as a bug: a UAE (+971) or Uganda (+256) number, both 9 digits,
// could never be saved because the field insisted on exactly 10. Back to
// validating per the SELECTED country's flag, via libphonenumber-js (same
// library PhoneInput already uses for its country list) — whatever digit
// count is valid for +971 is accepted for +971, +256 for +256, +91 for
// +91, etc., instead of one hardcoded length for every country.
import { parsePhoneNumberFromString } from 'libphonenumber-js/min';

export function phoneNumberError(
  countryCode: string,
  number: string,
  options: { required?: boolean; requiredMessage?: string } = {}
): string {
  const trimmed = (number || '').trim();
  if (!trimmed) {
    return options.required ? (options.requiredMessage || 'Please enter the mobile number.') : '';
  }
  if (!/^\d+$/.test(trimmed)) return 'Mobile number must contain digits only.';
  const code = (countryCode || '+91').trim();
  // Client review — India: exactly 10 digits, starting 6–9 (same rule as the server).
  if (code === '+91' && !/^[6-9]\d{9}$/.test(trimmed)) return 'Please enter a valid 10-digit Indian mobile number (starting with 6, 7, 8 or 9).';
  const parsed = parsePhoneNumberFromString(`${code}${trimmed}`);
  if (!parsed || !parsed.isValid()) {
    return `Please enter a valid mobile number for ${code}.`;
  }
  return '';
}
