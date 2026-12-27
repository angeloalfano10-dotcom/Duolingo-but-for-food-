-- C10/C11 financial ledger and provider-bound enforcement:
-- 1. ai_requests rows are deleted with the account/household (C11). The private
--    ai_spend_ledger mirrors only non-personal expenditure/reservation fields and is never
--    deleted by account deletion, so global daily/monthly caps and cost history keep counting
--    deleted users' spend and outstanding holds.
-- 2. Reservation bounds are stored with each request and exposed via ai_request_limits so the
--    actual provider calls can cap output tokens and provider attempts, rather than only using
--    the bounds for the reservation arithmetic.
-- 3. Input token bounds are validated to cover the fixed request shapes (Look low-detail image
--    and truncated prompt; import single image and prompt).

alter table butterthumb_private.ai_requests
  add column max_input_tokens integer not null default 0 check (max_input_tokens >= 0),
  add column max_output_tokens integer not null default 0 check (max_output_tokens >= 0),
  add column max_attempts integer not null default 1 check (max_attempts between 1 and 10);

create table butterthumb_private.ai_spend_ledger (
  request_id uuid primary key,
  feature text not null check (feature in ('look', 'living_recipe', 'import')),
  model text not null,
  max_input_tokens integer not null default 0 check (max_input_tokens >= 0),
  max_output_tokens integer not null default 0 check (max_output_tokens >= 0),
  max_attempts integer not null default 1 check (max_attempts between 1 and 10),
  created_at timestamptz not null,
  finished_at timestamptz,
  outcome text check (outcome in ('answered', 'unanswered', 'failed')),
  input_rate numeric not null,
  output_rate numeric not null,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  reserved_usd numeric not null default 0 check (reserved_usd >= 0),
  cost_usd numeric generated always as ((input_tokens * input_rate + output_tokens * output_rate) / 1000000) stored
);
revoke all on table butterthumb_private.ai_spend_ledger from public, anon, authenticated;
create index ai_spend_ledger_by_created on butterthumb_private.ai_spend_ledger(created_at desc);
create index ai_spend_ledger_by_finished on butterthumb_private.ai_spend_ledger(finished_at) where finished_at is not null;
create index ai_spend_ledger_pending on butterthumb_private.ai_spend_ledger(created_at) where finished_at is null;

insert into butterthumb_private.ai_spend_ledger(
  request_id, feature, model, max_input_tokens, max_output_tokens, max_attempts,
  created_at, finished_at, outcome, input_rate, output_rate, input_tokens, output_tokens, reserved_usd
)
select id, feature, model, max_input_tokens, max_output_tokens, max_attempts,
  created_at, finished_at, outcome, input_rate, output_rate, input_tokens, output_tokens, reserved_usd
from butterthumb_private.ai_requests
on conflict (request_id) do nothing;

create function butterthumb_private.sync_ai_spend_ledger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into butterthumb_private.ai_spend_ledger(
    request_id, feature, model, max_input_tokens, max_output_tokens, max_attempts,
    created_at, finished_at, outcome, input_rate, output_rate, input_tokens, output_tokens, reserved_usd
  ) values (
    NEW.id, NEW.feature, NEW.model, NEW.max_input_tokens, NEW.max_output_tokens, NEW.max_attempts,
    NEW.created_at, NEW.finished_at, NEW.outcome, NEW.input_rate, NEW.output_rate,
    NEW.input_tokens, NEW.output_tokens, NEW.reserved_usd
  )
  on conflict (request_id) do update set
    feature = excluded.feature,
    model = excluded.model,
    max_input_tokens = excluded.max_input_tokens,
    max_output_tokens = excluded.max_output_tokens,
    max_attempts = excluded.max_attempts,
    created_at = excluded.created_at,
    finished_at = excluded.finished_at,
    outcome = excluded.outcome,
    input_rate = excluded.input_rate,
    output_rate = excluded.output_rate,
    input_tokens = excluded.input_tokens,
    output_tokens = excluded.output_tokens,
    reserved_usd = excluded.reserved_usd;
  return NEW;
