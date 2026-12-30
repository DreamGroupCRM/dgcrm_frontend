// V_33.0 (31 Dec, client) — "Take the tour": a step-by-step guide through
// the Maintenance screens. It only shows things: it opens each screen,
// highlights the real control (data-tour="…") and explains it; when that
// control is not on screen yet (e.g. no flat set up), the card shows a small
// example instead. Nothing is saved anywhere, so it is safe on Live.
import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AppTheme } from '../../styles/theme';

export type TourTab = 'dashboard' | 'collection' | 'master' | 'setup' | 'ledger';
interface Step { tab: TourTab; target?: string; title: string; body: string; example?: { label: string; value: string }[] }

const ADMIN_STEPS: Step[] = [
  { tab: 'dashboard', title: 'Welcome to Maintenance',
    body: 'Society maintenance for each flat: monthly charges, payments, receipts and old dues. It is separate from the flat purchase instalments (EMI) — no interest, no penalty, nothing changes there.' },
  { tab: 'master', target: 'rate', title: '1 · Set the monthly rate',
    body: 'Pick a building and enter its monthly rate and the month it starts. A single flat can have its own rate. A new rate starts after the months already billed, so old months never change.',
    example: [{ label: 'Tower A', value: '₹1,800 / month from Jan 2026' }, { label: 'Rate rise', value: '₹2,000 from Jul 2026 · Jan–Jun stay ₹1,800' }] },
  { tab: 'master', target: 'setup-btn', title: '2 · Set up each flat',
    body: 'Press “Set up” on a flat — or tick many flats (or “Select all not set up”) and press “Set up selected” to do them in one go; each flat’s customer comes from the CRM. New possession: billing starts from a month you pick. Old building: enter the last month covered by the paper register — the CRM bills only the months after it, so nothing is counted twice.',
    example: [{ label: 'New possession', value: 'Possession 14 Nov → billing from Dec' }, { label: 'Old building', value: 'Register up to Dec 2025 → CRM from Jan 2026' }] },
  { tab: 'setup', target: 'setup-modes', title: '3 · Old dues or advance',
    body: 'Old building: enter the old due (or advance) as one net figure, or month by month from the register with its receipts. New building: a 5-year advance plan — money paid in advance is used month by month automatically.',
    example: [{ label: '₹60,000 for 60 months at ₹1,000', value: 'Months 1–60: ₹0 due · month 61: due' }, { label: 'Paid in full in advance', value: 'Rate stays ₹1,000 for the 60 months' }] },
  { tab: 'dashboard', target: 'run-billing', title: '4 · Billing is automatic',
    body: 'Every month is added by itself (each hour it checks for missing months). “Run billing now” does the same at once and is safe to press again — a month is never billed twice.' },
  { tab: 'collection', target: 'collect-list', title: '5 · Collect a payment',
    body: 'Search by mobile, flat or name. Enter the amount, pick Cash, UPI or Bank (UPI/Bank need the reference), review, then save. The receipt shows which months were paid; download it as PDF. Extra money is kept as advance.',
    example: [{ label: 'Due ₹8,000 · paid ₹5,000', value: 'Oldest months first · ₹3,000 still due' }, { label: 'Receipt', value: 'M_2627_12_7 · PDF download' }] },
  { tab: 'collection', target: 'collect-list', title: '6 · Reminders and follow-ups',
    body: 'WhatsApp opens with the exact due amount — only when something is due and the old dues are checked (“verified”). Add a note and the next call date after each call.' },
  { tab: 'ledger', target: 'ledger-picker', title: '7 · Ledger of a flat',
    body: 'Month-wise status and every entry with a running balance. Download the statement. An admin can reverse a payment (e.g. a bounced cheque) or add a correction — both need a reason and stay visible.' },
  { tab: 'dashboard', target: 'stats', title: '8 · Dashboard',
    body: 'Total due today, money collected in a period, advance held, and pending flats by age of the oldest unpaid month (1–3, 4–6, 7–12, 13+). Filter by building, collector or status. You can take this tour again any time.' },
];

const EMPLOYEE_STEPS: Step[] = [
  { tab: 'collection', target: 'collect-list', title: 'Your flats',
    body: 'Only the flats assigned to you, oldest dues first. Search by mobile, flat number or name.' },
  { tab: 'collection', target: 'collect-list', title: 'Collect a payment',
    body: 'Open a flat, enter the amount and pick Cash, UPI or Bank (UPI/Bank need the reference). Review, then save — you get the receipt with the months it paid. Pressing twice never makes two receipts.',
    example: [{ label: 'Due ₹4,500 · paid ₹3,000', value: '₹1,500 still due' }] },
  { tab: 'collection', target: 'collect-list', title: 'WhatsApp and follow-up',
    body: 'WhatsApp opens with the exact due amount (only when something is due). After a call, add a note and the next call date.' },
  { tab: 'ledger', target: 'ledger-picker', title: 'Ledger and receipts',
    body: 'Every month and payment of the flat, with receipts to open or download again. You can take this tour again any time.' },
];

const PAD = 6;
// Desktop draws the app at 90% with CSS zoom on <html> (index.css, --app-zoom):
// positions from getBoundingClientRect and the window size are divided by it.
const appZoom = () => parseFloat(getComputedStyle(document.documentElement).zoom || '1') || 1;
const box = (el: Element) => { const r = el.getBoundingClientRect(); const z = appZoom(); return { left: r.left / z, top: r.top / z, width: r.width / z, height: r.height / z, bottom: r.bottom / z }; };
type Box = ReturnType<typeof box>;

