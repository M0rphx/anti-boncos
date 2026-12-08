import { signedAmount } from '../../domain/ledger';
import { addDays, diffDays, makeDate } from '../../domain/period';
import { CATEGORIES, type Category, type LocalDate, type Period, type SavingsLedger, type Transaction, type TxType } from '../../domain/types';

/** Agregasi murni untuk grafik dan laporan. Tidak membaca state dan tidak menulis apa pun. */

export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'] as const;
export const MONTH_LONG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'] as const;

const MAX_DAYS = 366;
const yearOf = (d: LocalDate) => Number(d.slice(0, 4));
const monthOf = (d: LocalDate) => Number(d.slice(5, 7));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

const emptyCategories = () => Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;

export interface DayPoint {
  date: LocalDate;
  /** Semua pengeluaran hari itu. */
  expense: number;
  /** Pengeluaran tanpa tagihan wajib: dasar perhitungan batas aman harian. */
  variable: number;
  saving: number;
  income: number;
}

/** Satu titik per hari, termasuk hari kosong, dari start sampai end (inklusif). */
export function daily_series(transactions: readonly Transaction[], start: LocalDate, end: LocalDate): DayPoint[] {
  if (end < start) return [];
  const length = Math.min(diffDays(end, start) + 1, MAX_DAYS);
  const days = new Map<LocalDate, DayPoint>();
  for (let i = 0; i < length; i++) {
    const date = addDays(start, i);
    days.set(date, { date, expense: 0, variable: 0, saving: 0, income: 0 });
  }
  for (const t of transactions) {
    const day = days.get(t.local_date);
    if (!day) continue;
    if (t.type === 'expense') {
      day.expense += t.amount;
      if (t.category !== 'tagihan_wajib') day.variable += t.amount;
    } else if (t.type === 'income') day.income += t.amount;
    else day.saving += t.amount;
  }
  return [...days.values()];
}

export interface MonthPoint {
  month: number; // 1-12
  expense: number;
  saving: number;
  income: number;
  count: number;
}

/** Selalu 12 titik, Januari sampai Desember. */
export function monthly_series(transactions: readonly Transaction[], year: number): MonthPoint[] {
  const months: MonthPoint[] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, expense: 0, saving: 0, income: 0, count: 0 }));
  for (const t of transactions) {
    if (yearOf(t.local_date) !== year) continue;
    const point = months[monthOf(t.local_date) - 1];
    if (!point) continue;
    point.count++;
    if (t.type === 'expense') point.expense += t.amount;
    else if (t.type === 'income') point.income += t.amount;
    else point.saving += t.amount;
  }
  return months;
}

export interface RangeSummary {
  total_expense: number;
  total_saving: number;
  /** Pemasukan tambahan di luar THP. */
  total_income: number;
  count: number;
  by_category: Record<Category, number>;
  /** Bulan yang punya minimal satu catatan. */
  active_months: number;
  /** Total keluar dibagi bulan yang punya catatan; bulan kosong tidak menurunkan rata-rata. */
  avg_expense_per_month: number;
}

export function summarize_transactions(transactions: readonly Transaction[]): RangeSummary {
  const by_category = emptyCategories();
  const months = new Set<string>();
  let total_expense = 0;
  let total_saving = 0;
  let total_income = 0;
  for (const t of transactions) {
    months.add(t.local_date.slice(0, 7));
    if (t.type === 'expense') {
      total_expense += t.amount;
      by_category[t.category ?? 'lainnya'] += t.amount;
    } else if (t.type === 'income') total_income += t.amount;
    else total_saving += t.amount;
  }
  const active_months = months.size;
  return {
    total_expense,
    total_saving,
    total_income,
    count: transactions.length,
    by_category,
    active_months,
    avg_expense_per_month: active_months > 0 ? Math.floor(total_expense / active_months) : 0,
  };
}

/** month null = setahun penuh. */
export const transactions_in = (transactions: readonly Transaction[], year: number, month: number | null): Transaction[] =>
  transactions.filter((t) => yearOf(t.local_date) === year && (month === null || monthOf(t.local_date) === month));

