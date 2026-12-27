begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(21);

create function pg_temp.legacy_daily() returns numeric language sql as $$
  select coalesce(sum(coalesce(r.cost_usd, r.reserved_usd)), 0)
  from butterthumb_private.ai_spend_ledger r
  where r.finished_at is null
     or r.created_at >= date_trunc('day', now(), 'UTC')
     or r.finished_at >= date_trunc('day', now(), 'UTC')
$$;
create function pg_temp.legacy_monthly() returns numeric language sql as $$
  select coalesce(sum(coalesce(r.cost_usd, r.reserved_usd)), 0)
  from butterthumb_private.ai_spend_ledger r
  where r.finished_at is null
     or r.created_at >= date_trunc('month', now(), 'UTC')
     or r.finished_at >= date_trunc('month', now(), 'UTC')
$$;
create function pg_temp.legacy_open() returns numeric language sql as $$
  select coalesce(sum(r.reserved_usd), 0)
  from butterthumb_private.ai_spend_ledger r
  where r.finished_at is null
$$;
create function pg_temp.state_daily() returns numeric language sql as $$
  select s.open_holds_usd + s.day_finished_usd from butterthumb_private.ai_spend_state s where s.singleton
$$;
create function pg_temp.state_monthly() returns numeric language sql as $$
  select s.open_holds_usd + s.month_finished_usd from butterthumb_private.ai_spend_state s where s.singleton
$$;
create function pg_temp.state_open() returns numeric language sql as $$
  select s.open_holds_usd from butterthumb_private.ai_spend_state s where s.singleton
$$;

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000651', 'counter-owner@example.test', now());
insert into public.households (id, name) values
  ('00000000-0000-0000-0000-000000000661', 'Counter home');
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000000661', '00000000-0000-0000-0000-000000000651', 'owner');
insert into butterthumb_private.ai_model_rates (model, input_usd_per_million, output_usd_per_million)
values ('counter-test', 1, 2);
update butterthumb_private.ai_settings
set enabled = true, daily_spend_cap_usd = 100, monthly_spend_cap_usd = 1000,
    request_hold_usd = 0.01, max_provider_attempts = 2
where singleton;
update butterthumb_private.plan_limits set allowance = null
where plan = 'free' and feature = 'look';

select set_config('counter.first', public.reserve_ai_request(
  '00000000-0000-0000-0000-000000000651',
  '00000000-0000-0000-0000-000000000661', 'look', 'counter-test')::text, true);
select is(pg_temp.state_daily(), pg_temp.legacy_daily(),
  '1 daily counter matches the ledger sum after a reservation');
select is(pg_temp.state_monthly(), pg_temp.legacy_monthly(),
  '2 monthly counter matches the ledger sum after a reservation');
select is(pg_temp.state_open(), pg_temp.legacy_open(),
  '3 open-hold counter matches unfinished ledger holds');

select public.finish_ai_request(current_setting('counter.first')::uuid, 'answered', 100, 2);
select is(pg_temp.state_daily(), pg_temp.legacy_daily(),
  '4 daily counter matches after a priced completion');
select is(pg_temp.state_monthly(), pg_temp.legacy_monthly(),
  '5 monthly counter matches after a priced completion');
select is(pg_temp.state_open(), 0::numeric,
  '6 completion moves the hold out of open holds');

select set_config('counter.unknown', public.reserve_ai_request(
  '00000000-0000-0000-0000-000000000651',
  '00000000-0000-0000-0000-000000000661', 'look', 'counter-test')::text, true);
select public.finish_ai_request(current_setting('counter.unknown')::uuid, 'failed', null, null);
select is(pg_temp.state_daily(), pg_temp.legacy_daily(),
  '7 unknown-usage completion keeps the conservative exposure in daily counters');
select is(pg_temp.state_monthly(), pg_temp.legacy_monthly(),
  '8 unknown-usage completion keeps exposure in monthly counters');
