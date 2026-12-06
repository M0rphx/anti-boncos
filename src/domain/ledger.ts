import type { ID, SavingsLedger } from './types';

const SIGN: Record<SavingsLedger['type'], 1 | -1> = {
  opening_balance: 1,
  deposit: 1,
  sweep: 1,
  withdraw_spend: -1,
  withdraw_to_budget: -1,
};

export const signedAmount = (entry: SavingsLedger): number => SIGN[entry.type] * entry.amount;

/** Saldo kantong selalu diturunkan dari ledger, tidak pernah disimpan. */
export function calculate_bucket_balances(ledger: readonly SavingsLedger[]): Record<ID, number> {
  const balances: Record<ID, number> = {};
  for (const entry of ledger) balances[entry.bucket_id] = (balances[entry.bucket_id] ?? 0) + signedAmount(entry);
  return balances;
}
