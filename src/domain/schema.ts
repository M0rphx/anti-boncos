import { z } from 'zod';
import { MAX_AMOUNT } from './money';
import { isValidLocalDate } from './period';
import { CATEGORIES, type AppState } from './types';

const id = z.string().min(1).max(64);
const date = z.string().refine(isValidLocalDate, 'tanggal tidak valid');
const timestamp = z.string().min(10).max(40);
const amount = z.number().int().positive().max(MAX_AMOUNT);
const moneyOrZero = z.number().int().min(0).max(MAX_AMOUNT);
const signedMoney = z.number().int().min(-MAX_AMOUNT).max(MAX_AMOUNT);
const text = z.string().max(500);
const txType = z.enum(['expense', 'saving_deposit', 'income']);
const category = z.enum(CATEGORIES);
const list = <T extends z.ZodType>(item: T) => z.array(item).max(100_000);

const closingSnapshot = z.object({
  total_expense: moneyOrZero,
  total_deposit: moneyOrZero,
  total_income: moneyOrZero.optional(),
  total_withdraw_to_budget: moneyOrZero,
  ending_remaining: signedMoney,
  disposition: z.enum(['sweep', 'rollover', 'deficit_carried', 'deficit_covered', 'none']),
  sweep_bucket_id: id.optional(),
  moved_entry_ids: list(id),
  closing_ledger_ids: list(id),
});

export const appStateSchema = z.object({
  schema_version: z.literal(1),
  revision: z.number().int().min(0),
  settings: z.object({ cutoff_start_day: z.number().int().min(1).max(31), llm_enabled: z.boolean() }),
  periods: list(
    z.object({
      id,
      start_date: date,
      end_date: date,
      thp: moneyOrZero,
      rollover_in: signedMoney,
      opening_adjustment: signedMoney,
      tracking_start: date.optional(),
      status: z.enum(['active', 'closed']),
      closed_at: timestamp.optional(),
      previous_end_date: date.optional(),
      closing_snapshot: closingSnapshot.optional(),
    }),
  ),
  transactions: list(
    z.object({
      id,
      period_id: id,
      type: txType,
      item_name: text.min(1),
      amount,
      category: category.optional(),
      bucket_id: id.optional(),
      local_date: date,
      created_at: timestamp,
      updated_at: timestamp,
      raw_input: z.string().max(2000),
      source: z.enum(['rule', 'llm', 'user']),
    }),
  ),
  savings_buckets: list(
    z.object({
      id,
      name: text.min(1),
      normalized_name: text.min(1),
      is_default_sweep: z.boolean(),
      archived: z.boolean(),
      created_at: timestamp,
      target_amount: amount.optional(),
    }),
  ),
  savings_ledger: list(
    z.object({
      id,
      bucket_id: id,
      period_id: id,
      type: z.enum(['opening_balance', 'deposit', 'sweep', 'withdraw_spend', 'withdraw_to_budget']),
      amount,
      transaction_id: id.optional(),
      note: text.optional(),
      local_date: date,
      created_at: timestamp,
    }),
  ),
  category_rules: list(
    z.object({
      id,
      keyword: text.min(1),
      match: z.enum(['exact', 'contains']),
      target_type: txType,
      category: category.optional(),
      bucket_id: id.optional(),
      hits: z.number().int().min(0),
      updated_at: timestamp,
    }),
  ),
  recurring_bills: list(
    z.object({
      id,
      name: text.min(1),
      amount,
      category,
      active: z.boolean(),
      created_at: timestamp,
    }),
  ).optional(),
}) satisfies z.ZodType<AppState>;
