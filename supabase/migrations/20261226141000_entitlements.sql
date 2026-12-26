create table butterthumb_private.ai_settings (
  singleton boolean primary key check (singleton),
  enabled boolean not null default false,
  paid_look_daily_limit integer check (paid_look_daily_limit > 0)
);
insert into butterthumb_private.ai_settings(singleton) values (true);

create table butterthumb_private.entitlement_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plus_active boolean not null,
  plus_until timestamptz,
  household_active boolean not null,
  household_until timestamptz,
  observed_at timestamptz not null
);

create table butterthumb_private.household_subscriptions (
  sponsor_id uuid primary key references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade
);
create index household_subscriptions_by_household on butterthumb_private.household_subscriptions(household_id);

create table butterthumb_private.ai_model_rates (
  model text primary key,
  input_usd_per_million numeric not null check (input_usd_per_million >= 0),
  output_usd_per_million numeric not null check (output_usd_per_million >= 0)
);

create table butterthumb_private.ai_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  feature text not null check (feature in ('look','living_recipe')),
  dish_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  outcome text check (outcome in ('answered','unanswered','failed')),
  model text not null,
  input_rate numeric not null,
  output_rate numeric not null,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  cost_usd numeric generated always as ((input_tokens * input_rate + output_tokens * output_rate) / 1000000) stored
);
create index ai_requests_by_user_feature on butterthumb_private.ai_requests(user_id, feature, created_at desc);
revoke all on all tables in schema butterthumb_private from public, anon, authenticated;

create function public.record_revenuecat_entitlements(
  actor uuid, has_plus boolean, plus_end timestamptz, has_household boolean, household_end timestamptz, observed timestamptz
) returns void language sql security definer set search_path = '' as $$
  insert into butterthumb_private.entitlement_snapshots(user_id, plus_active, plus_until, household_active, household_until, observed_at)
  select id, has_plus, plus_end, has_household, household_end, observed from auth.users where id = actor
  on conflict (user_id) do update set plus_active = excluded.plus_active, plus_until = excluded.plus_until,
    household_active = excluded.household_active, household_until = excluded.household_until, observed_at = excluded.observed_at
  where excluded.observed_at > entitlement_snapshots.observed_at;
$$;

create function public.link_household_subscription(household uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare caller uuid := auth.uid();
begin
  if not butterthumb_private.is_household_owner(household) or not exists (
    select 1 from butterthumb_private.entitlement_snapshots
    where user_id = caller and household_active and (household_until is null or household_until > now())
  ) then
    raise exception using errcode = '42501', message = 'An active household subscription and ownership are required.';
  end if;
  insert into butterthumb_private.household_subscriptions(sponsor_id, household_id)
  values (caller, household) on conflict (sponsor_id) do nothing;
  if not exists (select 1 from butterthumb_private.household_subscriptions where sponsor_id = caller and household_id = household) then
    raise exception using errcode = '23505', message = 'This subscription already supports another household.';
  end if;
end;
$$;

create function butterthumb_private.paid_access(actor uuid, household uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from butterthumb_private.entitlement_snapshots
    where user_id = actor and ((plus_active and (plus_until is null or plus_until > now()))
      or (household_active and (household_until is null or household_until > now())))
  ) or exists (
    select 1 from butterthumb_private.household_subscriptions s
    join butterthumb_private.entitlement_snapshots e on e.user_id = s.sponsor_id
    join public.household_members m on m.household_id = s.household_id and m.user_id = s.sponsor_id and m.role = 'owner'
    where s.household_id = household and e.household_active and (e.household_until is null or e.household_until > now())
  );
$$;

create function public.reserve_ai_request(actor uuid, household uuid, operation text, model_name text, dish uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  settings butterthumb_private.ai_settings;
  rates butterthumb_private.ai_model_rates;
  paid boolean;
  reservation uuid;
  threshold integer;
  window_start timestamptz;
begin
  perform butterthumb_private.assert_actor_membership(actor, household);
  -- Serialize reservations for one user's allowance across concurrent devices.
  perform pg_advisory_xact_lock(hashtextextended('butterthumb-ai:' || actor::text, 0));
  select * into strict settings from butterthumb_private.ai_settings where singleton;
  if not settings.enabled then raise exception using errcode = 'PT503', message = 'AI requests are disabled.'; end if;
  paid := butterthumb_private.paid_access(actor, household);

  if operation = 'living_recipe' then
    if not exists (select 1 from public.dishes where id = dish and household_id = household) then
      raise exception using errcode = '42501', message = 'Recipe unavailable.';
    end if;
    if not paid and (
      dish not in (select v.dish_id from public.recipe_versions v
        where v.household_id = household and v.number = 1 order by v.created_at, v.dish_id limit 3)
      or (
        not exists (select 1 from butterthumb_private.ai_requests r
          where r.user_id = actor and r.feature = operation and r.dish_id = dish)
        and (select count(distinct r.dish_id) from butterthumb_private.ai_requests r
          where r.user_id = actor and r.feature = operation) >= 3
      )
    ) then raise exception using errcode = 'PT402', message = 'Living recipe allowance reached.'; end if;
    if model_name <> 'local-rules' then
      raise exception using errcode = '22023', message = 'Unsupported living recipe model.';
    end if;
    rates.input_usd_per_million := 0;
    rates.output_usd_per_million := 0;
  elsif operation = 'look' then
    threshold := case when paid then settings.paid_look_daily_limit else 5 end;
    window_start := case when paid then date_trunc('day', now(), 'UTC') else '-infinity'::timestamptz end;
    if threshold is null then raise exception using errcode = 'PT503', message = 'Photo allowance is not configured.'; end if;
    if (select count(*) from butterthumb_private.ai_requests
        where user_id = actor and feature = operation and created_at >= window_start
          and (outcome = 'answered' or (finished_at is null and created_at > now() - interval '5 minutes'))) >= threshold then
      raise exception using errcode = 'PT402', message = 'Photo check allowance reached.';
    end if;
    select * into rates from butterthumb_private.ai_model_rates where model = model_name;
    if not found then raise exception using errcode = 'PT503', message = 'Photo cost tracking is not configured.'; end if;
  else
    raise exception using errcode = '22023', message = 'Unsupported AI operation.';
  end if;

  insert into butterthumb_private.ai_requests(user_id, household_id, feature, dish_id, model, input_rate, output_rate)
  values (actor, household, operation, dish, model_name, rates.input_usd_per_million, rates.output_usd_per_million)
  returning id into reservation;
  return reservation;
end;
$$;

create function public.finish_ai_request(request_id uuid, result text, tokens_in integer, tokens_out integer)
returns void language sql security definer set search_path = '' as $$
  update butterthumb_private.ai_requests set outcome = result, finished_at = clock_timestamp(),
    input_tokens = tokens_in, output_tokens = tokens_out
  where id = request_id and finished_at is null and result in ('answered', 'unanswered', 'failed');
$$;

revoke all on function public.record_revenuecat_entitlements(uuid, boolean, timestamptz, boolean, timestamptz, timestamptz),
  public.link_household_subscription(uuid), public.reserve_ai_request(uuid, uuid, text, text, uuid),
  public.finish_ai_request(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.record_revenuecat_entitlements(uuid, boolean, timestamptz, boolean, timestamptz, timestamptz),
  public.reserve_ai_request(uuid, uuid, text, text, uuid), public.finish_ai_request(uuid, text, integer, integer) to service_role;
grant execute on function public.link_household_subscription(uuid) to authenticated;
