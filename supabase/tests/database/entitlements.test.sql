begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(102);

-- People and households (inserted directly: these tests run as the table owner).
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000031', 'owner@example.test', now()),
  ('00000000-0000-0000-0000-000000000032', 'member@example.test', now()),
  ('00000000-0000-0000-0000-000000000033', 'outsider@example.test', now()),
  ('00000000-0000-0000-0000-000000000034', 'importer@example.test', now()),
  ('00000000-0000-0000-0000-000000000035', 'limits@example.test', now()),
  ('00000000-0000-0000-0000-000000000036', 'rates@example.test', now()),
  ('00000000-0000-0000-0000-000000000037', 'audit@example.test', now()),
  ('00000000-0000-0000-0000-000000000038', 'mixed@example.test', now()),
  ('00000000-0000-0000-0000-000000000039', 'caps@example.test', now()),
  ('00000000-0000-0000-0000-000000000040', 'plans@example.test', now()),
  ('00000000-0000-0000-0000-000000000041', 'bounds@example.test', now());

insert into public.households (id, name) values
  ('00000000-0000-0000-0000-000000000101', 'Home'),
  ('00000000-0000-0000-0000-000000000102', 'Second home'),
  ('00000000-0000-0000-0000-000000000103', 'Importer home'),
  ('00000000-0000-0000-0000-000000000104', 'Limits home'),
  ('00000000-0000-0000-0000-000000000105', 'Rates home'),
  ('00000000-0000-0000-0000-000000000106', 'Audit home'),
  ('00000000-0000-0000-0000-000000000107', 'Mixed home'),
  ('00000000-0000-0000-0000-000000000108', 'Caps home'),
  ('00000000-0000-0000-0000-000000000109', 'Plans home'),
  ('00000000-0000-0000-0000-000000000110', 'Bounds home');

insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000031', 'owner'),
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000032', 'member'),
  ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000031', 'owner'),
  ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-000000000034', 'owner'),
  ('00000000-0000-0000-0000-000000000104', '00000000-0000-0000-0000-000000000035', 'owner'),
  ('00000000-0000-0000-0000-000000000105', '00000000-0000-0000-0000-000000000036', 'owner'),
  ('00000000-0000-0000-0000-000000000106', '00000000-0000-0000-0000-000000000037', 'owner'),
  ('00000000-0000-0000-0000-000000000107', '00000000-0000-0000-0000-000000000038', 'owner'),
  ('00000000-0000-0000-0000-000000000108', '00000000-0000-0000-0000-000000000039', 'owner'),
  ('00000000-0000-0000-0000-000000000109', '00000000-0000-0000-0000-000000000040', 'owner'),
  ('00000000-0000-0000-0000-000000000110', '00000000-0000-0000-0000-000000000041', 'owner');

insert into butterthumb_private.ai_model_rates (model, input_usd_per_million, output_usd_per_million)
values ('vision-test', 1, 2);

-- ---- spending caps: configurable, fail closed, concurrent holds counted ----
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  'PT503', null, '1 new deployments have AI switched off');
select is(public.set_ai_enabled(true), true, '2 ops can switch AI on');
select lives_ok($$select public.set_ai_spend_caps(0.05, 1, 0.01)$$,
  '3 ops can configure daily, monthly and in-flight USD caps');
select public.set_plan_limit('free', 'look', 'lifetime', null);
do $$
declare
  i integer;
  successes integer := 0;
  reservation uuid;
begin
  for i in 1..6 loop
    begin
      reservation := public.reserve_ai_request('00000000-0000-0000-0000-000000000039',
        '00000000-0000-0000-0000-000000000108', 'look', 'vision-test');
      successes := successes + 1;
    exception when sqlstate 'PT402' then
      null;
    end;
  end loop;
  perform set_config('cap.successes', successes::text, true);
end;
$$;
select is(current_setting('cap.successes')::int, 5,
  '4 five reservations fit under a 0.05 daily cap with 0.01 holds');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000039',
  '00000000-0000-0000-0000-000000000108', 'look', 'vision-test')$$,
  'PT402', 'AI daily spending cap reached.', '5 the next reservation is denied by the daily spending cap');
select public.finish_ai_request((select id from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000039' and feature = 'look'
  order by created_at limit 1), 'answered', 0, 0);
select lives_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000039',
  '00000000-0000-0000-0000-000000000108', 'look', 'vision-test')$$,
  '6 recording zero actual cost frees the hold for another reservation');
