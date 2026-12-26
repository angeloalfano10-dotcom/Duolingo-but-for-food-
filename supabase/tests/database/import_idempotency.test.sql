begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(18);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000011', 'owner@example.test', now()),
  ('00000000-0000-0000-0000-000000000022', 'outsider@example.test', now());

insert into public.households (id, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Home'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Other');

insert into public.household_members (household_id, user_id, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '00000000-0000-0000-0000-000000000011', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', '00000000-0000-0000-0000-000000000022', 'owner');

set local role service_role;

select set_config('test.dish_one', public.create_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'Tomato soup', 4, 30,
  '[{"id":"i1","name":"Tomato","quantity":2,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Simmer the soup."}]'::jsonb,
  'https://example.test/soup', null,
  '10000000-0000-4000-8000-000000000001',
  '{"name":"Tomato soup","servings":4,"minutes":30}'::jsonb
)::text, true);
select ok(current_setting('test.dish_one')::uuid is not null, 'first import creates a dish');

select is(public.create_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'Tomato soup', 4, 30,
  '[{"id":"i1","name":"Tomato","quantity":2,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Simmer the soup."}]'::jsonb,
  'https://example.test/soup', null,
  '10000000-0000-4000-8000-000000000001',
  '{"name":"Tomato soup","servings":4,"minutes":30}'::jsonb
), current_setting('test.dish_one')::uuid, 'replaying the same mutation returns the same dish');
select is((select count(*) from public.dishes
  where household_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 1::bigint,
  'a replay adds no second dish');
select is((select count(*) from public.recipe_versions
  where dish_id = current_setting('test.dish_one')::uuid), 1::bigint,
  'a replay adds no second version');

select is(public.create_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'Different soup', 2, 15,
  '[{"id":"i2","name":"Carrot","quantity":1,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"s2","text":"Cook the carrot."}]'::jsonb,
  null, null,
  '10000000-0000-4000-8000-000000000001',
  '{"name":"Different soup"}'::jsonb
), current_setting('test.dish_one')::uuid,
  'a reused mutation keeps returning the original dish');
select is((select name from public.dishes where id = current_setting('test.dish_one')::uuid),
  'Tomato soup', 'a retry does not overwrite the original dish');

select set_config('test.dish_two', public.create_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'Lentil soup', 2, 25,
  '[{"id":"i1","name":"Lentil","quantity":150,"unit":"g","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Simmer the lentils."}]'::jsonb,
  null, null,
  '10000000-0000-4000-8000-000000000002',
  '{"name":"Lentil soup"}'::jsonb
)::text, true);
select ok(current_setting('test.dish_two')::uuid <> current_setting('test.dish_one')::uuid,
  'a different mutation creates another dish');
select is((select count(*) from public.dishes
  where household_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'), 2::bigint,
  'only distinct mutations create new dishes');

select set_config('test.dish_null_a', public.create_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'Null mutation A', 2, 10,
  '[{"id":"i1","name":"Water","quantity":100,"unit":"ml","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Boil the water."}]'::jsonb
)::text, true);
select set_config('test.dish_null_b', public.create_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'Null mutation B', 2, 10,
  '[{"id":"i1","name":"Water","quantity":100,"unit":"ml","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Boil the water."}]'::jsonb
)::text, true);
select ok(current_setting('test.dish_null_a')::uuid <> current_setting('test.dish_null_b')::uuid
    and current_setting('test.dish_null_a')::uuid <> current_setting('test.dish_two')::uuid,
  'imports without a mutation keep creating dishes');

select is(public.find_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  '10000000-0000-4000-8000-000000000001') ->> 'dishId',
  current_setting('test.dish_one'), 'a replay lookup returns the original dish id');
select is((public.find_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  '10000000-0000-4000-8000-000000000001') -> 'draft' ->> 'name'),
  'Tomato soup', 'a replay lookup returns the stored draft');
select is(public.find_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  '10000000-0000-4000-8000-0000000000ff'), null::jsonb,
  'an unknown mutation has no replay');
select is(public.find_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', null), null::jsonb,
  'a null mutation has no replay');

select throws_ok($$select public.create_recipe_import(
  '00000000-0000-0000-0000-000000000022',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'Intruder soup', 2, 10,
  '[{"id":"i1","name":"Water","quantity":100,"unit":"ml","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Boil it."}]'::jsonb,
  null, null,
  '10000000-0000-4000-8000-000000000003')$$,
  '42501', null, 'a nonmember cannot create a recipe import');
select throws_ok($$select public.create_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'Broken', 2, 10, '[]'::jsonb, '[]'::jsonb,
  null, null,
  '10000000-0000-4000-8000-000000000003')$$,
  '22023', null, 'an invalid recipe is rejected before it consumes its mutation');
select set_config('test.dish_three', public.create_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'After rejection', 2, 10,
  '[{"id":"i1","name":"Water","quantity":100,"unit":"ml","estimated":false}]'::jsonb,
  '[{"id":"s1","text":"Boil it."}]'::jsonb,
  null, null,
  '10000000-0000-4000-8000-000000000003')::text, true);
select ok(current_setting('test.dish_three')::uuid is not null,
  'the mutation works after a rejected import');

set local role authenticated;
select throws_ok($$select count(*) from butterthumb_private.import_requests$$,
  '42501', null, 'clients cannot read the import ledger directly');
select throws_ok($$select public.find_recipe_import(
  '00000000-0000-0000-0000-000000000011',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  '10000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'clients cannot call the service-only import lookup');

reset role;
select * from finish();
rollback;
