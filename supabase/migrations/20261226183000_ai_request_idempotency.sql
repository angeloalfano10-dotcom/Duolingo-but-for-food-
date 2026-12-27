-- 183000: idempotent request boundaries for Look and living-recipe proposals.
--
-- A client may send a stable UUID with a Look or proposal request (JSON/body `mutationId` or
-- `Idempotency-Key` header). The first request reserves one AI request and stores its final
-- server-authored response; retries return that response without reserving allowance, calling the
-- provider, or creating duplicate pending proposals. Pending concurrent retries are refused with
-- a short retry instead of double-charging; stale/failed reservations can be retried after their
-- lease. Rows cascade with the user or household and contain no log-visible secrets.

create table butterthumb_private.ai_request_idempotency (
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null check (feature in ('look', 'living_recipe', 'import')),
  mutation_id uuid not null,
  household_id uuid not null references public.households(id) on delete cascade,
  request_id uuid,
  response jsonb,
  started_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  primary key (user_id, feature, mutation_id)
);
create index ai_request_idempotency_by_request
  on butterthumb_private.ai_request_idempotency (request_id)
  where request_id is not null;
create index ai_request_idempotency_by_completed
  on butterthumb_private.ai_request_idempotency (completed_at)
  where completed_at is not null;
create index ai_request_idempotency_by_started
  on butterthumb_private.ai_request_idempotency (started_at);
revoke all on table butterthumb_private.ai_request_idempotency
  from public, anon, authenticated, service_role;

create or replace function public.lookup_ai_idempotency(
  p_actor uuid,
  p_feature text,
  p_mutation_id uuid
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  existing butterthumb_private.ai_request_idempotency;
begin
  if p_actor is null or p_feature is null
     or p_feature not in ('look', 'living_recipe', 'import') or p_mutation_id is null then
    raise exception using errcode = '22023', message = 'Invalid idempotency lookup.';
  end if;
  select * into existing from butterthumb_private.ai_request_idempotency r
  where r.user_id = p_actor and r.feature = p_feature and r.mutation_id = p_mutation_id;
  if not found then
    return null;
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = existing.household_id and m.user_id = p_actor
  ) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;
  if existing.response is not null and existing.completed_at is not null then
    return jsonb_build_object('replay', true, 'response', existing.response);
  end if;
  if existing.completed_at is null and existing.started_at > now() - interval '4 minutes' then
    return jsonb_build_object('pending', true);
  end if;
  return null;
end;
$$;

create or replace function public.begin_ai_request_idempotent(
  p_actor uuid,
  p_household uuid,
  p_operation text,
  p_model_name text,
  p_dish uuid default null,
  p_mutation_id uuid default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  existing butterthumb_private.ai_request_idempotency;
  reservation uuid;
begin
  if p_mutation_id is null then
    reservation := public.reserve_ai_request(
      p_actor, p_household, p_operation, p_model_name, p_dish);
    return jsonb_build_object('replay', false, 'requestId', reservation);
  end if;
  if p_operation is null or p_operation not in ('look', 'living_recipe', 'import') then
    raise exception using errcode = '22023', message = 'Unsupported AI operation.';
  end if;
  perform butterthumb_private.assert_actor_membership(p_actor, p_household);
  perform pg_advisory_xact_lock(hashtextextended(
    'butterthumb-ai-idem:' || p_actor::text || ':' || p_operation || ':' || p_mutation_id::text, 0));
  select * into existing from butterthumb_private.ai_request_idempotency r
  where r.user_id = p_actor and r.feature = p_operation and r.mutation_id = p_mutation_id
  for update;
  if found then
    if existing.household_id <> p_household then
      raise exception using errcode = '22023',
        message = 'This mutation id was already used for another household.';
    end if;
    if existing.response is not null and existing.completed_at is not null then
      return jsonb_build_object('replay', true, 'response', existing.response);
    end if;
    if existing.completed_at is null and existing.started_at > now() - interval '4 minutes' then
      return jsonb_build_object('pending', true);
    end if;
    delete from butterthumb_private.ai_request_idempotency r
    where r.user_id = p_actor and r.feature = p_operation and r.mutation_id = p_mutation_id;
  end if;
  reservation := public.reserve_ai_request(
    p_actor, p_household, p_operation, p_model_name, p_dish);
  insert into butterthumb_private.ai_request_idempotency(
    user_id, feature, mutation_id, household_id, request_id)
  values (p_actor, p_operation, p_mutation_id, p_household, reservation);
  return jsonb_build_object('replay', false, 'requestId', reservation);
end;
$$;

create or replace function public.complete_ai_request_idempotent(
  p_request_id uuid,
  p_result text,
  p_tokens_in integer,
  p_tokens_out integer,
  p_actor uuid,
  p_feature text,
  p_mutation_id uuid,
  p_response jsonb default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  -- Lock the idempotency row before finishing: the ledger trigger locks the global spend
  -- counter row, and begin_ai_request_idempotent locks the same idempotency row before
  -- reserve_ai_request locks the counter row, keeping one lock order (idempotency -> counter).
  perform 1 from butterthumb_private.ai_request_idempotency r
  where r.user_id = p_actor and r.feature = p_feature and r.mutation_id = p_mutation_id
  for update;
  perform public.finish_ai_request(p_request_id, p_result, p_tokens_in, p_tokens_out);
  update butterthumb_private.ai_request_idempotency r
  set response = p_response, completed_at = clock_timestamp()
  where r.user_id = p_actor and r.feature = p_feature
    and r.mutation_id = p_mutation_id and r.request_id = p_request_id;
  if not found then
    raise exception using errcode = '42501', message = 'AI idempotency record unavailable.';
  end if;
end;
$$;

revoke all on function public.lookup_ai_idempotency(uuid, text, uuid),
  public.begin_ai_request_idempotent(uuid, uuid, text, text, uuid, uuid),
  public.complete_ai_request_idempotent(uuid, text, integer, integer, uuid, text, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.lookup_ai_idempotency(uuid, text, uuid),
  public.begin_ai_request_idempotent(uuid, uuid, text, text, uuid, uuid),
  public.complete_ai_request_idempotent(uuid, text, integer, integer, uuid, text, uuid, jsonb)
  to service_role;
