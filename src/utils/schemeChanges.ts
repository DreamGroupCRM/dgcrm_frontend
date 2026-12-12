// ==========================================
// DGCRM — SCHEME CHANGE NOTES (client review)
// ==========================================
// When a customer's scheme is changed (EMI Before / After, Booster Before /
// After, Possession …), the installments already due keep the earlier
// amounts and the new amounts apply from the change date. The EMI Schedule
// shows that with one short note inside the first installment the change
// applies to — "Scheme changed: EMI Before ₹10,000 → ₹8,000" — and nothing
// else (no extra rows). Booking / Remaining Booking are not scheme changes.
import type { CustomerSchemeVersion } from '../types/index';

export interface SchemeChangeNote {
  /** yyyy-mm-dd the new amounts apply from. */
  from: string;
  /** "Scheme changed: EMI Before ₹10,000 → ₹8,000 · Booster Before ₹20,000 → ₹15,000" */
  text: string;
}

const ITEMS: { key: string; label: string; money: boolean }[] = [
  { key: 'installment_amount', label: 'EMI Before', money: true },
  { key: 'installment_tenure', label: 'EMI Before count', money: false },
  { key: 'annual_amount', label: 'Booster Before', money: true },
  { key: 'annual_amount_every_months', label: 'Booster Before every (EMIs)', money: false },
  { key: 'possession_amount', label: 'Possession', money: true },
  { key: 'installment_amount1', label: 'EMI After', money: true },
  { key: 'annual_amount1', label: 'Booster After', money: true },
  { key: 'annual_amount2_every_months', label: 'Booster After every (EMIs)', money: false },
  { key: 'flat_amount', label: 'Total Flat Cost', money: true },
];

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const val = (plan: Record<string, unknown>, key: string) => Number(plan[key] ?? 0) || 0;

/** One note per scheme change, oldest first (several on one day = the last of them). */
export function schemeChangeNotes(versions: CustomerSchemeVersion[] | undefined): SchemeChangeNote[] {
  const all = [...(versions ?? [])].sort((a, b) => a.version_no - b.version_no);
  const kept = all.filter((v) => !all.some((o) => o.effective_from === v.effective_from && o.version_no > v.version_no));
  const notes: SchemeChangeNote[] = [];
  for (let k = 1; k < kept.length; k++) {
    const before = kept[k - 1].plan as Record<string, unknown>;
    const after = kept[k].plan as Record<string, unknown>;
    const parts = ITEMS
      .filter((it) => val(before, it.key) !== val(after, it.key))
      .map((it) => {
        const f = it.money ? inr : String;
        return `${it.label} ${f(val(before, it.key))} → ${f(val(after, it.key))}`;
      });
    notes.push({ from: kept[k].effective_from, text: `Scheme changed${parts.length ? `: ${parts.join(' · ')}` : ''}` });
  }
  return notes;
}

/**
 * Row index → notes, for a list of schedule rows: each note goes on the
 * first installment (amount > 0) dated on or after its change date.
 */
export function notesByRow(rows: { date: string | null; amount: number }[], notes: SchemeChangeNote[]): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const n of notes) {
    const i = rows.findIndex((r) => r.amount !== 0 && !!r.date && r.date.slice(0, 10) >= n.from);
    if (i >= 0) out.set(i, [...(out.get(i) ?? []), n.text]);
  }
  return out;
}