do $$
declare r record;
begin
  for r in select id from butterthumb_private.ai_requests
    where user_id = '00000000-0000-0000-0000-000000000039' and feature = 'look' and finished_at is null
  loop
    perform public.finish_ai_request(r.id, 'answered', 0, 0);
  end loop;
end;
$$;
-- Zero-cost local rules are not blocked by a provider spending cap.
select public.create_recipe('00000000-0000-0000-0000-000000000039',
  '00000000-0000-0000-0000-000000000108', 'Caps dish', 2, 10,
  '[{"id":"i1","name":"Bread","quantity":1,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Toast it."}]'::jsonb, null, null);
select public.set_ai_spend_caps(0, 0, 0);
select set_config('cap.dish', (select id::text from public.dishes where name = 'Caps dish'), true);
select lives_ok(format($$select set_config('cap.costless', public.reserve_ai_request(%L, %L, 'living_recipe', 'local-rules', %L::uuid)::text, true)$$,
  '00000000-0000-0000-0000-000000000039', '00000000-0000-0000-0000-000000000108', current_setting('cap.dish')),
  '7 zero-cost local rules still run when the provider spend cap is zero');
select public.finish_ai_request(current_setting('cap.costless')::uuid, 'answered', 0, 0);
-- Monthly cap independent of the daily cap.
select public.set_ai_spend_caps(100, 0.01, 0.01);
select set_config('cap.monthly', public.reserve_ai_request('00000000-0000-0000-0000-000000000039',
  '00000000-0000-0000-0000-000000000108', 'look', 'vision-test')::text, true);
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000039',
  '00000000-0000-0000-0000-000000000108', 'look', 'vision-test')$$,
  'PT402', 'AI monthly spending cap reached.', '8 the next reservation is denied by the monthly spending cap');
select public.finish_ai_request(current_setting('cap.monthly')::uuid, 'answered', 0, 0);
select public.set_ai_spend_caps(100, 1000, 0.01);
select public.set_plan_limit('free', 'look', 'lifetime', 5);

-- ---- a phone cannot reach around the server ----
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000031', true);
set local role authenticated;
select throws_ok($$select public.reserve_ai_request(auth.uid(), '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  '42501', null, '9 an authenticated client cannot reserve AI requests itself');
select throws_ok($$select public.set_ai_enabled(true)$$,
  '42501', null, '10 an authenticated client cannot flip the AI switch');
select throws_ok($$select public.set_ai_spend_caps(100, 1000, 0.01)$$,
  '42501', null, '11 an authenticated client cannot change spending caps');
select throws_ok($$insert into butterthumb_private.ai_requests(user_id, household_id, feature, model, input_rate, output_rate)
  values (auth.uid(), '00000000-0000-0000-0000-000000000101', 'look', 'vision-test', 0, 0)$$,
  '42501', null, '12 an authenticated client cannot write AI usage rows');
select throws_ok($$select * from butterthumb_private.plan_limits$$,
  '42501', null, '13 an authenticated client cannot read or change plan limits');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->>'plan', 'free',
  '14 a member reads the household plan');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->>'aiEnabled', 'true',
  '15 the plan view shows whether AI is on');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->'limits'->'look'->>'allowance', '5',
  '16 the plan view shows the free Look allowance');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->'limits'->'look'->>'used', '0',
  '17 the plan view starts with no used attempts');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000033', true);
set local role authenticated;
select throws_ok($$select public.household_plan('00000000-0000-0000-0000-000000000101')$$,
  '42501', null, '18 an outsider cannot read another household plan');
reset role;

-- ---- reserved requests are valid only for real households, features and priced models ----
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000033',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  '42501', null, '19 a non-member cannot reserve AI for a household');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'translate', 'vision-test')$$,
  '22023', null, '20 an unknown AI feature is rejected');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'look', 'unpriced-model')$$,
  'PT503', null, '21 an unpriced model fails closed');
select throws_ok($$select public.set_ai_spend_caps(-1, 100, 0.01)$$,
  '22023', null, '22 a negative spending cap is rejected');

-- ---- security regression: unanswered and failed provider calls consume the allowance ----
do $$
declare
  i integer;
  successes integer := 0;
  reservation uuid;
begin
  for i in 1..20 loop
    begin
      reservation := public.reserve_ai_request('00000000-0000-0000-0000-000000000037',
        '00000000-0000-0000-0000-000000000106', 'look', 'vision-test');
      perform public.finish_ai_request(reservation, 'unanswered', 100, 0);
      successes := successes + 1;
    exception when sqlstate 'PT402' then
      null;
    end;
  end loop;
  perform set_config('audit.successes', successes::text, true);
