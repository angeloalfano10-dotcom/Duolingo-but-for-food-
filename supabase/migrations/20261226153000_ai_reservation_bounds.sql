-- C10 final metering audit:
-- 1. Priced reservations take a conservative hold derived from configured maximum input tokens
--    (including image input), maximum output tokens and maximum provider attempts (retries/timeouts),
--    rounded up to the next micro-dollar and at least the operator's minimum hold.
-- 2. Unfinished reservations keep holding budget across UTC day/month boundaries, and completed
--    costs are counted in the window where they were created or finished, so stale/expired
--    reservations and midnight crossings cannot permit overspending.
-- 3. Request bounds are operator configuration, service-role only, and fail closed when absent.

alter table butterthumb_private.ai_settings
  add column look_max_input_tokens integer not null default 4096 check (look_max_input_tokens > 0),
  add column look_max_output_tokens integer not null default 256 check (look_max_output_tokens > 0),
  add column import_max_input_tokens integer not null default 8192 check (import_max_input_tokens > 0),
  add column import_max_output_tokens integer not null default 16384 check (import_max_output_tokens > 0),
  add column max_provider_attempts integer not null default 2 check (max_provider_attempts between 1 and 10);

create index if not exists ai_requests_by_household on butterthumb_private.ai_requests(household_id);
create index if not exists ai_requests_pending on butterthumb_private.ai_requests(created_at) where finished_at is null;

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
  max_input_tokens integer;
  max_output_tokens integer;
  attempts integer;
  daily_spent numeric;
  monthly_spent numeric;
begin
  perform butterthumb_private.assert_actor_membership(actor, household);
  -- Serialize reservations for one user's allowance across concurrent devices.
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
      -- Every reservation is one attempt. Unanswered and failed provider calls still cost money,
      -- and stale unfinished reservations are not refunded.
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
    -- Worst-case provider cost for this reservation: maximum input (including image tokens),
    -- maximum output and the configured attempt/retry allowance, rounded up to a micro-dollar.
    bounded_usd := ceil(
      (max_input_tokens * rates.input_usd_per_million + max_output_tokens * rates.output_usd_per_million)
      * attempts
    ) / 1000000;
    hold := greatest(settings.request_hold_usd, bounded_usd);
    -- Serialize global-spend checks so concurrent reservations across all accounts cannot
    -- overspend the cap. Unfinished reservations hold budget across UTC day/month boundaries;
    -- completed cost counts in both its creation and finish windows.
    perform pg_advisory_xact_lock(hashtextextended('butterthumb-ai-spend', 0));
    select coalesce(sum(coalesce(r.cost_usd, r.reserved_usd)), 0) into daily_spent
      from butterthumb_private.ai_requests r
      where r.finished_at is null
         or r.created_at >= date_trunc('day', now(), 'UTC')
         or r.finished_at >= date_trunc('day', now(), 'UTC');
    if daily_spent >= settings.daily_spend_cap_usd
       or daily_spent + hold > settings.daily_spend_cap_usd then
      raise exception using errcode = 'PT402', message = 'AI daily spending cap reached.';
    end if;
    select coalesce(sum(coalesce(r.cost_usd, r.reserved_usd)), 0) into monthly_spent
      from butterthumb_private.ai_requests r
      where r.finished_at is null
         or r.created_at >= date_trunc('month', now(), 'UTC')
         or r.finished_at >= date_trunc('month', now(), 'UTC');
    if monthly_spent >= settings.monthly_spend_cap_usd
       or monthly_spent + hold > settings.monthly_spend_cap_usd then
      raise exception using errcode = 'PT402', message = 'AI monthly spending cap reached.';
    end if;
  end if;

  insert into butterthumb_private.ai_requests(
    user_id, household_id, feature, dish_id, model, input_rate, output_rate, reserved_usd
  )
  values (actor, household, operation, dish, model_name,
    rates.input_usd_per_million, rates.output_usd_per_million, hold)
  returning id into reservation;
  return reservation;
end;
$$;

create function public.set_ai_request_bounds(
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

revoke all on function public.set_ai_request_bounds(integer, integer, integer, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.set_ai_request_bounds(integer, integer, integer, integer, integer)
  to service_role;
