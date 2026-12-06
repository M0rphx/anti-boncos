const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const utcStamp = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

/** RFC 5545: escape \, ; , dan baris baru di nilai teks. */
export const ics_escape = (text: string): string => text.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/**
 * Pengingat harian berulang. Waktu "mengambang" (tanpa zona): kalender memakai zona perangkat,
 * jadi jam 21:00 tetap 21:00 lokal walau pindah zona. Mulai hari ini jika jamnya belum lewat, kalau sudah, besok.
 */
export function build_reminder_ics(hour: number, now: Date = new Date(), uid = `${now.getTime()}@anti-boncos`): string {
  const h = Math.min(Math.max(Math.trunc(Number.isFinite(hour) ? hour : 21), 0), 23);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() >= h ? 1 : 0));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Anti-Boncos//Pengingat Harian//ID',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${stamp(start)}T${pad(h)}0000`,
    'DURATION:PT10M',
    'RRULE:FREQ=DAILY',
    `SUMMARY:${ics_escape('Catat pengeluaran hari ini')}`,
    `DESCRIPTION:${ics_escape('Buka Anti-Boncos dan catat pengeluaran serta tabungan hari ini.')}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${ics_escape('Catat pengeluaran hari ini')}`,
    'TRIGGER:PT0S',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.join('\r\n')}\r\n`;
}
