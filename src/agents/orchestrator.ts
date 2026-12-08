import { formatRupiah, isAmount, parse_amount_field } from '../domain/money';
import { activePeriod, formatDate, isValidLocalDate, previousPeriod } from '../domain/period';
import type { AppState, Category, Ctx, ID, LocalDate, TxType } from '../domain/types';
import type { CommitItem } from '../services/transactions';
import { build_advisor_facts, detect_spending_leaks, generate_saving_tips } from './advisor';
import {
  calculate_period_burn_rate,
  calculate_period_summary,
  compare_with_previous_period,
  period_flags,
  vault_overview,
} from './analyst';
import { classify_transaction_or_saving, normalize_keyword, type Classification } from './categorizer';
import { extract_item_and_bucket, parse_input, type ParsedItem } from './parser';

export interface PreviewItem {
  temp_id: string;
  type: TxType;
  item_name: string;
  amount_text: string;
  amount: number | null;
  candidates: number[];
  amount_confirmed: boolean;
  category: Category;
  suggested_category: Category;
  category_unsure: boolean;
  category_touched: boolean;
  bucket_id?: ID;
  new_bucket_name?: string;
  suggested_new_name?: string;
  suggested_bucket_id?: ID;
  bucket_needs_confirmation: boolean;
  bucket_confirmed: boolean;
  bucket_touched: boolean;
  large_confirmed: boolean;
  local_date: LocalDate;
  raw_segment: string;
  maybe_saving: boolean;
  remember: boolean;
}

export type IssueCode =
  | 'missing_name'
  | 'missing_amount'
  | 'ambiguous_amount'
  | 'invalid_amount'
  | 'large_amount'
  | 'confirm_bucket'
  | 'date_outside_period'
  | 'maybe_saving'
  | 'possible_duplicate'
  | 'check_category'
  | 'deposit_exceeds_remaining';

export interface Issue {
  code: IssueCode;
  message: string;
  blocking: boolean;
}

const numberText = (n: number) => formatRupiah(n).replace('Rp', '');

const classify = (type: TxType, item_name: string, target_bucket: string | null, state: AppState): Classification =>
  classify_transaction_or_saving({ type, item_name, target_bucket }, { rules: state.category_rules, buckets: state.savings_buckets });

function withClassification(item: PreviewItem, result: Classification): PreviewItem {
  // Pemasukan tidak punya kategori maupun kantong.
  if (item.type === 'income') {
    return { ...item, category_unsure: false, bucket_id: undefined, new_bucket_name: undefined, suggested_bucket_id: undefined, suggested_new_name: undefined, bucket_needs_confirmation: false, bucket_confirmed: false };
  }
  if (item.type === 'expense') {
    const category = result.category ?? 'lainnya';
    return { ...item, category, suggested_category: category, category_unsure: result.needs_confirmation };
  }
  return {
    ...item,
    bucket_id: result.bucket_id,
    new_bucket_name: result.new_bucket_name,
    suggested_bucket_id: result.bucket_id,
    suggested_new_name: result.new_bucket_name,
    bucket_needs_confirmation: result.needs_confirmation,
    bucket_confirmed: false,
  };
}

function fromParsed(parsed: ParsedItem, state: AppState): PreviewItem {
  const base: PreviewItem = {
    temp_id: parsed.temp_id,
    type: parsed.type,
    item_name: parsed.item_name,
    amount_text: parsed.amount === null ? '' : numberText(parsed.amount),
    amount: parsed.amount,
    candidates: parsed.candidates,
    amount_confirmed: parsed.amount !== null && !parsed.needs_amount_confirmation,
    category: 'lainnya',
    suggested_category: 'lainnya',
    category_unsure: false,
    category_touched: false,
    bucket_needs_confirmation: false,
    bucket_confirmed: false,
    bucket_touched: false,
    large_confirmed: false,
    local_date: parsed.local_date,
    raw_segment: parsed.raw_segment,
    maybe_saving: parsed.issues.includes('maybe_saving'),
    remember: true,
  };
  return withClassification(base, classify(parsed.type, parsed.item_name, parsed.target_bucket, state));
}

