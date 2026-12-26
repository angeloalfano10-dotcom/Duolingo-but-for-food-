-- C10 completion: plan limits as data, an import feature for photo transcription, ops controls
-- for the AI switch and rates, cost reporting, and a read-only plan view for the app.
-- Builds on 20261226141000_entitlements.sql without changing it.

-- 1. Plan limits are configuration, not code: free and plus allowances per AI feature.
create table butterthumb_private.plan_limits (
  plan text not null check (plan in ('free', 'plus')),
  feature text not null check (feature in ('look', 'living_recipe', 'import')),
  window text not null check (window in ('lifetime', 'day', 'month')),
  allowance integer check (allowance is null or allowance > 0),
  primary key (plan, feature),
  check (feature <> 'living_recipe' or window = 'lifetime')
);
revoke all on table butterthumb_private.plan_limits from public, anon, authenticated;

insert into butterthumb_private.plan_limits (plan, feature, window, allowance) values
  ('free', 'look', 'lifetime', 5),
  ('free', 'living_recipe', 'lifetime', 3),
  ('free', 'import', 'month', 5),
  ('plus', 'look', 'day', 10),
  ('plus', 'living_recipe', 'lifetime', null),
  ('plus', 'import', 'month', 100);

comment on column butterthumb_private.ai_settings.paid_look_daily_limit is
  'Legacy from the first C10 draft; plus Look allowance now lives in plan_limits.';

-- 2. Photo transcription for recipe import is an AI feature too.
alter table butterthumb_private.ai_requests drop constraint ai_requests_feature_check;
alter table butterthumb_private.ai_requests
  add constraint ai_requests_feature_check check (feature in ('look', 'living_recipe', 'import'));

-- 3. Reservation reads the plan limits and fails closed when anything is missing or off.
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
      window_start := case limits.window
        when 'lifetime' then '-infinity'::timestamptz
        when 'day' then date_trunc('day', now(), 'UTC')
        when 'month' then date_trunc('month', now(), 'UTC')
        else null
      end;
      select count(*) into used from butterthumb_private.ai_requests r
        where r.user_id = actor and r.feature = operation and r.created_at >= window_start
          and (r.outcome = 'answered' or (r.finished_at is null and r.created_at > now() - interval '5 minutes'));
      if used >= limits.allowance then
        raise exception using errcode = 'PT402', message = case operation
          when 'look' then 'Photo check allowance reached.'
          else 'Import allowance reached.'
        end;
      end if;
    end if;
  end if;

  insert into butterthumb_private.ai_requests(user_id, household_id, feature, dish_id, model, input_rate, output_rate)
  values (actor, household, operation, dish, model_name, rates.input_usd_per_million, rates.output_usd_per_million)
  returning id into reservation;
  return reservation;
end;
$$;