select is(pg_temp.state_open(), 0::numeric,
  '9 unknown-usage completion no longer counts as an open hold');

-- Stale unfinished reservation from yesterday and a reservation that started yesterday but
-- finished today: both must match the legacy window semantics.
insert into butterthumb_private.ai_requests(
  user_id, household_id, feature, model, input_rate, output_rate, reserved_usd, created_at
) values (
  '00000000-0000-0000-0000-000000000651', '00000000-0000-0000-0000-000000000661',
  'look', 'counter-test', 1, 2, 0.04, now() - interval '1 day'
);
insert into butterthumb_private.ai_requests(
  user_id, household_id, feature, model, input_rate, output_rate, input_tokens, output_tokens,
  outcome, created_at, finished_at
) values (
  '00000000-0000-0000-0000-000000000651', '00000000-0000-0000-0000-000000000661',
  'look', 'counter-test', 1, 2, 40000, 0, 'answered', now() - interval '1 day', now()
);
select is(pg_temp.state_daily(), pg_temp.legacy_daily(),
  '10 daily counter matches with stale holds and a finish after midnight');
select is(pg_temp.state_monthly(), pg_temp.legacy_monthly(),
  '11 monthly counter matches with stale holds and a recent finish');
select is(pg_temp.state_open(), pg_temp.legacy_open(),
  '12 open holds match after direct request inserts');

delete from butterthumb_private.ai_spend_ledger;
select is(pg_temp.state_daily(), 0::numeric, '13 deleting the ledger resets the daily counter');
select is(pg_temp.state_monthly(), 0::numeric, '14 deleting the ledger resets the monthly counter');
select is(pg_temp.state_open(), 0::numeric, '15 deleting the ledger resets open holds');

-- Recompute/backfill helper restores counters after arbitrary component drift.
insert into butterthumb_private.ai_requests(
  user_id, household_id, feature, model, input_rate, output_rate, reserved_usd, created_at
) values (
  '00000000-0000-0000-0000-000000000651', '00000000-0000-0000-0000-000000000661',
  'look', 'counter-test', 1, 2, 0.03, now()
);
insert into butterthumb_private.ai_requests(
  user_id, household_id, feature, model, input_rate, output_rate, input_tokens, output_tokens,
  outcome, created_at, finished_at
) values (
  '00000000-0000-0000-0000-000000000651', '00000000-0000-0000-0000-000000000661',
  'look', 'counter-test', 1, 2, 25000, 0, 'answered', now(), now()
);
update butterthumb_private.ai_spend_state
set open_holds_usd = 9, day_finished_usd = 9, month_finished_usd = 9
where singleton;
select butterthumb_private.recompute_ai_spend_state(clock_timestamp());
select is(pg_temp.state_daily(), pg_temp.legacy_daily(), '16 recompute restores daily counters');
select is(pg_temp.state_monthly(), pg_temp.legacy_monthly(), '17 recompute restores monthly counters');
select is(pg_temp.state_open(), pg_temp.legacy_open(), '18 recompute restores open holds');

-- A future bucket (clock rollback simulation) is rebuilt on the next reservation instead of
-- undercounting today's spend.
select butterthumb_private.recompute_ai_spend_state(clock_timestamp() + interval '2 days');
select public.reserve_ai_request(
  '00000000-0000-0000-0000-000000000651',
  '00000000-0000-0000-0000-000000000661', 'look', 'counter-test');
select is(pg_temp.state_daily(), pg_temp.legacy_daily(),
  '19 daily counters rebuild correctly after a backwards clock bucket');
select is(pg_temp.state_monthly(), pg_temp.legacy_monthly(),
  '20 monthly counters rebuild correctly after a backwards clock bucket');
select is(pg_temp.state_open(), pg_temp.legacy_open(),
  '21 open holds match after the backwards clock rebuild');

select * from finish();
rollback;