end;
$$;
revoke all on function butterthumb_private.sync_ai_spend_ledger() from public, anon, authenticated;
create trigger ai_requests_sync_spend_ledger
  after insert or update on butterthumb_private.ai_requests
  for each row execute function butterthumb_private.sync_ai_spend_ledger();

create or replace function public.reserve_ai_request(actor uuid, household uuid, operation text, model_name text, dish uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  settings butterthumb_private.ai_settings;
  rates butterthumb_private.ai_model_rates;
  limits butterthumb_private.plan_limits;
  paid boolean;
  window_start timestamptz;
  used integer;
  reservation uuid;
  hold numeric := 0;
  bounded_usd numeric := 0;
  max_input_tokens integer := 0;
  max_output_tokens integer := 0;
  attempts integer := 1;
  daily_spent numeric;
  monthly_spent numeric;
begin
  perform butterthumb_private.assert_actor_membership(actor, household);
  perform pg_advisory_xact_lock(hashtextextended('butterthumb-ai:' || actor::text, 0));
  select * into strict settings from butterthumb_private.ai_settings where singleton;
  if not settings.enabled then
    raise exception using errcode = 'PT503', message = 'AI requests are disabled.';
  end if;
  if operation is null or operation not in ('look', 'living_recipe', 'import') then
    raise exception using errcode = '22023', message = 'Unsupported AI operation.';
  end if;

  paid := butterthumb_private.paid_access(actor, household);
  select * into limits from butterthumb_private.plan_limits pl
    where pl.plan = case when paid then 'plus' else 'free' end and pl.feature = operation;
  if not found then
    raise exception using errcode = 'PT503', message = 'AI allowance is not configured.';
  end if;

  if operation = 'living_recipe' then
    if dish is null or not exists (
      select 1 from public.dishes d where d.id = dish and d.household_id = household
    ) then
      raise exception using errcode = '42501', message = 'Recipe unavailable.';
    end if;
    if limits.allowance is not null and (
      not exists (
        select 1 from (
          select v.dish_id from public.recipe_versions v
          where v.household_id = household and v.number = 1
          order by v.created_at, v.dish_id
          limit limits.allowance
        ) allowed where allowed.dish_id = dish
      ) or (
        not exists (
          select 1 from butterthumb_private.ai_requests r
          where r.user_id = actor and r.feature = operation and r.dish_id = dish
        ) and (
          select count(distinct r.dish_id) from butterthumb_private.ai_requests r
          where r.user_id = actor and r.feature = operation
        ) >= limits.allowance
      )
    ) then
      raise exception using errcode = 'PT402', message = 'Living recipe allowance reached.';
    end if;
    if model_name is distinct from 'local-rules' then
      raise exception using errcode = '22023', message = 'Unsupported living recipe model.';
    end if;
    rates.input_usd_per_million := 0;
    rates.output_usd_per_million := 0;
  else
    select * into rates from butterthumb_private.ai_model_rates r where r.model = model_name;
    if not found then
      raise exception using errcode = 'PT503', message = 'AI cost tracking is not configured.';
    end if;
    if limits.allowance is not null then
      window_start := case limits.period
        when 'lifetime' then '-infinity'::timestamptz
        when 'day' then date_trunc('day', now(), 'UTC')
        when 'month' then date_trunc('month', now(), 'UTC')
        else null
      end;
      select count(*) into used from butterthumb_private.ai_requests r
        where r.user_id = actor and r.feature = operation and r.created_at >= window_start;
      if used >= limits.allowance then
        raise exception using errcode = 'PT402', message = case operation
          when 'look' then 'Photo check allowance reached.'
          else 'Import allowance reached.'
        end;
      end if;
    end if;
  end if;

  if rates.input_usd_per_million > 0 or rates.output_usd_per_million > 0 then
    if settings.daily_spend_cap_usd is null or settings.monthly_spend_cap_usd is null
       or settings.request_hold_usd is null or settings.look_max_input_tokens is null
       or settings.look_max_output_tokens is null or settings.import_max_input_tokens is null
       or settings.import_max_output_tokens is null or settings.max_provider_attempts is null then
      raise exception using errcode = 'PT503', message = 'AI spending caps or request bounds are not configured.';
    end if;
    if operation = 'look' then
      max_input_tokens := settings.look_max_input_tokens;
      max_output_tokens := settings.look_max_output_tokens;
    else
      max_input_tokens := settings.import_max_input_tokens;
      max_output_tokens := settings.import_max_output_tokens;
    end if;
    attempts := settings.max_provider_attempts;
    bounded_usd := ceil(
      (max_input_tokens * rates.input_usd_per_million + max_output_tokens * rates.output_usd_per_million)
      * attempts
    ) / 1000000;
    hold := greatest(settings.request_hold_usd, bounded_usd);
    -- Global lock protects the shared ledger across all accounts and prevents concurrent
    -- overspending. The ledger retains deleted users' costs/holds, so account deletion cannot
    -- release budget. Unfinished reservations hold budget across UTC day/month boundaries;
    -- completed cost counts in both its creation and finish windows.
    perform pg_advisory_xact_lock(hashtextextended('butterthumb-ai-spend', 0));
    select coalesce(sum(coalesce(r.cost_usd, r.reserved_usd)), 0) into daily_spent
      from butterthumb_private.ai_spend_ledger r
      where r.finished_at is null
         or r.created_at >= date_trunc('day', now(), 'UTC')
         or r.finished_at >= date_trunc('day', now(), 'UTC');
    if daily_spent >= settings.daily_spend_cap_usd
       or daily_spent + hold > settings.daily_spend_cap_usd then
      raise exception using errcode = 'PT402', message = 'AI daily spending cap reached.';
    end if;
    select coalesce(sum(coalesce(r.cost_usd, r.reserved_usd)), 0) into monthly_spent
      from butterthumb_private.ai_spend_ledger r
      where r.finished_at is null
         or r.created_at >= date_trunc('month', now(), 'UTC')
         or r.finished_at >= date_trunc('month', now(), 'UTC');
    if monthly_spent >= settings.monthly_spend_cap_usd
       or monthly_spent + hold > settings.monthly_spend_cap_usd then
      raise exception using errcode = 'PT402', message = 'AI monthly spending cap reached.';
    end if;
  end if;

  insert into butterthumb_private.ai_requests(
    user_id, household_id, feature, dish_id, model, input_rate, output_rate, reserved_usd,
    max_input_tokens, max_output_tokens, max_attempts
  )
  values (
    actor, household, operation, dish, model_name,
    rates.input_usd_per_million, rates.output_usd_per_million, hold,
    max_input_tokens, max_output_tokens, attempts
  )
  returning id into reservation;
  return reservation;
end;
$$;

create or replace function public.finish_ai_request(request_id uuid, result text, tokens_in integer, tokens_out integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  target uuid := request_id;
begin
  if result is null or result not in ('answered', 'unanswered', 'failed') then
    raise exception using errcode = '22023', message = 'Unsupported AI outcome.';
  end if;
  if (tokens_in is not null and tokens_in < 0) or (tokens_out is not null and tokens_out < 0) then
    raise exception using errcode = '22023', message = 'Token counts cannot be negative.';
  end if;
  update butterthumb_private.ai_requests set outcome = result, finished_at = clock_timestamp(),
    input_tokens = tokens_in, output_tokens = tokens_out
  where id = target and finished_at is null;
  -- If account/household deletion removed the request row, the anonymized ledger row still
  -- needs its outcome/cost recorded; the normal path was already synced by the trigger.
  update butterthumb_private.ai_spend_ledger as l set outcome = result, finished_at = clock_timestamp(),
    input_tokens = tokens_in, output_tokens = tokens_out
  where l.request_id = target and l.finished_at is null;
  if not exists (select 1 from butterthumb_private.ai_requests r where r.id = target)
     and not exists (select 1 from butterthumb_private.ai_spend_ledger l where l.request_id = target) then
    raise exception using errcode = '42501', message = 'AI request unavailable.';
  end if;
end;
$$;

create or replace function public.set_ai_request_bounds(
  p_look_max_input_tokens integer,
  p_look_max_output_tokens integer,
  p_import_max_input_tokens integer,
  p_import_max_output_tokens integer,
  p_max_provider_attempts integer
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_look_max_input_tokens is null or p_look_max_output_tokens is null
     or p_import_max_input_tokens is null or p_import_max_output_tokens is null
     or p_look_max_input_tokens <= 0 or p_look_max_output_tokens <= 0
     or p_import_max_input_tokens <= 0 or p_import_max_output_tokens <= 0
     or p_look_max_input_tokens > 10000000 or p_look_max_output_tokens > 10000000
     or p_import_max_input_tokens > 10000000 or p_import_max_output_tokens > 10000000 then
    raise exception using errcode = '22023',
      message = 'Token bounds must be positive whole numbers up to 10,000,000.';
  end if;
  if p_look_max_input_tokens < 4096 or p_import_max_input_tokens < 8192 then
    raise exception using errcode = '22023',
      message = 'Input token bounds must cover the request shape (Look at least 4096, import at least 8192).';
  end if;
  if p_max_provider_attempts is null or p_max_provider_attempts < 1 or p_max_provider_attempts > 10 then
    raise exception using errcode = '22023',
      message = 'Provider attempts must be a whole number from 1 to 10.';
  end if;
  update butterthumb_private.ai_settings
    set look_max_input_tokens = p_look_max_input_tokens,
        look_max_output_tokens = p_look_max_output_tokens,
        import_max_input_tokens = p_import_max_input_tokens,
        import_max_output_tokens = p_import_max_output_tokens,
        max_provider_attempts = p_max_provider_attempts
    where singleton;
  if not found then
    raise exception using errcode = 'PT503', message = 'AI settings are not configured.';
  end if;
end;
$$;

create or replace function public.ai_request_limits(p_request_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  entry butterthumb_private.ai_spend_ledger;
begin
  select * into entry from butterthumb_private.ai_spend_ledger l where l.request_id = p_request_id;
  if not found then
    raise exception using errcode = '42501', message = 'AI request unavailable.';
  end if;
  return jsonb_build_object(
    'requestId', entry.request_id,
    'operation', entry.feature,
    'model', entry.model,
    'maxInputTokens', entry.max_input_tokens,
    'maxOutputTokens', entry.max_output_tokens,
    'maxAttempts', entry.max_attempts
  );
end;
$$;

create or replace function public.ai_cost_summary(from_ts timestamptz, to_ts timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(s.entry), '[]'::jsonb) from (
    select jsonb_build_object(
      'feature', r.feature,
      'model', r.model,
      'requests', count(*),
      'answered', count(*) filter (where r.outcome = 'answered'),
      'unanswered', count(*) filter (where r.outcome = 'unanswered'),
      'failed', count(*) filter (where r.outcome = 'failed'),
      'in_flight', count(*) filter (where r.outcome is null),
      'unknown_usage', count(*) filter (where r.finished_at is not null and r.cost_usd is null),
      'input_tokens', coalesce(sum(r.input_tokens), 0),
      'output_tokens', coalesce(sum(r.output_tokens), 0),
      'cost_usd', coalesce(sum(r.cost_usd), 0),
      'held_usd', coalesce(sum(case when r.cost_usd is null then r.reserved_usd else 0 end), 0)
    ) as entry
    from butterthumb_private.ai_spend_ledger r
    where r.created_at >= from_ts and r.created_at < to_ts
    group by r.feature, r.model
    order by r.feature, r.model
  ) s;
$$;

revoke all on function public.reserve_ai_request(uuid, uuid, text, text, uuid),
  public.finish_ai_request(uuid, text, integer, integer),
  public.set_ai_request_bounds(integer, integer, integer, integer, integer),
  public.ai_request_limits(uuid),
  public.ai_cost_summary(timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.reserve_ai_request(uuid, uuid, text, text, uuid),
  public.finish_ai_request(uuid, text, integer, integer),
  public.set_ai_request_bounds(integer, integer, integer, integer, integer),
  public.ai_request_limits(uuid),
  public.ai_cost_summary(timestamptz, timestamptz) to service_role;
