import { learn_from_correction, normalize_bucket_name } from '../agents/categorizer';
import { isAmount, isMoneyOrZero } from '../domain/money';
import { isValidLocalDate, resolve_period_bounds } from '../domain/period';
import {
  fail,
  type AppState,
  type Category,
  type Ctx,
  type EntrySource,
  type Failure,
  type ID,
  type LocalDate,
  type Period,
  type SavingsBucket,
  type SavingsLedger,
  type ServiceResult,
  type Transaction,
  type TxType,
} from '../domain/types';
import { checkBalances, cleanName, noPeriod, requireActive } from './common';
import { new_bucket } from './savings';

export interface EntryDraft {
  type: TxType;
  item_name: string;
  amount: number;
  category?: Category;
  bucket_id?: ID;
  new_bucket_name?: string;
  local_date: LocalDate;
  /** Simpan sebagai CategoryRule untuk input serupa. */
  learn?: boolean;
}

export type CommitItem = EntryDraft & { raw_input: string; source: EntrySource };

function validateDraft(draft: EntryDraft, period: Period, today: LocalDate, checkDate: boolean): Failure | null {
  if (!cleanName(draft.item_name)) return fail('missing_name', 'Nama item wajib diisi.');
  if (!isAmount(draft.amount)) return fail('invalid_amount', 'Nominal harus angka bulat lebih dari nol.');
  if (checkDate && (!isValidLocalDate(draft.local_date) || draft.local_date < period.start_date || draft.local_date > today)) {
    return fail('date_outside_period', 'Tanggal harus di dalam periode aktif dan tidak boleh di masa depan.');
  }
  if (draft.type === 'expense' && !draft.category) return fail('missing_category', 'Pilih kategori.');
  return null;
}

/** Pemasukan tidak punya kategori maupun kantong; setoran hanya kantong; pengeluaran hanya kategori. */
const classification_of = (type: TxType, bucket_id: ID | undefined, category: Category | undefined): { bucket_id?: ID; category?: Category } =>
  type === 'income' ? {} : bucket_id ? { bucket_id } : { category };

/** Cari kantong (termasuk yang diarsipkan) atau buat baru. */
function resolveBucket(buckets: SavingsBucket[], ctx: Ctx, draft: EntryDraft): { buckets: SavingsBucket[]; id: ID } | Failure {
  const name = cleanName(draft.new_bucket_name ?? '');
  const found = draft.bucket_id
    ? buckets.find((b) => b.id === draft.bucket_id)
    : buckets.find((b) => b.normalized_name === normalize_bucket_name(name));
  if (found) {
    return { id: found.id, buckets: found.archived ? buckets.map((b) => (b === found ? { ...b, archived: false } : b)) : buckets };
  }
  if (!name) return fail('confirm_bucket', 'Pilih kantong tabungan.');
  const bucket = new_bucket(ctx, name, !buckets.some((b) => b.is_default_sweep));
  return { id: bucket.id, buckets: [...buckets, bucket] };
}

const depositEntry = (tx: Transaction, id: ID, createdAt: string): SavingsLedger => ({
  id,
  bucket_id: tx.bucket_id!,
  period_id: tx.period_id,
  type: 'deposit',
  amount: tx.amount,
  transaction_id: tx.id,
  local_date: tx.local_date,
  created_at: createdAt,
});

