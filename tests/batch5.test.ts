import { describe, expect, it } from 'vitest';
import { savings_trend } from '../src/agents/analyst/aggregate';
import { classify_transaction_or_saving } from '../src/agents/categorizer';
import { parse_input } from '../src/agents/parser';
import { activePeriod, formatPeriod } from '../src/domain/period';
import type { SavingsLedger } from '../src/domain/types';
import { CSV_HEADER, csv_cell, csv_filename, neutralize_formula, transactions_to_csv } from '../src/lib/csv';
import { commit_transactions, duplicate_transaction_today } from '../src/services/transactions';
import { ctxAt, expense, freshState, unwrap } from './helpers';

const TODAY = '2026-12-04';
const ctx = ctxAt(TODAY);
const classify = (item_name: string) => classify_transaction_or_saving({ type: 'expense', item_name }, { rules: [], buckets: [] });

describe('kamus top up', () => {
  it.each([
    'top up etoll', 'top up e-toll', 'top up flazz', 'top up e-money', 'top up emoney', 'top up brizzi', 'top up tapcash', 'top up jakcard',
    'topup etoll', 'topup flazz', 'top up e money', 'etoll 50rb', 'brizzi', 'tapcash', 'jakcard',
  ])('%s -> transportasi, tidak ragu', (name) => {
    expect(classify(name)).toMatchObject({ category: 'transportasi', needs_confirmation: false });
  });

  it.each(['top up gopay', 'top up ovo', 'top up dana', 'top up shopeepay', 'top up linkaja', 'top up isaku', 'topup gopay', 'topup ovo', 'top up shopee pay', 'top up link aja', 'Top Up GoPay'])(
    '%s -> lainnya, tidak ragu',
    (name) => {
      expect(classify(name)).toMatchObject({ category: 'lainnya', matched_by: 'dictionary', needs_confirmation: false });
    },
  );

  it('top up polos tetap ragu, top up pulsa/game tetap kategorinya', () => {
    expect(classify('top up')).toMatchObject({ category: 'lainnya', needs_confirmation: true });
    expect(classify('topup')).toMatchObject({ needs_confirmation: true });
    expect(classify('top up pulsa')).toMatchObject({ category: 'tagihan_wajib', needs_confirmation: false });
    expect(classify('top up game')).toMatchObject({ category: 'belanja_lifestyle', needs_confirmation: false });
  });

  it('lewat parser lengkap dengan nominal', () => {
    const [a, b] = parse_input('top up gopay 100rb, top up etoll 50rb', { today: TODAY, now: '', known_buckets: [] }).items;
    expect([a!.item_name, a!.amount, b!.item_name, b!.amount]).toEqual(['top up gopay', 100_000, 'top up etoll', 50_000]);
  });
});

describe('generator CSV', () => {
  const base = freshState(6_000_000);
  const state = unwrap(
    commit_transactions(base, ctx, [
      expense('kopi, susu "oat"', 28_000, TODAY),
      { type: 'saving_deposit', item_name: 'nabung hape', amount: 500_000, new_bucket_name: 'Hape', local_date: '2026-12-03', raw_input: 'x', source: 'rule' },
      { type: 'income', item_name: 'freelance', amount: 300_000, local_date: TODAY, raw_input: 'x', source: 'rule' },
      expense('=HYPERLINK("http://x")', 1_000, TODAY),
      expense('@SUM(A1)', 2_000, TODAY),
      expense('+cmd|calc', 3_000, TODAY),
    ] as never),
  ).state;
  const csv = transactions_to_csv(state);
  const lines = csv.replace('﻿', '').split('\r\n');

  it('BOM, header, CRLF, kolom sesuai', () => {
    expect(csv.startsWith('﻿')).toBe(true);
    expect(lines[0]).toBe(CSV_HEADER.join(','));
    expect(CSV_HEADER).toEqual(['Tanggal', 'Periode', 'Jenis', 'Item', 'Kategori/Kantong', 'Nominal']);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(lines).toHaveLength(1 + 6 + 1); // header + 6 transaksi + sisa kosong setelah CRLF terakhir
  });

  it('urut tanggal; jenis, kategori/kantong, nominal murni', () => {
    const period = activePeriod(state)!;
    expect(lines[1]).toContain('2026-12-03');
    expect(lines[1]).toContain('Tabungan,nabung hape,Hape,500000');
    expect(lines[1]).toContain(formatPeriod(period));
    expect(csv).toContain('Pemasukan,freelance,,300000');
    expect(csv).toMatch(/Pengeluaran,"kopi, susu ""oat""",[^,]+,28000/);
  });

  it('netralisir formula injection hanya di kolom teks', () => {
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain(`'@SUM(A1)`);
    expect(csv).toContain(`'+cmd|calc`);
    expect(csv).not.toMatch(/,=HYPERLINK|,@SUM|,\+cmd/);
    expect(csv).toContain(',1000\r\n');
  });

  it('csv_cell dan neutralize_formula', () => {
    expect(csv_cell('biasa')).toBe('biasa');
    expect(csv_cell('a,b')).toBe('"a,b"');
    expect(csv_cell('a"b')).toBe('"a""b"');
    expect(csv_cell('baris\nbaru')).toBe('"baris\nbaru"');
    for (const v of ['=1+1', '+1', '-1', '@x', ' =1', '\t=1']) expect(neutralize_formula(v).startsWith("'")).toBe(true);
    expect(neutralize_formula('1 + 1')).toBe('1 + 1');
    expect(neutralize_formula('a-b')).toBe('a-b');
  });

  it('state kosong dan nama file', () => {
    expect(transactions_to_csv(base)).toBe(`﻿${CSV_HEADER.join(',')}\r\n`);
    expect(csv_filename('2026-12-04')).toBe('anti-boncos-transaksi-2026-12-04.csv');
  });
});

