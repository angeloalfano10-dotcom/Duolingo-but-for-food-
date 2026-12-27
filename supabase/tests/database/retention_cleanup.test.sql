begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000461', 'retention-owner@example.test', now());
insert into public.households (id, name) values
  ('00000000-0000-0000-0000-000000000471', 'Retention home');
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000000471', '00000000-0000-0000-0000-000000000461', 'owner');
insert into public.shopping_list_items (id, household_id, name, normalized_name, aisle) values
  ('00000000-0000-0000-0000-000000000481',
   '00000000-0000-0000-0000-000000000471', 'Onion', 'onion', 'Produce');
insert into butterthumb_private.ai_requests(
  user_id, household_id, feature, model, input_rate, output_rate, input_tokens, output_tokens,
  outcome, created_at, finished_at
) values (
  '00000000-0000-0000-0000-000000000461', '00000000-0000-0000-0000-000000000471',
  'look', 'retention-untouched', 1, 2, 100, 0, 'answered', now(), now()
);

-- Three old tick requests plus one recent; cleanup with batch limit 2 leaves one old for the next run.
insert into public.shopping_list_tick_requests
  (household_id, actor_id, mutation_id, item_id, ticked, resulting_version, created_at) values
  ('00000000-0000-0000-0000-000000000471', '00000000-0000-0000-0000-000000000461',
   '10000000-0000-4000-8000-000000000461', '00000000-0000-0000-0000-000000000481', true, 1, now() - interval '100 days'),
  ('00000000-0000-0000-0000-000000000471', '00000000-0000-0000-0000-000000000461',
   '10000000-0000-4000-8000-000000000462', '00000000-0000-0000-0000-000000000481', true, 2, now() - interval '99 days'),
  ('00000000-0000-0000-0000-000000000471', '00000000-0000-0000-0000-000000000461',
   '10000000-0000-4000-8000-000000000463', '00000000-0000-0000-0000-000000000481', true, 3, now() - interval '98 days'),
  ('00000000-0000-0000-0000-000000000471', '00000000-0000-0000-0000-000000000461',
   '10000000-0000-4000-8000-000000000464', '00000000-0000-0000-0000-000000000481', true, 4, now() - interval '1 day');

-- Two old expired invites and one recent expired invite.
insert into public.household_invites (household_id, email, created_at, expires_at, revoked_at) values
  ('00000000-0000-0000-0000-000000000471', 'old1@example.test', now() - interval '60 days', now() - interval '40 days', null),
  ('00000000-0000-0000-0000-000000000471', 'old2@example.test', now() - interval '60 days', now() - interval '39 days', now() - interval '45 days'),
  ('00000000-0000-0000-0000-000000000471', 'recent@example.test', now() - interval '20 days', now() - interval '10 days', null);

-- One abandoned upload with no object, one with a stored object, one recent, one completed.
insert into butterthumb_private.photo_uploads
  (object_key, user_id, household_id, sha256, started_at, completed_at) values
  ('00000000-0000-0000-0000-000000000471/abandoned.jpg', '00000000-0000-0000-0000-000000000461',
   '00000000-0000-0000-0000-000000000471', repeat('a', 64), now() - interval '120 minutes', null),
  ('00000000-0000-0000-0000-000000000471/object.jpg', '00000000-0000-0000-0000-000000000461',
   '00000000-0000-0000-0000-000000000471', repeat('b', 64), now() - interval '120 minutes', null),
  ('00000000-0000-0000-0000-000000000471/recent.jpg', '00000000-0000-0000-0000-000000000461',
   '00000000-0000-0000-0000-000000000471', repeat('c', 64), now() - interval '10 minutes', null),
  ('00000000-0000-0000-0000-000000000471/done.jpg', '00000000-0000-0000-0000-000000000461',
   '00000000-0000-0000-0000-000000000471', repeat('d', 64), now() - interval '120 minutes', now() - interval '110 minutes');
insert into storage.objects (bucket_id, name) values
  ('household-photos', '00000000-0000-0000-0000-000000000471/object.jpg');

