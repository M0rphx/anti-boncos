import { calculate_bucket_balances } from '../domain/ledger';
import { activePeriod } from '../domain/period';
import { fail, type AppState, type Failure, type Period } from '../domain/types';

export const MAX_NAME = 80;
export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

export const noPeriod = (): Failure => fail('no_period', 'Belum ada periode aktif.');

export function requireActive(state: AppState): Period | null {
  return activePeriod(state) ?? null;
}

/** Saldo kantong tidak boleh negatif, apa pun operasinya. */
export function checkBalances(state: AppState): Failure | null {
  for (const [bucketId, balance] of Object.entries(calculate_bucket_balances(state.savings_ledger))) {
    if (balance < 0) {
      const name = state.savings_buckets.find((b) => b.id === bucketId)?.name ?? 'kantong';
      return fail('insufficient_bucket', `Saldo ${name} jadi minus. Uangnya sudah ditarik, batalkan penarikannya dulu.`);
    }
  }
  return null;
}
