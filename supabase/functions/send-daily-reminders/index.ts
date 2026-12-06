// Supabase Edge Function (Deno). Deploy: supabase functions deploy send-daily-reminders --no-verify-jwt
// Dipanggil tiap jam oleh pg_cron / cron eksternal dengan header `x-cron-secret`.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { due_subscribers, is_authorized, is_expired, REMINDER_PAYLOAD, type Subscriber } from './logic.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const PAGE = 1000;
const MAX_PAGES = 20;
const CONCURRENCY = 20;

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  // Gagal tertutup: tanpa CRON_SECRET terpasang, fungsi ini menolak semua pemanggil.
  if (!env('CRON_SECRET')) return json(500, { error: 'server_not_configured' });
  if (!is_authorized(request.headers.get('x-cron-secret'), env('CRON_SECRET'))) return json(401, { error: 'unauthorized' });
  if (!env('VAPID_PUBLIC_KEY') || !env('VAPID_PRIVATE_KEY') || !env('VAPID_SUBJECT')) return json(500, { error: 'vapid_not_configured' });

  webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
  // Service role melewati RLS; kuncinya otomatis tersedia di Edge Functions dan tidak pernah dikirim ke klien.
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  const now = new Date();
  const all: Subscriber[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await db
      .from('push_subscriptions')
      .select('id,endpoint,p256dh,auth,remind_hour,timezone_offset,last_sent_at')
      .order('id')
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) return json(500, { error: 'query_failed' });
    all.push(...(data as Subscriber[]));
    if (data.length < PAGE) break;
  }

  const due = due_subscribers(now, all);
  const stats = { checked: all.length, due: due.length, sent: 0, expired: 0, failed: 0 };

  for (let i = 0; i < due.length; i += CONCURRENCY) {
    await Promise.all(
      due.slice(i, i + CONCURRENCY).map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, REMINDER_PAYLOAD, { TTL: 6 * 3600, urgency: 'normal' });
          stats.sent++;
          await db.from('push_subscriptions').update({ last_sent_at: now.toISOString() }).eq('id', s.id);
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (is_expired(status)) {
            stats.expired++;
            await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
          } else {
            stats.failed++;
            console.error('push gagal', status ?? 'tanpa status');
          }
        }
      }),
    );
  }
  return json(200, stats);
});
