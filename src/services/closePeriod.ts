import { calculate_period_summary, type Summary } from '../agents/analyst';
import { calculate_bucket_balances } from '../domain/ledger';
import { formatRupiah, isMoneyOrZero } from '../domain/money';
import { addDays, compute_period_end, isValidLocalDate, previousPeriod } from '../domain/period';
import {
  fail,
  type AppState,
  type Ctx,
  type Disposition,
  type Failure,
  type ID,
  type LocalDate,
  type Period,
  type SavingsLedger,
  type ServiceResult,
  type Transaction,
} from '../domain/types';
import { noPeriod, requireActive } from './common';
import { sweep_remaining_to_savings } from './savings';

export interface ClosePreview {
  ok: true;
  period: Period; // periode lama dengan end_date baru
  new_end_date: LocalDate; // akhir periode BARU
  moved_transactions: Transaction[];
  moved_ledger: SavingsLedger[];
  summary: Summary;
}

export function preview_close_period(state: AppState, ctx: Ctx, new_start_date: LocalDate): ClosePreview | Failure {
  const current = requireActive(state);
  if (!current) return noPeriod();
  if (!isValidLocalDate(new_start_date) || new_start_date <= current.start_date || new_start_date > ctx.today) {
    return fail('invalid_date', 'Tanggal mulai baru harus setelah awal periode ini dan tidak boleh di masa depan.');
  }
  const period: Period = { ...current, end_date: addDays(new_start_date, -1) };
  const moves = (e: { period_id: ID; local_date: LocalDate }) => e.period_id === current.id && e.local_date > period.end_date;
  const moved_transactions = state.transactions.filter(moves);
  const moved_ledger = state.savings_ledger.filter(moves);
  const summary = calculate_period_summary(
    period,
    state.transactions.filter((t) => !moves(t)),
    state.savings_ledger.filter((l) => !moves(l)),
  );
  return {
    ok: true,
    period,
    new_end_date: compute_period_end(new_start_date, state.settings.cutoff_start_day),
    moved_transactions,
    moved_ledger,
    summary,
  };
}

export interface CloseOptions {
  new_start_date: LocalDate;
  new_thp: number;
  disposition: Disposition;
  bucket_id?: ID;
  /** Sisa yang dilihat user di preview; beda = batal. */
  expected_remaining: number;
}

const allowed = (remaining: number): Disposition[] =>
  remaining > 0 ? ['sweep', 'rollover'] : remaining < 0 ? ['deficit_carried', 'deficit_covered'] : ['none'];

/**
 * Pure: mengembalikan state baru utuh atau Failure. State input tidak disentuh,
 * dan penyimpanannya satu kali setItem, jadi tidak ada keadaan setengah tertutup.
 */
