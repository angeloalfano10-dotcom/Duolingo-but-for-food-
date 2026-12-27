begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(20);

-- Owner setup and AI operator configuration.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000441', 'idem-owner@example.test', now()),
  ('00000000-0000-0000-0000-000000000442', 'idem-outsider@example.test', now());
insert into public.households (id, name) values
  ('00000000-0000-0000-0000-000000000451', 'Idem home'),
  ('00000000-0000-0000-0000-000000000452', 'Second idem home');
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000000451', '00000000-0000-0000-0000-000000000441', 'owner'),
  ('00000000-0000-0000-0000-000000000452', '00000000-0000-0000-0000-000000000441', 'owner');
insert into butterthumb_private.ai_model_rates (model, input_usd_per_million, output_usd_per_million)
values ('idem-vision', 1, 2);
update butterthumb_private.ai_settings
set enabled = true,
    daily_spend_cap_usd = 100,
    monthly_spend_cap_usd = 1000,
    request_hold_usd = 0.01,
    max_provider_attempts = 2
where singleton;
update butterthumb_private.plan_limits set allowance = null
where plan = 'free' and feature = 'look';

select ok(
  public.lookup_ai_idempotency(
    '00000000-0000-0000-0000-000000000441', 'look',
    '10000000-0000-4000-8000-000000000441') is null,
  '1 an unknown mutation has no replay');

select set_config('idem.begin', public.begin_ai_request_idempotent(
  '00000000-0000-0000-0000-000000000441',
  '00000000-0000-0000-0000-000000000451',
  'look', 'idem-vision', null,
  '10000000-0000-4000-8000-000000000441')::text, true);
select ok(
  (current_setting('idem.begin')::jsonb ->> 'replay')::boolean = false
  and nullif(current_setting('idem.begin')::jsonb ->> 'requestId', '') is not null,
  '2 the first mutation claim reserves once');
select set_config('idem.request', current_setting('idem.begin')::jsonb ->> 'requestId', true);

select is(
  public.lookup_ai_idempotency(
    '00000000-0000-0000-0000-000000000441', 'look',
    '10000000-0000-4000-8000-000000000441') ->> 'pending',
  'true',
  '3 a pending mutation reports pending');

select is(
  public.begin_ai_request_idempotent(
    '00000000-0000-0000-0000-000000000441',
    '00000000-0000-0000-0000-000000000451',
    'look', 'idem-vision', null,
    '10000000-0000-4000-8000-000000000441') ->> 'pending',
  'true',
  '4 a concurrent duplicate claim is pending');

select is((
  select count(*) from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000441' and feature = 'look'
), 1::bigint, '5 a duplicate claim does not insert a second reservation');

select public.complete_ai_request_idempotent(
  current_setting('idem.request')::uuid, 'answered', 10, 2,
  '00000000-0000-0000-0000-000000000441', 'look',
  '10000000-0000-4000-8000-000000000441',
  '{"verdict":"ready","headline":"Done"}'::jsonb);

select is(
  public.lookup_ai_idempotency(
    '00000000-0000-0000-0000-000000000441', 'look',
    '10000000-0000-4000-8000-000000000441') ->> 'replay',
  'true',
  '6 a completed mutation replays');

select is(
  public.lookup_ai_idempotency(
    '00000000-0000-0000-0000-000000000441', 'look',
    '10000000-0000-4000-8000-000000000441') -> 'response' ->> 'verdict',
  'ready',
  '7 a replay returns the stored response');

select ok(
  public.begin_ai_request_idempotent(
    '00000000-0000-0000-0000-000000000441',
    '00000000-0000-0000-0000-000000000451',
    'look', 'idem-vision', null,
    '10000000-0000-4000-8000-000000000441') -> 'response' = '{"verdict":"ready","headline":"Done"}'::jsonb,
  '8 begin also replays an already-completed mutation');

select is((
  select count(*) from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000441' and feature = 'look'
), 1::bigint, '9 replay does not reserve another AI request');

select throws_ok($$select public.begin_ai_request_idempotent(
  '00000000-0000-0000-0000-000000000441',
  '00000000-0000-0000-0000-000000000452',
  'look', 'idem-vision', null,
  '10000000-0000-4000-8000-000000000441')$$,
  '22023', 'This mutation id was already used for another household.',
  '10 a mutation id cannot be reused in another household');

select set_config('idem.fail', public.begin_ai_request_idempotent(
  '00000000-0000-0000-0000-000000000441',
  '00000000-0000-0000-0000-000000000451',
  'look', 'idem-vision', null,
  '10000000-0000-4000-8000-000000000442')::text, true);
