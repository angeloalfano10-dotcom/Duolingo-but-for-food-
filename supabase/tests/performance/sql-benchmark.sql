-- Production-performance audit seed + EXPLAIN ANALYZE benchmark.
-- Run inside the disposable local Supabase database with psql:
--   docker exec -i <db-container> psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/tests/performance/sql-benchmark.sql
-- Everything runs in one transaction and rolls back; timings are from this run only.
\set ON_ERROR_STOP on
\pset pager off
\timing on
begin;

-- Synthetic dataset: 1,000 users/households, 5,000 dishes (+ 495 extra dishes in household 1
-- for the 500-dish Tonight/search benchmark), 20,000 cooks, 10,000 shopping items/contributions/
-- tick requests, 50,000 AI requests, 20,000 private photos, 5,000 invites.
create temp table perf_users as
select g as i, gen_random_uuid() as id, 'perf' || g || '@example.test' as email
from generate_series(1, 1000) g;
insert into auth.users (id, email, email_confirmed_at)
select id, email, now() from perf_users;

create temp table perf_households as
select row_number() over (order by u.i) as i, gen_random_uuid() as id, u.id as owner_id
from perf_users u;
insert into public.households (id, name)
select id, 'Perf home ' || i from perf_households;
insert into public.household_members (household_id, user_id, role)
select id, owner_id, 'owner' from perf_households;

insert into public.people (id, household_id, name, allergies)
select gen_random_uuid(), h.id, 'Perf eater', array['peanuts'] from perf_households h where h.i = 1;

create temp table perf_dishes as
select gen_random_uuid() as id, h.id as household_id, gen_random_uuid() as version_id,
       'Dish ' || d || ' in home ' || h.i as name, h.i as home_no
from perf_households h cross join generate_series(1, 5) d;
create temp table perf_large_dishes as
select gen_random_uuid() as id, h.id as household_id, gen_random_uuid() as version_id,
       'Large dish ' || d as name
from perf_households h cross join generate_series(6, 500) d
where h.i = 1;
create temp table perf_all_dishes as
select id, household_id, version_id, name from perf_dishes
union all
select id, household_id, version_id, name from perf_large_dishes;

insert into public.dishes (id, household_id, name, current_version_id)
select id, household_id, name, version_id from perf_all_dishes;
insert into public.recipe_versions
  (id, household_id, dish_id, number, servings, minutes, ingredients, steps)
select version_id, household_id, id, 1, 2, 20,
  (select jsonb_agg(jsonb_build_object(
     'id', 'ing' || k, 'name', 'Ingredient ' || k, 'quantity', k, 'unit', 'g', 'estimated', false))
   from generate_series(1, 5) k),
  (select jsonb_agg(jsonb_build_object(
     'id', 'step' || k, 'text', 'Cook ingredient ' || k || ' slowly for ' || (k * 5) || ' minutes.'))
   from generate_series(1, 5) k)
from perf_all_dishes;

insert into public.cooks (id, household_id, dish_id, cooked_by, title, cooked_at, eater_ids, client_mutation_id)
select gen_random_uuid(), h.id, d.id, h.owner_id, 'Perf cook ' || g,
       now() - (g || ' days')::interval, '{}'::uuid[], gen_random_uuid()
from perf_households h
join lateral (select id from perf_dishes d where d.household_id = h.id limit 1) d on true
cross join generate_series(1, 20) g;

create temp table perf_items as
select gen_random_uuid() as id, h.id as household_id, h.owner_id,
       'Perf item ' || g as name, 'perf item ' || g as normalized_name, 'Other' as aisle
from perf_households h cross join generate_series(1, 10) g;
insert into public.shopping_list_items (id, household_id, name, normalized_name, aisle, ticked, ticked_by)
select id, household_id, name, normalized_name, aisle, true, owner_id from perf_items;
insert into public.shopping_list_contributions
  (household_id, item_id, source_kind, quantity, unit, estimated, created_by)
select household_id, id, 'manual', 1, 'piece', false, owner_id from perf_items;
insert into public.shopping_list_tick_requests
  (household_id, actor_id, mutation_id, item_id, ticked, resulting_version)
select household_id, owner_id, gen_random_uuid(), id, true, 1 from perf_items;

insert into butterthumb_private.ai_requests
  (user_id, household_id, feature, model, input_rate, output_rate, created_at, finished_at, outcome, input_tokens, output_tokens)
select h.owner_id, h.id, 'look', 'perf-model', 1, 2,
       now() - ((g % 365) || ' days')::interval,
       now() - ((g % 365) || ' days')::interval + interval '1 second',
       'answered', 100, 50
