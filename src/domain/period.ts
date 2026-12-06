import type { AppState, LocalDate, Period } from './types';

const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

export const makeDate = (y: number, m: number, d: number): LocalDate => `${y}-${pad(m)}-${pad(d)}`;

export function toEpochDay(date: LocalDate): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / DAY_MS);
}

export const fromEpochDay = (day: number): LocalDate => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const addDays = (date: LocalDate, n: number): LocalDate => fromEpochDay(toEpochDay(date) + n);
export const diffDays = (a: LocalDate, b: LocalDate): number => toEpochDay(a) - toEpochDay(b);

export function isValidLocalDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && fromEpochDay(toEpochDay(value)) === value;
}

export const toLocalDate = (d: Date): LocalDate => makeDate(d.getFullYear(), d.getMonth() + 1, d.getDate());

/** ISO 8601 dengan offset lokal, mis. 2026-12-04T14:37:00+07:00 */
export function toLocalISO(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return `${toLocalDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Tanggal mulai periode di bulan tertentu; 29-31 di-clamp ke hari terakhir bulan. */
function cutoffIn(y: number, m: number, cutoff: number): LocalDate {
  const year = y + Math.floor((m - 1) / 12);
  const month = ((((m - 1) % 12) + 12) % 12) + 1;
  return makeDate(year, month, Math.min(cutoff, daysInMonth(year, month)));
}

export function resolve_period_bounds(date: LocalDate, cutoff: number): { start: LocalDate; end: LocalDate } {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const offset = date >= cutoffIn(y, m, cutoff) ? 0 : -1;
  const start = cutoffIn(y, m + offset, cutoff);
  const end = addDays(cutoffIn(y, m + offset + 1, cutoff), -1);
  return { start, end };
}

/**
 * Akhir periode untuk tanggal mulai custom (gaji cair lebih cepat/telat).
 * Cut-off yang jaraknya < 15 hari dilewati supaya tidak lahir periode mini.
 */
export function compute_period_end(start: LocalDate, cutoff: number): LocalDate {
  const [y, m] = start.split('-').map(Number) as [number, number];
  for (let i = 0; i < 4; i++) {
    const next = cutoffIn(y, m + i, cutoff);
    if (diffDays(next, start) >= 15) return addDays(next, -1);
  }
  return addDays(start, 29);
}

export const activePeriod = (state: AppState): Period | undefined => state.periods.find((p) => p.status === 'active');

/** Periode tertutup terakhir sebelum periode aktif. */
export function previousPeriod(state: AppState): Period | undefined {
  return state.periods
    .filter((p) => p.status === 'closed')
    .sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export function formatDate(date: LocalDate, withYear = false): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

export const formatPeriod = (p: Pick<Period, 'start_date' | 'end_date'>): string =>
  `${formatDate(p.start_date)} – ${formatDate(p.end_date, true)}`;
