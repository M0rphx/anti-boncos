import { describe, expect, it } from 'vitest';
import { calculate_period_summary, vault_overview } from '../src/agents/analyst';
import { activePeriod } from '../src/domain/period';
import type { AppState, Disposition } from '../src/domain/types';
import { can_undo_close, close_period_and_open_next, preview_close_period, undo_close_period } from '../src/services/closePeriod';
import { sweep_remaining_to_savings, withdraw_from_bucket } from '../src/services/savings';
import { createLocalStorageRepo, STORAGE_KEY } from '../src/storage/localStorageRepo';
import { apply_operation } from '../src/store/apply';
import { add, bucketId, ctxAt, deepFreeze, deposit, expense, freshState, memoryKv, unwrap } from './helpers';

const today = '2026-12-26';
const ctx = ctxAt(today);
const balance = (s: AppState, name: string) => vault_overview(s).balances[bucketId(s, name)] ?? 0;
const remaining = (s: AppState) => calculate_period_summary(activePeriod(s)!, s.transactions, s.savings_ledger).remaining;

function scenario(spent = 4_000_000) {
  let state = freshState(6_000_000);
  state = add(state, '2026-12-20', expense('belanja', spent, '2026-12-01'), deposit(state, 'Duit Darurat', 500_000, '2026-12-01'));
  // dicatat setelah cut-off, sebelum periode ditutup
  state = add(state, today, expense('parkir', 5_000, '2026-12-25', 'transportasi'), deposit(state, 'Beli Hape', 100_000, '2026-12-26'));
  return state;
}

function close(state: AppState, disposition: Disposition, extra: { bucket?: string; expected?: number } = {}) {
  const preview = preview_close_period(state, ctx, '2026-12-25');
  if (!preview.ok) throw new Error(preview.code);
  return close_period_and_open_next(state, ctx, {
    new_start_date: '2026-12-25',
    new_thp: 7_000_000,
    disposition,
    bucket_id: bucketId(state, extra.bucket ?? 'Duit Darurat'),
    expected_remaining: extra.expected ?? preview.summary.remaining,
  });
}