/** Semua item masuk, atau tidak sama sekali. */
export function commit_transactions(state: AppState, ctx: Ctx, items: CommitItem[]): ServiceResult<{ ids: ID[] }> {
  const period = requireActive(state);
  if (!period) return noPeriod();
  if (items.length === 0) return fail('empty', 'Tidak ada item untuk disimpan.');

  let buckets = state.savings_buckets;
  let rules = state.category_rules;
  const transactions: Transaction[] = [];
  const ledger: SavingsLedger[] = [];

  for (const item of items) {
    const invalid = validateDraft(item, period, ctx.today, true);
    if (invalid) return invalid;
    let bucket_id: ID | undefined;
    if (item.type === 'saving_deposit') {
      const resolved = resolveBucket(buckets, ctx, item);
      if ('ok' in resolved) return resolved;
      buckets = resolved.buckets;
      bucket_id = resolved.id;
    }
    const tx: Transaction = {
      id: ctx.newId(),
      period_id: period.id,
      type: item.type,
      item_name: cleanName(item.item_name),
      amount: item.amount,
      ...classification_of(item.type, bucket_id, item.category),
      local_date: item.local_date,
      created_at: ctx.now,
      updated_at: ctx.now,
      raw_input: item.raw_input.slice(0, 1000),
      source: item.source,
    };
    transactions.push(tx);
    if (tx.type === 'saving_deposit') ledger.push(depositEntry(tx, ctx.newId(), ctx.now));
    if (item.learn && tx.type !== 'income') rules = learn_from_correction(tx, { category: tx.category, bucket_id: tx.bucket_id }, rules, ctx);
  }

  return {
    ok: true,
    ids: transactions.map((t) => t.id),
    state: {
      ...state,
      savings_buckets: buckets,
      category_rules: rules,
      transactions: [...state.transactions, ...transactions],
      savings_ledger: [...state.savings_ledger, ...ledger],
    },
  };
}

function editable(state: AppState, id: ID): { tx: Transaction; period: Period } | Failure {
  const period = requireActive(state);
  const tx = state.transactions.find((t) => t.id === id);
  if (!period || !tx) return fail('not_found', 'Transaksi tidak ditemukan.');
  if (tx.period_id !== period.id) return fail('period_closed', 'Periode yang sudah ditutup tidak bisa diubah.');
  return { tx, period };
}

export function update_transaction(state: AppState, ctx: Ctx, id: ID, draft: EntryDraft): ServiceResult {
  const target = editable(state, id);
  if ('ok' in target) return target;
  const { tx, period } = target;
  const invalid = validateDraft(draft, period, ctx.today, draft.local_date !== tx.local_date);
  if (invalid) return invalid;

  let buckets = state.savings_buckets;
  let bucket_id: ID | undefined;
  if (draft.type === 'saving_deposit') {
    const resolved = resolveBucket(buckets, ctx, draft);
    if ('ok' in resolved) return resolved;
    buckets = resolved.buckets;
    bucket_id = resolved.id;
  }
  const { category: _category, bucket_id: _bucket, ...base } = tx;
  const next: Transaction = {
    ...base,
    type: draft.type,
    item_name: cleanName(draft.item_name),
    amount: draft.amount,
    ...classification_of(draft.type, bucket_id, draft.category),
    local_date: draft.local_date,
    updated_at: ctx.now,
    source: 'user',
  };
  const old = state.savings_ledger.find((l) => l.transaction_id === id);
  const ledger = state.savings_ledger.filter((l) => l.transaction_id !== id);
  if (next.type === 'saving_deposit') ledger.push(depositEntry(next, old?.id ?? ctx.newId(), old?.created_at ?? ctx.now));

  const result: AppState = {
    ...state,
    savings_buckets: buckets,
    transactions: state.transactions.map((t) => (t.id === id ? next : t)),
    savings_ledger: ledger,
    category_rules: draft.learn && next.type !== 'income'
      ? learn_from_correction(next, { category: next.category, bucket_id: next.bucket_id }, state.category_rules, ctx)
      : state.category_rules,
  };
  return checkBalances(result) ?? { ok: true, state: result };
}

export function delete_transaction(state: AppState, id: ID): ServiceResult {
  const target = editable(state, id);
  if ('ok' in target) return target;
  const next: AppState = {
    ...state,
    transactions: state.transactions.filter((t) => t.id !== id),
    savings_ledger: state.savings_ledger.filter((l) => l.transaction_id !== id),
  };
  return checkBalances(next) ?? { ok: true, state: next };
}

function patchActive(state: AppState, patch: Partial<Period>): AppState {
  return { ...state, periods: state.periods.map((p) => (p.status === 'active' ? { ...p, ...patch } : p)) };
}

