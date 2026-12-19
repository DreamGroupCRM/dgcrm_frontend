// ==========================================
// DGCRM — PAYMENT RECEIPT SHEET (shared by View + Download)
// ==========================================
// A same-to-same copy of Dream Builders' printed receipt book: the header
// (GSTIN, PAYMENT RECEIPT badge, DREAM BUILDERS, address/mobile, logo),
// the Building / Flat No. / Wing / EMI Month / Payment Type box, and the body
// lines are fixed exactly as printed on the book — only the blanks are
// filled in with the payment's data.
//
// One component for both uses so they can never drift apart:
//  - PaymentReceiptViewModal shows it on screen;
//  - paymentPdfExport captures this same sheet into the downloaded PDF.
// Everything is inline-styled with a fixed 840px design width and system
// fonts, so it renders identically inside the PDF capture frame (which has
// none of the app's stylesheets).
import React from 'react';
// Transparent-background version of the brand logo (logo_dream_group.png
// has a black background that shows as a box on a white receipt).
import logoUrl from '../../assets/images/favicon_logo.png';
import { PaymentReceipt, ReceiptIssuer } from '../../types/index';
import { numberToIndianWords, toLocalYmd, wingShort } from '../../utils';
import { paymentForLabel } from '../../services/paymentService';
import { emiPaymentType, emiMonthBadges } from '../../utils/emiMonths';
import { ordinalLabelText } from './MultiPaymentParts';

export const RECEIPT_SHEET_WIDTH = 840;

/**
 * 'payment' — money received from the customer (the printed book as is).
 * 'cancelled' — a cancelled booking's refund (receipt no. C_FY_MM_n): the
 * same sheet, badged CANCELLED RECEIPT and made out to the customer.
 */
export type ReceiptVariant = 'payment' | 'cancelled';
export const RECEIPT_LOGO_URL = logoUrl;

// Dream Builders' header exactly as printed on its receipt book. V_29.0 —
// the receipt is issued by the building's company (data.issuer from the
// server); this is the fallback when the server sends none.
const DREAM_BUILDERS: ReceiptIssuer = {
  name: 'Dream Builders',
  gstin: '27AAWFD9851G1ZQ',
  address_lines: [
    'A-01, Al- Fatah Apt., Sai Nagar, Opp. Police Station, Nalasopara (W),',
    'Dist. Palghar - 401 203. Mob.: +91 7414992571 / 8855996468',
  ],
};

/** The receipt's closing line (owner's wording, Nov 2026). */
export const receiptClosingLine = (issuerName: string): string =>
  `This is a computer-generated payment receipt issued by ${issuerName}. No manual signature is required for this receipt. Please retain it for your records.`;

const BLUE = '#1f3a93';      // receipt-book blue (borders, labels, title)
const INK = '#0f172a';       // filled-in values
// Printed labels are a condensed bold face; the company name a rounded
// geometric face. Each falls back to the closest common system font.
const LABEL_FONT = '"Arial Narrow", "Roboto Condensed", "Helvetica Neue Condensed", Arial, sans-serif';
const TITLE_FONT = '"Century Gothic", "Futura", "Avenir Next", "Trebuchet MS", Arial, sans-serif';
const VALUE_FONT = 'Arial, Helvetica, sans-serif';

const amountText = (n: number): string => Math.round(n || 0).toLocaleString('en-IN');
const formatDMY = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const [y, m, d] = toLocalYmd(iso).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
};
const monthYear = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const [y, m] = toLocalYmd(iso).slice(0, 7).split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return y && m ? `${names[Number(m) - 1]} ${y}` : '';
};

/** The filled-in values for the receipt's blanks, from the API data. */

// Client review — a Multiple Payment's parts by their full names
// ("Booking Amount + Remaining Booking Amount + EMI Before"), and each
// part's own Payment Date. Same wording as the emailed PDF (receiptEmail.ts).
type GroupPartLike = { payment_type: string; payment_tag: string | null; is_after_possession_emi?: boolean; emi_months?: { date: string | null; completes: boolean; applied: number; installment: number; no?: number | null }[]; inst_date?: string | null; installment_no?: number | null };
const partBaseLabel = (it: GroupPartLike): string => (it.payment_tag === 'Extra Pay' ? 'Extra Pay'
  : it.payment_type === 'EMIAmount' ? (it.is_after_possession_emi ? 'EMI After' : 'EMI Before')
  : paymentForLabel(it.payment_type));
