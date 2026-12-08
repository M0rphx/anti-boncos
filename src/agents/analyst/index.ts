import { calculate_bucket_balances } from '../../domain/ledger';
import { addDays, diffDays } from '../../domain/period';
import { CATEGORIES, type AppState, type Category, type ID, type LocalDate, type Period, type SavingsLedger, type Transaction } from '../../domain/types';

export interface Summary {
  period_id: ID;
  thp: number;
  carry_in: number;
  total_expense: number;
  total_deposit: number;
  /** Pemasukan tambahan di luar THP. Menambah dana tersedia, bukan THP. */
  total_income: number;
  total_withdraw_to_budget: number;
  remaining: number;
  available: number;
  pct_spent: number | null;
  pct_saved: number | null;
  saving_rate: number | null;
  by_category: Record<Category, number>;
  deposits_by_bucket: Record<ID, number>;
}

export interface Burn {
  days_total: number;
  days_elapsed: number;
  days_left: number;
  variable_burn_daily: number;
  safe_daily_limit: number;
  spent_today_variable: number;
  today_quota: number;
  today_left: number;
  projected_end_remaining: number;
}

export type Flag = 'OVERSPENT' | 'PROJECTED_DEFICIT' | 'PERIOD_OVERDUE' | 'THP_ZERO';

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const isVariable = (t: Transaction) => t.type === 'expense' && t.category !== 'tagihan_wajib';

export function calculate_period_summary(period: Period, transactions: readonly Transaction[], ledger: readonly SavingsLedger[]): Summary {
  const own = transactions.filter((t) => t.period_id === period.id);
  const by_category = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  const deposits_by_bucket: Record<ID, number> = {};
  let total_expense = 0;
  let total_deposit = 0;
  let total_income = 0;
  for (const t of own) {
    if (t.type === 'expense') {
      total_expense += t.amount;
      by_category[t.category ?? 'lainnya'] += t.amount;
    } else if (t.type === 'income') {
      total_income += t.amount;
    } else {
      total_deposit += t.amount;
      deposits_by_bucket[t.bucket_id!] = (deposits_by_bucket[t.bucket_id!] ?? 0) + t.amount;
    }
  }
  const total_withdraw_to_budget = sum(
    ledger.filter((l) => l.period_id === period.id && l.type === 'withdraw_to_budget').map((l) => l.amount),
  );
  const carry_in = period.rollover_in + period.opening_adjustment;
  const available = period.thp + carry_in + total_withdraw_to_budget + total_income;
  return {
    period_id: period.id,
    thp: period.thp,
    carry_in,
    total_expense,
    total_deposit,
    total_income,
    total_withdraw_to_budget,
    remaining: available - total_expense - total_deposit,
    available,
    pct_spent: ratio(total_expense, available),
    pct_saved: ratio(total_deposit, available),
    saving_rate: ratio(total_deposit, period.thp),
    by_category,
    deposits_by_bucket,
  };
}

/**
 * Hari pertama yang benar-benar tercatat. Kalau app baru dipakai di tengah
 * periode, membagi dengan seluruh hari periode membuat burn rate terlalu kecil.
 */
function trackedFrom(period: Period, own: readonly Transaction[]): LocalDate {
  if (!period.tracking_start) return period.start_date;
  return own.filter(isVariable).reduce((min, t) => (t.local_date < min ? t.local_date : min), period.tracking_start);
}

export function calculate_period_burn_rate(
  period: Period,
  transactions: readonly Transaction[],
  ledger: readonly SavingsLedger[],
  today: LocalDate,
): Burn {
  const { remaining } = calculate_period_summary(period, transactions, ledger);
  const own = transactions.filter((t) => t.period_id === period.id);
  const days_total = diffDays(period.end_date, period.start_date) + 1;
  const days_elapsed = Math.min(Math.max(diffDays(today, period.start_date) + 1, 1), days_total);
  const days_left = Math.max(diffDays(period.end_date, today) + 1, 1);
  const lastDay = today < period.end_date ? today : period.end_date;
  const days_tracked = Math.max(diffDays(lastDay, trackedFrom(period, own)) + 1, 1);

  const burn = sum(own.filter(isVariable).map((t) => t.amount)) / days_tracked;
  const spent_today_variable = sum(own.filter((t) => isVariable(t) && t.local_date === today).map((t) => t.amount));
  const today_quota = Math.floor(Math.max(remaining + spent_today_variable, 0) / days_left);
  return {
    days_total,
    days_elapsed,
    days_left,
    variable_burn_daily: Math.floor(burn),
    safe_daily_limit: Math.floor(Math.max(remaining, 0) / days_left),
    spent_today_variable,
    today_quota,
    today_left: today_quota - spent_today_variable,
    projected_end_remaining: Math.floor(remaining - burn * (days_left - 1)),
  };
}

export interface Delta {
  day_index: number;
  total_now: number;
  total_previous: number;
  by_category: Record<Category, { now: number; previous: number }>;
}

/** Bandingkan pada hari ke-N yang sama, bukan 10 hari lawan 30 hari. */
export function compare_with_previous_period(
  current: Period,
  previous: Period | undefined,
  transactions: readonly Transaction[],
  day_index: number,
): Delta | null {
  if (!previous || previous.tracking_start || current.tracking_start) return null;
  const upTo = (p: Period) => {
    const limit = addDays(p.start_date, day_index - 1);
    return transactions.filter((t) => t.period_id === p.id && t.type === 'expense' && t.local_date <= limit);
  };
  const now = upTo(current);
  const before = upTo(previous);
  const total = (list: Transaction[], c?: Category) => sum(list.filter((t) => !c || t.category === c).map((t) => t.amount));
  return {
    day_index,
    total_now: total(now),
    total_previous: total(before),
    by_category: Object.fromEntries(CATEGORIES.map((c) => [c, { now: total(now, c), previous: total(before, c) }])) as Delta['by_category'],
  };
}

export function period_flags(period: Period, summary: Summary, burn: Burn, today: LocalDate): Flag[] {
  const flags: Flag[] = [];
  if (summary.remaining < 0) flags.push('OVERSPENT');
  else if (burn.projected_end_remaining < 0) flags.push('PROJECTED_DEFICIT');
  if (today > period.end_date) flags.push('PERIOD_OVERDUE');
  if (period.thp === 0) flags.push('THP_ZERO');
  return flags;
}

export function vault_overview(state: AppState): { total: number; balances: Record<ID, number> } {
  const balances = calculate_bucket_balances(state.savings_ledger);
  return { total: sum(Object.values(balances)), balances };
}
export * from './aggregate';
export * from './targets';
