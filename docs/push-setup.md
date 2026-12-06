# Pengingat Harian: setup Web Push

Fitur ini opsional. Tanpa setup, app tetap jalan penuh (offline, sync); kartu Pengingat hanya menawarkan **Tes notifikasi** dan **file .ics** untuk kalender.

Alurnya: browser berlangganan push (VAPID) → baris disimpan di `public.push_subscriptions` → cron tiap jam memanggil Edge Function → fungsi memilih pelanggan yang jam lokalnya = `remind_hour` → kirim Web Push → service worker (`src/sw.ts`) menampilkan notifikasi.

## 1. Buat kunci VAPID

```fish
npx web-push generate-vapid-keys --json
```

Hasilnya `publicKey` (87 karakter) dan `privateKey`. **Private key jangan masuk repo atau env klien.**

## 2. Environment

| Di mana | Nama | Isi |
|---|---|---|
| Cloudflare Pages (build env) | `VITE_VAPID_PUBLIC_KEY` | `publicKey` |
| Supabase secrets | `VAPID_PUBLIC_KEY` | `publicKey` |
| Supabase secrets | `VAPID_PRIVATE_KEY` | `privateKey` |
| Supabase secrets | `VAPID_SUBJECT` | `mailto:kamu@domain.com` |
| Supabase secrets | `CRON_SECRET` | string acak panjang, mis. `openssl rand -hex 32` |

```fish
supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:kamu@domain.com CRON_SECRET=(openssl rand -hex 32)
```

`SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` otomatis tersedia di Edge Functions. Setelah mengubah `VITE_VAPID_PUBLIC_KEY`, redeploy Cloudflare Pages (nilai ditanam saat build). Jika kunci diganti, langganan lama tidak valid: matikan lalu nyalakan lagi pengingat di tiap perangkat.

## 3. Database

Jalankan `supabase/schema.sql` (kalau belum), lalu `supabase/push_schema.sql` di SQL Editor. Aman diulang. RLS: pengguna hanya bisa select/insert/update/delete barisnya sendiri; `last_sent_at` hanya bisa ditulis Edge Function.

## 4. Deploy Edge Function

```fish
supabase functions deploy send-daily-reminders --no-verify-jwt
```

`--no-verify-jwt` dipakai karena pemanggilnya cron, bukan pengguna. Pengamannya header `x-cron-secret`; tanpa `CRON_SECRET` terpasang, fungsi menolak semua request (gagal tertutup).

Uji manual:

```fish
curl -X POST https://<project-ref>.supabase.co/functions/v1/send-daily-reminders -H "x-cron-secret: <CRON_SECRET>"
```

Respons: `{"checked":N,"due":N,"sent":N,"expired":N,"failed":N}`.

## 5. Jadwalkan tiap jam

Wajib **tiap jam, menit 0** (mis. `0 * * * *`). Fungsi memetakan tiap eksekusi ke tepat satu jam lokal, dan tidak mengirim dua kali dalam 50 menit.

**Opsi A: pg_cron + pg_net (di Supabase)**

Aktifkan ekstensi `pg_cron` dan `pg_net`, simpan secret di Vault, lalu:

```sql
select vault.create_secret('<CRON_SECRET>', 'cron_secret');

select cron.schedule(
  'send-daily-reminders', '0 * * * *',
  $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/send-daily-reminders',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    )
  );
  $$
);
```

**Opsi B: cron gratis eksternal** (cron-job.org, GitHub Actions `schedule`, Cloudflare Workers Cron Trigger): `POST` ke URL fungsi tiap jam dengan header `x-cron-secret`. Simpan secret di secret store layanan itu. Catatan: jadwal GitHub Actions bisa telat beberapa menit; aman karena yang dicek hanya jam lokal.

## Catatan platform

- **iOS/iPadOS**: Web Push hanya jalan bila app di-"Add to Home Screen" (iOS 16.4+).
- Notifikasi bisa terlambat/hilang jika push service membatasinya (hemat daya); itu di luar kendali app. Karena itu ada fallback `.ics`.
- Zona waktu perangkat disegarkan ke server tiap app dibuka, jadi perjalanan/DST ikut menyesuaikan.
- Logout menghapus langganan perangkat itu dari server.
