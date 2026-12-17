// V_31.0 — Before Possession, an EMI and the Booster due on the SAME date
// are shown as ONE schedule row ("10th EMI + Booster", both amounts added),
// the way After Possession rows already read ("12th EMI + Booster").
//
// Display only: the schedule itself (scheduleGenerator.ts on the server,
// emiSchemeCalculator.ts here) still has the EMI and the Booster as two
// rows, because they are two payment types — what is paid, owed and
// allocated is unchanged. Every screen that SHOWS a Before Possession
// schedule passes its rows (and, where it has them, the matching
// paid/due rows) through combineEmiBooster() just before rendering.
//
// A pair is combined only when an "Nth EMI" row is directly followed by its
// "Booster (after Nth EMI)" row and both fall on the same date; anything
// else (different dates, a Booster on its own) is left as it is.

type DateLike = Date | string | null | undefined;

const ymdOf = (d: DateLike): string | null => {
  if (!d) return null;
  if (d instanceof Date) {
    if (Number.isNaN(d.getTime())) return null;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return String(d).slice(0, 10);
};

const EMI_LABEL = /^(\d+)(st|nd|rd|th) EMI$/;
const BOOSTER_LABEL = /^Booster \(after (\d+)(st|nd|rd|th) EMI\)$/;

/** True when rows[i] (an EMI) and rows[i + 1] (its Booster) share a date. */
export function isEmiBoosterPair(a: { label: string; date?: DateLike }, b: { label: string; date?: DateLike } | undefined): boolean {
  if (!b) return false;
  const emi = EMI_LABEL.exec(a.label);
  const booster = BOOSTER_LABEL.exec(b.label);
  if (!emi || !booster || emi[1] !== booster[1]) return false;
  const da = ymdOf(a.date);
  return da !== null && da === ymdOf(b.date);
}

export const combinedLabel = (emiLabel: string) => `${emiLabel} + Booster`;

/**
 * Combine same-date EMI + Booster pairs in `rows`. `extra` holds arrays
 * aligned with `rows` by index (e.g. paid/due rows, PDF status labels);
 * each is combined the same way with its own merge function, so they stay
 * aligned with the returned rows. Rows are renumbered (sr 1..n) only when
 * `renumber` is set (a phase shown on its own, numbered from 1).
 */
export function combineEmiBooster<R extends { label: string; amount: number; date?: DateLike; sr?: number }>(
  rows: R[],
  opts: { renumber?: boolean } = {},
): { rows: R[]; map: number[][] } {
  const out: R[] = [];
  const map: number[][] = []; // output index -> source indexes
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (isEmiBoosterPair(r, rows[i + 1])) {
      const b = rows[i + 1];
      out.push({ ...r, label: combinedLabel(r.label), amount: Number(r.amount || 0) + Number(b.amount || 0) });
      map.push([i, i + 1]);
      i++;
    } else {
      out.push(r);
      map.push([i]);
    }
  }
  if (opts.renumber) out.forEach((r, i) => { (r as { sr?: number }).sr = i + 1; });
  return { rows: out, map };
}

/** Apply a combine() result's index map to an aligned array. */
export function combineAligned<T>(items: T[], map: number[][], merge: (parts: T[]) => T): T[] {
  return map.map((idx) => (idx.length === 1 ? items[idx[0]] : merge(idx.map((i) => items[i]).filter((x) => x !== undefined))));
}

// ── Paid / due rows (GET /payments/customer/:id/due-grid) ─────────────
// One combined row: Paid only when both parts are paid; otherwise what is
// still owed on both, Due if either part is already due, else Upcoming.
export interface GridRowLike {
  label: string; amount: number; date: string | null;
  status: 'paid' | 'due' | 'upcoming';
  due_amount: number;
  settled_via_extra_pay?: boolean;
  paid_in_advance?: boolean;
  extra_pay_applied?: number;
  carried_forward?: number;
  part_paid?: number;
}
export function mergeGridRows<G extends GridRowLike>(parts: G[]): G {
  const [first] = parts;
  if (parts.length < 2) return first;
  const allPaid = parts.every((p) => p.status === 'paid');
  return {
    ...first,
    label: combinedLabel(first.label),
    amount: parts.reduce((s, p) => s + Number(p.amount || 0), 0),
    due_amount: parts.reduce((s, p) => s + Number(p.due_amount || 0), 0),
    status: allPaid ? 'paid' : parts.some((p) => p.status === 'due') ? 'due' : 'upcoming',
    settled_via_extra_pay: parts.every((p) => Boolean(p.settled_via_extra_pay)),
    paid_in_advance: parts.every((p) => Boolean(p.paid_in_advance)),
    extra_pay_applied: parts.reduce((s, p) => s + Number(p.extra_pay_applied || 0), 0),
    carried_forward: parts.reduce((s, p) => s + Number(p.carried_forward || 0), 0),
    part_paid: parts.reduce((s, p) => s + Number(p.part_paid || 0), 0),
  };
}

/**
 * Due-grid rows for the whole schedule (Before Possession rows, then After
 * Possession rows): same-date EMI + Booster pairs combined. After
 * Possession rows never match (their Booster is already in the EMI row).
 */
export function combineGridRows<G extends GridRowLike>(rows: G[]): G[] {
  const { map } = combineEmiBooster(rows);
  return combineAligned(rows, map, mergeGridRows);
}

// PDF status labels ('Paid', 'Paid (Adv.)', 'Paid (Extra Pay)', 'Part paid', 'Unpaid', '—').
export function mergeStatusLabels(parts: string[]): string {
  if (parts.length < 2) return parts[0];
  if (parts.every((p) => p.startsWith('Paid'))) return parts.every((p) => p === parts[0]) ? parts[0] : 'Paid';
  if (parts.some((p) => p.startsWith('Paid') || p === 'Part paid')) return 'Part paid';
  return 'Unpaid';
}
