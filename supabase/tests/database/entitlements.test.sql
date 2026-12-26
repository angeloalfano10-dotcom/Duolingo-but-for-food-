begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(57);

-- People and households (inserted directly: these tests run as the table owner).
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000031', 'owner@example.test', now()),
  ('00000000-0000-0000-0000-000000000032', 'member@example.test', now()),
  ('00000000-0000-0000-0000-000000000033', 'outsider@example.test', now()),
  ('00000000-0000-0000-0000-000000000034', 'importer@example.test', now()),
  ('00000000-0000-0000-0000-000000000035', 'limits@example.test', now()),
  ('00000000-0000-0000-0000-000000000036', 'rates@example.test', now());

insert into public.households (id, name) values
  ('00000000-0000-0000-0000-000000000101', 'Home'),
  ('00000000-0000-0000-0000-000000000102', 'Second home'),
  ('00000000-0000-0000-0000-000000000103', 'Importer home'),
  ('00000000-0000-0000-0000-000000000104', 'Limits home'),
  ('00000000-0000-0000-0000-000000000105', 'Rates home');

insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000031', 'owner'),
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000032', 'member'),
  ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000031', 'owner'),
  ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-000000000034', 'owner'),
  ('00000000-0000-0000-0000-000000000104', '00000000-0000-0000-0000-000000000035', 'owner'),
  ('00000000-0000-0000-0000-000000000105', '00000000-0000-0000-0000-000000000036', 'owner');

insert into butterthumb_private.ai_model_rates (model, input_usd_per_million, output_usd_per_million)
values ('vision-test', 1, 2);

-- ---- the off switch fails closed ----
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  'PT503', null, '1 new deployments have AI switched off');
select is(public.set_ai_enabled(true), true, '2 ops can switch AI on');

-- ---- a phone cannot reach around the server ----
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000031', true);
set local role authenticated;
select throws_ok($$select public.reserve_ai_request(auth.uid(), '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  '42501', null, '3 an authenticated client cannot reserve AI requests itself');
select throws_ok($$select public.set_ai_enabled(true)$$,
  '42501', null, '4 an authenticated client cannot flip the AI switch');
select throws_ok($$insert into butterthumb_private.ai_requests(user_id, household_id, feature, model, input_rate, output_rate)
  values (auth.uid(), '00000000-0000-0000-0000-000000000101', 'look', 'vision-test', 0, 0)$$,
  '42501', null, '5 an authenticated client cannot write AI usage rows');
select throws_ok($$select * from butterthumb_private.plan_limits$$,
  '42501', null, '6 an authenticated client cannot read or change plan limits');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->>'plan', 'free',
  '7 a member reads the household plan');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->>'aiEnabled', 'true',
  '8 the plan view shows whether AI is on');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->'limits'->'look'->>'allowance', '5',
  '9 the plan view shows the free Look allowance');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000033', true);
set local role authenticated;
select throws_ok($$select public.household_plan('00000000-0000-0000-0000-000000000101')$$,
  '42501', null, '10 an outsider cannot read another household plan');
reset role;

-- ---- reserved requests are valid only for real households, features and priced models ----
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000033',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  '42501', null, '11 a non-member cannot reserve AI for a household');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'translate', 'vision-test')$$,
  '22023', null, '12 an unknown AI feature is rejected');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'look', 'unpriced-model')$$,
  'PT503', null, '13 an unpriced model fails closed');

-- ---- free Look: five in total, stale unfinished checks expire, cost still recorded ----
insert into butterthumb_private.ai_requests (user_id, household_id, feature, model, input_rate, output_rate, created_at)
values ('00000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000101',
  'look', 'vision-test', 1, 2, now() - interval '10 minutes');
select set_config('test.first', public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')::text, true);
select public.finish_ai_request(current_setting('test.first')::uuid, 'unanswered', 20, 5);
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('test.first')::uuid),
  0.00003::numeric, '14 an unanswered answer still records its provider cost');
select set_config('test.failed', public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')::text, true);
select lives_ok(format('select public.finish_ai_request(%L::uuid, %L, null, null)', current_setting('test.failed'), 'failed'),
  '15 a failed provider call is recorded');
select lives_ok(format('select public.finish_ai_request(%L::uuid, %L, 1, 1)', current_setting('test.first'), 'failed'),
  '16 a second finish is a harmless no-op');
select is((select outcome from butterthumb_private.ai_requests where id = current_setting('test.first')::uuid),
  'unanswered', '17 the first recorded outcome stands');

do $$
declare i integer;
begin
  for i in 1..5 loop
    perform public.finish_ai_request(public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
      '00000000-0000-0000-0000-000000000101', 'look', 'vision-test'), 'answered', 1, 1);
  end loop;
