import { calculate_period_summary } from '../agents/analyst';
import { normalize_bucket_name } from '../agents/categorizer';
import { calculate_bucket_balances } from '../domain/ledger';
import { formatRupiah, isAmount } from '../domain/money';
import { fail, type AppState, type Ctx, type ID, type SavingsBucket, type SavingsLedger, type ServiceResult } from '../domain/types';
import { checkBalances, cleanName, noPeriod, requireActive } from './common';

export const SWEEP_NOTE = 'Sweep Sisa Periode';

export function new_bucket(ctx: Ctx, name: string, isDefault = false): SavingsBucket {
  return {
    id: ctx.newId(),
    name: cleanName(name),
    normalized_name: normalize_bucket_name(cleanName(name)),
    is_default_sweep: isDefault,
    archived: false,
    created_at: ctx.now,
  };
}

const patchBucket = (state: AppState, id: ID, patch: Partial<SavingsBucket>): AppState => ({
  ...state,
  savings_buckets: state.savings_buckets.map((b) => (b.id === id ? { ...b, ...patch } : b)),
});

export function create_bucket(state: AppState, ctx: Ctx, name: string): ServiceResult<{ bucket_id: ID }> {
  if (!cleanName(name)) return fail('missing_name', 'Nama kantong wajib diisi.');
  const normalized = normalize_bucket_name(cleanName(name));
  const existing = state.savings_buckets.find((b) => b.normalized_name === normalized);
  if (existing?.archived) return { ok: true, state: patchBucket(state, existing.id, { archived: false }), bucket_id: existing.id };
  if (existing) return fail('duplicate_bucket', `Kantong ${existing.name} sudah ada.`);
  const bucket = new_bucket(ctx, name, !state.savings_buckets.some((b) => b.is_default_sweep));
  return { ok: true, state: { ...state, savings_buckets: [...state.savings_buckets, bucket] }, bucket_id: bucket.id };
}

export function rename_bucket(state: AppState, id: ID, name: string): ServiceResult {
  if (!cleanName(name)) return fail('missing_name', 'Nama kantong wajib diisi.');
  const normalized = normalize_bucket_name(cleanName(name));
  if (state.savings_buckets.some((b) => b.id !== id && b.normalized_name === normalized)) {
    return fail('duplicate_bucket', 'Sudah ada kantong dengan nama itu.');
  }
  return { ok: true, state: patchBucket(state, id, { name: cleanName(name), normalized_name: normalized }) };
}

export function archive_bucket(state: AppState, id: ID): ServiceResult {
  const bucket = state.savings_buckets.find((b) => b.id === id);
  if (!bucket) return fail('not_found', 'Kantong tidak ditemukan.');
  if (bucket.is_default_sweep) return fail('default_bucket', 'Pilih kantong default lain dulu.');
  if ((calculate_bucket_balances(state.savings_ledger)[id] ?? 0) !== 0) return fail('bucket_not_empty', 'Hanya kantong bersaldo nol yang bisa diarsipkan.');
  return { ok: true, state: patchBucket(state, id, { archived: true }) };
}

export function set_default_bucket(state: AppState, id: ID): ServiceResult {
  if (!state.savings_buckets.some((b) => b.id === id && !b.archived)) return fail('not_found', 'Kantong tidak ditemukan.');
  return { ok: true, state: { ...state, savings_buckets: state.savings_buckets.map((b) => ({ ...b, is_default_sweep: b.id === id })) } };
}

function addLedger(state: AppState, ctx: Ctx, entry: Omit<SavingsLedger, 'id' | 'created_at'>): { state: AppState; id: ID } {
  const id = ctx.newId();
  return { id, state: { ...state, savings_ledger: [...state.savings_ledger, { ...entry, id, created_at: ctx.now }] } };
}