from perf_households h cross join generate_series(1, 50) g;

create temp table perf_photos as
select h.id as household_id, h.owner_id,
       (h.id::text || '/' || gen_random_uuid()::text || '.jpg') as object_key
from perf_households h cross join generate_series(1, 20) g;
insert into storage.objects (bucket_id, name)
select 'household-photos', object_key from perf_photos;
insert into butterthumb_private.photo_uploads (object_key, user_id, household_id, sha256, completed_at)
select object_key, owner_id, household_id, repeat('c', 64), now() from perf_photos;

insert into public.household_invites (household_id, email)
select h.id, 'invite' || h.i || '-' || g || '@example.test'
from perf_households h cross join generate_series(1, 5) g;

analyze auth.users;
analyze public.households;
analyze public.household_members;
analyze public.people;
analyze public.dishes;
analyze public.recipe_versions;
analyze public.cooks;
analyze public.shopping_list_items;
analyze public.shopping_list_contributions;
analyze public.shopping_list_tick_requests;
analyze public.household_invites;
analyze butterthumb_private.ai_requests;
analyze butterthumb_private.photo_uploads;
analyze storage.objects;

select owner_id as perf_user, id as perf_household
from perf_households where i = 1 \gset
select id::text || '/' as perf_household_prefix_lo, id::text || '0' as perf_household_prefix_hi
from perf_households where i = 1 \gset
select id as perf_dish from perf_dishes where home_no = 1 limit 1 \gset
select id as perf_person from public.people where household_id = :'perf_household'::uuid limit 1 \gset
select email as perf_invite_email from public.household_invites limit 1 \gset
select count(*) as seeded_cooks from public.cooks;
select count(*) as seeded_cooks_by_user from public.cooks where cooked_by = :'perf_user'::uuid;

\echo '=== storage.objects indexes (for prefix-range plan) ==='
select indexname, indexdef from pg_indexes
where schemaname = 'storage' and tablename = 'objects' order by indexname;

\echo '=== storage.objects direct household prefix range ==='
select count(*) as prefix_match_count from storage.objects
where bucket_id = 'household-photos'
  and name >= :'perf_household_prefix_lo' and name < :'perf_household_prefix_hi';
explain (analyze, buffers, costs off)
select name from storage.objects
where bucket_id = 'household-photos'
  and name >= :'perf_household_prefix_lo' and name < :'perf_household_prefix_hi';

\echo '=== storage.objects prefix range with photo_household validation ==='
explain (analyze, buffers, costs off)
select name from storage.objects
where bucket_id = 'household-photos'
  and name >= :'perf_household_prefix_lo' and name < :'perf_household_prefix_hi'
  and butterthumb_private.photo_household(name) = :'perf_household'::uuid;

\echo '=== missing-index probe: cooks.cooked_by (account deletion/export predicate) ==='
explain (analyze, buffers, costs off)
select count(*) from public.cooks where cooked_by = :'perf_user'::uuid;

\echo '=== missing-index probe: shopping_list_contributions.created_by ==='
explain (analyze, buffers, costs off)
select count(*) from public.shopping_list_contributions where created_by = :'perf_user'::uuid;

\echo '=== missing-index probe: shopping_list_tick_requests.actor_id ==='
explain (analyze, buffers, costs off)
select count(*) from public.shopping_list_tick_requests where actor_id = :'perf_user'::uuid;

\echo '=== missing-index probe: shopping_list_items.ticked_by ==='
explain (analyze, buffers, costs off)
select count(*) from public.shopping_list_items where ticked_by = :'perf_user'::uuid;

\echo '=== missing-index probe: household_invites.email ==='
explain (analyze, buffers, costs off)
select count(*) from public.household_invites where email = :'perf_invite_email';

\echo '=== missing-index probe: photo_uploads.household_id (household delete cascade) ==='
explain (analyze, buffers, costs off)
select count(*) from butterthumb_private.photo_uploads where household_id = :'perf_household'::uuid;

\echo '=== missing-index probe: ai_requests.household_id (household delete cascade) ==='
explain (analyze, buffers, costs off)
select count(*) from butterthumb_private.ai_requests where household_id = :'perf_household'::uuid;

\echo '=== C11 account deletion photo lookup (global storage.objects scan) ==='
insert into butterthumb_private.account_deletions (user_id) values (:'perf_user'::uuid);
explain (analyze, buffers, costs off)
select * from butterthumb_private.account_photo_keys(:'perf_user'::uuid);
explain (analyze, buffers, costs off)
select * from public.account_deletion_photos(:'perf_user'::uuid);