/** Parser -> Categorizer -> preview. Tidak menulis apa pun. */
export function build_preview(raw: string, state: AppState, ctx: Ctx): { items: PreviewItem[]; notices: string[] } {
  const parsed = parse_input(raw, {
    today: ctx.today,
    now: ctx.now,
    known_buckets: state.savings_buckets.map((b) => b.name),
  });
  return { items: parsed.items.map((p) => fromParsed(p, state)), notices: [...new Set(parsed.issues.map((i) => i.message))] };
}

export type PreviewEdit =
  | { field: 'name'; value: string }
  | { field: 'amount_text'; value: string }
  | { field: 'candidate'; value: number }
  | { field: 'type'; value: TxType }
  | { field: 'category'; value: Category }
  | { field: 'bucket'; value: { bucket_id: ID } | { new_bucket_name: string } }
  | { field: 'date'; value: LocalDate }
  | { field: 'confirm_large' }
  | { field: 'confirm_bucket' }
  | { field: 'remember'; value: boolean };

const bucketNameFrom = (name: string) => extract_item_and_bucket(name, 'saving_deposit', []).target_bucket;

export function edit_preview_item(item: PreviewItem, edit: PreviewEdit, state: AppState): PreviewItem {
  switch (edit.field) {
    case 'name': {
      const next = { ...item, item_name: edit.value };
      const touched = item.type === 'expense' ? item.category_touched : item.type === 'income' ? true : item.bucket_touched;
      return touched ? next : withClassification(next, classify(item.type, edit.value, bucketNameFrom(edit.value), state));
    }
    case 'amount_text':
      // Ketikan manual dianggap keputusan user; chip saran hilang.
      return { ...item, amount_text: edit.value, amount: parse_amount_field(edit.value), candidates: [], amount_confirmed: true, large_confirmed: false };
    case 'candidate':
      return { ...item, amount: edit.value, amount_text: numberText(edit.value), amount_confirmed: true, large_confirmed: false };
    case 'type': {
      if (edit.value === item.type) return item;
      const next = { ...item, type: edit.value, category_touched: false, bucket_touched: false, maybe_saving: false };
      return withClassification(next, classify(edit.value, item.item_name, bucketNameFrom(item.item_name), state));
    }
    case 'category':
      return { ...item, category: edit.value, category_touched: true, category_unsure: false };
    case 'bucket':
      return {
        ...item,
        bucket_id: 'bucket_id' in edit.value ? edit.value.bucket_id : undefined,
        new_bucket_name: 'new_bucket_name' in edit.value ? edit.value.new_bucket_name : undefined,
        bucket_touched: true,
        bucket_confirmed: true,
      };
    case 'date':
      return { ...item, local_date: edit.value };
    case 'confirm_large':
      return { ...item, large_confirmed: true };
    case 'confirm_bucket':
      return { ...item, bucket_confirmed: true };
    case 'remember':
      return { ...item, remember: edit.value };
  }
}

export const was_corrected = (item: PreviewItem): boolean =>
  item.type === 'income'
    ? false
    : item.type === 'expense'
    ? item.category_touched && item.category !== item.suggested_category
    : item.bucket_touched && (item.bucket_id !== item.suggested_bucket_id || item.new_bucket_name !== item.suggested_new_name);

