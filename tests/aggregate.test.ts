import { describe, expect, it } from 'vitest';
import {
  available_years,
  compact_rupiah,
  daily_series,
  filter_transactions,
  month_range,
  monthly_series,
  nice_ceiling,
  summarize_transactions,
  transactions_in,
} from '../src/agents/analyst';
import type { Category, Transaction } from '../src/domain/types';

let n = 0;
const tx = (local_date: string, amount: number, category: Category | 'nabung', item_name = 'x'): Transaction => ({
  id: `t${++n}`,
  period_id: 'p',
  type: category === 'nabung' ? 'saving_deposit' : 'expense',
  item_name,
  amount,
  ...(category === 'nabung' ? { bucket_id: 'b' } : { category }),
  local_date,
  created_at: '',
  updated_at: '',
  raw_input: '',
  source: 'rule',
});

const data = [
  tx('2026-11-25', 1_500_000, 'tagihan_wajib', 'kos'),
  tx('2026-11-25', 20_000, 'makanan_pokok', 'Nasi Padang'),
  tx('2026-11-27', 28_000, 'jajan_kopi', 'kopi kenangan'),
  tx('2026-11-27', 500_000, 'nabung', 'nabung hape'),
  tx('2026-12-01', 50_000, 'transportasi', 'bensin'),
  tx('2025-12-31', 10_000, 'lainnya', 'tahun lalu'),
];

describe('daily_series', () => {
  it('satu titik per hari termasuk hari kosong, inklusif', () => {
    const days = daily_series(data, '2026-11-25', '2026-11-28');
    expect(days.map((d) => d.date)).toEqual(['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28']);
    expect(days.map((d) => d.expense)).toEqual([1_520_000, 0, 28_000, 0]);
  });
  it('variable tidak menghitung tagihan wajib; saving terpisah', () => {
    const [d25, , d27] = daily_series(data, '2026-11-25', '2026-11-27');
    expect(d25).toMatchObject({ expense: 1_520_000, variable: 20_000, saving: 0 });
    expect(d27).toMatchObject({ variable: 28_000, saving: 500_000 });
  });
  it('lintas bulan dan akhir < awal', () => {
    expect(daily_series(data, '2026-11-30', '2026-12-02').map((d) => d.date)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
    expect(daily_series(data, '2026-12-02', '2026-12-01')).toEqual([]);
  });
  it('rentang absurd dibatasi', () => {
    expect(daily_series([], '2000-01-01', '2026-01-01')).toHaveLength(366);
  });
});

describe('monthly_series', () => {
  it('selalu 12 bulan, hanya tahun yang diminta', () => {
    const months = monthly_series(data, 2026);
    expect(months).toHaveLength(12);
    expect(months[10]).toMatchObject({ month: 11, expense: 1_548_000, saving: 500_000, count: 4 });
    expect(months[11]).toMatchObject({ month: 12, expense: 50_000, saving: 0 });
    expect(months[0]).toMatchObject({ expense: 0, saving: 0, count: 0 });
    expect(monthly_series(data, 2025)[11]!.expense).toBe(10_000);
  });
  it('tabungan tidak dihitung sebagai keluar', () => {
    const total = monthly_series(data, 2026).reduce((a, m) => a + m.expense, 0);
    expect(total).toBe(1_598_000);
  });
});

describe('summarize_transactions', () => {
  it('total, kategori, rata-rata per bulan yang aktif', () => {
    const s = summarize_transactions(transactions_in(data, 2026, null));
    expect(s).toMatchObject({ total_expense: 1_598_000, total_saving: 500_000, count: 5, active_months: 2, avg_expense_per_month: 799_000 });
    expect(s.by_category).toMatchObject({ tagihan_wajib: 1_500_000, makanan_pokok: 20_000, jajan_kopi: 28_000, transportasi: 50_000, belanja_lifestyle: 0 });
  });
  it('kosong tidak membagi nol', () => {
    expect(summarize_transactions([])).toMatchObject({ total_expense: 0, active_months: 0, avg_expense_per_month: 0 });
  });
  it('transactions_in menyaring tahun dan bulan', () => {
    expect(transactions_in(data, 2026, 11)).toHaveLength(4);
    expect(transactions_in(data, 2026, 12)).toHaveLength(1);
    expect(transactions_in(data, 2024, null)).toEqual([]);
  });
});

describe('rentang bulan dan tahun tersedia', () => {
  it('month_range menangani Februari kabisat dan Desember', () => {
    expect(month_range(2028, 2)).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(month_range(2026, 2).end).toBe('2026-02-28');
    expect(month_range(2026, 12)).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });
  it('available_years: transaksi, periode, dan tahun berjalan; terbaru dulu', () => {
    expect(available_years(data, [{ start_date: '2024-12-25', end_date: '2025-01-24' }], '2026-12-06')).toEqual([2026, 2025, 2024]);
    expect(available_years([], [], '2026-12-06')).toEqual([2026]);
  });
});

describe('filter_transactions', () => {
  const all = { query: '', type: 'all', category: 'all' } as const;
  it('tanpa filter semua lolos', () => expect(filter_transactions(data, all)).toHaveLength(6));
  it('cari nama tanpa peduli huruf besar dan spasi tepi', () => {
    expect(filter_transactions(data, { ...all, query: '  PADANG ' }).map((t) => t.item_name)).toEqual(['Nasi Padang']);
    expect(filter_transactions(data, { ...all, query: 'tidak ada' })).toEqual([]);
  });
  it('filter jenis', () => {
    expect(filter_transactions(data, { ...all, type: 'saving_deposit' })).toHaveLength(1);
    expect(filter_transactions(data, { ...all, type: 'expense' })).toHaveLength(5);
  });
  it('filter kategori hanya meloloskan pengeluaran dan bisa digabung', () => {
    expect(filter_transactions(data, { ...all, category: 'jajan_kopi' }).map((t) => t.item_name)).toEqual(['kopi kenangan']);
    expect(filter_transactions(data, { query: 'kos', type: 'expense', category: 'tagihan_wajib' })).toHaveLength(1);
    expect(filter_transactions(data, { query: 'kos', type: 'expense', category: 'jajan_kopi' })).toEqual([]);
  });
  it('tidak mengubah input', () => {
    const copy = [...data];
    filter_transactions(data, { ...all, query: 'a' });
    expect(data).toEqual(copy);
  });
});

describe('format sumbu', () => {
  it.each([
    [0, '0'],
    [950, '950'],
    [1000, '1rb'],
    [1500, '1,5rb'],
    [50_000, '50rb'],
    [999_960, '1jt'],
    [1_500_000, '1,5jt'],
    [2_000_000, '2jt'],
    [1_200_000_000, '1,2M'],
  ])('compact_rupiah(%d) = %s', (value, expected) => expect(compact_rupiah(value)).toBe(expected));

  it.each([
    [0, 1000],
    [-5, 1000],
    [1, 1],
    [830, 1000],
    [1100, 2000],
    [28_000, 50_000],
    [190_000, 200_000],
    [500_000, 500_000],
  ])('nice_ceiling(%d) = %d', (value, expected) => expect(nice_ceiling(value)).toBe(expected));
});