export function set_opening_balance(state: AppState, ctx: Ctx, bucket_id: ID, amount: number): ServiceResult {
  const period = requireActive(state);
  if (!period) return noPeriod();
  if (!isAmount(amount)) return fail('invalid_amount', 'Nominal harus lebih dari nol.');
  if (!state.savings_buckets.some((b) => b.id === bucket_id && !b.archived)) return fail('not_found', 'Kantong tidak ditemukan.');
  if (state.savings_ledger.some((l) => l.bucket_id === bucket_id && l.type === 'opening_balance')) {
    return fail('opening_exists', 'Saldo awal kantong ini sudah pernah diisi.');
  }
  return {
    ok: true,
    state: addLedger(state, ctx, { bucket_id, period_id: period.id, type: 'opening_balance', amount, local_date: ctx.today }).state,
  };
}

export function withdraw_from_bucket(
  state: AppState,
  ctx: Ctx,
  bucket_id: ID,
  amount: number,
  mode: 'spend' | 'to_budget',
  note?: string,
): ServiceResult {
  const period = requireActive(state);
  if (!period) return noPeriod();
  if (!isAmount(amount)) return fail('invalid_amount', 'Nominal harus lebih dari nol.');
  if (!state.savings_buckets.some((b) => b.id === bucket_id)) return fail('not_found', 'Kantong tidak ditemukan.');
  const balance = calculate_bucket_balances(state.savings_ledger)[bucket_id] ?? 0;
  if (amount > balance) return fail('insufficient_bucket', `Saldo kantong cuma ${formatRupiah(balance)}.`);
  const trimmed = note ? cleanName(note) : '';
  return {
    ok: true,
    state: addLedger(state, ctx, {
      bucket_id,
      period_id: period.id,
      type: mode === 'spend' ? 'withdraw_spend' : 'withdraw_to_budget',
      amount,
      local_date: ctx.today,
      ...(trimmed ? { note: trimmed } : {}),
    }).state,
  };
}

/** Koreksi salah input untuk saldo awal / penarikan di periode aktif. */
export function delete_ledger_entry(state: AppState, id: ID): ServiceResult {
  const period = requireActive(state);
  const entry = state.savings_ledger.find((l) => l.id === id);
  if (!period || !entry) return fail('not_found', 'Catatan tidak ditemukan.');
  if (entry.period_id !== period.id) return fail('period_closed', 'Periode yang sudah ditutup tidak bisa diubah.');
  if (entry.type === 'deposit' || entry.type === 'sweep') return fail('not_allowed', 'Hapus setoran lewat daftar transaksi.');
  const next = { ...state, savings_ledger: state.savings_ledger.filter((l) => l.id !== id) };
  return checkBalances(next) ?? { ok: true, state: next };
}

/** Maksimal satu sweep per periode. */
export function sweep_remaining_to_savings(state: AppState, ctx: Ctx, period_id: ID, bucket_id: ID): ServiceResult<{ ledger_id: ID }> {
  const period = state.periods.find((p) => p.id === period_id);
  if (!period || period.status !== 'active') return noPeriod();
  if (!state.savings_buckets.some((b) => b.id === bucket_id && !b.archived)) return fail('not_found', 'Pilih kantong tujuan sweep.');
  if (state.savings_ledger.some((l) => l.period_id === period_id && l.type === 'sweep')) return fail('already_swept', 'Periode ini sudah pernah disapu.');
  const { remaining } = calculate_period_summary(period, state.transactions, state.savings_ledger);
  if (remaining <= 0) return fail('nothing_to_sweep', 'Tidak ada sisa untuk disapu.');
  const added = addLedger(state, ctx, { bucket_id, period_id, type: 'sweep', amount: remaining, note: SWEEP_NOTE, local_date: period.end_date });
  return { ok: true, state: added.state, ledger_id: added.id };
}

/** Target nominal kantong. null menghapus target. Field dibuang (bukan di-set undefined) supaya JSON tetap bersih. */
export function set_bucket_target(state: AppState, id: ID, target: number | null): ServiceResult {
  const bucket = state.savings_buckets.find((b) => b.id === id);
  if (!bucket) return fail('not_found', 'Kantong tidak ditemukan.');
  if (target !== null && !isAmount(target)) return fail('invalid_amount', 'Target harus angka bulat lebih dari nol.');
  const { target_amount: _old, ...rest } = bucket;
  const next = target === null ? rest : { ...rest, target_amount: target };
  return { ok: true, state: { ...state, savings_buckets: state.savings_buckets.map((b) => (b.id === id ? next : b)) } };
}
