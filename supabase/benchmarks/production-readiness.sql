-- Production-readiness SQL benchmarks: request idempotency and bounded retention.
-- Run on a disposable local Supabase database:
--   docker exec -i <supabase_db_*> psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/benchmarks/production-readiness.sql
-- Seeds synthetic rows and rolls back at the end; timings are from this run only.
\set ON_ERROR_STOP on
\pset pager off
begin;

create temp table bench_metrics(metric text primary key, value jsonb not null);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000601', 'bench-before@example.test', now()),
  ('00000000-0000-0000-0000-000000000602', 'bench-after@example.test', now());
insert into public.households (id, name) values
  ('00000000-0000-0000-0000-000000000611', 'Bench before home'),
  ('00000000-0000-0000-0000-000000000612', 'Bench after home');
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000000611', '00000000-0000-0000-0000-000000000601', 'owner'),
  ('00000000-0000-0000-0000-000000000612', '00000000-0000-0000-0000-000000000602', 'owner');
insert into public.shopping_list_items (id, household_id, name, normalized_name, aisle) values
  ('00000000-0000-0000-0000-000000000621',
   '00000000-0000-0000-0000-000000000612', 'Bench onion', 'bench onion', 'Produce');

insert into butterthumb_private.ai_model_rates (model, input_usd_per_million, output_usd_per_million)
values ('bench-vision', 1, 2)
on conflict (model) do update set input_usd_per_million = excluded.input_usd_per_million,
  output_usd_per_million = excluded.output_usd_per_million;
update butterthumb_private.ai_settings
set enabled = true,
    daily_spend_cap_usd = 1000,
    monthly_spend_cap_usd = 100000,
    request_hold_usd = 0.01,
    max_provider_attempts = 2
where singleton;
update butterthumb_private.plan_limits set allowance = null
where plan = 'free' and feature = 'look';

-- ---- Idempotency: legacy retries vs idempotent retries --------------------------------
do $$
declare
  i integer;
  reservation uuid;
  begun jsonb;
  replay_count integer := 0;
  before_started timestamptz;
  after_started timestamptz;
  before_ms numeric;
  after_ms numeric;
begin
  before_started := clock_timestamp();
  for i in 1..20 loop
    reservation := public.reserve_ai_request(
      '00000000-0000-0000-0000-000000000601',
      '00000000-0000-0000-0000-000000000611', 'look', 'bench-vision');
    perform public.finish_ai_request(reservation, 'answered', 10, 2);
  end loop;
  before_ms := extract(epoch from (clock_timestamp() - before_started)) * 1000;

  after_started := clock_timestamp();
  begun := public.begin_ai_request_idempotent(
    '00000000-0000-0000-0000-000000000602',
    '00000000-0000-0000-0000-000000000612',
    'look', 'bench-vision', null, '10000000-0000-4000-8000-000000000601');
  perform public.complete_ai_request_idempotent(
    (begun ->> 'requestId')::uuid, 'answered', 10, 2,
    '00000000-0000-0000-0000-000000000602', 'look',
    '10000000-0000-4000-8000-000000000601',
    '{"verdict":"ready"}'::jsonb);
  for i in 1..19 loop
    begun := public.begin_ai_request_idempotent(
      '00000000-0000-0000-0000-000000000602',
      '00000000-0000-0000-0000-000000000612',
      'look', 'bench-vision', null, '10000000-0000-4000-8000-000000000601');
    if begun ->> 'replay' = 'true' then
      replay_count := replay_count + 1;
    end if;
  end loop;
  after_ms := extract(epoch from (clock_timestamp() - after_started)) * 1000;

  insert into bench_metrics values
    ('idempotency_before', jsonb_build_object(
      'retries', 20,
      'reservations', (select count(*) from butterthumb_private.ai_requests
        where user_id = '00000000-0000-0000-0000-000000000601' and feature = 'look'),
      'elapsed_ms', round(before_ms, 3))),
    ('idempotency_after', jsonb_build_object(
      'retries', 20,
      'reservations', (select count(*) from butterthumb_private.ai_requests
        where user_id = '00000000-0000-0000-0000-000000000602' and feature = 'look'),
      'replays', replay_count,
      'elapsed_ms', round(after_ms, 3)));
end;
$$;

-- ---- Retention: seed 20k old ticks, 5k old invites, 5k stale buckets, 2k uploads/idempotency ----
insert into public.shopping_list_tick_requests
  (household_id, actor_id, mutation_id, item_id, ticked, resulting_version, created_at)
select '00000000-0000-0000-0000-000000000612', '00000000-0000-0000-0000-000000000602',
  gen_random_uuid(), '00000000-0000-0000-0000-000000000621', true, 1,
  now() - interval '100 days'
from generate_series(1, 20000);
insert into public.shopping_list_tick_requests
  (household_id, actor_id, mutation_id, item_id, ticked, resulting_version, created_at)
select '00000000-0000-0000-0000-000000000612', '00000000-0000-0000-0000-000000000602',
  gen_random_uuid(), '00000000-0000-0000-0000-000000000621', true, 1,
  now() - interval '1 day'
from generate_series(1, 100);

