-- Aman dijalankan ulang. Jalankan setelah supabase/schema.sql.

create table if not exists public.push_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint        text not null check (endpoint ~ '^https://' and length(endpoint) <= 2048),
  p256dh          text not null check (length(p256dh) between 1 and 256),
  auth            text not null check (length(auth) between 1 and 256),
  remind_hour     smallint not null default 21 check (remind_hour between 0 and 23),
  -- Menit dari UTC (WIB = 420), diambil dari device saat berlangganan.
  timezone_offset smallint not null default 420 check (timezone_offset between -840 and 840),
  last_sent_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, endpoint)
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

-- Klien hanya boleh menulis kolom pengaturan; last_sent_at hanya diisi Edge Function (service role).
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
grant insert (user_id, endpoint, p256dh, auth, remind_hour, timezone_offset) on public.push_subscriptions to authenticated;
grant update (user_id, endpoint, p256dh, auth, remind_hour, timezone_offset) on public.push_subscriptions to authenticated;

drop policy if exists "push_select_own" on public.push_subscriptions;
drop policy if exists "push_insert_own" on public.push_subscriptions;
drop policy if exists "push_update_own" on public.push_subscriptions;
drop policy if exists "push_delete_own" on public.push_subscriptions;

create policy "push_select_own" on public.push_subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "push_insert_own" on public.push_subscriptions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "push_update_own" on public.push_subscriptions
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "push_delete_own" on public.push_subscriptions
  for delete to authenticated using ((select auth.uid()) = user_id);

create or replace function public.push_subscriptions_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists push_subscriptions_touch on public.push_subscriptions;
create trigger push_subscriptions_touch before update on public.push_subscriptions
  for each row execute function public.push_subscriptions_touch();