end;
$$;
select is((select count(*) from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000031' and outcome = 'answered'), 5::bigint,
  '18 only answered checks and recent unfinished ones use the free allowance');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  'PT402', null, '19 the sixth free Look check in total is denied');

-- ---- RevenueCat snapshots: newer wins, duplicates do nothing, expired means free ----
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000031', true);
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000031',
  true, now() + interval '1 day', false, null, now());
select lives_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  '20 an active Plus subscriber continues past the free allowance');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->>'plan', 'plus',
  '21 the plan view reports plus');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->'limits'->'look'->>'allowance', '10',
  '22 the plan view reports the plus Look allowance');
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000031',
  false, null, false, null, now() - interval '1 hour');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->>'plan', 'plus',
  '23 an older RevenueCat snapshot cannot overwrite a newer one');
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000031',
  false, null, false, null, now());
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->>'plan', 'plus',
  '24 a repeated snapshot at the same time is ignored');
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000031',
  true, now() - interval '1 minute', false, null, now() + interval '1 minute');
select is(public.household_plan('00000000-0000-0000-0000-000000000101')->>'plan', 'free',
  '25 an expired subscription is free again');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000031',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')$$,
  'PT402', null, '26 expired paid access cannot bypass the free limit');

-- ---- one Household subscription covers every member, but supports only one household ----
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000031',
  false, null, true, now() + interval '1 day', now() + interval '2 minutes');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000031', true);
set local role authenticated;
select lives_ok($$select public.link_household_subscription('00000000-0000-0000-0000-000000000101')$$,
  '27 the owner links an active Household subscription to a household');
select throws_ok($$select public.link_household_subscription('00000000-0000-0000-0000-000000000102')$$,
  '23505', null, '28 one Household subscription cannot support a second household');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000032', true);
set local role authenticated;
select lives_ok($$select public.household_plan('00000000-0000-0000-0000-000000000101')$$,
  '29 an invited member still reads the household plan');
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
  '30 a member covered by the Household plan passes the free allowance');
select set_config('test.member', public.reserve_ai_request('00000000-0000-0000-0000-000000000032',
  '00000000-0000-0000-0000-000000000101', 'look', 'vision-test')::text, true);
select public.finish_ai_request(current_setting('test.member')::uuid, 'answered', 100, 10);
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('test.member')::uuid),
  0.00012::numeric, '31 cost per request is tokens times the configured rates');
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
  'PT402', null, '32 plus Look stops at the daily allowance');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000033', true);
set local role authenticated;
select throws_ok($$select public.link_household_subscription('00000000-0000-0000-0000-000000000101')$$,
  '42501', null, '33 a non-owner cannot link a Household subscription');
reset role;

-- ---- import: a monthly free allowance with its own cost recording ----
do $$
declare
  i integer;
  request_id uuid;
begin
  -- An answered import from a previous month does not count towards this month.
  insert into butterthumb_private.ai_requests (user_id, household_id, feature, model, input_rate, output_rate,
    created_at, finished_at, outcome)
  values ('00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103', 'import',
    'vision-test', 1, 2, date_trunc('month', now(), 'UTC') - interval '2 days',
    date_trunc('month', now(), 'UTC') - interval '2 days', 'answered');
  for i in 1..5 loop
    request_id := public.reserve_ai_request('00000000-0000-0000-0000-000000000034',
      '00000000-0000-0000-0000-000000000103', 'import', 'vision-test');
    perform public.finish_ai_request(request_id, 'answered', 10, 5);
  end loop;
  perform set_config('test.import', request_id::text, true);
end;
$$;
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('test.import')::uuid),
  0.00002::numeric, '34 photo import records the vision provider cost');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000034',
  '00000000-0000-0000-0000-000000000103', 'import', 'vision-test')$$,
  'PT402', null, '35 the sixth free import this month is denied and last month is not counted');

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
  '22023', null, '36 living recipes only run on the local rules model');
select lives_ok(format($$select public.reserve_ai_request(%L, %L, 'living_recipe', 'local-rules', %L::uuid)$$,
  '00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103', current_setting('test.d1')),
  '37 a free household drafts living recipes');
do $$
declare
  pending uuid;
begin
  select id into pending from butterthumb_private.ai_requests
    where user_id = '00000000-0000-0000-0000-000000000034' and feature = 'living_recipe' and finished_at is null
    order by created_at desc limit 1;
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
  'PT402', null, '38 the fourth dish is outside the free living recipe allowance');