-- One stale and one recent rate-limit bucket.
insert into butterthumb_private.rate_limit_buckets (bucket, window_start, request_count) values
  ('cleanup:stale', now() - interval '2 days', 3),
  ('cleanup:recent', now() - interval '2 minutes', 1);

-- Old completed, old pending, recent completed and recent pending idempotency records.
insert into butterthumb_private.ai_request_idempotency
  (user_id, feature, mutation_id, household_id, request_id, response, started_at, completed_at) values
  ('00000000-0000-0000-0000-000000000461', 'look', '10000000-0000-4000-8000-000000000471',
   '00000000-0000-0000-0000-000000000471', '20000000-0000-4000-8000-000000000471',
   '{"verdict":"ready"}', now() - interval '45 days', now() - interval '40 days'),
  ('00000000-0000-0000-0000-000000000461', 'look', '10000000-0000-4000-8000-000000000472',
   '00000000-0000-0000-0000-000000000471', null, null, now() - interval '2 days', null),
  ('00000000-0000-0000-0000-000000000461', 'look', '10000000-0000-4000-8000-000000000473',
   '00000000-0000-0000-0000-000000000471', '20000000-0000-4000-8000-000000000473',
   '{"verdict":"ready"}', now() - interval '2 days', now() - interval '1 day'),
  ('00000000-0000-0000-0000-000000000461', 'look', '10000000-0000-4000-8000-000000000474',
   '00000000-0000-0000-0000-000000000471', null, null, now(), null);

select set_config('cleanup.first', public.run_retention_cleanup(p_batch_limit => 2)::text, true);
select is((current_setting('cleanup.first')::jsonb ->> 'batch_limit')::integer, 2,
  '1 cleanup returns the batch limit');
select is((current_setting('cleanup.first')::jsonb ->> 'tick_requests_deleted')::integer, 2,
  '2 first run deletes only the bounded tick batch');
select is((current_setting('cleanup.first')::jsonb ->> 'household_invites_deleted')::integer, 2,
  '3 cleanup removes old expired/decided invites');
select is((current_setting('cleanup.first')::jsonb ->> 'abandoned_photo_uploads_deleted')::integer, 1,
  '4 cleanup removes abandoned uploads with no stored object');
select is((current_setting('cleanup.first')::jsonb ->> 'rate_limit_buckets_deleted')::integer, 1,
  '5 cleanup removes stale rate-limit buckets');
select is((current_setting('cleanup.first')::jsonb ->> 'ai_idempotency_deleted')::integer, 2,
  '6 cleanup removes old completed and stale idempotency records');
select is((select count(*) from public.shopping_list_tick_requests), 2::bigint,
  '7 one old tick and the recent tick remain after the first batch');
select is((select count(*) from public.household_invites), 1::bigint,
  '8 recent expired invite remains');
select is((select count(*) from butterthumb_private.photo_uploads), 3::bigint,
  '9 uploads with objects, recent uploads and completed uploads remain');
select is((select count(*) from butterthumb_private.rate_limit_buckets), 1::bigint,
  '10 recent rate-limit bucket remains');
select is((select count(*) from butterthumb_private.ai_request_idempotency), 2::bigint,
  '11 recent completed and pending idempotency records remain');

select set_config('cleanup.second', public.run_retention_cleanup(p_batch_limit => 2)::text, true);
select is((current_setting('cleanup.second')::jsonb ->> 'tick_requests_deleted')::integer, 1,
  '12 second run removes the remaining old tick');
select is((select count(*) from public.shopping_list_tick_requests), 1::bigint,
  '13 the recent tick remains after the second run');

select throws_ok($$select public.run_retention_cleanup(p_tick_request_days => 0)$$,
  '22023', 'Retention bounds are invalid.',
  '14 invalid retention bounds are rejected');

select is((select count(*) from butterthumb_private.ai_requests), 1::bigint,
  '15 retention never prunes ai_requests (lifetime allowance accounting is preserved)');
select is((select count(*) from butterthumb_private.ai_spend_ledger), 1::bigint,
  '16 retention never prunes the anonymized financial ledger');

set local role authenticated;
select throws_ok($$select public.run_retention_cleanup()$$,
  '42501', null,
  '17 clients cannot trigger service-role retention cleanup');
reset role;

select * from finish();
rollback;
