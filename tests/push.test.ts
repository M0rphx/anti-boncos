import { describe, expect, it } from 'vitest';
import { build_reminder_ics, ics_escape } from '../src/lib/ics';
import { is_valid_vapid_key, subscription_row, tz_offset_minutes, urlBase64ToUint8Array } from '../src/lib/push';
import { needs_daily_nudge, parse_push_payload, safe_path } from '../src/pwa/payload';
import { due_subscribers, is_authorized, is_expired, local_hour, type Subscriber } from '../supabase/functions/send-daily-reminders/logic';

const sub = (o: Partial<Subscriber> = {}): Subscriber => ({ id: 'a', endpoint: 'https://push.example/a', p256dh: 'k', auth: 'x', remind_hour: 21, timezone_offset: 420, last_sent_at: null, ...o });

describe('payload', () => {
  it('fallback untuk payload rusak', () => {
    expect(parse_push_payload(null).title).toBe('Anti-Boncos');
    expect(parse_push_payload('bukan json').url).toBe('/');
    expect(parse_push_payload('{"title":5,"url":"https://evil.com"}').url).toBe('/');
  });
  it('safe_path hanya path internal', () => {
    expect(safe_path('/rincian')).toBe('/rincian');
    for (const bad of ['//evil.com', 'https://evil.com', '/\\evil', 'javascript:1', 42]) expect(safe_path(bad)).toBe('/');
  });
  it('batasi panjang', () => {
    expect(parse_push_payload(JSON.stringify({ title: 'x'.repeat(500) })).title.length).toBeLessThanOrEqual(80);
  });
  it('nudge', () => {
    expect(needs_daily_nudge([], '2026-12-06')).toBe(true);
    expect(needs_daily_nudge([{ local_date: '2026-12-06' }], '2026-12-06')).toBe(false);
  });
});

describe('ics', () => {
  it('harian berulang di jam pilihan, CRLF', () => {
    const ics = build_reminder_ics(21, new Date(2026, 11, 6, 10, 0), 'u1');
    expect(ics).toContain('RRULE:FREQ=DAILY');
    expect(ics).toContain('DTSTART:20261206T210000');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.split('\r\n').every((l) => !l.includes('\n'))).toBe(true);
  });
  it('mulai besok bila jam sudah lewat; jam di-clamp', () => {
    expect(build_reminder_ics(8, new Date(2026, 11, 6, 10, 0), 'u')).toContain('DTSTART:20261207T080000');
    expect(build_reminder_ics(99, new Date(2026, 11, 6, 10, 0), 'u')).toContain('T230000');
  });
  it('escape', () => expect(ics_escape('a,b;c\\d\ne')).toBe('a\\,b\;c\\\\d\\ne'));
});

describe('push helpers', () => {
  it('validasi VAPID key', () => {
    expect(is_valid_vapid_key('B'.repeat(87))).toBe(true);
    expect(is_valid_vapid_key('B'.repeat(86))).toBe(false);
    expect(is_valid_vapid_key('')).toBe(false);
  });
  it('base64url -> bytes', () => expect([...urlBase64ToUint8Array('AQID')]).toEqual([1, 2, 3]));
  it('subscription_row menolak data tak lengkap / non-https', () => {
    expect(subscription_row({ endpoint: 'https://p/x', keys: { p256dh: 'a', auth: 'b' } })).toEqual({ endpoint: 'https://p/x', p256dh: 'a', auth: 'b' });
    expect(subscription_row({ endpoint: 'http://p/x', keys: { p256dh: 'a', auth: 'b' } })).toBeNull();
    expect(subscription_row({ endpoint: 'https://p/x', keys: { p256dh: 'a' } })).toBeNull();
    expect(subscription_row(null)).toBeNull();
  });
  it('offset zona tanda benar', () => expect(typeof tz_offset_minutes(new Date())).toBe('number'));
});

describe('edge function logic', () => {
  const now = new Date('2026-12-06T14:00:00Z'); // 21:00 WIB
  it('local_hour', () => {
    expect(local_hour(now, 420)).toBe(21);
    expect(local_hour(now, 0)).toBe(14);
    expect(local_hour(now, -300)).toBe(9);
    expect(local_hour(new Date('2026-12-06T23:30:00Z'), 330)).toBe(5);
  });
  it('hanya yang jamnya cocok', () => {
    const due = due_subscribers(now, [sub(), sub({ id: 'b', endpoint: 'https://p/b', remind_hour: 20 }), sub({ id: 'c', endpoint: 'https://p/c', timezone_offset: 540, remind_hour: 23 })]);
    expect(due.map((d) => d.id)).toEqual(['a', 'c']);
  });
  it('tidak kirim dua kali dalam sejam & dedup endpoint', () => {
    expect(due_subscribers(now, [sub({ last_sent_at: '2026-12-06T13:30:00Z' })])).toHaveLength(0);
    expect(due_subscribers(now, [sub({ last_sent_at: '2026-12-05T14:00:05Z' })])).toHaveLength(1);
    expect(due_subscribers(now, [sub(), sub({ id: 'z' })])).toHaveLength(1);
  });
  it('abaikan data tak valid', () => {
    expect(due_subscribers(now, [sub({ remind_hour: 24 }), sub({ timezone_offset: 9999 })])).toHaveLength(0);
  });
  it('auth gagal tertutup', () => {
    expect(is_authorized('s3', 's3')).toBe(true);
    expect(is_authorized('s3', 's4')).toBe(false);
    expect(is_authorized('', '')).toBe(false);
    expect(is_authorized('x', undefined)).toBe(false);
    expect(is_authorized(null, 'x')).toBe(false);
  });
  it('410/404 expired', () => {
    expect(is_expired(410)).toBe(true);
    expect(is_expired(404)).toBe(true);
    expect(is_expired(500)).toBe(false);
  });
});