\echo '=== C11 legacy storage owner lookup (household-photos owner index when permitted) ==='
select count(*) as owner_index_present from pg_indexes
where schemaname = 'storage' and tablename = 'objects' and indexname = 'household_photos_owner_idx';
explain (analyze, buffers, costs off)
select count(*) from storage.objects
where bucket_id = 'household-photos' and owner_id = :'perf_user'::text;

\echo '=== C11 retiring-household prefix lookup (storage.objects bucket/name index) ==='
update butterthumb_private.account_deletions
set retiring_households = array[:'perf_household'::uuid]
where user_id = :'perf_user'::uuid;
explain (analyze, buffers, costs off)
select * from butterthumb_private.account_photo_keys(:'perf_user'::uuid);

\echo '=== C10 AI cost report (global table scan, no created_at index) ==='
explain (analyze, buffers, costs off)
select public.ai_cost_summary(now() - interval '30 days', now());

\echo '=== C11 account export for one user with one household ==='
explain (analyze, buffers, costs off)
select public.export_account_data(:'perf_user'::uuid);

\echo '=== C3/C6/C8 RLS-authenticated queries ==='
set local role authenticated;
set local request.jwt.claim.sub = :'perf_user';
\echo '--- search_recipes matching all 500 dishes ---'
explain (analyze, buffers, costs off)
select count(*) from public.search_recipes(:'perf_household'::uuid, '');
\echo '--- search_recipes matching one dish ---'
explain (analyze, buffers, costs off)
select count(*) from public.search_recipes(:'perf_household'::uuid, 'large dish 499');
\echo '--- tonight_pick over 500 dishes ---'
explain (analyze, buffers, costs off)
select public.tonight_pick(
  :'perf_household'::uuid, array[:'perf_person']::uuid[], 'normal', '{}'::uuid[]);
\echo '--- get_shopping_list (10 items) ---'
explain (analyze, buffers, costs off)
select count(*) from public.get_shopping_list(:'perf_household'::uuid);
\echo '--- get_recipe (single dish) ---'
explain (analyze, buffers, costs off)
select public.get_recipe(:'perf_dish'::uuid);
reset role;

\echo '=== C8 add_recipe_to_list with a 30-ingredient recipe ==='
set local request.jwt.claim.sub = :'perf_user';
select public.create_recipe(
  :'perf_user'::uuid, :'perf_household'::uuid, 'Perf 30 ingredient stew', 4, 45,
  (select jsonb_agg(jsonb_build_object(
     'id', 'i' || k, 'name', 'Ingredient ' || k, 'quantity', 100, 'unit', 'g', 'estimated', false))
   from generate_series(1, 30) k),
  '[{"id":"s1","text":"Cook it."}]'::jsonb
) as perf_recipe_dish \gset
explain (analyze, buffers, costs off)
select public.add_recipe_to_list(:'perf_household'::uuid, :'perf_recipe_dish'::uuid);

\echo '=== post-fix missing-index probes (final summary) ==='
explain (analyze, buffers, costs off)
select count(*) from public.cooks where cooked_by = :'perf_user'::uuid;
explain (analyze, buffers, costs off)
select count(*) from public.shopping_list_contributions where created_by = :'perf_user'::uuid;
explain (analyze, buffers, costs off)
select count(*) from public.shopping_list_tick_requests where actor_id = :'perf_user'::uuid;
explain (analyze, buffers, costs off)
select count(*) from public.shopping_list_items where ticked_by = :'perf_user'::uuid;
explain (analyze, buffers, costs off)
select count(*) from public.household_invites where email = :'perf_invite_email';
explain (analyze, buffers, costs off)
select count(*) from butterthumb_private.photo_uploads where household_id = :'perf_household'::uuid;
explain (analyze, buffers, costs off)
select count(*) from butterthumb_private.ai_requests where household_id = :'perf_household'::uuid;

\echo '=== storage.objects indexes and direct household prefix plan (final diagnostics) ==='
select indexname, indexdef from pg_indexes
where schemaname = 'storage' and tablename = 'objects' order by indexname;
explain (analyze, buffers, costs off)
select name from storage.objects
where bucket_id = 'household-photos'
  and name COLLATE "C" >= :'perf_household_prefix_lo'
  and name COLLATE "C" < :'perf_household_prefix_hi';

rollback;
\echo 'PERF_SQL_BENCHMARK_DONE'