insert into public.household_invites (household_id, email, created_at, expires_at)
select '00000000-0000-0000-0000-000000000612', 'retention' || g || '@example.test',
  now() - interval '100 days', now() - interval '40 days'
from generate_series(1, 5000) g;
insert into public.household_invites (household_id, email, created_at, expires_at)
select '00000000-0000-0000-0000-000000000612', 'recent' || g || '@example.test',
  now() - interval '20 days', now() - interval '10 days'
from generate_series(1, 50) g;

insert into butterthumb_private.photo_uploads
  (object_key, user_id, household_id, sha256, started_at, completed_at)
select 'bench/' || g || '.jpg', '00000000-0000-0000-0000-000000000602',
  '00000000-0000-0000-0000-000000000612', repeat('a', 64), now() - interval '120 minutes', null
from generate_series(1, 2000) g;
insert into butterthumb_private.photo_uploads
  (object_key, user_id, household_id, sha256, started_at, completed_at)
select 'bench-recent/' || g || '.jpg', '00000000-0000-0000-0000-000000000602',
  '00000000-0000-0000-0000-000000000612', repeat('a', 64), now() - interval '10 minutes', null
from generate_series(1, 20) g;

insert into butterthumb_private.rate_limit_buckets (bucket, window_start, request_count)
select 'bench-stale-' || g, now() - interval '2 days', 1
from generate_series(1, 5000) g;
insert into butterthumb_private.rate_limit_buckets (bucket, window_start, request_count)
select 'bench-recent-' || g, now() - interval '2 minutes', 1
from generate_series(1, 20) g;

insert into butterthumb_private.ai_request_idempotency
  (user_id, feature, mutation_id, household_id, request_id, response, started_at, completed_at)
select '00000000-0000-0000-0000-000000000602', 'look', gen_random_uuid(),
  '00000000-0000-0000-0000-000000000612', null, '{"verdict":"ready"}'::jsonb,
  now() - interval '45 days', now() - interval '40 days'
from generate_series(1, 2000);
insert into butterthumb_private.ai_request_idempotency
  (user_id, feature, mutation_id, household_id, request_id, response, started_at, completed_at)
select '00000000-0000-0000-0000-000000000602', 'look', gen_random_uuid(),
  '00000000-0000-0000-0000-000000000612', null, '{"verdict":"ready"}'::jsonb,
  now() - interval '2 days', now() - interval '1 day'
from generate_series(1, 20);

insert into bench_metrics values
  ('retention_before', jsonb_build_object(
    'tick_requests', (select count(*) from public.shopping_list_tick_requests),
    'tick_logical_bytes', (select coalesce(sum(pg_column_size(t)), 0) from public.shopping_list_tick_requests t),
    'invites', (select count(*) from public.household_invites),
    'photo_uploads', (select count(*) from butterthumb_private.photo_uploads),
    'rate_limit_buckets', (select count(*) from butterthumb_private.rate_limit_buckets),
    'ai_idempotency', (select count(*) from butterthumb_private.ai_request_idempotency)));

do $$
declare
  i integer;
  result jsonb;
  ticks integer := 0;
  invites integer := 0;
  uploads integer := 0;
  buckets integer := 0;
  idempotency integer := 0;
  started timestamptz;
  elapsed_ms numeric;
begin
  started := clock_timestamp();
  for i in 1..5 loop
    result := public.run_retention_cleanup(
      p_tick_request_days => 90,
      p_invite_days => 30,
      p_photo_grace_minutes => 60,
      p_rate_bucket_minutes => 1440,
      p_idempotency_days => 30,
      p_batch_limit => 5000);
    ticks := ticks + (result ->> 'tick_requests_deleted')::integer;
    invites := invites + (result ->> 'household_invites_deleted')::integer;
    uploads := uploads + (result ->> 'abandoned_photo_uploads_deleted')::integer;
    buckets := buckets + (result ->> 'rate_limit_buckets_deleted')::integer;
    idempotency := idempotency + (result ->> 'ai_idempotency_deleted')::integer;
  end loop;
  elapsed_ms := extract(epoch from (clock_timestamp() - started)) * 1000;
  insert into bench_metrics values
    ('retention_after', jsonb_build_object(
      'batches', 5,
      'batch_limit', 5000,
      'elapsed_ms', round(elapsed_ms, 3),
      'deleted', jsonb_build_object(
        'tick_requests', ticks,
        'invites', invites,
        'photo_uploads', uploads,
        'rate_limit_buckets', buckets,
        'ai_idempotency', idempotency),
      'remaining', jsonb_build_object(
        'tick_requests', (select count(*) from public.shopping_list_tick_requests),
        'tick_logical_bytes', (select coalesce(sum(pg_column_size(t)), 0) from public.shopping_list_tick_requests t),
        'invites', (select count(*) from public.household_invites),
        'photo_uploads', (select count(*) from butterthumb_private.photo_uploads),
        'rate_limit_buckets', (select count(*) from butterthumb_private.rate_limit_buckets),
        'ai_idempotency', (select count(*) from butterthumb_private.ai_request_idempotency))));
end;
$$;

select metric, value from bench_metrics order by metric;
rollback;
