import { describe, expect, it } from 'vitest';
import { calculate_period_summary, vault_overview } from '../src/agents/analyst';
import { checkInvariants } from '../src/domain/invariants';
import type { AppState } from '../src/domain/types';
import { archive_bucket, create_bucket, delete_ledger_entry, rename_bucket, set_opening_balance, withdraw_from_bucket } from '../src/services/savings';
import { commit_transactions, delete_transaction, empty_state, setup_onboarding, update_transaction } from '../src/services/transactions';
import { add, bucketId, ctxAt, deepFreeze, deposit, expense, freshState, unwrap } from './helpers';

const ctx = ctxAt('2026-12-04');
const remaining = (s: AppState) => calculate_period_summary(s.periods.find((p) => p.status === 'active')!, s.transactions, s.savings_ledger).remaining;
const balance = (s: AppState, name: string) => vault_overview(s).balances[bucketId(s, name)] ?? 0;

function withDeposit(amount = 500_000) {
  let state = freshState();
  state = add(state, '2026-12-04', deposit(state, 'Beli Hape', amount, '2026-12-04'));
  return state;
}

describe('invarian brankas', () => {
  it('setoran mengurangi sisa tapi bukan konsumsi', () => {
    const state = withDeposit();
    const summary = calculate_period_summary(state.periods[0]!, state.transactions, state.savings_ledger);
    expect(summary).toMatchObject({ remaining: 5_500_000, total_expense: 0, total_deposit: 500_000 });
    expect(balance(state, 'Beli Hape')).toBe(500_000);
  });

  it('Pakai tidak mengubah sisa, Cairkan menambah sisa', () => {
    let state = withDeposit();
    const id = bucketId(state, 'Beli Hape');
    state = unwrap(withdraw_from_bucket(state, ctx, id, 200_000, 'spend')).state;
    expect([remaining(state), balance(state, 'Beli Hape')]).toEqual([5_500_000, 300_000]);
    state = unwrap(withdraw_from_bucket(state, ctx, id, 100_000, 'to_budget')).state;
    expect([remaining(state), balance(state, 'Beli Hape')]).toEqual([5_600_000, 200_000]);
  });

  it('tarik melebihi saldo ditolak', () => {
    const state = withDeposit();
    expect(withdraw_from_bucket(state, ctx, bucketId(state, 'Beli Hape'), 500_001, 'spend')).toMatchObject({ ok: false, code: 'insufficient_bucket' });
  });

  it('hapus/kecilkan setoran yang sudah ditarik ditolak', () => {
    let state = withDeposit();
    state = unwrap(withdraw_from_bucket(state, ctx, bucketId(state, 'Beli Hape'), 400_000, 'spend')).state;
    const tx = state.transactions[0]!;
    expect(delete_transaction(state, tx.id)).toMatchObject({ ok: false, code: 'insufficient_bucket' });
    expect(update_transaction(state, ctx, tx.id, { type: 'saving_deposit', item_name: tx.item_name, amount: 300_000, bucket_id: tx.bucket_id, local_date: tx.local_date })).toMatchObject({ ok: false, code: 'insufficient_bucket' });
    expect(update_transaction(state, ctx, tx.id, { type: 'expense', item_name: 'hape', amount: 500_000, category: 'lainnya', local_date: tx.local_date })).toMatchObject({ ok: false, code: 'insufficient_bucket' });
  });

  it('edit setoran menjaga ledger tetap sinkron, ganti tipe menghapus ledger', () => {
    let state = withDeposit();
    const tx = state.transactions[0]!;
    state = unwrap(update_transaction(state, ctx, tx.id, { type: 'saving_deposit', item_name: 'nabung', amount: 54_000, bucket_id: tx.bucket_id, local_date: '2026-12-01' })).state;
    expect(state.savings_ledger).toMatchObject([{ amount: 54_000, local_date: '2026-12-01', transaction_id: tx.id }]);
    state = unwrap(update_transaction(state, ctx, tx.id, { type: 'expense', item_name: 'kopi', amount: 54_000, category: 'jajan_kopi', local_date: '2026-12-01' })).state;
    expect(state.savings_ledger).toHaveLength(0);
    expect(state.transactions[0]!.bucket_id).toBeUndefined();
  });

  it('saldo awal tidak mengurangi sisa dan hanya sekali', () => {
    let state = freshState();
    const id = bucketId(state, 'Duit Darurat');
    state = unwrap(set_opening_balance(state, ctx, id, 2_000_000)).state;
    expect([remaining(state), balance(state, 'Duit Darurat')]).toEqual([6_000_000, 2_000_000]);
    expect(set_opening_balance(state, ctx, id, 1)).toMatchObject({ ok: false, code: 'opening_exists' });
    state = unwrap(delete_ledger_entry(state, state.savings_ledger[0]!.id)).state;
    expect(balance(state, 'Duit Darurat')).toBe(0);
  });

  it('nama kantong unik; arsip hanya saldo nol dan bukan default', () => {
    let state = withDeposit();
    expect(create_bucket(state, ctx, 'beli  HAPE')).toMatchObject({ ok: false, code: 'duplicate_bucket' });
    expect(rename_bucket(state, bucketId(state, 'Beli Hape'), 'duit darurat')).toMatchObject({ ok: false });
    expect(archive_bucket(state, bucketId(state, 'Beli Hape'))).toMatchObject({ ok: false, code: 'bucket_not_empty' });
    expect(archive_bucket(state, bucketId(state, 'Duit Darurat'))).toMatchObject({ ok: false, code: 'default_bucket' });
    state = unwrap(delete_transaction(state, state.transactions[0]!.id)).state;
    state = unwrap(archive_bucket(state, bucketId(state, 'Beli Hape'))).state;
    state = unwrap(create_bucket(state, ctx, 'Beli Hape')).state;
    expect(state.savings_buckets.filter((b) => b.name === 'Beli Hape')).toMatchObject([{ archived: false }]);
  });

  it('checkInvariants menangkap state rusak', () => {
    const state = withDeposit();
    expect(checkInvariants({ ...state, savings_ledger: [] })).not.toEqual([]);
    expect(checkInvariants({ ...state, transactions: [] })).not.toEqual([]);
    expect(checkInvariants({ ...state, periods: [] })).not.toEqual([]);
  });

  it('commit atomik: satu item invalid, tidak ada yang masuk', () => {
    const state = deepFreeze(freshState());
    const result = commit_transactions(state, ctx, [expense('kopi', 5000, '2026-12-04'), expense('x', 1000, '2026-11-01')]);
    expect(result).toMatchObject({ ok: false, code: 'date_outside_period' });
    expect(state.transactions).toHaveLength(0);
  });

  it('onboarding di tengah periode menyimpan selisih di opening_adjustment', () => {
    const state = unwrap(
      setup_onboarding(empty_state(), ctx, { cutoff_start_day: 25, thp: 6_000_000, remaining_now: 3_200_000, emergency_opening: 1_000_000, extra_buckets: ['Beli Hape', 'duit darurat', ''] }),
    ).state;
    expect(state.periods[0]).toMatchObject({ opening_adjustment: -2_800_000, tracking_start: '2026-12-04' });
    expect(remaining(state)).toBe(3_200_000);
    expect(state.savings_buckets.map((b) => b.name)).toEqual(['Duit Darurat', 'Beli Hape']);
    expect(balance(state, 'Duit Darurat')).toBe(1_000_000);
  });
});
