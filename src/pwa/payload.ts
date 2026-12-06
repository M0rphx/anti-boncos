/** Logika murni untuk service worker dan test. Tanpa tipe DOM/worker supaya aman dikompilasi di dua lingkungan. */

export const DEFAULT_REMINDER = {
  title: 'Anti-Boncos',
  body: 'Sudah catat pengeluaran hari ini?',
  url: '/',
} as const;

export interface ReminderPayload {
  title: string;
  body: string;
  url: string;
}

const clip = (value: unknown, fallback: string, max: number): string => {
  if (typeof value !== 'string') return fallback;
  const text = value.replace(/\s+/g, ' ').trim().slice(0, max);
  return text || fallback;
};

/** Hanya path di origin sendiri: payload push tidak boleh mengarahkan ke situs lain. */
export function safe_path(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  return value.slice(0, 200);
}

/** Payload bukan JSON, bukan objek, atau kosong tetap menghasilkan notifikasi yang layak. */
export function parse_push_payload(text: string | null | undefined): ReminderPayload {
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  const record = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  return {
    title: clip(record.title, DEFAULT_REMINDER.title, 80),
    body: clip(record.body, DEFAULT_REMINDER.body, 200),
    url: safe_path(record.url),
  };
}

/** Banner di Catat: muncul hanya kalau hari ini belum ada transaksi sama sekali. */
export const needs_daily_nudge = (transactions: readonly { local_date: string }[], today: string): boolean =>
  !transactions.some((t) => t.local_date === today);