end;
$$;
select is(current_setting('audit.successes')::int, 5,
  '23 twenty unanswered attempts stop at the five free Look checks');
select is((select count(*) from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000037' and outcome = 'unanswered'), 5::bigint,
  '24 twenty unanswered attempts produced exactly five provider calls');
select is((select cost_usd from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000037' limit 1),
  0.0001::numeric, '25 each unanswered answer still records its provider cost');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000037',
  '00000000-0000-0000-0000-000000000106', 'look', 'vision-test')$$,
  'PT402', null, '26 the sixth free Look attempt is denied after unanswered calls');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000037', true);
set local role authenticated;
select is(public.household_plan('00000000-0000-0000-0000-000000000106')->'limits'->'look'->>'used', '5',
  '27 the plan view reports unanswered attempts as used');
reset role;

-- Failed and stale unfinished attempts also count, and unknown usage stays visible.
select set_config('mix.failed', public.reserve_ai_request('00000000-0000-0000-0000-000000000038',
  '00000000-0000-0000-0000-000000000107', 'look', 'vision-test')::text, true);
select public.finish_ai_request(current_setting('mix.failed')::uuid, 'failed', null, null);
insert into butterthumb_private.ai_requests (user_id, household_id, feature, model, input_rate, output_rate, created_at)
values ('00000000-0000-0000-0000-000000000038', '00000000-0000-0000-0000-000000000107',
  'look', 'vision-test', 1, 2, now() - interval '10 minutes');
do $$
declare i integer;
begin
  for i in 1..3 loop
    perform public.finish_ai_request(public.reserve_ai_request('00000000-0000-0000-0000-000000000038',
      '00000000-0000-0000-0000-000000000107', 'look', 'vision-test'), 'answered', 1, 1);
  end loop;
end;
$$;
select is((select count(*) from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000038'), 5::bigint,
  '28 a failed call and a stale unfinished reservation both use the allowance');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000038',
  '00000000-0000-0000-0000-000000000107', 'look', 'vision-test')$$,
  'PT402', null, '29 the sixth attempt is denied after failed and stale calls');
select is((select cost_usd from butterthumb_private.ai_requests
  where id = current_setting('mix.failed')::uuid), null::numeric,
  '30 an unknown-usage failure keeps cost null instead of pretending it was free');

-- ---- RevenueCat snapshots: newer wins, duplicates do nothing, expired means free ----
do $$
declare i integer;
begin
  for i in 1..5 loop
    perform public.finish_ai_request(public.reserve_ai_request('00000000-0000-0000-0000-000000000040',
      '00000000-0000-0000-0000-000000000109', 'look', 'vision-test'), 'answered', 1, 1);
  end loop;
end;
$$;
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000040',
  '00000000-0000-0000-0000-000000000109', 'look', 'vision-test')$$,
  'PT402', null, '31 the free Look allowance still stops at five');
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000040',
  true, now() + interval '1 day', false, null, now());
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000040', true);
set local role authenticated;
select is(public.household_plan('00000000-0000-0000-0000-000000000109')->>'plan', 'plus',
  '32 the plan view reports plus after an active snapshot');
select is(public.household_plan('00000000-0000-0000-0000-000000000109')->'limits'->'look'->>'allowance', '10',
  '33 the plan view reports the plus Look allowance');
select throws_ok($$select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000040',
  true, now() + interval '1 day', false, null, now())$$,
  '42501', null, '34 an authenticated client cannot record RevenueCat entitlements');
reset role;
select lives_ok($$select set_config('plus.sixth', public.reserve_ai_request('00000000-0000-0000-0000-000000000040',
  '00000000-0000-0000-0000-000000000109', 'look', 'vision-test')::text, true)$$,
  '35 an active Plus subscriber continues past the free allowance');
select public.finish_ai_request(current_setting('plus.sixth')::uuid, 'answered', 1, 1);
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000040',
  false, null, false, null, now() - interval '1 hour');
select is(public.household_plan('00000000-0000-0000-0000-000000000109')->>'plan', 'plus',
  '36 an older RevenueCat snapshot cannot overwrite a newer one');
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000040',
  false, null, false, null, now());
select is(public.household_plan('00000000-0000-0000-0000-000000000109')->>'plan', 'plus',
  '37 a repeated snapshot at the same time is ignored');
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000040',
  true, now() - interval '1 minute', false, null, now() + interval '1 minute');