describe('tutup periode', () => {
  it('preview tidak menghitung entry yang akan pindah', () => {
    const preview = preview_close_period(scenario(), ctx, '2026-12-25');
    expect(preview).toMatchObject({ ok: true, summary: { remaining: 1_500_000 }, new_end_date: '2027-01-24' });
    if (preview.ok) expect([preview.moved_transactions.length, preview.moved_ledger.length]).toEqual([2, 1]);
  });

  it('Reset: sisa disapu, periode baru bersih dari THP baru', () => {
    const state = unwrap(close(scenario(), 'sweep')).state;
    const [old, next] = state.periods;
    expect(old).toMatchObject({ status: 'closed', end_date: '2026-12-24', closing_snapshot: { ending_remaining: 1_500_000, disposition: 'sweep', total_expense: 4_000_000, total_deposit: 500_000 } });
    expect(next).toMatchObject({ status: 'active', start_date: '2026-12-25', end_date: '2027-01-24', thp: 7_000_000, rollover_in: 0 });
    expect(balance(state, 'Duit Darurat')).toBe(2_000_000);
    expect(state.savings_ledger.find((l) => l.type === 'sweep')).toMatchObject({ period_id: old!.id, note: 'Sweep Sisa Periode', amount: 1_500_000 });
    expect(remaining(state)).toBe(7_000_000 - 5_000 - 100_000);
  });

  it('sweep ke kantong pilihan', () => {
    expect(balance(unwrap(close(scenario(), 'sweep', { bucket: 'Beli Hape' })).state, 'Beli Hape')).toBe(1_600_000);
  });

  it('Rollover: sisa masuk carry-in, bukan THP', () => {
    const state = unwrap(close(scenario(), 'rollover')).state;
    expect(activePeriod(state)).toMatchObject({ thp: 7_000_000, rollover_in: 1_500_000 });
    expect(balance(state, 'Duit Darurat')).toBe(500_000);
  });

  it('defisit dibawa', () => {
    const state = unwrap(close(scenario(5_700_000), 'deficit_carried')).state;
    expect(activePeriod(state)!.rollover_in).toBe(-200_000);
  });

  it('defisit ditutup dari tabungan', () => {
    const state = unwrap(close(scenario(5_700_000), 'deficit_covered')).state;
    expect(state.periods[0]!.closing_snapshot).toMatchObject({ ending_remaining: 0, total_withdraw_to_budget: 200_000 });
    expect(balance(state, 'Duit Darurat')).toBe(300_000);
    expect(activePeriod(state)!.rollover_in).toBe(0);
  });

  it('sisa nol: tidak ada yang dipindah', () => {
    expect(activePeriod(unwrap(close(scenario(5_500_000), 'none')).state)!.rollover_in).toBe(0);
  });

  it.each<[string, () => ReturnType<typeof close>, string]>([
    ['pilihan tidak cocok', () => close(deepFreeze(scenario()), 'deficit_carried'), 'invalid_disposition'],
    ['sweep saat minus', () => close(deepFreeze(scenario(5_700_000)), 'sweep'), 'invalid_disposition'],
    ['angka preview basi', () => close(deepFreeze(scenario()), 'sweep', { expected: 1 }), 'preview_stale'],
    ['saldo penutup defisit kurang', () => close(deepFreeze(scenario(6_500_000)), 'deficit_covered'), 'insufficient_bucket'],
  ])('gagal tanpa efek samping: %s', (_name, run, code) => {
    // state dibekukan: mutasi apa pun akan melempar error
    expect(run()).toMatchObject({ ok: false, code });
  });

  it('tanggal mulai harus setelah awal periode dan tidak di masa depan', () => {
    for (const date of ['2026-11-25', '2026-12-27', 'abc']) {
      expect(preview_close_period(scenario(), ctx, date)).toMatchObject({ ok: false, code: 'invalid_date' });
    }
  });

  it('atomik: gagal tulis storage = tidak ada yang berubah', () => {
    const kv = memoryKv();
    const repo = createLocalStorageRepo(kv);
    const state = deepFreeze({ ...scenario(), revision: 3 });
    kv.map.set(STORAGE_KEY, JSON.stringify(state));
    const before = kv.map.get(STORAGE_KEY);
    kv.failWrites = true;
    const result = apply_operation(repo, state, () => close(state, 'sweep'));
    expect(result).toMatchObject({ ok: false, code: 'storage_error' });
    expect(kv.map.get(STORAGE_KEY)).toBe(before);
  });

  it('undoClosePeriod atomik: gagal tulis storage = periode tetap tertutup utuh', () => {
    const kv = memoryKv();
    const repo = createLocalStorageRepo(kv);
    const closed = deepFreeze({ ...unwrap(close(scenario(), 'sweep')).state, revision: 7 });
    kv.map.set(STORAGE_KEY, JSON.stringify(closed));
    const before = kv.map.get(STORAGE_KEY);
    kv.failWrites = true;
    expect(apply_operation(repo, closed, undo_close_period)).toMatchObject({ ok: false, code: 'storage_error' });
    expect(kv.map.get(STORAGE_KEY)).toBe(before);
  });

  it('undo setelah defisit ditutup tabungan mengembalikan saldo kantong', () => {
    const before = scenario(5_700_000);
    const restored = unwrap(undo_close_period(unwrap(close(before, 'deficit_covered')).state)).state;
    expect(restored).toEqual(before);
  });

  it('sweep idempoten', () => {
    let state = freshState();
    const id = bucketId(state, 'Duit Darurat');
    state = unwrap(sweep_remaining_to_savings(state, ctx, state.periods[0]!.id, id)).state;
    expect(sweep_remaining_to_savings(state, ctx, state.periods[0]!.id, id)).toMatchObject({ ok: false, code: 'already_swept' });
  });

  it('Batalkan Tutup Periode mengembalikan keadaan semula', () => {
    const before = scenario();
    const closed = unwrap(close(before, 'sweep')).state;
    expect(can_undo_close(closed)).toBe(true);
    expect(unwrap(undo_close_period(closed)).state).toEqual(before);
  });

  it('tidak bisa dibatalkan setelah ada catatan baru', () => {
    const closed = unwrap(close(scenario(), 'sweep')).state;
    const used = add(closed, today, expense('kopi', 5_000, today));
    expect(can_undo_close(used)).toBe(false);
    const withdrawn = unwrap(withdraw_from_bucket(closed, ctx, bucketId(closed, 'Duit Darurat'), 1_000, 'spend')).state;
    expect(undo_close_period(withdrawn)).toMatchObject({ ok: false, code: 'cannot_undo' });
  });
});