export function close_period_and_open_next(state: AppState, ctx: Ctx, options: CloseOptions): ServiceResult {
  const preview = preview_close_period(state, ctx, options.new_start_date);
  if (!preview.ok) return preview;
  const { period, summary } = preview;
  const remaining = summary.remaining;
  if (remaining !== options.expected_remaining) return fail('preview_stale', 'Datanya berubah sejak preview. Cek ulang angkanya.');
  if (!isMoneyOrZero(options.new_thp)) return fail('invalid_amount', 'Isi THP periode baru.');
  if (!allowed(remaining).includes(options.disposition)) return fail('invalid_disposition', 'Pilihan sisa tidak cocok dengan kondisi budget.');

  const next: Period = {
    id: ctx.newId(),
    start_date: options.new_start_date,
    end_date: preview.new_end_date,
    thp: options.new_thp,
    rollover_in: options.disposition === 'rollover' || options.disposition === 'deficit_carried' ? remaining : 0,
    opening_adjustment: 0,
    status: 'active',
  };

  // 1. end_date baru + pindahkan entry yang lewat cut-off
  const movedTx = new Set(preview.moved_transactions.map((t) => t.id));
  const movedLedger = new Set(preview.moved_ledger.map((l) => l.id));
  let draft: AppState = {
    ...state,
    periods: state.periods.map((p) => (p.id === period.id ? period : p)),
    transactions: state.transactions.map((t) => (movedTx.has(t.id) ? { ...t, period_id: next.id } : t)),
    savings_ledger: state.savings_ledger.map((l) => (movedLedger.has(l.id) ? { ...l, period_id: next.id } : l)),
  };

  // 2-3. ledger penutup
  const closingIds: ID[] = [];
  if (options.disposition === 'sweep') {
    const swept = sweep_remaining_to_savings(draft, ctx, period.id, options.bucket_id ?? '');
    if (!swept.ok) return swept;
    draft = swept.state;
    closingIds.push(swept.ledger_id);
  } else if (options.disposition === 'deficit_covered') {
    const bucket = draft.savings_buckets.find((b) => b.id === options.bucket_id);
    if (!bucket) return fail('not_found', 'Pilih kantong penutup defisit.');
    const balance = calculate_bucket_balances(state.savings_ledger)[bucket.id] ?? 0;
    if (balance < -remaining) return fail('insufficient_bucket', `Saldo ${bucket.name} cuma ${formatRupiah(balance)}, tidak cukup.`);
    const id = ctx.newId();
    closingIds.push(id);
    draft = {
      ...draft,
      savings_ledger: [
        ...draft.savings_ledger,
        { id, bucket_id: bucket.id, period_id: period.id, type: 'withdraw_to_budget', amount: -remaining, note: 'Tutup defisit periode', local_date: period.end_date, created_at: ctx.now },
      ],
    };
  }

  // 4-5. snapshot, tutup, buka periode baru
  const final = calculate_period_summary(period, draft.transactions, draft.savings_ledger);
  const usesBucket = options.disposition === 'sweep' || options.disposition === 'deficit_covered';
  const closed: Period = {
    ...period,
    status: 'closed',
    closed_at: ctx.now,
    previous_end_date: state.periods.find((p) => p.id === period.id)!.end_date,
    closing_snapshot: {
      total_expense: final.total_expense,
      total_deposit: final.total_deposit,
      ...(final.total_income > 0 ? { total_income: final.total_income } : {}),
      total_withdraw_to_budget: final.total_withdraw_to_budget,
      ending_remaining: final.remaining,
      disposition: options.disposition,
      ...(usesBucket ? { sweep_bucket_id: options.bucket_id } : {}),
      moved_entry_ids: [...movedTx, ...movedLedger],
      closing_ledger_ids: closingIds,
    },
  };
  return { ok: true, state: { ...draft, periods: [...draft.periods.map((p) => (p.id === period.id ? closed : p)), next] } };
}

/** Hanya boleh selama periode baru belum punya catatan sendiri. */
export function can_undo_close(state: AppState): boolean {
  const current = requireActive(state);
  const previous = previousPeriod(state);
  if (!current || !previous?.closing_snapshot) return false;
  const moved = new Set(previous.closing_snapshot.moved_entry_ids);
  return [...state.transactions, ...state.savings_ledger].every((e) => e.period_id !== current.id || moved.has(e.id));
}

export function undo_close_period(state: AppState): ServiceResult {
  if (!can_undo_close(state)) return fail('cannot_undo', 'Periode baru sudah punya catatan, penutupan tidak bisa dibatalkan.');
  const current = requireActive(state)!;
  const previous = previousPeriod(state)!;
  const closing = new Set(previous.closing_snapshot!.closing_ledger_ids);
  const { closing_snapshot: _s, closed_at: _c, previous_end_date, ...rest } = previous;
  const reopened: Period = { ...rest, status: 'active', end_date: previous_end_date ?? previous.end_date };
  const back = <T extends { period_id: ID }>(e: T): T => (e.period_id === current.id ? { ...e, period_id: previous.id } : e);
  return {
    ok: true,
    state: {
      ...state,
      periods: state.periods.filter((p) => p.id !== current.id).map((p) => (p.id === previous.id ? reopened : p)),
      transactions: state.transactions.map(back),
      savings_ledger: state.savings_ledger.filter((l) => !closing.has(l.id)).map(back),
    },
  };
}
