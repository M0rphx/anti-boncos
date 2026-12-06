import { CATEGORIES, type Category, type Transaction } from '../../domain/types';
import type { Burn, Delta, Summary } from '../analyst';
import { TEMPLATES, type Tip } from './templates';

export type { Tip };

export interface AdvisorFacts {
  remaining: number;
  projected_end: number;
  safe_daily_limit: number;
  days_left: number;
  total_deposit: number;
  saving_rate_pct: number;
  variable_total: number;
  total_jajan_kopi: number;
  transaction_count: number;
}

export interface Finding {
  kind: 'receh' | 'spike' | 'top';
  category: Category;
  count: number;
  total: number;
  previous: number;
}

const VARIABLE = CATEGORIES.filter((c) => c !== 'tagihan_wajib');

/** Advisor hanya menerima angka agregat, tidak pernah teks mentah. */
export function build_advisor_facts(summary: Summary, burn: Burn, transactions: readonly Transaction[]): AdvisorFacts {
  return {
    remaining: summary.remaining,
    projected_end: burn.projected_end_remaining,
    safe_daily_limit: burn.safe_daily_limit,
    days_left: burn.days_left,
    total_deposit: summary.total_deposit,
    saving_rate_pct: Math.round((summary.saving_rate ?? 0) * 100),
    variable_total: VARIABLE.reduce((a, c) => a + summary.by_category[c], 0),
    total_jajan_kopi: summary.by_category.jajan_kopi,
    transaction_count: transactions.filter((t) => t.period_id === summary.period_id).length,
  };
}

export function detect_spending_leaks(summary: Summary, transactions: readonly Transaction[], delta: Delta | null): Finding[] {
  const findings: Finding[] = [];
  const own = transactions.filter((t) => t.period_id === summary.period_id && t.type === 'expense');
  for (const category of VARIABLE) {
    const now = delta?.by_category[category];
    if (now && now.previous > 0 && now.now > now.previous * 1.25) {
      findings.push({ kind: 'spike', category, count: 0, total: now.now, previous: now.previous });
    }
    const small = own.filter((t) => t.category === category && t.amount < 30_000);
    if (small.length >= 5) {
      findings.push({ kind: 'receh', category, count: small.length, total: small.reduce((a, t) => a + t.amount, 0), previous: 0 });
    }
  }
  const top = [...VARIABLE].sort((a, b) => summary.by_category[b] - summary.by_category[a])[0]!;
  if (summary.by_category[top] > 0) findings.push({ kind: 'top', category: top, count: 0, total: summary.by_category[top], previous: 0 });
  return findings;
}

/** Urutan prioritas: R1, R2, R6, R3, R7, R5, R4; R8/R9 hanya pelengkap sampai 3. */
export function generate_saving_tips(facts: AdvisorFacts, findings: readonly Finding[]): Tip[] {
  if (facts.transaction_count < 3) return [TEMPLATES.R0()];
  const tips: Tip[] = [];

  if (facts.remaining < 0) tips.push(TEMPLATES.R1_over(-facts.remaining));
  else if (facts.projected_end < 0) tips.push(TEMPLATES.R1(facts.projected_end, facts.safe_daily_limit));

  if (facts.variable_total > 0 && facts.total_jajan_kopi > facts.variable_total * 0.2) {
    const pct = Math.round((facts.total_jajan_kopi / facts.variable_total) * 100);
    tips.push(TEMPLATES.R2(facts.total_jajan_kopi, pct, Math.floor(facts.total_jajan_kopi * 0.3)));
  }
  const spike = findings.find((f) => f.kind === 'spike');
  if (spike) tips.push(TEMPLATES.R6(spike.category, spike.total, spike.previous));
  const receh = findings.find((f) => f.kind === 'receh');
  if (receh) tips.push(TEMPLATES.R3(receh.category, receh.count, receh.total));
  // days_left 0 = periode sudah lewat: tidak ada "tinggal N hari" atau jatah harian.
  if (facts.days_left > 0 && facts.days_left <= 5 && facts.remaining > 0) tips.push(TEMPLATES.R7(facts.days_left, facts.remaining));
  if (facts.total_deposit === 0 && facts.remaining > 0) {
    tips.push(TEMPLATES.R5(Math.max(Math.floor((facts.remaining * 0.05) / 10_000) * 10_000, 10_000)));
  }
  if (facts.saving_rate_pct >= 20) tips.push(TEMPLATES.R4(facts.saving_rate_pct, facts.total_deposit));

  if (tips.length < 3 && facts.days_left > 0 && facts.remaining > 0) tips.push(TEMPLATES.R8(facts.safe_daily_limit, facts.days_left));
  const top = findings.find((f) => f.kind === 'top');
  if (tips.length < 3 && top) tips.push(TEMPLATES.R9(top.category, top.total));
  return tips.slice(0, 5);
}