select is(public.household_plan('00000000-0000-0000-0000-000000000109')->>'plan', 'free',
  '38 an expired subscription is free again');
select is(public.household_plan('00000000-0000-0000-0000-000000000109')->>'plusUntil', null,
  '39 the plan view stops showing an expired paid date');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000040',
  '00000000-0000-0000-0000-000000000109', 'look', 'vision-test')$$,
  'PT402', null, '40 expired paid access cannot bypass the free limit');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000040', true);
set local role authenticated;
select is(public.household_plan('00000000-0000-0000-0000-000000000109')->'limits'->'look'->>'used', '6',
  '41 the plan view reports all six attempts from the free and plus periods');
reset role;

-- ---- one Household subscription covers every member, but supports only one household ----
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000031',
  false, null, true, now() + interval '2 minutes', now() + interval '5 minutes');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000031', true);
set local role authenticated;
select lives_ok($$select public.link_household_subscription('00000000-0000-0000-0000-000000000101')$$,
  '42 the owner links an active Household subscription to a household');
select throws_ok($$select public.link_household_subscription('00000000-0000-0000-0000-000000000102')$$,
  '23505', null, '43 one Household subscription cannot support a second household');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000032', true);
set local role authenticated;
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->>'plan', 'plus',
  '44 an invited member is covered by the linked Household subscription');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000033', true);
set local role authenticated;
select throws_ok($$select public.link_household_subscription('00000000-0000-0000-0000-000000000101')$$,
  '42501', null, '45 a non-owner cannot link a Household subscription');
reset role;
do $$
declare i integer;
begin
  for i in 1..6 loop
    perform public.finish_ai_request(public.reserve_ai_request('00000000-0000-0000-0000-000000000032',
      '00000000-0000-0000-0000-000000000101', 'look', 'vision-test'), 'answered', 1, 1);
  end loop;
end;
$$;
select is((select count(*) from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000032' and outcome = 'answered'), 6::bigint,
  '46 a member covered by the Household plan passes the free allowance');
select set_config('test.member', public.reserve_ai_request('00000000-0000-0000-0000-000000000032',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')::text, true);
select public.finish_ai_request(current_setting('test.member')::uuid, 'answered', 100, 10);
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('test.member')::uuid),
  0.00012::numeric, '47 cost per request is tokens times the configured rates');
do $$
declare i integer;
begin
  for i in 1..3 loop
    perform public.finish_ai_request(public.reserve_ai_request('00000000-0000-0000-0000-000000000032',
      '00000000-0000-0000-0000-000000000101', 'look', 'vision-test'), 'answered', 1, 1);
  end loop;
end;
$$;
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000032',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  'PT402', null, '48 plus Look stops at the daily allowance');
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000031',
  false, null, false, null, now() + interval '10 minutes');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000032', true);
set local role authenticated;
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->>'plan', 'free',
  '49 an expired Household subscription returns the member to free');
reset role;
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000032',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  'PT402', null, '50 an expired Household subscription cannot bypass the free limit');

-- ---- import: monthly free allowance and cost ----
do $$
declare
  request_id uuid;
begin
  insert into butterthumb_private.ai_requests (user_id, household_id, feature, model, input_rate, output_rate,
    created_at, finished_at, outcome)
  values ('00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103', 'import',
    'vision-test', 1, 2, date_trunc('month', now(), 'UTC') - interval '2 days',
    date_trunc('month', now(), 'UTC') - interval '2 days', 'answered');
  request_id := public.reserve_ai_request('00000000-0000-0000-0000-000000000034',
    '00000000-0000-0000-0000-000000000103', 'import', 'vision-test');
  perform public.finish_ai_request(request_id, 'answered', 10, 5);
  perform set_config('test.import', request_id::text, true);
  for i in 1..4 loop
    request_id := public.reserve_ai_request('00000000-0000-0000-0000-000000000034',
      '00000000-0000-0000-0000-000000000103', 'import', 'vision-test');
    perform public.finish_ai_request(request_id, 'failed', null, null);
  end loop;
end;
$$;
select is((select count(*) from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000034' and feature = 'import'
    and created_at >= date_trunc('month', now(), 'UTC')), 5::bigint,
  '51 a failed photo import consumes the monthly allowance too');
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('test.import')::uuid),
  0.00002::numeric, '52 photo import records the vision provider cost');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000034',
  '00000000-0000-0000-0000-000000000103', 'import', 'vision-test')$$,
  'PT402', null, '53 the sixth free import this month is denied and last month is not counted');

