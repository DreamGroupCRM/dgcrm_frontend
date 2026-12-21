// ==========================================
// DREAM GROUP CRM - BACKDATED PAYMENT DOT
// ==========================================
// A payment is "backdated" when its Received Date (payment_date) was set to
// a calendar day before the day the entry was actually made (created_at) —
// only an admin can pick a past Received Date, so any such gap is an admin
// backdating a receipt. Shown as a small purple dot next to the date, with
// the day the entry was really made on hover. Derived per row from fields
// every payment list already returns, so it works under any filter.
//
// V_32.0 (client review, 21 Dec) — employees may enter up to 4 days back:
// such an entry shows a GREEN dot; one more than 4 days back (e.g. an admin
// entering a payment of last month) shows the PURPLE dot.
import React from 'react';

const parse = (v: string | null | undefined): Date | null => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

const dmy = (d: Date): string =>
  `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

export const isBackdatedPayment = (paymentDate: string | null | undefined, createdAt: string | null | undefined): boolean => {
  const paid = parse(paymentDate);
  const created = parse(createdAt);
  if (!paid || !created) return false;
  return paid.toDateString() !== created.toDateString() && paid < created;
};

/** Employees may enter a payment up to this many days back (green dot). */
export const EMPLOYEE_BACKDATE_DAYS = 4;

/** Whole calendar days between the Received Date and the day it was entered. */
export const backdatedDays = (paymentDate: string | null | undefined, createdAt: string | null | undefined): number => {
  const paid = parse(paymentDate);
  const created = parse(createdAt);
  if (!paid || !created) return 0;
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(created) - day(paid)) / 86400000);
};

export const BackdatedDot: React.FC<{ paymentDate: string | null | undefined; createdAt: string | null | undefined }> = ({ paymentDate, createdAt }) => {
  if (!isBackdatedPayment(paymentDate, createdAt)) return null;
  const created = parse(createdAt) as Date;
  const days = backdatedDays(paymentDate, createdAt);
  const recent = days <= EMPLOYEE_BACKDATE_DAYS;
  const label = `Backdated Entry on ${dmy(created)} (${days} day${days === 1 ? '' : 's'} back${recent ? '' : ` — more than ${EMPLOYEE_BACKDATE_DAYS} days`})`;
  return (
    <span title={label} aria-label={label} role="img"
      style={{ width: 7, height: 7, borderRadius: '50%', background: recent ? '#16a34a' : '#9333ea', flexShrink: 0, display: 'inline-block', cursor: 'help' }} />
  );
};

export default BackdatedDot;
