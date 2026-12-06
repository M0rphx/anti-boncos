/** Logika murni (tanpa API Deno) supaya bisa dites dengan Vitest. */

export interface Subscriber {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  remind_hour: number;
  /** Menit dari UTC, mis. WIB = 420. */
  timezone_offset: number;
  last_sent_at: string | null;
}

/** Jam lokal (0-23) di zona dengan offset menit tertentu. Offset 330 (India) sampai -720 tertangani. */
export function local_hour(now: Date, offsetMinutes: number): number {
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes() + offsetMinutes;
  return Math.floor((((minutes % 1440) + 1440) % 1440) / 60);
}

/** Dikirim tepat satu kali per hari per perangkat bila cron berjalan sekali per jam. */
const MIN_GAP_MS = 50 * 60 * 1000;

export function due_subscribers(now: Date, subscribers: readonly Subscriber[]): Subscriber[] {
  const seen = new Set<string>();
  const due: Subscriber[] = [];
  for (const s of subscribers) {
    if (!Number.isInteger(s.remind_hour) || s.remind_hour < 0 || s.remind_hour > 23) continue;
    if (!Number.isInteger(s.timezone_offset) || Math.abs(s.timezone_offset) > 840) continue;
    if (local_hour(now, s.timezone_offset) !== s.remind_hour) continue;
    if (s.last_sent_at && now.getTime() - Date.parse(s.last_sent_at) < MIN_GAP_MS) continue;
    // Satu perangkat bisa punya baris dari beberapa akun: kirim sekali per endpoint.
    if (seen.has(s.endpoint)) continue;
    seen.add(s.endpoint);
    due.push(s);
  }
  return due;
}

/** Push service yang menjawab 404/410 berarti langganan sudah tidak berlaku. */
export const is_expired = (statusCode: number | undefined): boolean => statusCode === 404 || statusCode === 410;

/** Perbandingan waktu-konstan. Secret kosong = selalu ditolak (gagal tertutup). */
export function is_authorized(provided: string | null | undefined, secret: string | null | undefined): boolean {
  if (!secret || !provided) return false;
  const a = new TextEncoder().encode(provided);
  const b = new TextEncoder().encode(secret);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export const REMINDER_PAYLOAD = JSON.stringify({
  title: 'Anti-Boncos',
  body: 'Sudah catat pengeluaran hari ini?',
  url: '/',
});