-- 4. Recording the outcome is validated, idempotent (the first result stands) and still works
--    after the AI switch is turned off.
create or replace function public.finish_ai_request(request_id uuid, result text, tokens_in integer, tokens_out integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if result is null or result not in ('answered', 'unanswered', 'failed') then
    raise exception using errcode = '22023', message = 'Unsupported AI outcome.';
  end if;
  if (tokens_in is not null and tokens_in < 0) or (tokens_out is not null and tokens_out < 0) then
    raise exception using errcode = '22023', message = 'Token counts cannot be negative.';
  end if;
  update butterthumb_private.ai_requests set outcome = result, finished_at = clock_timestamp(),
    input_tokens = tokens_in, output_tokens = tokens_out
  where id = request_id and finished_at is null;
  if not found and not exists (select 1 from butterthumb_private.ai_requests r where r.id = request_id) then
    raise exception using errcode = '42501', message = 'AI request unavailable.';
  end if;
end;
$$;

-- 5. Operations: the AI off switch, plan limits and model rates. Service role only, so a
--    client cannot raise its own allowance or switch AI back on.
create function public.set_ai_enabled(p_enabled boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  current boolean;
begin
  if p_enabled is null then
    raise exception using errcode = '22023', message = 'Say whether AI is on or off.';
  end if;
  update butterthumb_private.ai_settings set enabled = p_enabled where singleton returning enabled into current;
  return current;
end;
$$;

create function public.set_plan_limit(p_plan text, p_feature text, p_window text, p_allowance integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_plan is null or p_plan not in ('free', 'plus') then
    raise exception using errcode = '22023', message = 'Unknown plan.';
  end if;
  if p_feature is null or p_feature not in ('look', 'living_recipe', 'import') then
    raise exception using errcode = '22023', message = 'Unknown AI feature.';
  end if;
  if p_window is null or p_window not in ('lifetime', 'day', 'month') then
    raise exception using errcode = '22023', message = 'Unknown allowance window.';
  end if;
  if p_feature = 'living_recipe' and p_window <> 'lifetime' then
    raise exception using errcode = '22023', message = 'Living recipe allowance is per dish, not per period.';
  end if;
  if p_allowance is not null and p_allowance < 1 then
    raise exception using errcode = '22023', message = 'An allowance must be at least 1, or null for unlimited.';
  end if;
  insert into butterthumb_private.plan_limits(plan, feature, window, allowance)
  values (p_plan, p_feature, p_window, p_allowance)
  on conflict (plan, feature) do update set window = excluded.window, allowance = excluded.allowance;
end;
$$;

create function public.set_ai_model_rate(p_model text, p_input_usd_per_million numeric, p_output_usd_per_million numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_model is null or btrim(p_model) = '' then
    raise exception using errcode = '22023', message = 'A model name is required.';
  end if;
  if p_input_usd_per_million is null or p_output_usd_per_million is null
     or p_input_usd_per_million < 0 or p_output_usd_per_million < 0 then
    raise exception using errcode = '22023', message = 'Rates are USD per million tokens and cannot be negative.';
  end if;
  insert into butterthumb_private.ai_model_rates(model, input_usd_per_million, output_usd_per_million)
  values (btrim(p_model), p_input_usd_per_million, p_output_usd_per_million)
  on conflict (model) do update set input_usd_per_million = excluded.input_usd_per_million,
    output_usd_per_million = excluded.output_usd_per_million;
end;
$$;

-- 6. Cost per request, rolled up by feature and model for a period. Service role only.
create function public.ai_cost_summary(from_ts timestamptz, to_ts timestamptz)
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
      'input_tokens', coalesce(sum(r.input_tokens), 0),
      'output_tokens', coalesce(sum(r.output_tokens), 0),
      'cost_usd', coalesce(sum(r.cost_usd), 0)
    ) as entry
    from butterthumb_private.ai_requests r
    where r.created_at >= from_ts and r.created_at < to_ts
    group by r.feature, r.model
    order by r.feature, r.model
  ) s;
$$;

-- 7. What the app may read about the plan: read-only, membership checked.
create function public.household_plan(target uuid)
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
    'plusUntil', case when coalesce(plus_active_v, false) then plus_until_v end,
    'householdUntil', case when coalesce(household_active_v, false) then household_until_v end,
    'limits', (
      select coalesce(jsonb_object_agg(l.feature, jsonb_build_object(
        'window', l.window,
        'allowance', l.allowance,
        'used', case
          when l.feature = 'living_recipe' then (
            select count(distinct r.dish_id) from butterthumb_private.ai_requests r
            where r.user_id = caller and r.feature = 'living_recipe'
          )
          else (
            select count(*) from butterthumb_private.ai_requests r
            where r.user_id = caller and r.feature = l.feature
              and r.created_at >= case l.window
                when 'lifetime' then '-infinity'::timestamptz
                when 'day' then date_trunc('day', now(), 'UTC')
                else date_trunc('month', now(), 'UTC')
              end
              and (r.outcome = 'answered' or (r.finished_at is null and r.created_at > now() - interval '5 minutes'))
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
  public.set_ai_enabled(boolean), public.set_plan_limit(text, text, text, integer),
  public.set_ai_model_rate(text, numeric, numeric), public.ai_cost_summary(timestamptz, timestamptz),
  public.household_plan(uuid) from public, anon, authenticated, service_role;

grant execute on function public.reserve_ai_request(uuid, uuid, text, text, uuid),
  public.finish_ai_request(uuid, text, integer, integer),
  public.set_ai_enabled(boolean), public.set_plan_limit(text, text, text, integer),
  public.set_ai_model_rate(text, numeric, numeric), public.ai_cost_summary(timestamptz, timestamptz) to service_role;
grant execute on function public.household_plan(uuid) to authenticated;
