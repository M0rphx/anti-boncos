import { describe, expect, it } from 'vitest';
import { calculate_period_burn_rate, calculate_period_summary, compare_with_previous_period } from '../src/agents/analyst';
import { compute_period_end, diffDays, isValidLocalDate, resolve_period_bounds } from '../src/domain/period';
import type { Period, Transaction } from '../src/domain/types';
import { add, deposit, expense, freshState } from './helpers';

describe('batas periode gajian', () => {
  it('default 25 sampai 24', () => {
    expect(resolve_period_bounds('2026-12-04', 25)).toEqual({ start: '2026-11-25', end: '2026-12-24' });
    expect(resolve_period_bounds('2026-11-25', 25)).toEqual({ start: '2026-11-25', end: '2026-12-24' });
    expect(resolve_period_bounds('2026-11-24', 25)).toEqual({ start: '2026-10-25', end: '2026-11-24' });
  });

  it('lintas tahun', () => {
    expect(resolve_period_bounds('2027-01-03', 25)).toEqual({ start: '2026-12-25', end: '2027-01-24' });
  });

  it('cut-off 29-31 di-clamp ke akhir bulan, tanpa celah atau tumpang tindih', () => {
    expect(resolve_period_bounds('2027-02-28', 31)).toEqual({ start: '2027-02-28', end: '2027-03-30' });
    expect(resolve_period_bounds('2027-02-27', 31)).toEqual({ start: '2027-01-31', end: '2027-02-27' });
    expect(resolve_period_bounds('2028-02-29', 30)).toEqual({ start: '2028-02-29', end: '2028-03-29' });
  });

  it('cut-off tanggal 1 = bulan kalender', () => {
    expect(resolve_period_bounds('2026-12-15', 1)).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });

  it('gaji cair lebih cepat/telat tidak melahirkan periode mini', () => {
    expect(compute_period_end('2026-12-25', 25)).toBe('2027-01-24');
    expect(compute_period_end('2026-12-23', 25)).toBe('2027-01-24');
    expect(compute_period_end('2026-12-28', 25)).toBe('2027-01-24');
  });

  it('validasi tanggal', () => {
    expect(isValidLocalDate('2026-02-30')).toBe(false);
    expect(isValidLocalDate('')).toBe(false);
    expect(diffDays('2026-12-24', '2026-11-25')).toBe(29);
  });
});

/** Skenario contoh PRD §3. */
function prdScenario() {
  let state = freshState(6_000_000);
  state = add(
    state,
    '2026-12-04',
    expense('bayar kos', 1_500_000, '2026-11-26', 'tagihan_wajib'),
    expense('jajan', 250_000, '2026-11-27', 'jajan_kopi'),
    expense('makan', 250_000, '2026-11-28', 'makanan_pokok'),
    expense('bensin', 100_000, '2026-11-29', 'transportasi'),
    deposit(state, 'Duit Darurat', 1_000_000, '2026-11-26'),
    deposit(state, 'Beli Hape', 500_000, '2026-11-26'),
  );
  return { state, period: state.periods[0]! };
}

describe('rumus periode', () => {
  it('cocok dengan contoh PRD', () => {
    const { state, period } = prdScenario();
    const summary = calculate_period_summary(period, state.transactions, state.savings_ledger);
    expect(summary).toMatchObject({ remaining: 2_400_000, total_expense: 2_100_000, total_deposit: 1_500_000, saving_rate: 0.25, pct_spent: 0.35 });
    expect(calculate_period_burn_rate(period, state.transactions, state.savings_ledger, '2026-12-04')).toMatchObject({
      days_total: 30,
      days_elapsed: 10,
      days_left: 21,
      variable_burn_daily: 60_000,
      safe_daily_limit: 114_285,
      projected_end_remaining: 1_200_000,
    });
  });

  it('jatah hari ini tidak bergeser saat belanja dicatat hari ini', () => {
    let { state, period } = prdScenario();
    const before = calculate_period_burn_rate(period, state.transactions, state.savings_ledger, '2026-12-04');
    state = add(state, '2026-12-04', expense('kopi', 33_000, '2026-12-04', 'jajan_kopi'));
    const after = calculate_period_burn_rate(period, state.transactions, state.savings_ledger, '2026-12-04');
    expect(after.today_quota).toBe(before.today_quota);
    expect(after.today_left).toBe(before.today_quota - 33_000);
  });

  it('carry-in dan THP nol tidak dibagi nol', () => {
    const period: Period = { id: 'p', start_date: '2026-11-25', end_date: '2026-12-24', thp: 0, rollover_in: -100_000, opening_adjustment: 0, status: 'active' };
    const summary = calculate_period_summary(period, [], []);
    expect(summary.remaining).toBe(-100_000);
    expect([summary.pct_spent, summary.pct_saved, summary.saving_rate]).toEqual([null, null, null]);
  });

  it('periode lewat: days_left minimal 1', () => {
    const { state, period } = prdScenario();
    const burn = calculate_period_burn_rate(period, state.transactions, state.savings_ledger, '2027-01-10');
    expect(burn.days_left).toBe(1);
    expect(burn.days_elapsed).toBe(30);
  });

  it('mulai pakai di tengah periode: burn dibagi hari yang tercatat, bukan seluruh periode', () => {
    const period: Period = { id: 'p', start_date: '2026-11-25', end_date: '2026-12-24', thp: 6_000_000, rollover_in: 0, opening_adjustment: -3_000_000, tracking_start: '2026-12-04', status: 'active' };
    const tx: Transaction = { id: 't', period_id: 'p', type: 'expense', item_name: 'makan', amount: 100_000, category: 'makanan_pokok', local_date: '2026-12-04', created_at: '', updated_at: '', raw_input: '', source: 'rule' };
    expect(calculate_period_burn_rate(period, [tx], [], '2026-12-04').variable_burn_daily).toBe(100_000);
  });

  it('perbandingan memakai hari ke-N yang sama', () => {
    const base = { thp: 0, rollover_in: 0, opening_adjustment: 0 };
    const previous: Period = { ...base, id: 'a', start_date: '2026-10-25', end_date: '2026-11-24', status: 'closed' };
    const current: Period = { ...base, id: 'b', start_date: '2026-11-25', end_date: '2026-12-24', status: 'active' };
    const tx = (period_id: string, local_date: string, amount: number): Transaction => ({ id: local_date, period_id, type: 'expense', item_name: 'x', amount, category: 'jajan_kopi', local_date, created_at: '', updated_at: '', raw_input: '', source: 'rule' });
    const delta = compare_with_previous_period(current, previous, [tx('a', '2026-10-26', 10_000), tx('a', '2026-11-20', 90_000), tx('b', '2026-11-26', 30_000)], 10);
    expect(delta).toMatchObject({ total_now: 30_000, total_previous: 10_000 });
    expect(compare_with_previous_period(current, undefined, [], 10)).toBeNull();
  });
});