function item_issues(item: PreviewItem, state: AppState, ctx: Ctx): Issue[] {
  const period = activePeriod(state);
  const issues: Issue[] = [];
  const block = (code: IssueCode, message: string) => issues.push({ code, message, blocking: true });
  const warn = (code: IssueCode, message: string) => issues.push({ code, message, blocking: false });

  if (!item.item_name.trim()) block('missing_name', 'Isi nama itemnya.');

  if (item.amount === null) {
    if (item.amount_text.trim()) block('invalid_amount', 'Nominalnya tidak kebaca. Contoh: 54000 atau 54rb.');
    else if (item.candidates.length > 0) block('ambiguous_amount', 'Maksudnya berapa? Pilih atau ketik.');
    else block('missing_amount', 'Nominalnya belum ada.');
  } else if (!isAmount(item.amount)) block('invalid_amount', 'Nominal harus lebih dari nol.');
  else if (!item.amount_confirmed) block('ambiguous_amount', 'Cek nominalnya, lalu pilih yang benar.');
  else if (item.type !== 'income' && period && period.thp > 0 && item.amount > period.thp / 2 && !item.large_confirmed) {
    block('large_amount', `${formatRupiah(item.amount)} itu lebih dari separuh THP. Yakin?`);
  }

  if (item.type === 'saving_deposit') {
    if (!item.bucket_id && !item.new_bucket_name?.trim()) block('confirm_bucket', 'Pilih kantongnya.');
    else if (item.bucket_needs_confirmation && !item.bucket_confirmed) {
      const name = state.savings_buckets.find((b) => b.id === item.bucket_id)?.name;
      block('confirm_bucket', name ? `Masukkan ke kantong ${name}?` : `Buat kantong baru "${item.new_bucket_name}"?`);
    }
  } else if (item.type === 'expense' && item.category_unsure) warn('check_category', 'Kategorinya tebakan, cek dulu.');

  if (period) {
    if (!isValidLocalDate(item.local_date)) block('date_outside_period', 'Isi tanggalnya.');
    else if (item.local_date < period.start_date) {
      block('date_outside_period', `Periode aktif mulai ${formatDate(period.start_date)}. Periode lama sudah ditutup, ganti tanggalnya.`);
    } else if (item.local_date > ctx.today) block('date_outside_period', 'Tanggalnya masih di masa depan.');
  }

  if (item.maybe_saving) warn('maybe_saving', 'Namanya sama dengan kantong. Maksudnya nabung?');

  const key = normalize_keyword(item.item_name);
  const duplicate = state.transactions.some(
    (t) => t.amount === item.amount && normalize_keyword(t.item_name) === key && Date.parse(ctx.now) - Date.parse(t.created_at) < 120_000,
  );
  if (duplicate) warn('possible_duplicate', 'Baru saja ada catatan yang sama. Tetap simpan kalau memang dua kali.');
  return issues;
}

export function preview_issues(
  items: PreviewItem[],
  state: AppState,
  ctx: Ctx,
  depositConfirmed: boolean,
): { byItem: Record<string, Issue[]>; batch: Issue[]; canSave: boolean } {
  const byItem = Object.fromEntries(items.map((i) => [i.temp_id, item_issues(i, state, ctx)]));
  const batch: Issue[] = [];
  const period = activePeriod(state);
  if (period && !depositConfirmed && items.some((i) => i.type === 'saving_deposit')) {
    const { remaining } = calculate_period_summary(period, state.transactions, state.savings_ledger);
    // Pemasukan di batch yang sama menambah dana, jadi tidak dihitung sebagai pengurang.
    const after = remaining + items.reduce((a, i) => a + (i.type === 'income' ? i.amount ?? 0 : -(i.amount ?? 0)), 0);
    if (after < 0) batch.push({ code: 'deposit_exceeds_remaining', message: `Setelah disimpan, sisa jadi ${formatRupiah(after)}.`, blocking: true });
  }
  const canSave = items.length > 0 && ![...Object.values(byItem).flat(), ...batch].some((i) => i.blocking);
  return { byItem, batch, canSave };
}

export function to_commit_items(items: PreviewItem[], raw: string): CommitItem[] {
  return items.map((i) => ({
    type: i.type,
    item_name: i.item_name,
    amount: i.amount ?? 0,
    ...(i.type === 'expense' ? { category: i.category } : i.type === 'income' ? {} : { bucket_id: i.bucket_id, new_bucket_name: i.new_bucket_name }),
    local_date: i.local_date,
    raw_input: raw,
    source: was_corrected(i) ? 'user' : 'rule',
    learn: i.remember && was_corrected(i),
  }));
}

/** Analyst -> Advisor untuk periode aktif. */
export function build_dashboard(state: AppState, today: LocalDate) {
  const period = activePeriod(state);
  if (!period) return null;
  const summary = calculate_period_summary(period, state.transactions, state.savings_ledger);
  const burn = calculate_period_burn_rate(period, state.transactions, state.savings_ledger, today);
  const delta = compare_with_previous_period(period, previousPeriod(state), state.transactions, burn.days_elapsed);
  const facts = build_advisor_facts(summary, burn, state.transactions);
  if (today > period.end_date) facts.days_left = 0;
  return {
    period,
    summary,
    burn,
    delta,
    flags: period_flags(period, summary, burn, today),
    tips: generate_saving_tips(facts, detect_spending_leaks(summary, state.transactions, delta)),
    vault: vault_overview(state),
  };
}