-- ---- living recipes: free on the first three dishes, unlimited on plus ----
select public.create_recipe('00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103',
  'Dish one', 2, 10, '[{"id":"i1","name":"Bread","quantity":1,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Toast it."}]'::jsonb, null, null);
select public.create_recipe('00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103',
  'Dish two', 2, 10, '[{"id":"i1","name":"Bread","quantity":1,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Toast it."}]'::jsonb, null, null);
select public.create_recipe('00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103',
  'Dish three', 2, 10, '[{"id":"i1","name":"Bread","quantity":1,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Toast it."}]'::jsonb, null, null);
select public.create_recipe('00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103',
  'Dish four', 2, 10, '[{"id":"i1","name":"Bread","quantity":1,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Toast it."}]'::jsonb, null, null);
update public.recipe_versions rv set created_at = case d.name
    when 'Dish one' then timestamptz '2026-01-01 00:00:00+00'
    when 'Dish two' then timestamptz '2026-01-02 00:00:00+00'
    when 'Dish three' then timestamptz '2026-01-03 00:00:00+00'
    else timestamptz '2026-01-04 00:00:00+00' end
  from public.dishes d
  where d.id = rv.dish_id and d.household_id = '00000000-0000-0000-0000-000000000103';
select set_config('test.d1', (select id::text from public.dishes where name = 'Dish one'), true);
select set_config('test.d4', (select id::text from public.dishes where name = 'Dish four'), true);
select throws_ok(format($$select public.reserve_ai_request(%L, %L, 'living_recipe', 'vision-test', %L::uuid)$$,
  '00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103', current_setting('test.d1')),
  '22023', null, '54 living recipes only run on the local rules model');
select lives_ok(format($$select set_config('test.lr', public.reserve_ai_request(%L, %L, 'living_recipe', 'local-rules', %L::uuid)::text, true)$$,
  '00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103', current_setting('test.d1')),
  '55 a free household drafts living recipes');
do $$
declare
  pending uuid;
begin
  pending := current_setting('test.lr')::uuid;
  perform public.finish_ai_request(pending, 'answered', 0, 0);
  perform public.finish_ai_request(public.reserve_ai_request('00000000-0000-0000-0000-000000000034',
    '00000000-0000-0000-0000-000000000103', 'living_recipe', 'local-rules',
    (select id from public.dishes where name = 'Dish two')), 'answered', 0, 0);
  perform public.finish_ai_request(public.reserve_ai_request('00000000-0000-0000-0000-000000000034',
    '00000000-0000-0000-0000-000000000103', 'living_recipe', 'local-rules',
    (select id from public.dishes where name = 'Dish three')), 'answered', 0, 0);
end;
$$;
select throws_ok(format($$select public.reserve_ai_request(%L, %L, 'living_recipe', 'local-rules', %L::uuid)$$,
  '00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103', current_setting('test.d4')),
  'PT402', null, '56 the fourth dish is outside the free living recipe allowance');
select is((select cost_usd from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000034' and feature = 'living_recipe' limit 1),
  0::numeric, '57 local living recipe rules log zero provider cost');
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000034',
  true, now() + interval '1 day', false, null, now() + interval '3 minutes');
select lives_ok(format($$select public.reserve_ai_request(%L, %L, 'living_recipe', 'local-rules', %L::uuid)$$,
  '00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103', current_setting('test.d4')),
  '58 plus has no living recipe dish limit');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000034', true);
set local role authenticated;
select is(public.household_plan('00000000-0000-0000-0000-000000000103')->'limits'->'living_recipe'->'allowance',
  'null'::jsonb, '59 the plan view shows an unlimited allowance as null');
select is(public.household_plan('00000000-0000-0000-0000-000000000103')->'limits'->'import'->>'allowance', '100',
  '60 the plan view switches to the plus import allowance');
reset role;

-- ---- plan limits are configuration an operator controls ----
select public.set_plan_limit('free', 'import', 'month', 1);
select lives_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000035',
  '00000000-0000-0000-0000-000000000104', 'import', 'vision-test')$$,
  '61 a changed allowance takes effect on the next request');
do $$
begin
  perform public.finish_ai_request((select id from butterthumb_private.ai_requests
    where user_id = '00000000-0000-0000-0000-000000000035' and feature = 'import' and finished_at is null),
    'answered', 1, 1);
