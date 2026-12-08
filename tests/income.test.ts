import { describe, expect, it } from 'vitest';
import { calculate_period_burn_rate, calculate_period_summary } from '../src/agents/analyst';
import { daily_series, filter_transactions, monthly_series, summarize_transactions } from '../src/agents/analyst/aggregate';
import { build_preview, edit_preview_item, preview_issues, to_commit_items } from '../src/agents/orchestrator';
import { detect_intent, parse_input } from '../src/agents/parser';
import { checkInvariants } from '../src/domain/invariants';
import { activePeriod } from '../src/domain/period';
import { appStateSchema } from '../src/domain/schema';
import { close_period_and_open_next, preview_close_period } from '../src/services/closePeriod';
import { commit_transactions, delete_transaction, update_transaction } from '../src/services/transactions';
import { ctxAt, expense, freshState, unwrap } from './helpers';

const TODAY = '2026-12-04';
const ctx = ctxAt(TODAY);
const income = (item_name: string, amount: number, local_date = TODAY) => ({ type: 'income' as const, item_name, amount, local_date, raw_input: item_name, source: 'rule' as const });

describe('parser pemasukan', () => {
  it.each([
    'freelance desain 500rb',
    'pemasukan jualan 150rb',
    'bonus 300rb',
    'komisi 200rb',
    'thr 1jt',
    'dapat duit 100rb',
    'dapet duit 100rb',
    'cuan 50rb',
    'jualan kaos 250rb',
    'refund tiket 80rb',
    'cashback 20rb',
    'masuk 75rb',
    'uang masuk 75rb',
    'kemarin freelance logo 400rb',
    'hasil jualan 90rb',
  ])('%s -> income', (text) => {
    expect(detect_intent(text)).toBe('income');
  });

  it.each(['kasih thr ponakan 200rb', 'tiket masuk 20rb', 'bayar komisi ojol 10rb', 'beli bonus pack 30rb', 'masuk angin obat 15rb', 'kopi 25rb', 'terima kasih 5rb'])('%s tetap bukan income', (text) => {
    expect(detect_intent(text)).not.toBe('income');
  });

  it('gaji tetap diarahkan ke THP', () => {
    expect(detect_intent('gajian 6jt')).toBe('unsupported');
    expect(detect_intent('gaji masuk 6jt')).toBe('unsupported');
  });

  it('nominal, nama, tanggal dan campuran dengan pengeluaran', () => {
    const { items } = parse_input('freelance desain 500rb, kopi 25rb, kemarin bonus 300rb', { today: TODAY, now: '', known_buckets: [] });
    expect(items.map((i) => [i.type, i.item_name, i.amount, i.local_date])).toEqual([
      ['income', 'freelance desain', 500_000, TODAY],
      ['expense', 'kopi', 25_000, TODAY],
      ['income', 'bonus', 300_000, '2026-12-03'],
    ]);
  });

  it('income tidak mewarisi niat nabung', () => {
    const { items } = parse_input('nabung hape 500rb, bonus 300rb', { today: TODAY, now: '', known_buckets: [] });
    expect(items.map((i) => i.type)).toEqual(['saving_deposit', 'income']);
  });
});

describe('preview pemasukan', () => {
  const state = freshState(6_000_000);
  it('tanpa kategori/kantong, bisa diganti jenisnya', () => {
    const [item] = build_preview('freelance desain 500rb', state, ctx).items;
    expect(item).toMatchObject({ type: 'income', amount: 500_000, category_unsure: false });
    expect(item!.bucket_id).toBeUndefined();
    const asExpense = edit_preview_item(item!, { field: 'type', value: 'expense' }, state);
    expect(asExpense.type).toBe('expense');
    const back = edit_preview_item(asExpense, { field: 'type', value: 'income' }, state);
    expect(back.type).toBe('income');
    expect(to_commit_items([back], 'x')[0]).not.toHaveProperty('category');
  });
  it('income besar tidak diblok "lebih dari separuh THP"', () => {
    const items = build_preview('bonus 5jt', state, ctx).items;
    const { byItem, canSave } = preview_issues(items, state, ctx, false);
    expect(byItem[items[0]!.temp_id]!.some((i) => i.code === 'large_amount')).toBe(false);
    expect(canSave).toBe(true);
  });
  it('pemasukan satu batch menambah dana untuk setoran', () => {
    const items = build_preview('bonus 3jt, nabung hape 8jt', state, ctx).items.map((i) => (i.type === 'saving_deposit' ? { ...i, large_confirmed: true, bucket_confirmed: true } : i));
    const { batch } = preview_issues(items, state, ctx, false);
    expect(batch).toHaveLength(0); // 6jt + 3jt >= 8jt
    const more = build_preview('bonus 1jt, nabung hape 8jt', state, ctx).items;
    expect(preview_issues(more, state, ctx, false).batch.some((i) => i.code === 'deposit_exceeds_remaining')).toBe(true);
  });
});

