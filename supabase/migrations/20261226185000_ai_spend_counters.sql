-- 185000: transactional AI spending-cap counters replacing per-reservation ledger scans.
--
-- Strict financial caps need the global held/cost sum for the current UTC day and month before
-- every priced reservation. Scanning ai_spend_ledger on every reservation grows with all
-- historical records. This migration keeps a single transactional state row:
--   open_holds_usd    = sum(reserved_usd) of every unfinished ledger row
--   day_finished_usd  = finished cost/held exposure whose finished_at is in the current UTC day
--   month_finished_usd= finished cost/held exposure whose finished_at is in the current UTC month
-- A ledger trigger maintains the row on every insert/update/delete (including account-deletion
-- finishes, direct test deletes, unknown-usage holds and day/month rollover). reserve_ai_request
-- locks this row, checks exact caps and inserts the reservation in the same transaction, so
-- concurrent priced reservations remain strictly serialized without scanning history.
-- ai_spend_ledger remains the immutable-ish anonymized financial history for ai_cost_summary and
-- survives account/household deletion; this state row is derived and can be rebuilt by
-- butterthumb_private.recompute_ai_spend_state().

begin;
lock table butterthumb_private.ai_spend_ledger in share row exclusive mode;

create table butterthumb_private.ai_spend_state (
  singleton boolean primary key default true check (singleton),
  open_holds_usd numeric not null default 0 check (open_holds_usd >= 0),
  day_start timestamptz not null,
  day_finished_usd numeric not null default 0 check (day_finished_usd >= 0),
  month_start timestamptz not null,
  month_finished_usd numeric not null default 0 check (month_finished_usd >= 0),
  updated_at timestamptz not null default clock_timestamp()
);
revoke all on table butterthumb_private.ai_spend_state from public, anon, authenticated, service_role;

insert into butterthumb_private.ai_spend_state(singleton, day_start, month_start)
values (
  true,
  date_trunc('day', clock_timestamp(), 'UTC'),
  date_trunc('month', clock_timestamp(), 'UTC')
);