end;
$$;
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000035',
  '00000000-0000-0000-0000-000000000104', 'import', 'vision-test')$$,
  'PT402', null, '62 the lowered allowance is enforced server side');
select throws_ok($$select public.set_plan_limit('free', 'import', 'month', 0)$$,
  '22023', null, '63 an invalid allowance is rejected');
select throws_ok($$select public.set_ai_model_rate('vision-test', -1, 2)$$,
  '22023', null, '64 a negative model rate is rejected');

-- ---- rates, cost reporting and validation of recorded outcomes ----
select public.set_ai_model_rate('vision-test', 2, 4);
select set_config('test.rated', public.reserve_ai_request('00000000-0000-0000-0000-000000000036',
  '00000000-0000-0000-0000-000000000105', 'look', 'vision-test')::text, true);
select public.finish_ai_request(current_setting('test.rated')::uuid, 'answered', 100, 10);
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('test.rated')::uuid),
  0.00024::numeric, '65 a changed model rate applies to the next recorded cost');
select is((select (entry->>'cost_usd')::numeric from jsonb_array_elements(public.ai_cost_summary('-infinity', 'infinity')) entry
    where entry->>'feature' = 'look' and entry->>'model' = 'vision-test'),
  (select coalesce(sum(cost_usd), 0) from butterthumb_private.ai_requests
    where feature = 'look' and model = 'vision-test'),
  '66 the cost summary matches the recorded look requests');
select ok(jsonb_array_length(public.ai_cost_summary('-infinity', 'infinity')) >= 3,
  '67 the cost summary groups by feature and model');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000036', true);
set local role authenticated;
select throws_ok($$select public.ai_cost_summary('-infinity', 'infinity')$$,
  '42501', null, '68 the cost summary is server side only');
reset role;
select throws_ok(format($$select public.finish_ai_request(%L::uuid, %L, 1, 1)$$,
    current_setting('test.rated'), 'maybe'), '22023', null, '69 an unknown outcome is rejected');
select throws_ok($$select public.finish_ai_request(gen_random_uuid(), 'answered', -1, 0)$$,
  '22023', null, '70 negative token counts are rejected');
select throws_ok($$select public.finish_ai_request(gen_random_uuid(), 'answered', 1, 1)$$,
  '42501', null, '71 finishing an unknown request is rejected');
select public.set_ai_model_rate('unknown-test', 1, 1);
select set_config('test.unknown', public.reserve_ai_request('00000000-0000-0000-0000-000000000036',
  '00000000-0000-0000-0000-000000000105', 'look', 'unknown-test')::text, true);
select public.finish_ai_request(current_setting('test.unknown')::uuid, 'failed', null, null);
select is((select entry->>'unknown_usage' from jsonb_array_elements(public.ai_cost_summary('-infinity', 'infinity')) entry
    where entry->>'feature' = 'look' and entry->>'model' = 'unknown-test'), '1',
  '72 the cost summary shows a failed call whose provider usage is unknown');
select is((select (entry->>'held_usd')::numeric from jsonb_array_elements(public.ai_cost_summary('-infinity', 'infinity')) entry
    where entry->>'feature' = 'look' and entry->>'model' = 'unknown-test'),
  (select request_hold_usd from butterthumb_private.ai_settings where singleton),
  '73 unknown usage stays visible as held USD exposure');

-- ---- the off switch stops new requests but still records what was already running ----
select set_config('test.run', public.reserve_ai_request('00000000-0000-0000-0000-000000000036',
  '00000000-0000-0000-0000-000000000105', 'look', 'vision-test')::text, true);
select is(public.set_ai_enabled(false), false, '74 ops can switch AI off');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000036',
  '00000000-0000-0000-0000-000000000105', 'look', 'vision-test')$$,
  'PT503', null, '75 no new AI request is reserved while the switch is off');
select lives_ok(format('select public.finish_ai_request(%L::uuid, %L, 1, 1)', current_setting('test.run'), 'answered'),
  '76 an in-flight request can still be finished while the switch is off');
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('test.run')::uuid),
  0.000006::numeric, '77 the in-flight request still records its cost');

