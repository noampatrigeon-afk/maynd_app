create table if not exists public.maynd_user_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint maynd_user_state_size_check check (pg_column_size(state) <= 1048576)
);

alter table public.maynd_user_state enable row level security;
revoke all on public.maynd_user_state from public, anon, authenticated;
grant select, insert, update on public.maynd_user_state to authenticated;

create policy "Users read their own MAYND state"
  on public.maynd_user_state
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users create their own MAYND state"
  on public.maynd_user_state
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users update their own MAYND state"
  on public.maynd_user_state
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
