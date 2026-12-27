begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(19);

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

insert into auth.users (id, email, email_confirmed_at)
values ('00000000-0000-0000-0000-000000000091', 'rate-cleanup@example.test', now());
select public.prepare_account_deletion('00000000-0000-0000-0000-000000000091');
insert into butterthumb_private.rate_limit_buckets(bucket, window_start, request_count)
values
  ('photo-upload:00000000-0000-0000-0000-000000000091', clock_timestamp(), 1),
  ('rpc:00000000-0000-0000-0000-000000000091:tick-shopping-item', clock_timestamp(), 1),
  ('ai-burst:look:00000000-0000-0000-0000-000000000091', clock_timestamp(), 1);
select is(public.remove_account_data('00000000-0000-0000-0000-000000000091'), true,
  'account cleanup finishes with no photos left');
select is((select count(*) from butterthumb_private.rate_limit_buckets
  where bucket like '%00000000-0000-0000-0000-000000000091%'), 0::bigint,
  'account cleanup removes that user rate-limit buckets');
select is((select count(*) from butterthumb_private.rate_limit_buckets
  where bucket = 'test:performance-bucket'), 1::bigint,
  'account cleanup leaves other rate-limit buckets alone');

select is((
  select count(*) from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = any(array[
      'create_household', 'create_household_invite', 'accept_household_invite',
      'revoke_household_invite', 'save_household_person', 'remove_household_person',
      'get_recipe', 'save_recipe_cook', 'recipe_cooks', 'accept_recipe_proposal',
      'reject_recipe_proposal', 'restore_recipe_version', 'get_shopping_list',
      'add_recipe_to_list', 'add_shopping_list_item', 'tick_shopping_item',
      'household_plan', 'link_household_subscription'
    ])
    and (pg_get_functiondef(p.oid) like '%enforce_rpc_rate%'
      or pg_get_functiondef(p.oid) like '%enforce_rate_limit%')
), 18::bigint, 'every exposed client RPC enforces a rate limit');

select is((
  select count(*) from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = any(array[
      'begin_private_photo', 'prepare_account_deletion', 'export_account_data',
      'search_recipes', 'tonight_pick'
    ])
    and (pg_get_functiondef(p.oid) like '%enforce_rpc_rate%'
      or pg_get_functiondef(p.oid) like '%enforce_rate_limit%')
), 5::bigint, 'photo, export, deletion and read RPCs keep their rate limits');

select * from finish();
rollback;
