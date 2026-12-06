import { isAmount } from '../domain/money';
import { activePeriod } from '../domain/period';
import { CATEGORIES, fail, type AppState, type Category, type Ctx, type ID, type RecurringBill, type ServiceResult } from '../domain/types';
import { cleanName, noPeriod } from './common';
import { commit_transactions, type CommitItem } from './transactions';

export const MAX_BILLS = 50;
/** Penanda di raw_input transaksi yang dibuat dari tagihan rutin; dasar deteksi "sudah tercatat". */
export const BILL_MARKER = 'tagihan-rutin:';

export const bills_of = (state: AppState): readonly RecurringBill[] => state.recurring_bills ?? [];

export interface BillDraft {
  name: string;
  amount: number;
  category: Category;
}

const normalize = (name: string) => cleanName(name).toLowerCase();

function validate(state: AppState, draft: BillDraft, selfId?: ID) {
  if (!cleanName(draft.name)) return fail('missing_name', 'Nama tagihan wajib diisi.');
  if (!isAmount(draft.amount)) return fail('invalid_amount', 'Nominal harus angka bulat lebih dari nol.');
  if (!CATEGORIES.includes(draft.category)) return fail('missing_category', 'Pilih kategori.');
  if (bills_of(state).some((b) => b.id !== selfId && normalize(b.name) === normalize(draft.name))) {
    return fail('duplicate_bill', 'Sudah ada tagihan dengan nama itu.');
  }
  return null;
}

export function add_bill(state: AppState, ctx: Ctx, draft: BillDraft): ServiceResult<{ bill_id: ID }> {
  const invalid = validate(state, draft);
  if (invalid) return invalid;
  if (bills_of(state).length >= MAX_BILLS) return fail('too_many', `Maksimal ${MAX_BILLS} tagihan rutin.`);
  const bill: RecurringBill = { id: ctx.newId(), name: cleanName(draft.name), amount: draft.amount, category: draft.category, active: true, created_at: ctx.now };
  return { ok: true, bill_id: bill.id, state: { ...state, recurring_bills: [...bills_of(state), bill] } };
}

export function update_bill(state: AppState, id: ID, patch: Partial<BillDraft> & { active?: boolean }): ServiceResult {
  const bill = bills_of(state).find((b) => b.id === id);
  if (!bill) return fail('not_found', 'Tagihan tidak ditemukan.');
  const next = { ...bill, ...patch, ...(patch.name !== undefined ? { name: cleanName(patch.name) } : {}) };
  const invalid = validate(state, next, id);
  if (invalid) return invalid;
  return { ok: true, state: { ...state, recurring_bills: bills_of(state).map((b) => (b.id === id ? next : b)) } };
}

/** Transaksi yang sudah tercatat tidak ikut terhapus. */
export function delete_bill(state: AppState, id: ID): ServiceResult {
  if (!bills_of(state).some((b) => b.id === id)) return fail('not_found', 'Tagihan tidak ditemukan.');
  return { ok: true, state: { ...state, recurring_bills: bills_of(state).filter((b) => b.id !== id) } };
}

/** Tagihan aktif yang belum punya transaksi di periode aktif. */
export function recorded_bill_ids(state: AppState): Set<ID> {
  const period = activePeriod(state);
  const ids = new Set<ID>();
  if (!period) return ids;
  for (const t of state.transactions) {
    if (t.period_id === period.id && t.source === 'user' && t.raw_input.startsWith(BILL_MARKER)) ids.add(t.raw_input.slice(BILL_MARKER.length));
  }
  return ids;
}

export function pending_bills(state: AppState): RecurringBill[] {
  const recorded = recorded_bill_ids(state);
  return bills_of(state).filter((b) => b.active && !recorded.has(b.id));
}

/**
 * Catat tagihan aktif yang belum tercatat di periode ini (atau subset `ids`) sebagai expense biasa.
 * Idempoten: memanggil dua kali tidak menggandakan.
 */
export function record_recurring_bills(state: AppState, ctx: Ctx, ids?: ID[]): ServiceResult<{ ids: ID[] }> {
  if (!activePeriod(state)) return noPeriod();
  const wanted = pending_bills(state).filter((b) => !ids || ids.includes(b.id));
  if (wanted.length === 0) return fail('nothing_to_record', 'Semua tagihan rutin aktif sudah tercatat di periode ini.');
  const items: CommitItem[] = wanted.map((b) => ({
    type: 'expense',
    item_name: b.name,
    amount: b.amount,
    category: b.category,
    local_date: ctx.today,
    raw_input: `${BILL_MARKER}${b.id}`,
    source: 'user',
  }));
  return commit_transactions(state, ctx, items);
}