const MntTour: React.FC<{ t: AppTheme; accent: string; admin: boolean; go: (tab: TourTab) => void; onClose: () => void }> = ({ t, accent, admin, go, onClose }) => {
  const steps = admin ? ADMIN_STEPS : EMPLOYEE_STEPS;
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Box | null>(null);
  const step = steps[i];
  const narrow = typeof window !== 'undefined' && window.innerWidth < 640;

  // Open the step's screen, then find its control (it may take a moment to load).
  useEffect(() => {
    go(step.tab);
    setRect(null);
    if (!step.target) return;
    let tries = 0;
    const find = () => {
      const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'auto' }); window.setTimeout(() => setRect(box(el)), 120); return; }
      if (++tries < 20) timer = window.setTimeout(find, 100);
    };
    let timer = window.setTimeout(find, 150);
    return () => window.clearTimeout(timer);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  // Keep the highlight on the control when the page scrolls or resizes.
  const remeasure = useCallback(() => {
    if (!step.target) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    const r = el ? box(el) : null;
    setRect((old) => (old && r && Math.abs(old.top - r.top) < 1 && Math.abs(old.left - r.left) < 1 && Math.abs(old.width - r.width) < 1 && Math.abs(old.height - r.height) < 1 ? old : r));
  }, [step.target]);
  useLayoutEffect(() => {
    window.addEventListener('resize', remeasure); window.addEventListener('scroll', remeasure, true);
    // The screen below keeps loading (lists, counts) and can move the control.
    const tick = window.setInterval(remeasure, 300);
    return () => { window.removeEventListener('resize', remeasure); window.removeEventListener('scroll', remeasure, true); window.clearInterval(tick); };
  }, [remeasure]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setI((x) => Math.min(x + 1, steps.length - 1));
      if (e.key === 'ArrowLeft') setI((x) => Math.max(x - 1, 0));
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose, steps.length]);

  const last = i === steps.length - 1;
  const vw = window.innerWidth / appZoom(); const vh = window.innerHeight / appZoom();
  const W = Math.min(380, vw - 24);
  // The card sits below the control (or above it when there is no room); centred without one; at the bottom on a phone.
  let cardStyle: React.CSSProperties;
  if (narrow) cardStyle = { left: 12, right: 12, bottom: 12 };
  else if (rect) {
    const below = rect.bottom + 12 + 260 < vh;
    cardStyle = { width: W, left: Math.max(12, Math.min(rect.left, vw - W - 12)), ...(below ? { top: rect.bottom + PAD + 10 } : { bottom: vh - rect.top + PAD + 10 }) };
  } else cardStyle = { width: W, left: (vw - W) / 2, top: Math.max(24, vh / 2 - 180) };

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 1400, fontFamily: t.fontFamily }}>
      {/* Dim everything except the highlighted control. */}
      {rect
        ? <div aria-hidden style={{ position: 'fixed', left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2, borderRadius: 12, boxShadow: '0 0 0 9999px rgba(15,23,42,0.55)', outline: `3px solid ${accent}`, pointerEvents: 'none', transition: 'all .2s' }} />
        : <div aria-hidden style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)' }} />}
      <div role="dialog" aria-modal="true" aria-labelledby="mnt-tour-title"
        style={{ position: 'fixed', ...cardStyle, background: t.surfaceBg, color: t.textPrimary, borderRadius: 14, padding: 16, boxShadow: '0 24px 64px rgba(15,23,42,0.35)', display: 'grid', gap: 10, maxHeight: vh - 24, overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: t.textSecondary }}>Maintenance tour · {i + 1} of {steps.length}</span>
          <button type="button" onClick={onClose} aria-label="Close the tour" style={{ background: 'none', border: 0, fontSize: 20, lineHeight: 1, cursor: 'pointer', color: t.textSecondary, minWidth: 32, minHeight: 32 }}>×</button>
        </div>
        <div id="mnt-tour-title" style={{ fontSize: 17, fontWeight: 800 }}>{step.title}</div>
        <div style={{ fontSize: 14, lineHeight: 1.5, color: t.textPrimary }}>{step.body}</div>
        {step.example && (
          <div style={{ display: 'grid', gap: 4, padding: '10px 12px', borderRadius: 10, background: `${accent}10`, border: `1px dashed ${accent}` }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: accent }}>Example</span>
            {step.example.map((e) => (
              <span key={e.label} style={{ fontSize: 13 }}><b>{e.label}</b> → {e.value}</span>
            ))}
          </div>
        )}
        <div aria-hidden style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
          {steps.map((_, k) => <span key={k} style={{ width: k === i ? 18 : 6, height: 6, borderRadius: 3, background: k === i ? accent : t.inputBorder, transition: 'width .2s' }} />)}
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
          <button type="button" onClick={onClose} style={{ minHeight: 40, padding: '0 12px', borderRadius: 10, border: 0, background: 'none', color: t.textSecondary, fontWeight: 700, cursor: 'pointer' }}>{last ? 'Close' : 'Skip'}</button>
          <span style={{ display: 'flex', gap: 8 }}>
            {i > 0 && <button type="button" onClick={() => setI(i - 1)} style={{ minHeight: 40, padding: '0 14px', borderRadius: 10, border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: t.textPrimary, fontWeight: 700, cursor: 'pointer' }}>Back</button>}
            <button type="button" autoFocus onClick={() => (last ? onClose() : setI(i + 1))} style={{ minHeight: 40, padding: '0 16px', borderRadius: 10, border: 0, background: accent, color: '#fff', fontWeight: 800, cursor: 'pointer' }}>{last ? 'Finish' : 'Next'}</button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default MntTour;
