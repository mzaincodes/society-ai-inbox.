/**
 * Installment & late-fee rules for the demo (REQUIREMENTS.md §5.5).
 * Single source of truth — used by the get_dues tool, the verifier and the approval logic.
 */
export const RULES = {
  dueDayOfMonth: 1,
  graceDays: 7,
  lateFeePercent: 2,
  lateFeeMinimum: 1000,
  defaulterThreshold: 3,
  /** The deposit date on the slip/receipt is what counts — not the bank posting date. */
  dateThatCounts: 'deposit' as const,
  timezone: 'Asia/Karachi',
};

export const DAY = 86_400_000;

export function lateFeeFor(amount: number): number {
  return Math.max(RULES.lateFeeMinimum, Math.round((amount * RULES.lateFeePercent) / 100));
}

export function graceEnd(dueDate: Date): Date {
  return new Date(dueDate.getTime() + RULES.graceDays * DAY);
}

export interface InstallmentLike {
  id: string;
  seq: number;
  dueDate: Date;
  amount: number;
  paidAmount: number;
  paidOn: Date | null;
  postedOn: Date | null;
  lateFee: number;
  lateFeeWaived: boolean;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export function evaluateDues(installments: InstallmentLike[], asOf = new Date()) {
  const sorted = [...installments].sort((a, b) => a.seq - b.seq);
  const overdue = sorted.filter((i) => i.paidAmount < i.amount && graceEnd(i.dueDate) < asOf);
  const upcoming = sorted.find((i) => i.paidAmount < i.amount && graceEnd(i.dueDate) >= asOf) ?? null;
  const lateFeesOutstanding = sorted
    .filter((i) => i.lateFee > 0 && !i.lateFeeWaived)
    .reduce((s, i) => s + i.lateFee, 0);
  const wronglyCharged = sorted
    .filter((i) => i.lateFee > 0 && !i.lateFeeWaived && i.paidOn && i.paidOn <= graceEnd(i.dueDate))
    .map((i) => ({
      installmentId: i.id,
      seq: i.seq,
      dueDate: iso(i.dueDate),
      graceEnds: iso(graceEnd(i.dueDate)),
      depositDate: iso(i.paidOn),
      postedDate: iso(i.postedOn),
      lateFee: i.lateFee,
      reason: `Deposited ${iso(i.paidOn)} — inside the ${RULES.graceDays}-day grace period (ends ${iso(graceEnd(i.dueDate))}). Late fee was charged because the bank posted it on ${iso(i.postedOn)}.`,
    }));
  const overdueAmount = overdue.reduce((s, i) => s + (i.amount - i.paidAmount), 0);
  return {
    asOf: iso(asOf),
    totalInstallments: sorted.length,
    paidCount: sorted.filter((i) => i.paidAmount >= i.amount).length,
    overdueCount: overdue.length,
    overdueAmount,
    overdueLateFees: overdue.reduce((s, i) => s + (i.lateFeeWaived ? 0 : i.lateFee), 0),
    lateFeesOutstanding,
    isDefaulter: overdue.length >= RULES.defaulterThreshold,
    overdue: overdue.map((i) => ({ seq: i.seq, dueDate: iso(i.dueDate), amount: i.amount - i.paidAmount, lateFee: i.lateFeeWaived ? 0 : i.lateFee })),
    nextDue: upcoming ? { seq: upcoming.seq, dueDate: iso(upcoming.dueDate), amount: upcoming.amount } : null,
    wronglyChargedLateFees: wronglyCharged,
    rules: RULES,
  };
}