-- ---- final metering audit: conservative holds, stale reservations and global multi-account caps ----
delete from butterthumb_private.ai_spend_ledger;
delete from butterthumb_private.ai_requests;
select public.set_ai_enabled(true);
select public.set_ai_spend_caps(100, 1000, 0.01);
select public.set_plan_limit('free', 'look', 'lifetime', null);
select public.set_plan_limit('free', 'import', 'month', 5);
select public.set_ai_model_rate('vision-test', 1, 2);
select public.set_ai_request_bounds(4096, 256, 8192, 16384, 2);
select set_config('audit.import_hold', public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'import', 'vision-test')::text, true);
select is((select reserved_usd from butterthumb_private.ai_requests where id = current_setting('audit.import_hold')::uuid),
  0.08192::numeric, '78 default import hold covers image input, max output and two provider attempts');
select public.finish_ai_request(current_setting('audit.import_hold')::uuid, 'answered', 0, 0);
select lives_ok($$select public.set_ai_request_bounds(100000, 10000, 8192, 16384, 3)$$,
  '79 ops can configure token bounds and provider retry attempts');
select public.set_ai_model_rate('bound-test', 1, 2);
select set_config('audit.bound', public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'bound-test')::text, true);
select is((select reserved_usd from butterthumb_private.ai_requests where id = current_setting('audit.bound')::uuid),
  0.36::numeric, '80 look hold uses max input, max output and three provider attempts');
select public.finish_ai_request(current_setting('audit.bound')::uuid, 'failed', null, null);
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('audit.bound')::uuid),
  null::numeric, '81 unknown usage still records null cost');
select is((select (entry->>'held_usd')::numeric from jsonb_array_elements(public.ai_cost_summary('-infinity', 'infinity')) entry
    where entry->>'feature' = 'look' and entry->>'model' = 'bound-test'), 0.36::numeric,
  '82 unknown token usage keeps the full conservative hold in cost exposure');
select throws_ok($$select public.set_ai_request_bounds(0, 256, 8192, 16384, 2)$$,
  '22023', null, '83 non-positive token bounds are rejected');
select throws_ok($$select public.set_ai_request_bounds(4096, 256, 8192, 16384, 0)$$,
  '22023', null, '84 zero provider attempts are rejected');
set local role authenticated;
select throws_ok($$select public.set_ai_request_bounds(4096, 256, 8192, 16384, 2)$$,
  '42501', null, '85 an authenticated client cannot change request bounds');
reset role;
select public.set_ai_request_bounds(4096, 256, 8192, 16384, 2);
delete from butterthumb_private.ai_spend_ledger;
delete from butterthumb_private.ai_requests;
insert into butterthumb_private.ai_requests(
  user_id, household_id, feature, model, input_rate, output_rate, reserved_usd, created_at
) values (
  '00000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-000000000110',
  'look', 'vision-test', 1, 2, 0.04, now() - interval '1 day'
);
select public.set_ai_spend_caps(0.05, 1000, 0.01);
select set_config('audit.stale', public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'vision-test')::text, true);
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'vision-test')$$,
  'PT402', 'AI daily spending cap reached.',
  '86 a stale unfinished reservation from an earlier day still holds the daily cap');
delete from butterthumb_private.ai_spend_ledger;
delete from butterthumb_private.ai_requests;
insert into butterthumb_private.ai_requests(
  user_id, household_id, feature, model, input_rate, output_rate, input_tokens, output_tokens,
  outcome, created_at, finished_at
) values (
  '00000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-000000000110',
  'look', 'vision-test', 1, 2, 40000, 0, 'answered', now() - interval '1 day', now()
);
select public.set_ai_spend_caps(0.05, 1000, 0.01);
select lives_ok(format($$select set_config('audit.boundary', public.reserve_ai_request(%L, %L, 'look', 'vision-test')::text, true)$$,
  '00000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-000000000110'),
  '87 a cost completed after midnight counts against the new day cap');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'vision-test')$$,
  'PT402', 'AI daily spending cap reached.',
  '88 a cost from yesterday that finished today blocks a second same-day hold');
delete from butterthumb_private.ai_spend_ledger;
delete from butterthumb_private.ai_requests;
select public.set_ai_spend_caps(0.01, 1000, 0.01);
select lives_ok($$select set_config('audit.global', public.reserve_ai_request('00000000-0000-0000-0000-000000000039',
  '00000000-0000-0000-0000-000000000108', 'look', 'vision-test')::text, true)$$,
  '89 the first account takes the remaining global daily cap');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'vision-test')$$,
  'PT402', 'AI daily spending cap reached.',
  '90 a second account cannot bypass the consumed global cap');