/** Client review — which EMI / Booster of the schedule a payment is: EMI from the months it cleared, else its installment number. */
const partNos = (it: GroupPartLike): number[] => {
  if (it.payment_tag === 'Extra Pay') return [];
  const one = it.installment_no ? [it.installment_no] : [];
  if (it.payment_type === 'EMIAmount') {
    const nos = (it.emi_months ?? []).map((m) => m.no).filter((n): n is number => typeof n === 'number' && n > 0);
    return nos.length ? nos : one;
  }
  return it.payment_type === 'AnnualAmount' || it.payment_type === 'AnnualAmount1' ? one : [];
};
/** Same pattern as Payment Received / History: "2nd EMI Before", "1st Booster Before" (suffix raised when drawn). */
const partLabel = (it: GroupPartLike): string => ordinalLabelText(partBaseLabel(it), partNos(it));
const partFullLabel = (it: GroupPartLike): string => (partNos(it).length ? partLabel(it)
  : it.payment_type === 'EMIAmount' && it.payment_tag !== 'Extra Pay' ? emiPaymentType(partBaseLabel(it), it.emi_months as never) : partBaseLabel(it));
/** Draws "2nd" with the suffix raised. */
const withOrdinals = (text: string): React.ReactNode => {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(/(\d+)(st|nd|rd|th)\b/g)) {
    const at = m.index ?? 0;
    out.push(text.slice(last, at) + m[1], <sup key={at} style={{ fontSize: '0.65em', verticalAlign: 'super', lineHeight: 0 }}>{m[2]}</sup>);
    last = at + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
};
/** Client review — every Payment Date of a payment (one per EMI month it cleared), else its installment date. Same as receiptEmail.ts. */
const allPaymentDates = (months: { date: string | null }[] | undefined, instDate: string | null | undefined): string[] => {
  const dates = [...new Set((months ?? []).map((m) => (m.date ? toLocalYmd(m.date) : '')).filter(Boolean))].sort();
  return dates.length ? dates.map((d) => formatDMY(d)) : [formatDMY(instDate ?? null)].filter(Boolean);
};
/** Client review — one part of a Multiple Payment after the sum: "Booking Amount = ₹2,00,000". */
const partSumText = (it: GroupPartLike & { amount: number }): string => `${partLabel(it)} = ₹${amountText(Number(it.amount))}`;
/**
 * Client review — an EMI payment that cleared several EMIs shows what went
 * into each, in schedule order: "1st EMI Before = ₹15,000", "2nd EMI Before = ₹5,000".
 * Anything else is one part. Same as receiptEmail.ts.
 */
const splitSumTexts = (it: GroupPartLike & { amount: number }): string[] => {
  const months = it.payment_type === 'EMIAmount' && it.payment_tag !== 'Extra Pay' ? (it.emi_months ?? []) : [];
  if (months.length < 2) return [partSumText(it)];
  return [...months]
    .sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')))
    .map((m) => `${m.no ? ordinalLabelText(partBaseLabel(it), [m.no]) : `${partBaseLabel(it)} ${monthYear(m.date)}`} = ₹${amountText(Number(m.applied))}`);
};
/** Client review — "A/401": the wing without the word "Wing", then the flat number only. Same as receiptEmail.ts. */
export const wingFlatText = (wing: string, flat: string): string => {
  const w = wingShort(wing);
  const f = (flat || '').replace(/^\s*flat\s*(no\.?)?\s*/i, '').trim();
  return w && f ? `${w}/${f}` : f || w;
};
const firstMonth = (months: { date: string | null }[] | undefined): string => monthYear((months ?? []).find((m) => m.date)?.date ?? null);