select is((select cost_usd from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000034' and feature = 'living_recipe' limit 1),
  0::numeric, '39 local living recipe rules log zero provider cost');
select public.record_revenuecat_entitlements('00000000-0000-0000-0000-000000000034',
  true, now() + interval '1 day', false, null, now() + interval '3 minutes');
select lives_ok(format($$select public.reserve_ai_request(%L, %L, 'living_recipe', 'local-rules', %L::uuid)$$,
  '00000000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000103', current_setting('test.d4')),
  '40 plus has no living recipe dish limit');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000034', true);
set local role authenticated;
select is(public.household_plan('00000000-0000-0000-0000-000000000103')->'limits'->'living_recipe'->'allowance',
  'null'::jsonb, '41 the plan view shows an unlimited allowance as null');
select is(public.household_plan('00000000-0000-0000-0000-000000000103')->'limits'->'import'->>'allowance', '100',
  '42 the plan view switches to the plus import allowance');
reset role;

-- ---- plan limits are configuration an operator controls ----
select public.set_plan_limit('free', 'import', 'month', 1);
select lives_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000035',
  '00000000-0000-0000-0000-000000000104', 'import', 'vision-test')$$,
  '43 a changed allowance takes effect on the next request');
do $$
begin
  perform public.finish_ai_request((select id from butterthumb_private.ai_requests
    where user_id = '00000000-0000-0000-0000-000000000035' and feature = 'import' and finished_at is null),
    'answered', 1, 1);
end;
$$;
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000035',
  '00000000-0000-0000-0000-000000000104', 'import', 'vision-test')$$,
  'PT402', null, '44 the lowered allowance is enforced server side');
select throws_ok($$select public.set_plan_limit('free', 'import', 'month', 0)$$,
  '22023', null, '45 an invalid allowance is rejected');
select throws_ok($$select public.set_ai_model_rate('vision-test', -1, 2)$$,
  '22023', null, '46 a negative model rate is rejected');

-- ---- rates, cost reporting and validation of recorded outcomes ----
select public.set_ai_model_rate('vision-test', 2, 4);
select set_config('test.rated', public.reserve_ai_request('00000000-0000-0000-0000-000000000036',
  '00000000-0000-0000-0000-000000000105', 'look', 'vision-test')::text, true);
select public.finish_ai_request(current_setting('test.rated')::uuid, 'answered', 100, 10);
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('test.rated')::uuid),
  0.00024::numeric, '47 a changed model rate applies to the next recorded cost');
select is((select (entry->>'cost_usd')::numeric from jsonb_array_elements(public.ai_cost_summary('-infinity', 'infinity')) entry
    where entry->>'feature' = 'look' and entry->>'model' = 'vision-test'),
  (select coalesce(sum(cost_usd), 0) from butterthumb_private.ai_requests
    where feature = 'look' and model = 'vision-test'),
  '48 the cost summary matches the recorded look requests');
select ok(jsonb_array_length(public.ai_cost_summary('-infinity', 'infinity')) >= 3,
  '49 the cost summary groups by feature and model');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000036', true);
set local role authenticated;
select throws_ok($$select public.ai_cost_summary('-infinity', 'infinity')$$,
  '42501', null, '50 the cost summary is server side only');
reset role;
select throws_ok(format($$select public.finish_ai_request(%L::uuid, %L, 1, 1)$$,
    current_setting('test.rated'), 'maybe'), '22023', null, '51 an unknown outcome is rejected');
select throws_ok($$select public.finish_ai_request(gen_random_uuid(), 'answered', -1, 0)$$,
  '22023', null, '52 negative token counts are rejected');
select throws_ok($$select public.finish_ai_request(gen_random_uuid(), 'answered', 1, 1)$$,
  '42501', null, '53 finishing an unknown request is rejected');

-- ---- the off switch stops new requests but still records what was already running ----
select set_config('test.run', public.reserve_ai_request('00000000-0000-0000-0000-000000000036',
  '00000000-0000-0000-0000-000000000105', 'look', 'vision-test')::text, true);
select is(public.set_ai_enabled(false), false, '54 ops can switch AI off');
select throws_ok($$select public.reserve_ai_request('00000000-0000-0000-0000-000000000036',
  '00000000-0000-0000-0000-000000000105', 'look', 'vision-test')$$,
  'PT503', null, '55 no new AI request is reserved while the switch is off');
select lives_ok(format('select public.finish_ai_request(%L::uuid, %L, 1, 1)', current_setting('test.run'), 'answered'),
  '56 an in-flight request can still be finished while the switch is off');
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('test.run')::uuid),
  0.000006::numeric, '57 the in-flight request still records its cost');

select * from finish();
rollback;