-- ---- financial ledger survives account deletion; provider limits are stored with the request ----
delete from butterthumb_private.ai_spend_ledger;
delete from butterthumb_private.ai_requests;
select public.set_ai_enabled(true);
select public.set_ai_model_rate('vision-test', 1, 2);
select public.set_ai_request_bounds(4096, 256, 8192, 16384, 2);
select public.set_ai_spend_caps(100, 1000, 0.01);
select public.set_plan_limit('free', 'look', 'lifetime', null);
select set_config('audit.ledger', public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'vision-test')::text, true);
select public.finish_ai_request(current_setting('audit.ledger')::uuid, 'answered', 100000, 0);
select is((select cost_usd from butterthumb_private.ai_spend_ledger
  where request_id = current_setting('audit.ledger')::uuid), 0.1::numeric,
  '91 the anonymized ledger records the completed provider cost');
delete from butterthumb_private.ai_requests where id = current_setting('audit.ledger')::uuid;
select is((select count(*) from butterthumb_private.ai_spend_ledger
  where request_id = current_setting('audit.ledger')::uuid), 1::bigint,
  '92 the financial ledger row survives deletion of the user-owned request row');
select is((select (entry->>'cost_usd')::numeric from jsonb_array_elements(public.ai_cost_summary('-infinity', 'infinity')) entry
    where entry->>'feature' = 'look' and entry->>'model' = 'vision-test'), 0.1::numeric,
  '93 cost history still reports deleted users spend from the ledger');
select public.set_ai_spend_caps(0.1, 1000, 0.01);
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'vision-test')$$,
  'PT402', 'AI daily spending cap reached.',
  '94 deleted-user spend still consumes the global daily cap');
delete from butterthumb_private.ai_spend_ledger;
delete from butterthumb_private.ai_requests;
select public.set_ai_spend_caps(0.05, 1000, 0.01);
select set_config('audit.pending', public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'vision-test')::text, true);
delete from butterthumb_private.ai_requests where id = current_setting('audit.pending')::uuid;
select public.set_ai_spend_caps(0.01, 1000, 0.01);
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'vision-test')$$,
  'PT402', 'AI daily spending cap reached.',
  '95 a deleted pending reservation still holds the global cap from the ledger');
select public.finish_ai_request(current_setting('audit.pending')::uuid, 'answered', 50000, 0);
select is((select cost_usd from butterthumb_private.ai_spend_ledger
  where request_id = current_setting('audit.pending')::uuid), 0.05::numeric,
  '96 finishing a deleted-account reservation records its cost in the ledger');
delete from butterthumb_private.ai_spend_ledger;
delete from butterthumb_private.ai_requests;
select public.set_ai_spend_caps(100, 1000, 0.01);
select set_config('audit.limits', public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'vision-test')::text, true);
select is(public.ai_request_limits(current_setting('audit.limits')::uuid),
  jsonb_build_object('requestId', current_setting('audit.limits')::uuid, 'operation', 'look',
    'model', 'vision-test', 'maxInputTokens', 4096, 'maxOutputTokens', 256, 'maxAttempts', 2),
  '97 provider calls can read the stored request bounds');
set local role authenticated;
select throws_ok($$select public.ai_request_limits(gen_random_uuid())$$,
  '42501', null, '98 an authenticated client cannot read provider request bounds');
reset role;
select throws_ok($$select public.set_ai_request_bounds(2048, 256, 8192, 16384, 2)$$,
  '22023', null, '99 input token bounds must cover the Look request shape');
select throws_ok($$select public.set_ai_request_bounds(4096, 256, 4096, 16384, 2)$$,
  '22023', null, '100 input token bounds must cover the import request shape');
select public.set_ai_request_bounds(4096, 333, 8192, 16384, 3);
select set_config('audit.custom', public.reserve_ai_request('00000000-0000-0000-0000-000000000041',
  '00000000-0000-0000-0000-000000000110', 'look', 'vision-test')::text, true);
select is(public.ai_request_limits(current_setting('audit.custom')::uuid),
  jsonb_build_object('requestId', current_setting('audit.custom')::uuid, 'operation', 'look',
    'model', 'vision-test', 'maxInputTokens', 4096, 'maxOutputTokens', 333, 'maxAttempts', 3),
  '101 custom bounds are stored and returned for the actual provider call');
select is((select count(*) from information_schema.columns
  where table_schema = 'butterthumb_private' and table_name = 'ai_spend_ledger'
    and column_name in ('user_id', 'household_id', 'dish_id')), 0::bigint,
  '102 the financial ledger stores no user, household or dish identifiers');

select * from finish();
rollback;
