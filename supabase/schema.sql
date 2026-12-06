-- Jalankan sekali di Supabase: Dashboard > SQL Editor.
-- Satu baris per user. RLS wajib aktif: kunci anon ada di bundle JS dan bersifat publik.

create table if not exists public.user_states (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  revision   integer not null check (revision >= 1),
  state      jsonb not null check (jsonb_typeof(state) = 'object' and pg_column_size(state) < 5000000),
  updated_at timestamptz not null default now()
);

alter table public.user_states enable row level security;

revoke all on public.user_states from anon, authenticated;
grant select, insert, update on public.user_states to authenticated;

drop policy if exists "user_states_select_own" on public.user_states;
drop policy if exists "user_states_insert_own" on public.user_states;
drop policy if exists "user_states_update_own" on public.user_states;

create policy "user_states_select_own" on public.user_states
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "user_states_insert_own" on public.user_states
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "user_states_update_own" on public.user_states
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Server menolak revision yang tidak naik dan tidak mengizinkan pindah pemilik.
create or replace function public.user_states_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.revision <= old.revision then
    raise exception 'revision_not_increasing' using errcode = 'P0001';
  end if;
  new.user_id := old.user_id;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists user_states_guard on public.user_states;
create trigger user_states_guard before update on public.user_states
  for each row execute function public.user_states_guard();