export function receiptFields(data: PaymentReceipt, variant: ReceiptVariant = 'payment') {
  const { transaction: tx, customer } = data;
  const group = variant === 'cancelled' ? [] : (data.group_items ?? []);
  const isGroup = group.length > 1;
  const total = (isGroup ? group.reduce((sum, it) => sum + Number(it.amount || 0), 0) : tx.amount) + (tx.maintenance || 0);
  const mode = (tx.mode_of_payment || '').trim();
  const isCheque = /cheque/i.test(mode);
  const isEmi = tx.payment_type === 'EMIAmount';
  const typeLabel = tx.payment_tag === 'Extra Pay' ? 'Extra Pay' : paymentForLabel(tx.payment_type);
  // The single payment as a part, for its "2nd EMI Before" / "1st Booster Before" label.
  const self: GroupPartLike = { payment_type: tx.payment_type, payment_tag: tx.payment_tag ?? null, is_after_possession_emi: Boolean(tx.is_after_possession_emi),
    emi_months: isEmi ? (data.emi_months ?? []) : [], installment_no: data.installment_no ?? null };

  return {
    building: customer.building_name || '',
    flatNo: customer.flat_no || '',
    wing: customer.wing_name || '',
    // Client review — Wing and Flat in one cell ("A-Wing/401"); the freed row shows PAYMENT DATE.
    wingFlat: wingFlatText(customer.wing_name || '', customer.flat_no || ''),
    paymentDate: variant === 'cancelled' ? ''
      // Client review — every date, as Payment Received shows them ("10/10/2026 | 10/11/2026").
      : isGroup ? [...new Set(group.flatMap((it) => (it.payment_tag === 'Extra Pay' ? [] : allPaymentDates(it.emi_months, it.inst_date))))].join(', ')
      : tx.payment_tag === 'Extra Pay' ? '' : allPaymentDates(isEmi ? data.emi_months : [], tx.inst_date).join(', '),
    // V_31.0 — the EMI month(s) this payment cleared ("Sep–Nov 2026" when
    // one payment covered several), else the entered installment month.
    emiMonth: isGroup ? firstMonth(group.flatMap((it) => it.emi_months ?? []))
      : (isEmi && variant !== 'cancelled' && firstMonth(data.emi_months)) || monthYear(tx.inst_date),
    // Client review — several EMI months, plain text: "JAN | FEB | MAR".
    emiMonthBadges: variant === 'cancelled' ? [] : isGroup ? emiMonthBadges(group.flatMap((it) => it.emi_months ?? [])) : isEmi ? emiMonthBadges(data.emi_months) : [],
    // V_31.0 — "PAYMENT TYPE" (was "EMI NO."): what the payment was for,
    // with how many EMI months it cleared.
    // Client review — the PAYMENT TYPE and PAYMENT DATE cells list each one
    // in full (no "…"): each type on its own line, the dates two to a line.
    paymentTypeItems: (variant === 'cancelled' ? ['Refund']
      : isGroup ? group.map(partFullLabel)
      : [partNos(self).length ? partLabel(self)
        : isEmi && tx.payment_tag !== 'Extra Pay' ? emiPaymentType(typeLabel, data.emi_months) : typeLabel]),
    paymentDateItems: variant === 'cancelled' ? []
      : isGroup ? [...new Set(group.flatMap((it) => (it.payment_tag === 'Extra Pay' ? [] : allPaymentDates(it.emi_months, it.inst_date))))]
      : tx.payment_tag === 'Extra Pay' ? [] : allPaymentDates(isEmi ? data.emi_months : [], tx.inst_date),
    paymentType: variant === 'cancelled' ? 'Refund'
      // V_31.0 — a Multiple Payment: every type paid in this one entry.
      : isGroup ? group.map(partFullLabel).join(', ')
      : partNos(self).length ? partLabel(self)
      : isEmi && tx.payment_tag !== 'Extra Pay' ? emiPaymentType(typeLabel, data.emi_months) : typeLabel,
    receiptNo: tx.receipt_number || 'Pending Approval',
    date: formatDMY(tx.payment_date || tx.date || tx.created_at),
    // Client review — both owners: "Primary & Joint (C001)".
    receivedFrom: `${customer.customer_name || ''}${customer.joint_owner_name ? ` & ${customer.joint_owner_name}` : ''}${customer.customer_code ? `  (${customer.customer_code})` : ''}`.trim(),
    // Client review — the sheet draws "Name (C078)" in plain text.
    receivedFromName: `${customer.customer_name || ''}${customer.joint_owner_name ? ` & ${customer.joint_owner_name}` : ''}`.trim(),
    customerCode: customer.customer_code || '',
    sum: amountText(total),
    // V_31.0 — a Multiple Payment's split, shown after the sum.
    // Client review — a Multiple Payment's parts, shown in brackets after the sum.
    // Client review — also a single EMI payment that cleared several EMIs.
    paymentParts: isGroup ? group.flatMap(splitSumTexts)
      : variant !== 'cancelled' && isEmi && tx.payment_tag !== 'Extra Pay' ? (() => {
        const parts = splitSumTexts({ ...self, amount: Number(tx.amount) });
        return parts.length > 1 ? parts : [];
      })() : [],
    total: amountText(total),
    inWords: total ? numberToIndianWords(total) : '',
    cashOrCheque: isCheque ? (tx.cheque_number || 'Cheque') : (mode || ''),
    dated: isCheque ? formatDMY(tx.clearance_date) : '',
    bank: '',
  };
}

