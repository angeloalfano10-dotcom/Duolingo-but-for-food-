-- C10 hardening from the security audit:
-- 1. Every reserved attempt counts against the plan allowance, including unanswered and failed
--    provider calls, so unclear photos or forced provider errors cannot bypass the free limit.
-- 2. Global daily and monthly USD spending caps, with an in-flight hold per priced request,
--    serialized under a global advisory lock so concurrent reservations cannot overspend.
-- 3. Cost reporting exposes unknown-usage requests and held exposure so under-reporting is visible.

alter table butterthumb_private.ai_settings
  add column daily_spend_cap_usd numeric not null default 5 check (daily_spend_cap_usd >= 0),
  add column monthly_spend_cap_usd numeric not null default 50 check (monthly_spend_cap_usd >= 0),
  add column request_hold_usd numeric not null default 0.01 check (request_hold_usd >= 0);

alter table butterthumb_private.ai_requests
  add column reserved_usd numeric not null default 0 check (reserved_usd >= 0);

create index if not exists ai_requests_by_created on butterthumb_private.ai_requests(created_at desc);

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
       or settings.request_hold_usd is null then
      raise exception using errcode = 'PT503', message = 'AI spending caps are not configured.';
    end if;
    hold := settings.request_hold_usd;
    -- Serialize global-spend checks so concurrent reservations cannot overspend the cap.
    perform pg_advisory_xact_lock(hashtextextended('butterthumb-ai-spend', 0));
    select coalesce(sum(coalesce(r.cost_usd, r.reserved_usd)), 0) into daily_spent
      from butterthumb_private.ai_requests r
      where r.created_at >= date_trunc('day', now(), 'UTC');
    if daily_spent >= settings.daily_spend_cap_usd
       or daily_spent + hold > settings.daily_spend_cap_usd then
      raise exception using errcode = 'PT402', message = 'AI daily spending cap reached.';
    end if;
    select coalesce(sum(coalesce(r.cost_usd, r.reserved_usd)), 0) into monthly_spent
      from butterthumb_private.ai_requests r
      where r.created_at >= date_trunc('month', now(), 'UTC');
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

create function public.set_ai_spend_caps(p_daily_usd numeric, p_monthly_usd numeric, p_request_hold_usd numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_daily_usd is null or p_monthly_usd is null or p_request_hold_usd is null
     or p_daily_usd < 0 or p_monthly_usd < 0 or p_request_hold_usd < 0 then
    raise exception using errcode = '22023',
      message = 'Spending caps and request hold are USD amounts and cannot be negative.';
  end if;
  update butterthumb_private.ai_settings
    set daily_spend_cap_usd = p_daily_usd,
        monthly_spend_cap_usd = p_monthly_usd,
        request_hold_usd = p_request_hold_usd
    where singleton;
  if not found then
    raise exception using errcode = 'PT503', message = 'AI settings are not configured.';
  end if;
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
    from butterthumb_private.ai_requests r
    where r.created_at >= from_ts and r.created_at < to_ts
    group by r.feature, r.model
    order by r.feature, r.model
  ) s;
$$;

create or replace function public.household_plan(target uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  settings butterthumb_private.ai_settings;
  chosen_plan text;
  plus_active_v boolean;
  plus_until_v timestamptz;
  household_active_v boolean;
  household_until_v timestamptz;
begin
  if not butterthumb_private.is_household_member(target) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;
  select * into strict settings from butterthumb_private.ai_settings where singleton;
  chosen_plan := case when butterthumb_private.paid_access(caller, target) then 'plus' else 'free' end;
  select e.plus_active, e.plus_until, e.household_active, e.household_until
    into plus_active_v, plus_until_v, household_active_v, household_until_v
    from butterthumb_private.entitlement_snapshots e where e.user_id = caller;

  return jsonb_build_object(
    'plan', chosen_plan,
    'aiEnabled', settings.enabled,
    'plusUntil', case
      when coalesce(plus_active_v, false) and (plus_until_v is null or plus_until_v > now())
        then plus_until_v
    end,
    'householdUntil', case
      when coalesce(household_active_v, false) and (household_until_v is null or household_until_v > now())
        then household_until_v
    end,
    'limits', (
      select coalesce(jsonb_object_agg(l.feature, jsonb_build_object(
        'period', l.period,
        'allowance', l.allowance,
        'used', case
          when l.feature = 'living_recipe' then (
            select count(distinct r.dish_id) from butterthumb_private.ai_requests r
            where r.user_id = caller and r.feature = 'living_recipe'
          )
          else (
            select count(*) from butterthumb_private.ai_requests r
            where r.user_id = caller and r.feature = l.feature
              and r.created_at >= case l.period
                when 'lifetime' then '-infinity'::timestamptz
                when 'day' then date_trunc('day', now(), 'UTC')
                else date_trunc('month', now(), 'UTC')
              end
          )
        end
      )), '{}'::jsonb)
      from butterthumb_private.plan_limits l where l.plan = chosen_plan
    )
  );
end;
$$;

revoke all on function public.reserve_ai_request(uuid, uuid, text, text, uuid),
  public.finish_ai_request(uuid, text, integer, integer),
  public.set_ai_enabled(boolean),
  public.set_plan_limit(text, text, text, integer),
  public.set_ai_model_rate(text, numeric, numeric),
  public.set_ai_spend_caps(numeric, numeric, numeric),
  public.ai_cost_summary(timestamptz, timestamptz) from public, anon, authenticated, service_role;

grant execute on function public.reserve_ai_request(uuid, uuid, text, text, uuid),
  public.finish_ai_request(uuid, text, integer, integer),
  public.set_ai_enabled(boolean),
  public.set_plan_limit(text, text, text, integer),
  public.set_ai_model_rate(text, numeric, numeric),
  public.set_ai_spend_caps(numeric, numeric, numeric),
  public.ai_cost_summary(timestamptz, timestamptz) to service_role;

revoke all on function public.household_plan(uuid) from public, anon, authenticated, service_role;
grant execute on function public.household_plan(uuid) to authenticated;
