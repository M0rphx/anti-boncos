import { calculate_bucket_balances } from './ledger';
import type { AppState } from './types';

/** Kosong = state konsisten. Dipanggil sebelum setiap tulis dan saat load/import. */
export function checkInvariants(state: AppState): string[] {
  const errors: string[] = [];
  const dup = (values: string[], label: string) => {
    if (new Set(values).size !== values.length) errors.push(`${label} ganda`);
  };
  dup(state.periods.map((p) => p.id), 'id periode');
  dup(state.transactions.map((t) => t.id), 'id transaksi');
  dup(state.savings_buckets.map((b) => b.id), 'id kantong');
  dup(state.savings_ledger.map((l) => l.id), 'id ledger');
  dup(state.savings_buckets.map((b) => b.normalized_name), 'nama kantong');
  dup((state.recurring_bills ?? []).map((b) => b.id), 'id tagihan rutin');

  const active = state.periods.filter((p) => p.status === 'active').length;
  if (state.periods.length > 0 && active !== 1) errors.push('harus tepat satu periode aktif');
  if (state.periods.some((p) => p.end_date < p.start_date)) errors.push('rentang periode terbalik');
  if (state.savings_buckets.filter((b) => b.is_default_sweep).length > 1) errors.push('kantong default lebih dari satu');

  const periods = new Set(state.periods.map((p) => p.id));
  const buckets = new Set(state.savings_buckets.map((b) => b.id));

  const deposits = new Map<string, number>();
  const sweeps = new Map<string, number>();
  for (const l of state.savings_ledger) {
    if (!periods.has(l.period_id) || !buckets.has(l.bucket_id)) errors.push(`ledger ${l.id}: referensi putus`);
    if (l.type === 'sweep') sweeps.set(l.period_id, (sweeps.get(l.period_id) ?? 0) + 1);
    if (l.type === 'deposit') {
      const tx = state.transactions.find((t) => t.id === l.transaction_id);
      if (!tx || tx.type !== 'saving_deposit' || tx.amount !== l.amount || tx.bucket_id !== l.bucket_id || tx.period_id !== l.period_id) {
        errors.push(`ledger ${l.id}: tidak cocok dengan transaksinya`);
      }
      deposits.set(l.transaction_id ?? '', (deposits.get(l.transaction_id ?? '') ?? 0) + 1);
    }
  }
  if ([...sweeps.values()].some((n) => n > 1)) errors.push('sweep lebih dari sekali dalam satu periode');

  for (const t of state.transactions) {
    if (!periods.has(t.period_id)) errors.push(`transaksi ${t.id}: periode tidak ada`);
    if (t.type === 'expense' && (!t.category || t.bucket_id)) errors.push(`transaksi ${t.id}: pengeluaran tanpa kategori valid`);
    if (t.type === 'income' && (t.category || t.bucket_id)) errors.push(`transaksi ${t.id}: pemasukan tidak boleh punya kategori atau kantong`);
    if (t.type === 'saving_deposit' && (!t.bucket_id || deposits.get(t.id) !== 1)) {
      errors.push(`transaksi ${t.id}: setoran harus punya tepat satu ledger`);
    }
  }

  for (const [bucketId, balance] of Object.entries(calculate_bucket_balances(state.savings_ledger))) {
    if (balance < 0) errors.push(`saldo kantong ${bucketId} negatif`);
  }
  return errors;
}
