import { checkInvariants } from '../src/domain/invariants';
import type { AppState, Ctx, ServiceResult } from '../src/domain/types';
import { commit_transactions, empty_state, setup_onboarding, type CommitItem } from '../src/services/transactions';
import type { KeyValue } from '../src/storage/repository';

let counter = 0;
export const ctxAt = (today: string, time = '12:00:00'): Ctx => ({
  today,
  now: `${today}T${time}+07:00`,
  newId: () => `id${++counter}`,
});

export function unwrap<T>(result: ServiceResult<T>): { ok: true; state: AppState } & T {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  const broken = checkInvariants(result.state);
  if (broken.length) throw new Error(`invarian: ${broken.join(', ')}`);
  return result;
}

/** Periode 25 Nov - 24 Des 2026, dipakai sejak hari pertama. */
export function freshState(thp = 6_000_000, extra: string[] = []): AppState {
  return unwrap(
    setup_onboarding(empty_state(), ctxAt('2026-11-25'), {
      cutoff_start_day: 25,
      thp,
      remaining_now: null,
      emergency_opening: null,
      extra_buckets: extra,
    }),
  ).state;
}

export const expense = (item_name: string, amount: number, local_date: string, category: CommitItem['category'] = 'lainnya'): CommitItem => ({
  type: 'expense',
  item_name,
  amount,
  category,
  local_date,
  raw_input: item_name,
  source: 'rule',
});

export const deposit = (state: AppState, bucket: string, amount: number, local_date: string): CommitItem => {
  const found = state.savings_buckets.find((b) => b.name === bucket);
  return {
    type: 'saving_deposit',
    item_name: `nabung ${bucket.toLowerCase()}`,
    amount,
    ...(found ? { bucket_id: found.id } : { new_bucket_name: bucket }),
    local_date,
    raw_input: bucket,
    source: 'rule',
  };
};

export const add = (state: AppState, today: string, ...items: CommitItem[]): AppState =>
  unwrap(commit_transactions(state, ctxAt(today), items)).state;

export const bucketId = (state: AppState, name: string): string => state.savings_buckets.find((b) => b.name === name)!.id;

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

export function memoryKv(): KeyValue & { map: Map<string, string>; failWrites: boolean } {
  const map = new Map<string, string>();
  return {
    map,
    failWrites: false,
    getItem: (k) => map.get(k) ?? null,
    setItem(k, v) {
      if (this.failWrites) throw new Error('QuotaExceededError');
      map.set(k, v);
    },
    removeItem: (k) => void map.delete(k),
  };
}