// ── Small layout pieces ──────────────────────────────────────────────────
const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span style={{ color: BLUE, fontFamily: LABEL_FONT, fontWeight: 700, fontSize: 17, letterSpacing: 0.1, whiteSpace: 'nowrap' }}>{children}</span>
);
// A filled-in blank: the value sits on the receipt's ruled line. V_29.0 —
// the line is its own filled bar (not a border on the clipped text), so it
// is also there in the downloaded PDF, where the border was dropped.
const Blank: React.FC<{ value: string; flex?: number; big?: boolean }> = ({ value, flex = 1, big }) => (
  <span style={{ flex, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
    {/* The value keeps the full line width, so the PDF capture
        (html2canvas) never cuts the text short. */}
    <span style={{
      display: 'block', padding: '0 6px 2px', color: INK, fontFamily: VALUE_FONT,
      // V_31.0 — a long value (a Multiple Payment's split) gets smaller
      // rather than cut off.
      fontWeight: 700, fontSize: big ? 18 : value.length > 62 ? 12.5 : value.length > 50 ? 14 : 16, lineHeight: 1.25, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
    }}>{value || '\u00A0'}</span>
    <span style={{ display: 'block', height: 2, background: BLUE }} />
  </span>
);
const Row: React.FC<{ children: React.ReactNode; align?: 'flex-end' | 'baseline' }> = ({ children, align = 'flex-end' }) => (
  <div style={{ display: 'flex', alignItems: align, gap: 10, marginBottom: 24 }}>{children}</div>
);

// Client review — UAT only: the server sends `watermark` with the receipt
// data ("This receipt is not original receipt it is Dummy"); on live it is
// null. Drawn on both the on-screen view and the downloaded PDF.
export const ReceiptSheet: React.FC<{ data: PaymentReceipt; onLogoLoad?: () => void; logoSrc?: string; variant?: ReceiptVariant }> = ({ data, onLogoLoad, logoSrc, variant = 'payment' }) => {
  const watermark = data.watermark || null;
  const f = receiptFields(data, variant);
  const cancelled = variant === 'cancelled';
  const issuer = data.issuer?.name ? data.issuer : DREAM_BUILDERS;
  const company = issuer.name.toUpperCase();
  // Client review — a Multiple Payment, or one EMI payment that cleared
  // several EMIs: what went where is listed after THE SUM OF RUPEES.
  const multi = f.paymentParts.length > 1;
  const emiMonthText = f.emiMonthBadges.length > 1 ? f.emiMonthBadges.join(', ') : f.emiMonth;
  // Client review — a Multiple Payment shows the same five rows as a single one.
  const infoRows: [string, string][] = [['BUILDING', f.building], ['WING / FLAT', f.wingFlat], ['EMI MONTH', emiMonthText], ['PAYMENT TYPE', f.paymentType], ['PAYMENT DATE', f.paymentDate]];
  return (
    <div style={{ width: RECEIPT_SHEET_WIDTH, background: '#fff', padding: 14, fontFamily: VALUE_FONT, boxSizing: 'border-box', position: 'relative' }}>
      {/* UAT test copy only: never on the live site. */}
      {watermark && (
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 5, display: 'flex', flexDirection: 'column', justifyContent: 'space-around', alignItems: 'center' }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ transform: 'rotate(-18deg)', color: 'rgba(220, 38, 38, 0.22)', fontSize: 30, fontWeight: 800, fontFamily: VALUE_FONT, whiteSpace: 'nowrap', letterSpacing: 0.5 }}>
              {watermark}
            </div>
          ))}
        </div>
      )}
      <div style={{ border: `2.5px solid ${BLUE}`, boxSizing: 'border-box' }}>
        {/* ── Header: printed company block (left) + unit/EMI box (right) ── */}
        <div style={{ display: 'flex', borderBottom: `2.5px solid ${BLUE}` }}>
          <div style={{ flex: 1, minWidth: 0, padding: '0 10px 8px 14px', position: 'relative' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <span style={{ color: BLUE, fontFamily: LABEL_FONT, fontWeight: 700, fontSize: 16, whiteSpace: 'nowrap', marginTop: 16, minHeight: 20 }}>
                {issuer.gstin ? `GSTIN : ${issuer.gstin}` : '\u00A0'}
              </span>
              <span style={{ background: BLUE, color: '#fff', fontFamily: LABEL_FONT, fontWeight: 700, fontSize: 15, padding: '9px 12px 7px', borderRadius: '0 0 9px 9px', whiteSpace: 'nowrap' }}>
                {cancelled ? 'CANCELLED RECEIPT' : 'PAYMENT RECEIPT'}
              </span>
            </div>
            {/* V_30.0 — client-reported: the logo sat alone in the header's
                top-right corner, far from the company name below it. Moved
                to sit right beside DREAM BUILDERS instead, as one lockup —
                the usual logo+wordmark pairing — rather than floating apart. */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 18 }}>
              <img src={logoSrc || logoUrl} alt="" onLoad={onLogoLoad} onError={onLogoLoad}
                style={{ width: 54, height: 54, objectFit: 'contain', flexShrink: 0 }} />
              <div style={{ color: BLUE, fontFamily: TITLE_FONT, fontWeight: 400, fontSize: company.length > 18 ? 26 : 38, letterSpacing: 1.5, lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden' }}>
                {company}
              </div>
            </div>
            <div style={{ height: 3, background: '#1e293b', margin: '6px 0 7px 0' }} />
            <div style={{ color: '#1e293b', fontFamily: LABEL_FONT, fontWeight: 700, fontSize: 12.5, lineHeight: 1.45, whiteSpace: 'nowrap' }}>
              {issuer.address_lines.slice(0, 2).map((l) => <div key={l}>{l}</div>)}
            </div>
          </div>
          <div style={{ width: 310, borderLeft: `2.5px solid ${BLUE}`, display: 'flex', flexDirection: 'column' }}>
            {infoRows.map(([label, value], i) => (
              <div key={label} style={{ flex: '1 0 auto', display: 'flex', borderTop: i ? `2px solid ${BLUE}` : 'none', minHeight: 36 }}>
                <div style={{ width: 118, borderRight: `2px solid ${BLUE}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ color: '#1e293b', fontFamily: LABEL_FONT, fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap' }}>{label}</span>
                </div>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', padding: '0 10px' }}>

                  {/* Client review — PAYMENT TYPE: each type on its own line
                      (full names); PAYMENT DATE: every date, two to a line. Never cut off. */}
                  {label === 'PAYMENT TYPE' || (label === 'PAYMENT DATE' && f.paymentDateItems.length > 1) ? (
                    label === 'PAYMENT DATE' ? (
                      <span title={value} style={{ display: 'grid', gridTemplateColumns: 'repeat(2, max-content)', columnGap: 4, rowGap: 1, padding: '4px 0',
                        color: INK, fontWeight: 700, fontSize: 13, lineHeight: 1.3, fontVariantNumeric: 'tabular-nums' }}>
                        {f.paymentDateItems.map((d, k) => <span key={k} style={{ whiteSpace: 'nowrap' }}>{d}{k < f.paymentDateItems.length - 1 ? ',' : ''}</span>)}
                      </span>
                    ) : (
                      <span title={value} style={{ display: 'flex', flexDirection: 'column', rowGap: 1, padding: '4px 0',
                        color: INK, fontWeight: 700, fontSize: f.paymentTypeItems.length > 1 ? 13 : value.length > 16 ? 13 : 15, lineHeight: 1.3 }}>
                        {f.paymentTypeItems.map((it, k) => <span key={k} style={{ whiteSpace: 'nowrap' }}>{withOrdinals(it)}{k < f.paymentTypeItems.length - 1 ? ',' : ''}</span>)}
                      </span>
                    )
                  ) : (
                  <span title={value} style={value.length > 22
                    // Client review — up to 3-4 short lines for a Multiple Payment's names / dates.
                    ? { color: INK, fontWeight: 700, fontSize: value.length > 70 ? 10 : value.length > 34 ? 11 : 12, lineHeight: 1.15, padding: '3px 0', whiteSpace: 'normal', overflowWrap: 'anywhere' }
                    : { color: INK, fontWeight: 700, fontSize: value.length > 16 ? 13 : 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{withOrdinals(value)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── Body ── */}
        <div style={{ padding: '24px 28px 14px' }}>
          <Row>
            <Label>RECEIPT NO.</Label>
            <span style={{ flex: 1.2, color: INK, fontWeight: 700, fontSize: 26, fontFamily: 'Georgia, "Times New Roman", serif', padding: '0 12px', lineHeight: 1 }}>{f.receiptNo}</span>
            <Label>DATE :</Label>
            <Blank value={f.date} flex={0.8} />
          </Row>
          <Row>
            <Label>{cancelled ? 'REFUNDED TO' : 'RECEIVED WITH THANKS FROM'}</Label>
            {/* Client review — the Customer ID in plain text, in brackets: "Name (C078)". */}
            <Blank value={`${f.receivedFromName}${f.customerCode ? ` (${f.customerCode})` : ''}`} big />
          </Row>
          {/* Client review — a breakup on two lines must not move the label or the total: both sit on the first line. */}
          <Row align={multi ? 'baseline' : 'flex-end'}>
            {/* V_29.0 (18 Nov) — one amount, written as "1,50,000/-" like the ₹ box. */}
            <Label>THE SUM OF RUPEES</Label>
            {/* Client review — a Multiple Payment: the total, then each part in brackets
                ("3,10,000/- (₹2,00,000 - Booking Amount, ₹1,00,000 - Remaining Booking Amount, ₹10,000 - 1st EMI Before)"). */}
            {multi ? (
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                {/* Client review — the total stays big, bold and in place; the
                    breakup in brackets runs beside it, and a second line
                    starts right under the bracket. */}
                <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '0 6px 2px', color: INK, fontFamily: VALUE_FONT, fontWeight: 700 }}>
                  <span style={{ fontSize: 20, fontWeight: 800, whiteSpace: 'nowrap', flexShrink: 0, lineHeight: 1.2 }}>{f.sum}/-</span>
                  {/* Client review — "Booking Amount = ₹2,00,000 + Remaining Booking Amount = ₹1,00,000 + …":
                      a name is never split; one that does not fit starts the next line. */}
                  <span style={{ flex: 1, minWidth: 0, fontSize: 15, lineHeight: 1.35 }}>
                    {f.paymentParts.map((part, k) => (
                      <React.Fragment key={k}>
                        <span style={{ whiteSpace: 'nowrap' }}>{k === 0 ? '(' : ''}{withOrdinals(part)}{k === f.paymentParts.length - 1 ? ')' : ''}</span>
                        {k < f.paymentParts.length - 1 ? ' + ' : ''}
                      </React.Fragment>
                    ))}
                  </span>
                </span>
                <span style={{ display: 'block', height: 2, background: BLUE }} />
              </span>
            ) : <Blank value={f.sum ? `${f.sum}/-` : ''} />}
          </Row>
          <Row>
            <Label>IN WORDS</Label>
            <Blank value={f.inWords} />
          </Row>
          <Row>
            {/* V_29.0 (18 Nov) — DATED and BANK blanks removed at the client's request. */}
            <Label>BY CASH / CHEQUE NO.</Label>
            <Blank value={f.cashOrCheque} />
          </Row>

          {/* ── Footer: ₹ box. V_29.0 (18 Nov) — no "For <COMPANY>": the name is in the header. ── */}
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginTop: 4 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'stretch', border: `2.5px solid ${BLUE}`, width: 320, height: 60 }}>
                <div style={{ width: 62, background: BLUE, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 34, fontWeight: 700 }}>₹</div>
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', padding: '0 12px', color: INK, fontWeight: 800, fontSize: 24 }}>
                  {f.total}/-
                </div>
              </div>
              <div style={{ color: '#1e293b', fontFamily: LABEL_FONT, fontWeight: 700, fontSize: 15, marginTop: 8, paddingLeft: 26 }}>Cheques are subject to realisation</div>
            </div>
          </div>
          {/* V_26.0 — system generated: no signature line. */}
          <div style={{ textAlign: 'center', color: '#475569', fontFamily: LABEL_FONT, fontStyle: 'italic', fontSize: 12.5, lineHeight: 1.4, marginTop: 18, padding: '0 8px' }}>
            {receiptClosingLine(issuer.name)}
          </div>
        </div>
      </div>
    </div>
  );
};