export function update_period_thp(state: AppState, thp: number): ServiceResult {
  if (!requireActive(state)) return noPeriod();
  if (!isMoneyOrZero(thp)) return fail('invalid_amount', 'THP harus angka bulat, minimal nol.');
  return { ok: true, state: patchActive(state, { thp }) };
}

export function update_period_end(state: AppState, end_date: LocalDate): ServiceResult {
  const period = requireActive(state);
  if (!period) return noPeriod();
  if (!isValidLocalDate(end_date) || end_date < period.start_date) return fail('invalid_date', 'Tanggal akhir harus setelah tanggal mulai.');
  return { ok: true, state: patchActive(state, { end_date }) };
}

/** Berlaku mulai periode berikutnya. */
export function update_cutoff_day(state: AppState, day: number): ServiceResult {
  if (!Number.isInteger(day) || day < 1 || day > 31) return fail('invalid_date', 'Tanggal gajian harus 1 sampai 31.');
  return { ok: true, state: { ...state, settings: { ...state.settings, cutoff_start_day: day } } };
}

export const empty_state = (): AppState => ({
  schema_version: 1,
  revision: 0,
  settings: { cutoff_start_day: 25, llm_enabled: false },
  periods: [],
  transactions: [],
  savings_buckets: [],
  savings_ledger: [],
  category_rules: [],
});

export interface Onboarding {
  cutoff_start_day: number;
  thp: number;
  remaining_now: number | null;
  emergency_opening: number | null;
  extra_buckets: string[];
}

export function setup_onboarding(state: AppState, ctx: Ctx, input: Onboarding): ServiceResult {
  if (state.periods.length > 0) return fail('already_setup', 'Aplikasi sudah disiapkan.');
  const day = update_cutoff_day(state, input.cutoff_start_day);
  if (!day.ok) return day;
  if (!isMoneyOrZero(input.thp)) return fail('invalid_amount', 'Isi THP periode ini.');
  if (input.remaining_now !== null && !isMoneyOrZero(input.remaining_now)) return fail('invalid_amount', 'Sisa uang sekarang tidak valid.');
  if (input.emergency_opening !== null && !isMoneyOrZero(input.emergency_opening)) return fail('invalid_amount', 'Saldo awal tidak valid.');

  const { start, end } = resolve_period_bounds(ctx.today, input.cutoff_start_day);
  const period: Period = {
    id: ctx.newId(),
    start_date: start,
    end_date: end,
    thp: input.thp,
    rollover_in: 0,
    opening_adjustment: input.remaining_now === null ? 0 : input.remaining_now - input.thp,
    ...(ctx.today > start ? { tracking_start: ctx.today } : {}),
    status: 'active',
  };
  const buckets = [new_bucket(ctx, 'Duit Darurat', true)];
  for (const name of input.extra_buckets) {
    const normalized = normalize_bucket_name(cleanName(name));
    if (cleanName(name) && !buckets.some((b) => b.normalized_name === normalized)) buckets.push(new_bucket(ctx, name));
  }
  const ledger: SavingsLedger[] = input.emergency_opening
    ? [{ id: ctx.newId(), bucket_id: buckets[0]!.id, period_id: period.id, type: 'opening_balance', amount: input.emergency_opening, local_date: ctx.today, created_at: ctx.now }]
    : [];
  return { ok: true, state: { ...day.state, periods: [period], savings_buckets: buckets, savings_ledger: ledger } };
}

/**
 * "Catat lagi hari ini": salin transaksi ke tanggal hari ini sebagai transaksi baru.
 * Transaksi asal tidak berubah. Hanya untuk transaksi di periode aktif.
 */
export function duplicate_transaction_today(state: AppState, ctx: Ctx, id: ID): ServiceResult<{ ids: ID[] }> {
  const target = editable(state, id);
  if ('ok' in target) return target;
  const { tx } = target;
  return commit_transactions(state, ctx, [
    {
      type: tx.type,
      item_name: tx.item_name,
      amount: tx.amount,
      ...classification_of(tx.type, tx.bucket_id, tx.category),
      local_date: ctx.today,
      raw_input: tx.item_name,
      source: 'user',
    },
  ]);
}