export function month_range(year: number, month: number): { start: LocalDate; end: LocalDate } {
  const start = makeDate(year, month, 1);
  const next = month === 12 ? makeDate(year + 1, 1, 1) : makeDate(year, month + 1, 1);
  return { start, end: addDays(next, -1) };
}

/** Tahun yang punya transaksi atau periode, plus tahun berjalan. Terbaru dulu. */
export function available_years(transactions: readonly Transaction[], periods: readonly Pick<Period, 'start_date' | 'end_date'>[], today: LocalDate): number[] {
  const years = new Set<number>([yearOf(today)]);
  for (const t of transactions) years.add(yearOf(t.local_date));
  for (const p of periods) {
    years.add(yearOf(p.start_date));
    years.add(yearOf(p.end_date));
  }
  return [...years].sort((a, b) => b - a);
}

export interface TransactionFilter {
  query: string;
  type: 'all' | TxType;
  category: 'all' | Category;
}

/** Setoran tabungan dan pemasukan tidak punya kategori, jadi filter kategori hanya meloloskan pengeluaran. */
export function filter_transactions(transactions: readonly Transaction[], filter: TransactionFilter): Transaction[] {
  const query = filter.query.trim().toLowerCase();
  return transactions.filter(
    (t) =>
      (filter.type === 'all' || t.type === filter.type) &&
      (filter.category === 'all' || (t.type === 'expense' && t.category === filter.category)) &&
      (query === '' || t.item_name.toLowerCase().includes(query)),
  );
}

/** 1500 -> "1,5rb", 2500000 -> "2,5jt". Untuk label sumbu. */
export function compact_rupiah(value: number): string {
  const units: Array<[number, string]> = [
    [1e9, 'M'],
    [1e6, 'jt'],
    [1e3, 'rb'],
  ];
  const abs = Math.abs(value);
  for (let i = 0; i < units.length; i++) {
    const [size, suffix] = units[i]!;
    if (abs < size) continue;
    const rounded = Math.round((abs / size) * 10) / 10;
    // 999.960 membulat ke 1000rb: naik satuan.
    if (rounded >= 1000 && i > 0) return `${value < 0 ? '-' : ''}${Math.round((abs / units[i - 1]![0]) * 10) / 10}${units[i - 1]![1]}`.replace('.', ',');
    return `${value < 0 ? '-' : ''}${rounded}${suffix}`.replace('.', ',');
  }
  return String(value);
}

/** Skala sumbu Y: kelipatan 1/2/5 x 10^n yang menutupi nilai maksimum. */
export function nice_ceiling(value: number): number {
  if (!(value > 0)) return 1000;
  const power = 10 ** Math.floor(Math.log10(value));
  const n = value / power;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * power;
}

export const total_of = (values: readonly number[]): number => sum([...values]);

/* ------------------------------------------------------ tren brankas tabungan */

export interface TrendPoint {
  date: LocalDate;
  /** Total saldo semua kantong pada akhir hari itu. */
  total: number;
}

/**
 * Saldo total Brankas Tabungan dari waktu ke waktu, diturunkan dari savings_ledger
 * (saldo tidak pernah disimpan). Satu titik per tanggal yang punya mutasi, ditutup dengan titik "hari ini".
 * Bila lebih dari `max_points`, ditampilkan per bulan (saldo akhir bulan).
 */
export function savings_trend(ledger: readonly SavingsLedger[], today: LocalDate, max_points = 40): TrendPoint[] {
  const entries = [...ledger].filter((e) => e.local_date <= today).sort((a, b) => a.local_date.localeCompare(b.local_date) || a.created_at.localeCompare(b.created_at));
  if (entries.length === 0) return [];

  const byDate = new Map<LocalDate, number>();
  let running = 0;
  for (const entry of entries) {
    running += signedAmount(entry);
    byDate.set(entry.local_date, running);
  }
  let points: TrendPoint[] = [...byDate].map(([date, total]) => ({ date, total }));
  const last = points[points.length - 1]!;
  if (last.date < today) points.push({ date: today, total: last.total });

  if (points.length > max_points) {
    const byMonth = new Map<string, TrendPoint>();
    for (const point of points) byMonth.set(point.date.slice(0, 7), point); // titik terakhir tiap bulan menang
    points = [...byMonth.values()];
  }
  return points;
}