create or replace function butterthumb_private.recompute_ai_spend_state(p_now timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_day timestamptz := date_trunc('day', p_now, 'UTC');
  v_month timestamptz := date_trunc('month', p_now, 'UTC');
begin
  update butterthumb_private.ai_spend_state s
  set open_holds_usd = (
        select coalesce(sum(r.reserved_usd), 0)
        from butterthumb_private.ai_spend_ledger r
        where r.finished_at is null
      ),
      day_start = v_day,
      day_finished_usd = (
        select coalesce(sum(coalesce(r.cost_usd, r.reserved_usd)), 0)
        from butterthumb_private.ai_spend_ledger r
        where r.finished_at is not null and r.finished_at >= v_day
      ),
      month_start = v_month,
      month_finished_usd = (
        select coalesce(sum(coalesce(r.cost_usd, r.reserved_usd)), 0)
        from butterthumb_private.ai_spend_ledger r
        where r.finished_at is not null and r.finished_at >= v_month
      ),
      updated_at = clock_timestamp()
  where s.singleton;
  if not found then
    raise exception using errcode = 'PT503', message = 'AI spending counters are unavailable.';
  end if;
end;
$$;
revoke all on function butterthumb_private.recompute_ai_spend_state(timestamptz)
  from public, anon, authenticated, service_role;

create or replace function butterthumb_private.sync_ai_spend_state()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  state butterthumb_private.ai_spend_state;
  event_ts timestamptz;
  v_day timestamptz;
  v_month timestamptz;
  old_open numeric := 0;
  old_day numeric := 0;
  old_month numeric := 0;
  new_open numeric := 0;
  new_day numeric := 0;
  new_month numeric := 0;
  old_value numeric;
  new_value numeric;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    if old.finished_at is null then
      old_open := old.reserved_usd;
    else
      old_value := coalesce(old.cost_usd, old.reserved_usd);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    if new.finished_at is null then
      new_open := new.reserved_usd;
    else
      new_value := coalesce(new.cost_usd, new.reserved_usd);
    end if;
  end if;
  -- Zero-cost local-rules requests and no-op ledger mirrors should not take the global counter
  -- row lock; a lazy rollover on the next real event/reservation handles day/month boundaries.
  if old_open = 0 and new_open = 0
     and coalesce(old_value, 0) = 0 and coalesce(new_value, 0) = 0 then
    return null;
  end if;

  select * into state from butterthumb_private.ai_spend_state s
  where s.singleton for update;
  if not found then
    raise exception using errcode = 'PT503', message = 'AI spending counters are unavailable.';
  end if;
  event_ts := clock_timestamp();
  v_day := date_trunc('day', event_ts, 'UTC');
  v_month := date_trunc('month', event_ts, 'UTC');
  -- A backwards clock adjustment across a boundary can leave a future bucket; rebuild from the
  -- ledger (rare path) rather than undercounting. Normal rollover resets only the stale bucket.
  if state.day_start > v_day or state.month_start > v_month then
    perform butterthumb_private.recompute_ai_spend_state(event_ts);
    return null;
  end if;

  if old_value is not null then
    if old.finished_at >= v_day then old_day := old_value; end if;
    if old.finished_at >= v_month then old_month := old_value; end if;
  end if;
  if new_value is not null then
    if new.finished_at >= v_day then new_day := new_value; end if;
    if new.finished_at >= v_month then new_month := new_value; end if;
  end if;
  if state.day_start < v_day then
    state.day_start := v_day;
    state.day_finished_usd := 0;
  end if;
  if state.month_start < v_month then
    state.month_start := v_month;
    state.month_finished_usd := 0;
  end if;

  update butterthumb_private.ai_spend_state s
  set open_holds_usd = state.open_holds_usd - old_open + new_open,
      day_start = state.day_start,
      day_finished_usd = state.day_finished_usd - old_day + new_day,
      month_start = state.month_start,
      month_finished_usd = state.month_finished_usd - old_month + new_month,
      updated_at = event_ts
  where s.singleton;
  return null;
end;
$$;
revoke all on function butterthumb_private.sync_ai_spend_state()
  from public, anon, authenticated, service_role;

create trigger ai_spend_ledger_sync_state
  after insert or update or delete on butterthumb_private.ai_spend_ledger
  for each row execute function butterthumb_private.sync_ai_spend_state();

select butterthumb_private.recompute_ai_spend_state(clock_timestamp());

-- Same signature and semantics as before, but cap checks use the transactional counter row and
-- lock it until the reservation insert commits instead of summing ai_spend_ledger under a
-- separate global advisory lock.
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
  state butterthumb_private.ai_spend_state;
  event_ts timestamptz;
  v_day timestamptz;
  v_month timestamptz;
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
    -- Lock the single aggregate row until the reservation insert commits. This serializes
    -- concurrent priced reservations and finishes exactly as the old advisory lock + ledger sum
    -- did, but reads/updates O(1) counters instead of scanning historical ledger rows.
    select * into state from butterthumb_private.ai_spend_state s
    where s.singleton for update;
    if not found then
      raise exception using errcode = 'PT503', message = 'AI spending counters are unavailable.';
    end if;
    event_ts := clock_timestamp();
    v_day := date_trunc('day', event_ts, 'UTC');
    v_month := date_trunc('month', event_ts, 'UTC');
    if state.day_start > v_day or state.month_start > v_month then
      perform butterthumb_private.recompute_ai_spend_state(event_ts);
      select * into state from butterthumb_private.ai_spend_state s where s.singleton;
    end if;
    daily_spent := state.open_holds_usd
      + case when state.day_start = v_day then state.day_finished_usd else 0 end;
    monthly_spent := state.open_holds_usd
      + case when state.month_start = v_month then state.month_finished_usd else 0 end;
    if daily_spent >= settings.daily_spend_cap_usd
       or daily_spent + hold > settings.daily_spend_cap_usd then
      raise exception using errcode = 'PT402', message = 'AI daily spending cap reached.';
    end if;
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

create or replace function public.ai_spend_cap_usage()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  state butterthumb_private.ai_spend_state;
  v_day timestamptz := date_trunc('day', clock_timestamp(), 'UTC');
  v_month timestamptz := date_trunc('month', clock_timestamp(), 'UTC');
begin
  select * into state from butterthumb_private.ai_spend_state s where s.singleton;
  if not found then
    raise exception using errcode = 'PT503', message = 'AI spending counters are unavailable.';
  end if;
  return jsonb_build_object(
    'openHoldsUsd', state.open_holds_usd,
    'dayStart', state.day_start,
    'dayFinishedUsd', case when state.day_start = v_day then state.day_finished_usd else 0 end,
    'monthStart', state.month_start,
    'monthFinishedUsd', case when state.month_start = v_month then state.month_finished_usd else 0 end,
    'dailySpentUsd', state.open_holds_usd
      + case when state.day_start = v_day then state.day_finished_usd else 0 end,
    'monthlySpentUsd', state.open_holds_usd
      + case when state.month_start = v_month then state.month_finished_usd else 0 end
  );
end;
$$;
revoke all on function public.ai_spend_cap_usage() from public, anon, authenticated, service_role;
grant execute on function public.ai_spend_cap_usage() to service_role;

revoke all on function public.reserve_ai_request(uuid, uuid, text, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.reserve_ai_request(uuid, uuid, text, text, uuid) to service_role;
commit;