select set_config('idem.fail_request', current_setting('idem.fail')::jsonb ->> 'requestId', true);
select public.complete_ai_request_idempotent(
  current_setting('idem.fail_request')::uuid, 'failed', null, null,
  '00000000-0000-0000-0000-000000000441', 'look',
  '10000000-0000-4000-8000-000000000442', null);

select ok(
  public.lookup_ai_idempotency(
    '00000000-0000-0000-0000-000000000441', 'look',
    '10000000-0000-4000-8000-000000000442') is null,
  '11 a failed mutation has no response to replay');

select ok(
  public.begin_ai_request_idempotent(
    '00000000-0000-0000-0000-000000000441',
    '00000000-0000-0000-0000-000000000451',
    'look', 'idem-vision', null,
    '10000000-0000-4000-8000-000000000442') -> 'requestId'
    <> to_jsonb(current_setting('idem.fail_request')),
  '12 a failed mutation can be retried with a new reservation');

select throws_ok($$select public.begin_ai_request_idempotent(
  '00000000-0000-0000-0000-000000000442',
  '00000000-0000-0000-0000-000000000451',
  'look', 'idem-vision', null,
  '10000000-0000-4000-8000-000000000443')$$,
  '42501', 'Household unavailable.',
  '13 a non-member cannot claim an idempotent request');

set local role authenticated;
select throws_ok($$select public.lookup_ai_idempotency(
  '00000000-0000-0000-0000-000000000441', 'look',
  '10000000-0000-4000-8000-000000000441')$$,
  '42501', null,
  '14 clients cannot call the service-only idempotency lookup');
reset role;

-- Expired pending claims (interrupted provider/handler) can be reclaimed after the lease while
-- the interrupted reservation's budget hold remains counted in the counter state and ledger.
select set_config('idem.expired', public.begin_ai_request_idempotent(
  '00000000-0000-0000-0000-000000000441',
  '00000000-0000-0000-0000-000000000451',
  'look', 'idem-vision', null,
  '10000000-0000-4000-8000-000000000443')::text, true);
select set_config('idem.expired_request', current_setting('idem.expired')::jsonb ->> 'requestId', true);
update butterthumb_private.ai_request_idempotency
set started_at = now() - interval '5 minutes'
where user_id = '00000000-0000-0000-0000-000000000441'
  and feature = 'look' and mutation_id = '10000000-0000-4000-8000-000000000443';
select is(public.lookup_ai_idempotency(
  '00000000-0000-0000-0000-000000000441', 'look',
  '10000000-0000-4000-8000-000000000443'), null::jsonb,
  '15 an expired pending claim has no completed replay');
select set_config('idem.retry', public.begin_ai_request_idempotent(
  '00000000-0000-0000-0000-000000000441',
  '00000000-0000-0000-0000-000000000451',
  'look', 'idem-vision', null,
  '10000000-0000-4000-8000-000000000443')::text, true);
select set_config('idem.retry_request', current_setting('idem.retry')::jsonb ->> 'requestId', true);
select ok(
  (current_setting('idem.retry')::jsonb ->> 'replay')::boolean = false
  and current_setting('idem.retry_request')
    <> current_setting('idem.expired_request'),
  '16 an expired claim is reclaimed with a fresh reservation');
select is(
  (select s.open_holds_usd from butterthumb_private.ai_spend_state s where s.singleton),
  (select coalesce(sum(r.reserved_usd), 0) from butterthumb_private.ai_spend_ledger r
    where r.finished_at is null),
  '17 interrupted provider holds remain counted after claim expiry');
select throws_ok($$select public.complete_ai_request_idempotent(
  current_setting('idem.retry_request')::uuid, 'bad', null, null,
  '00000000-0000-0000-0000-000000000441', 'look',
  '10000000-0000-4000-8000-000000000443', '{}'::jsonb)$$,
  '22023', null,
  '18 an invalid metering outcome fails completion atomically');
select is(public.lookup_ai_idempotency(
  '00000000-0000-0000-0000-000000000441', 'look',
  '10000000-0000-4000-8000-000000000443') ->> 'pending', 'true',
  '19 a failed completion leaves the claim pending for a retry');
select public.complete_ai_request_idempotent(
  current_setting('idem.retry_request')::uuid, 'answered', 4, 1,
  '00000000-0000-0000-0000-000000000441', 'look',
  '10000000-0000-4000-8000-000000000443',
  '{"verdict":"not_yet"}'::jsonb);
select is(public.lookup_ai_idempotency(
  '00000000-0000-0000-0000-000000000441', 'look',
  '10000000-0000-4000-8000-000000000443') -> 'response' ->> 'verdict', 'not_yet',
  '20 completion can be retried after a metering failure');

select * from finish();
rollback;