describe('kalkulasi dengan income', () => {
  const base = freshState(6_000_000);
  const withIncome = unwrap(commit_transactions(base, ctx, [expense('kopi', 100_000, TODAY), income('freelance', 500_000)])).state;
  const period = activePeriod(withIncome)!;

  it('available/remaining naik, THP dan total_expense/deposit tidak', () => {
    const s = calculate_period_summary(period, withIncome.transactions, withIncome.savings_ledger);
    expect(s.thp).toBe(6_000_000);
    expect(s.total_income).toBe(500_000);
    expect(s.total_expense).toBe(100_000);
    expect(s.total_deposit).toBe(0);
    expect(s.available).toBe(6_500_000);
    expect(s.remaining).toBe(6_400_000);
    expect(s.saving_rate).toBe(0);
  });
  it('safe_daily_limit dan jatah hari ini ikut naik', () => {
    const before = calculate_period_burn_rate(period, base.transactions, base.savings_ledger, TODAY);
    const after = calculate_period_burn_rate(period, withIncome.transactions, withIncome.savings_ledger, TODAY);
    expect(after.safe_daily_limit).toBeGreaterThan(before.safe_daily_limit);
    expect(after.today_quota).toBeGreaterThan(before.today_quota);
    // income bukan pengeluaran variabel: burn harian tidak berubah
    const onlyIncome = unwrap(commit_transactions(base, ctx, [income('freelance', 500_000)])).state;
    expect(calculate_period_burn_rate(period, onlyIncome.transactions, onlyIncome.savings_ledger, TODAY).variable_burn_daily).toBe(0);
  });
  it('invarian: income tanpa kategori/kantong; edit & hapus', () => {
    const tx = withIncome.transactions.find((t) => t.type === 'income')!;
    expect(tx.category).toBeUndefined();
    expect(tx.bucket_id).toBeUndefined();
    expect(checkInvariants(withIncome)).toEqual([]);
    const asExpense = unwrap(update_transaction(withIncome, ctx, tx.id, { type: 'expense', item_name: 'x', amount: 1000, category: 'lainnya', local_date: TODAY }));
    expect(asExpense.state.transactions.find((t) => t.id === tx.id)!.category).toBe('lainnya');
    const toIncome = unwrap(update_transaction(asExpense.state, ctx, tx.id, { type: 'income', item_name: 'x', amount: 1000, category: 'lainnya', local_date: TODAY }));
    expect(toIncome.state.transactions.find((t) => t.id === tx.id)).not.toHaveProperty('category');
    expect(unwrap(delete_transaction(withIncome, tx.id)).state.transactions).toHaveLength(1);
  });
  it('schema_version 1 tetap, data lama valid, income valid', () => {
    expect(appStateSchema.safeParse(base).success).toBe(true);
    expect(appStateSchema.safeParse(withIncome).success).toBe(true);
    expect(withIncome.schema_version).toBe(1);
  });
});

describe('tutup periode dengan income', () => {
  const later = ctxAt('2026-12-10');
  const close = (items: ReturnType<typeof expense>[]) => {
    const s = unwrap(commit_transactions(freshState(1_000_000), ctx, items)).state;
    const preview = preview_close_period(s, later, '2026-12-10');
    if (!preview.ok) throw new Error(preview.message);
    const closed = unwrap(close_period_and_open_next(s, later, { new_start_date: '2026-12-10', new_thp: 1_000_000, disposition: 'rollover', expected_remaining: preview.summary.remaining })).state;
    return { preview, snapshot: closed.periods.find((p) => p.status === 'closed')!.closing_snapshot!, closed };
  };
  it('snapshot mencatat total_income dan sisa memuat income', () => {
    const { preview, snapshot, closed } = close([expense('kopi', 100_000, TODAY), income('bonus', 200_000)] as never);
    expect(preview.summary.total_income).toBe(200_000);
    expect(snapshot.total_income).toBe(200_000);
    expect(snapshot.ending_remaining).toBe(1_100_000);
    expect(appStateSchema.safeParse(closed).success).toBe(true);
  });
  it('tanpa income, snapshot tidak punya field total_income (kompatibel)', () => {
    expect(close([expense('kopi', 100_000, TODAY)]).snapshot).not.toHaveProperty('total_income');
  });
});

describe('agregasi dan filter', () => {
  const s = unwrap(commit_transactions(freshState(), ctx, [expense('kopi', 25_000, TODAY), income('freelance', 500_000, TODAY), income('bonus', 100_000, '2026-12-02')])).state;
  it('income terpisah dari keluar dan nabung', () => {
    const r = summarize_transactions(s.transactions);
    expect(r).toMatchObject({ total_expense: 25_000, total_saving: 0, total_income: 600_000, count: 3 });
    expect(monthly_series(s.transactions, 2026)[11]).toMatchObject({ expense: 25_000, saving: 0, income: 600_000, count: 3 });
    const day = daily_series(s.transactions, '2026-12-02', TODAY).find((d) => d.date === TODAY)!;
    expect(day).toMatchObject({ expense: 25_000, saving: 0, income: 500_000 });
  });
  it('filter jenis Pemasukan, kategori mengecualikan income', () => {
    expect(filter_transactions(s.transactions, { query: '', type: 'income', category: 'all' })).toHaveLength(2);
    expect(filter_transactions(s.transactions, { query: 'free', type: 'income', category: 'all' })).toHaveLength(1);
    expect(filter_transactions(s.transactions, { query: '', type: 'all', category: 'lainnya' }).every((t) => t.type === 'expense')).toBe(true);
  });
});
