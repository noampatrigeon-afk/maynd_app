create table if not exists public.ai_quota_reservations (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  quota_kind text not null check (quota_kind in ('reply', 'analysis')),
  provider text not null check (provider in ('anthropic', 'deepseek')),
  model text not null,
  prompt_tokens integer,
  completion_tokens integer,
  created_at timestamptz not null default now()
);

create index if not exists ai_quota_reservations_user_kind_created_idx
  on public.ai_quota_reservations (user_id, quota_kind, created_at);

alter table public.ai_quota_reservations enable row level security;
revoke all on public.ai_quota_reservations from public, anon, authenticated;
grant all on public.ai_quota_reservations to service_role;

create or replace function public.reserve_ai_quota(
  p_user_id uuid,
  p_quota_kind text,
  p_provider text,
  p_model text,
  p_request_id uuid
)
returns table (allowed boolean, used integer, quota_limit integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_used integer;
  v_day_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  if p_quota_kind not in ('reply', 'analysis') then
    raise exception 'Invalid quota kind';
  end if;
  if p_provider not in ('anthropic', 'deepseek') then
    raise exception 'Invalid provider';
  end if;

  v_limit := case p_quota_kind when 'reply' then 5 else 10 end;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_quota_kind, 0));

  select count(*)::integer into v_used
    from public.ai_quota_reservations r
    where r.user_id = p_user_id
      and r.quota_kind = p_quota_kind
      and r.created_at >= v_day_start;

  if v_used >= v_limit then
    return query select false, v_used, v_limit;
    return;
  end if;

  insert into public.ai_quota_reservations (id, user_id, quota_kind, provider, model)
    values (p_request_id, p_user_id, p_quota_kind, p_provider, p_model);
  return query select true, v_used + 1, v_limit;
end;
$$;

create or replace function public.complete_ai_quota(
  p_request_id uuid,
  p_user_id uuid,
  p_prompt_tokens integer,
  p_completion_tokens integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ai_quota_reservations
    set prompt_tokens = greatest(coalesce(p_prompt_tokens, 0), 0),
        completion_tokens = greatest(coalesce(p_completion_tokens, 0), 0)
    where id = p_request_id and user_id = p_user_id;
  return found;
end;
$$;

create or replace function public.release_ai_quota(
  p_request_id uuid,
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.ai_quota_reservations
    where id = p_request_id
      and user_id = p_user_id
      and prompt_tokens is null
      and completion_tokens is null;
  return found;
end;
$$;

revoke all on function public.reserve_ai_quota(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.complete_ai_quota(uuid, uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.release_ai_quota(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_ai_quota(uuid, text, text, text, uuid) to service_role;
grant execute on function public.complete_ai_quota(uuid, uuid, integer, integer) to service_role;
grant execute on function public.release_ai_quota(uuid, uuid) to service_role;
