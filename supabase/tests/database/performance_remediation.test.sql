begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(14);

select ok(exists (select 1 from pg_indexes
  where schemaname = 'public' and tablename = 'cooks' and indexname = 'cooks_by_user'),
  'cooks.cooked_by is indexed');
select ok(exists (select 1 from pg_indexes
  where schemaname = 'public' and tablename = 'household_invites' and indexname = 'household_invites_by_email'),
  'household_invites.email is indexed');
select ok(exists (select 1 from pg_indexes
  where schemaname = 'public' and tablename = 'shopping_list_contributions' and indexname = 'shopping_contributions_by_creator'),
  'shopping_list_contributions.created_by is indexed');
select ok(exists (select 1 from pg_indexes
  where schemaname = 'public' and tablename = 'shopping_list_tick_requests' and indexname = 'shopping_tick_requests_by_actor'),
  'shopping_list_tick_requests.actor_id is indexed');
select ok(exists (select 1 from pg_indexes
  where schemaname = 'public' and tablename = 'shopping_list_items' and indexname = 'shopping_list_items_by_ticker'),
  'shopping_list_items.ticked_by is indexed');
select ok(exists (select 1 from pg_indexes
  where schemaname = 'butterthumb_private' and tablename = 'photo_uploads' and indexname = 'photo_uploads_by_household'),
  'photo_uploads.household_id is indexed');
select ok(exists (select 1 from pg_indexes
  where schemaname = 'butterthumb_private' and tablename = 'ai_requests' and indexname = 'ai_requests_by_household'),
  'ai_requests.household_id is indexed');
select ok(exists (select 1 from pg_indexes
  where schemaname = 'butterthumb_private' and tablename = 'ai_requests' and indexname = 'ai_requests_by_created'),
  'ai_requests.created_at is indexed');

select is((public.consume_rate_limit('test:performance-bucket', 2, 60) ->> 'allowed')::boolean,
  true, 'first request in a fresh rate-limit bucket is allowed');
select is((public.consume_rate_limit('test:performance-bucket', 2, 60) ->> 'allowed')::boolean,
  true, 'second request within the window is allowed');
select is((public.consume_rate_limit('test:performance-bucket', 2, 60) ->> 'allowed')::boolean,
  false, 'request above the limit is refused');
select ok((public.consume_rate_limit('test:performance-bucket', 2, 60) ->> 'retryAfter')::integer > 0,
  'refused request reports a positive retry delay');

select lives_ok($$select butterthumb_private.enforce_rate_limit('test:enforce-bucket', 1, 60)$$,
  'enforce passes the first request');
select throws_ok($$select butterthumb_private.enforce_rate_limit('test:enforce-bucket', 1, 60)$$,
  'PT429', null, 'enforce raises PT429 above the limit');

select * from finish();
rollback;