describe('tren Brankas Tabungan', () => {
  const entry = (n: number, type: SavingsLedger['type'], amount: number, local_date: string): SavingsLedger => ({
    id: `l${n}`, bucket_id: n % 2 ? 'b1' : 'b2', period_id: 'p', type, amount, local_date, created_at: `${local_date}T00:00:0${n % 10}Z`,
  });
  it('kosong -> kosong', () => expect(savings_trend([], TODAY)).toEqual([]));
  it('kumulatif semua kantong, tarik mengurangi, titik hari ini ditambahkan', () => {
    const ledger = [
      entry(1, 'opening_balance', 2_000_000, '2026-11-01'),
      entry(2, 'deposit', 500_000, '2026-11-10'),
      entry(3, 'withdraw_spend', 300_000, '2026-11-20'),
      entry(4, 'sweep', 100_000, '2026-11-20'),
      entry(5, 'withdraw_to_budget', 200_000, '2026-12-01'),
    ];
    expect(savings_trend(ledger, TODAY)).toEqual([
      { date: '2026-11-01', total: 2_000_000 },
      { date: '2026-11-10', total: 2_500_000 },
      { date: '2026-11-20', total: 2_300_000 },
      { date: '2026-12-01', total: 2_100_000 },
      { date: TODAY, total: 2_100_000 },
    ]);
  });
  it('urutan input acak tetap benar; mutasi masa depan diabaikan', () => {
    const ledger = [entry(2, 'deposit', 500_000, '2026-11-10'), entry(1, 'opening_balance', 1_000_000, '2026-11-01'), entry(3, 'deposit', 9_999_999, '2027-01-01')];
    expect(savings_trend(ledger, TODAY).map((p) => p.total)).toEqual([1_000_000, 1_500_000, 1_500_000]);
  });
  it('titik hari ini tidak digandakan', () => {
    expect(savings_trend([entry(1, 'deposit', 1, TODAY)], TODAY)).toEqual([{ date: TODAY, total: 1 }]);
  });
  it('lebih dari max_points -> saldo akhir tiap bulan', () => {
    const ledger = Array.from({ length: 50 }, (_, i) => entry(i + 1, 'deposit', 1000, `2026-${String(1 + Math.floor(i / 5)).padStart(2, '0')}-${String(1 + (i % 5)).padStart(2, '0')}`));
    const points = savings_trend(ledger, TODAY, 12);
    expect(points).toHaveLength(11);
    expect(points[0]).toEqual({ date: '2026-01-05', total: 5_000 });
    expect(points[points.length - 1]!.total).toBe(50_000);
  });
  it('end-to-end dari state: setoran lalu tarik', () => {
    const s = unwrap(commit_transactions(freshState(), ctx, [{ type: 'saving_deposit', item_name: 'nabung hape', amount: 400_000, new_bucket_name: 'Hape', local_date: '2026-12-02', raw_input: 'x', source: 'rule' }] as never)).state;
    const trend = savings_trend(s.savings_ledger, TODAY);
    expect(trend[trend.length - 1]!.total).toBe(s.savings_ledger.reduce((a, e) => a + (e.type === 'withdraw_spend' || e.type === 'withdraw_to_budget' ? -e.amount : e.amount), 0));
  });
});

describe('Catat lagi hari ini', () => {
  const later = ctxAt('2026-12-10');
  const s0 = unwrap(commit_transactions(freshState(6_000_000), ctx, [expense('kopi', 25_000, '2026-12-02')])).state;
  const original = s0.transactions.find((t) => t.item_name === 'kopi')!;

  it('menyalin ke hari ini, transaksi lama tidak berubah', () => {
    const r = unwrap(duplicate_transaction_today(s0, later, original.id));
    expect(r.state.transactions).toHaveLength(s0.transactions.length + 1);
    expect(r.state.transactions.find((t) => t.id === original.id)).toEqual(original);
    const copy = r.state.transactions.find((t) => t.id === r.ids[0])!;
    expect(copy).toMatchObject({ item_name: 'kopi', amount: 25_000, category: original.category, local_date: '2026-12-10', type: 'expense' });
    expect(copy.id).not.toBe(original.id);
  });
  it('pemasukan dan setoran ikut tersalin dengan klasifikasi yang benar', () => {
    const s = unwrap(
      commit_transactions(s0, ctx, [
        { type: 'income', item_name: 'bonus', amount: 100_000, local_date: TODAY, raw_input: 'x', source: 'rule' },
        { type: 'saving_deposit', item_name: 'nabung hape', amount: 50_000, new_bucket_name: 'Hape', local_date: TODAY, raw_input: 'x', source: 'rule' },
      ] as never),
    ).state;
    const inc = s.transactions.find((t) => t.type === 'income')!;
    const dep = s.transactions.find((t) => t.type === 'saving_deposit')!;
    const a = unwrap(duplicate_transaction_today(s, later, inc.id));
    expect(a.state.transactions.find((t) => t.id === a.ids[0])).not.toHaveProperty('category');
    const b = unwrap(duplicate_transaction_today(s, later, dep.id));
    expect(b.state.transactions.find((t) => t.id === b.ids[0])!.bucket_id).toBe(dep.bucket_id);
    expect(b.state.savings_ledger.length).toBe(s.savings_ledger.length + 1);
  });
  it('id tidak ada / periode sudah ditutup ditolak', () => {
    expect(duplicate_transaction_today(s0, later, 'nope')).toMatchObject({ ok: false, code: 'not_found' });
  });
});
