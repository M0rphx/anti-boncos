import { formatPeriod } from '../domain/period';
import { CATEGORY_LABEL, type AppState, type Transaction, type TxType } from '../domain/types';

export const CSV_HEADER = ['Tanggal', 'Periode', 'Jenis', 'Item', 'Kategori/Kantong', 'Nominal'] as const;

const TYPE_LABEL: Record<TxType, string> = { expense: 'Pengeluaran', saving_deposit: 'Tabungan', income: 'Pemasukan' };

/**
 * Sel teks yang diawali = + - @ (atau tab/CR) dibaca Excel/Sheets sebagai rumus.
 * Awalan tanda kutip tunggal menjadikannya teks biasa.
 */
export const neutralize_formula = (value: string): string => (/^[\s]*[=+\-@]|^[\t\r]/.test(value) ? `'${value}` : value);

/** RFC 4180: kutip nilai yang berisi koma, kutip, atau baris baru; kutip di dalamnya digandakan. */
export const csv_cell = (value: string): string => {
  const safe = neutralize_formula(value);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function transaction_rows(state: Pick<AppState, 'transactions' | 'periods' | 'savings_buckets'>): string[][] {
  const periods = new Map(state.periods.map((p) => [p.id, formatPeriod(p)]));
  const buckets = new Map(state.savings_buckets.map((b) => [b.id, b.name]));
  const label = (t: Transaction): string => (t.type === 'expense' ? (t.category ? CATEGORY_LABEL[t.category] : '') : t.type === 'saving_deposit' ? (buckets.get(t.bucket_id ?? '') ?? '') : '');
  return [...state.transactions]
    .sort((a, b) => a.local_date.localeCompare(b.local_date) || a.created_at.localeCompare(b.created_at))
    .map((t) => [t.local_date, periods.get(t.period_id) ?? '', TYPE_LABEL[t.type], t.item_name, label(t), String(t.amount)]);
}

/** Kolom Nominal berupa angka murni (tanpa netralisasi) agar bisa dijumlah; kolom teks dinetralkan. */
export function transactions_to_csv(state: Pick<AppState, 'transactions' | 'periods' | 'savings_buckets'>): string {
  const lines = [CSV_HEADER.map(csv_cell), ...transaction_rows(state).map((row) => row.map((cell, i) => (i === CSV_HEADER.length - 1 ? cell : csv_cell(cell))))];
  // BOM supaya Excel membaca UTF-8; CRLF sesuai RFC 4180.
  return `﻿${lines.map((line) => line.join(',')).join('\r\n')}\r\n`;
}

export const csv_filename = (today: string): string => `anti-boncos-transaksi-${today}.csv`;
