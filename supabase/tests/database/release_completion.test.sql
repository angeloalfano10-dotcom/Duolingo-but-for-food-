
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(68);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'release-owner@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'release-member@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b3', 'release-other@example.test', now());

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select set_config('test.home', public.create_household('Release Home')::text, true);
select set_config('test.ingredients', '[{"id":"egg","name":"Egg","quantity":2,"unit":"piece","estimated":false},{"id":"salt","name":"Salt","quantity":1,"unit":"tsp","estimated":false}]', true);
select set_config('test.steps', '[{"id":"cook","text":"Cook until the eggs are cooked through.","timerSeconds":300,"safetyNote":"Cook eggs until firm."}]', true);
select set_config('test.steps_long', '[{"id":"cook","text":"Cook until the eggs are cooked through.","timerSeconds":360,"safetyNote":"Cook eggs until firm."}]', true);
select set_config('test.steps_short', '[{"id":"cook","text":"Cook until the eggs are cooked through.","timerSeconds":120,"safetyNote":"Cook eggs until firm."}]', true);
select set_config('test.steps_no_note', '[{"id":"cook","text":"Cook until the eggs are cooked through.","timerSeconds":300}]', true);
select set_config('test.steps_fixed_timer', '[{"id":"simmer","text":"Simmer gently.","safetyNote":"Keep stirring.","timerSeconds":60}]', true);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
select set_config('test.other_home', public.create_household('Release Elsewhere')::text, true);

reset role;
insert into public.household_members (household_id, user_id, role)
values (current_setting('test.home')::uuid, '00000000-0000-0000-0000-0000000000b2', 'member');
select set_config('test.dish', public.create_recipe('00000000-0000-0000-0000-0000000000b1'::uuid, current_setting('test.home')::uuid,
  'Test omelette', 2, 10, current_setting('test.ingredients')::jsonb, current_setting('test.steps')::jsonb)::text, true);
select set_config('test.dish2', public.create_recipe('00000000-0000-0000-0000-0000000000b1'::uuid, current_setting('test.home')::uuid,
  'Test porridge', 1, 8,
  '[{"id":"oats","name":"Rolled oats","quantity":50,"unit":"g","estimated":false},{"id":"milk","name":"Milk","quantity":200,"unit":"ml","estimated":false}]'::jsonb,
  '[{"id":"simmer","text":"Simmer gently.","safetyNote":"Keep stirring."}]'::jsonb)::text, true);
select set_config('test.dish_member', public.create_recipe('00000000-0000-0000-0000-0000000000b2'::uuid, current_setting('test.home')::uuid,
  'Member soup', 2, 20, current_setting('test.ingredients')::jsonb, current_setting('test.steps')::jsonb)::text, true);
select set_config('test.version', (select current_version_id::text from public.dishes where id = current_setting('test.dish')::uuid), true);
select set_config('test.version2', (select current_version_id::text from public.dishes where id = current_setting('test.dish2')::uuid), true);
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';

-- Recipe editing permissions and food-safety versioning
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
select throws_ok($$select public.save_recipe_version(
  current_setting('test.home')::uuid, current_setting('test.dish')::uuid, current_setting('test.version')::uuid,
  'Foreign edit', 2, 10, current_setting('test.ingredients')::jsonb, current_setting('test.steps')::jsonb, null)$$,
  '42501', null, 'an outsider cannot edit another household recipe');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select set_config('test.v2', public.save_recipe_version(
  current_setting('test.home')::uuid, current_setting('test.dish')::uuid, current_setting('test.version')::uuid,
  'Test omelette', 2, 12, current_setting('test.ingredients')::jsonb, current_setting('test.steps_long')::jsonb, 'Longer safety timer') ->> 'id', true);
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,number}', '2', 'editing appends version 2');
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{previous,id}', current_setting('test.version'), 'version 1 remains in history');
select is((select count(*) from public.recipe_versions where dish_id = current_setting('test.dish')::uuid), 2::bigint, 'both versions are preserved');
select is((public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,steps,0,timerSeconds}')::integer, 360, 'a food-safety timer may be lengthened');
select throws_ok($$select public.save_recipe_version(
  current_setting('test.home')::uuid, current_setting('test.dish')::uuid, current_setting('test.version')::uuid,
  'Stale edit', 2, 12, current_setting('test.ingredients')::jsonb, current_setting('test.steps_long')::jsonb, null)$$,
  '40001', null, 'an edit based on an old version is rejected');
select throws_ok($$select public.save_recipe_version(
  current_setting('test.home')::uuid, current_setting('test.dish')::uuid, current_setting('test.v2')::uuid,
  'Shortened timer', 2, 12, current_setting('test.ingredients')::jsonb, current_setting('test.steps_short')::jsonb, null)$$,
  '22023', null, 'a food-safety timer cannot be shortened');
select throws_ok($$select public.save_recipe_version(
  current_setting('test.home')::uuid, current_setting('test.dish')::uuid, current_setting('test.v2')::uuid,
  'Removed note', 2, 12, current_setting('test.ingredients')::jsonb, current_setting('test.steps_no_note')::jsonb, null)$$,
  '22023', null, 'a food-safety note cannot be silently removed');
select throws_ok($$select public.save_recipe_version(
  current_setting('test.home')::uuid, current_setting('test.dish')::uuid, current_setting('test.v2')::uuid,
  'Removed timer', 2, 12, current_setting('test.ingredients')::jsonb,
  '[{"id":"cook","text":"Cook until the eggs are cooked through.","safetyNote":"Cook eggs until firm."}]'::jsonb, null)$$,
  '22023', null, 'a food-safety timer cannot be removed');
select throws_ok($$select public.save_recipe_version(
  current_setting('test.home')::uuid, current_setting('test.dish2')::uuid, current_setting('test.version2')::uuid,
  'Test porridge', 1, 8,
  '[{"id":"oats","name":"Rolled oats","quantity":50,"unit":"g","estimated":false},{"id":"milk","name":"Milk","quantity":200,"unit":"ml","estimated":false}]'::jsonb,
  current_setting('test.steps_fixed_timer')::jsonb, null)$$,
  '22023', null, 'a food-safety step without a timer cannot gain one');

-- Recipe deletion permissions, safeguards and preserved history
select set_config('test.person', (public.save_household_person(current_setting('test.home')::uuid,
  'Alex', '{}'::text[], '{}'::text[], '{}'::text[])).id::text, true);
select set_config('test.cook', public.save_recipe_cook(
  current_setting('test.home')::uuid, 'Test omelette', '2026-03-01T19:00:00Z',
  current_setting('test.dish')::uuid, current_setting('test.v2')::uuid,
  mutation_id => '10000000-0000-0000-0000-0000000000a1')::text, true);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select throws_ok($$select public.delete_recipe(current_setting('test.home')::uuid, current_setting('test.dish')::uuid)$$,
  '42501', null, 'a member cannot delete a recipe added by someone else');
select lives_ok($$select public.delete_recipe(current_setting('test.home')::uuid, current_setting('test.dish_member')::uuid)$$,
  'a member can delete a recipe they added');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select lives_ok($$select public.delete_recipe(current_setting('test.home')::uuid, current_setting('test.dish')::uuid)$$,
  'the household owner can delete a recipe');
select is((select deleted_at is not null from public.dishes where id = current_setting('test.dish')::uuid), true, 'deletion is a soft delete marker');
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{dish,deletedAt}' is not null, true, 'deleted recipe history remains readable with a deleted marker');
select is((select count(*) from public.recipe_versions where dish_id = current_setting('test.dish')::uuid), 2::bigint, 'versions survive deletion');
select is((select count(*) from public.cooks where dish_id = current_setting('test.dish')::uuid), 1::bigint, 'cooking history survives deletion');
select is((select count(*) from public.search_recipes(current_setting('test.home')::uuid, 'omelette')), 0::bigint, 'deleted recipes leave search');
select is((select count(*) from public.search_recipe_summaries(current_setting('test.home')::uuid, 'egg')), 0::bigint, 'deleted recipes leave ingredient search too');
select is(public.tonight_pick(current_setting('test.home')::uuid, array[current_setting('test.person')::uuid], 'normal',
  array[current_setting('test.dish2')::uuid, current_setting('test.dish_member')::uuid]), null::jsonb, 'deleted recipes leave Tonight');
select lives_ok($$select public.delete_recipe(current_setting('test.home')::uuid, current_setting('test.dish')::uuid)$$, 'deleting twice is idempotent');
select throws_ok($$select public.save_recipe_version(
  current_setting('test.home')::uuid, current_setting('test.dish')::uuid, current_setting('test.v2')::uuid,
  'Edited ghost', 2, 12, current_setting('test.ingredients')::jsonb, current_setting('test.steps_long')::jsonb, null)$$,
  '42501', null, 'a deleted recipe cannot be edited');

-- Ingredient-based search and cursor paging
select is((select count(*) from public.search_recipes(current_setting('test.home')::uuid, 'rolled oats')), 1::bigint, 'recipe search matches current ingredient names');
select is((select row->'dish'->>'id' from public.search_recipe_summaries(current_setting('test.home')::uuid, 'oats') row), current_setting('test.dish2'), 'ingredient search returns the matching recipe summary');
select is((select count(*) from public.search_recipes(current_setting('test.home')::uuid, 'porridge')), 1::bigint, 'recipe name search still works');
select is((select count(*) from public.search_recipe_summaries(current_setting('test.home')::uuid, '', null, null, 1) row where row->'dish'->>'name' = 'Test omelette'), 0::bigint, 'paged search hides deleted recipes');
select is((select count(*) from public.search_recipe_summaries(current_setting('test.home')::uuid, '', 'test porridge', current_setting('test.dish2')::uuid, 1)), 0::bigint, 'search cursor excludes the prior page');

-- Scaled recipe additions and clearing checked items
select lives_ok($$select public.add_scaled_recipe_to_list(
  current_setting('test.home')::uuid, current_setting('test.dish2')::uuid, 2)$$, 'scaled recipe add succeeds');
select is((select amount_text from public.shopping_list_items where household_id = current_setting('test.home')::uuid and normalized_name = 'rolled oat'), '100 g', 'scaled addition doubles grams');
select is((select quantity from public.shopping_list_contributions where household_id = current_setting('test.home')::uuid and dish_id = current_setting('test.dish2')::uuid and ingredient_id = 'milk'), 400::numeric, 'scaled addition doubles millilitres');
select lives_ok($$select public.add_scaled_recipe_to_list(
  current_setting('test.home')::uuid, current_setting('test.dish2')::uuid, 0.5)$$, 're-adding at another scale updates the recipe contribution');
select is((select amount_text from public.shopping_list_items where household_id = current_setting('test.home')::uuid and normalized_name = 'rolled oat'), '25 g', 'scaled addition replaces the recipe amount instead of doubling twice');
select throws_ok($$select public.add_scaled_recipe_to_list(
  current_setting('test.home')::uuid, current_setting('test.dish2')::uuid, 0)$$, '22023', null, 'a zero scale is rejected');
select throws_ok($$select public.add_scaled_recipe_to_list(
  current_setting('test.home')::uuid, current_setting('test.dish')::uuid, 1)$$, '42501', null, 'a deleted recipe cannot be added to the list');
select set_config('test.oats_item', (select id::text from public.shopping_list_items where household_id = current_setting('test.home')::uuid and normalized_name = 'rolled oat'), true);
select set_config('test.milk_item', (select id::text from public.shopping_list_items where household_id = current_setting('test.home')::uuid and normalized_name = 'milk'), true);
select public.tick_shopping_item(current_setting('test.oats_item')::uuid, true);
select is(public.clear_checked_shopping_items(current_setting('test.home')::uuid), 1, 'clearing ticked items removes only checked rows');
select is((select count(*) from public.shopping_list_items where id = current_setting('test.oats_item')::uuid), 0::bigint, 'cleared item is deleted');
select is((select count(*) from public.shopping_list_items where id = current_setting('test.milk_item')::uuid), 1::bigint, 'unticked item stays');
select is((select count(*) from public.shopping_list_contributions where item_id = current_setting('test.oats_item')::uuid), 0::bigint, 'cleared item contributions are deleted');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
select throws_ok($$select public.clear_checked_shopping_items(current_setting('test.home')::uuid)$$, '42501', null, 'an outsider cannot clear another household list');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';

-- Older cooking history pagination
select set_config('test.cook2', public.save_recipe_cook(current_setting('test.home')::uuid,
  'Porridge one', '2024-01-01T08:00:00Z', current_setting('test.dish2')::uuid, current_setting('test.version2')::uuid,
  mutation_id => '10000000-0000-0000-0000-0000000000a2')::text, true);
select set_config('test.cook3', public.save_recipe_cook(current_setting('test.home')::uuid,
  'Porridge two', '2024-02-01T08:00:00Z', current_setting('test.dish2')::uuid, current_setting('test.version2')::uuid,
  mutation_id => '10000000-0000-0000-0000-0000000000a3')::text, true);
select set_config('test.cook4', public.save_recipe_cook(current_setting('test.home')::uuid,
  'Porridge three', '2024-03-01T08:00:00Z', current_setting('test.dish2')::uuid, current_setting('test.version2')::uuid,
  mutation_id => '10000000-0000-0000-0000-0000000000a4')::text, true);
select is((select count(*) from public.recipe_cook_history(current_setting('test.home')::uuid, page_size => 100)), 4::bigint, 'history includes all cooks across months and deleted recipes');
select is((select count(*) from public.recipe_cook_history(current_setting('test.home')::uuid, page_size => 2)), 2::bigint, 'history returns a bounded newest page');
select set_config('test.cursor_at', (select row->>'cookedAt' from public.recipe_cook_history(current_setting('test.home')::uuid, page_size => 2) row order by (row->>'cookedAt')::timestamptz asc, (row->>'id') asc limit 1), true);
select set_config('test.cursor_id', (select row->>'id' from public.recipe_cook_history(current_setting('test.home')::uuid, page_size => 2) row order by (row->>'cookedAt')::timestamptz asc, (row->>'id') asc limit 1), true);
select is((select count(*) from public.recipe_cook_history(current_setting('test.home')::uuid,
  before_at => current_setting('test.cursor_at')::timestamptz,
  before_id => current_setting('test.cursor_id')::uuid, page_size => 2)), 2::bigint, 'history cursor returns the next older page');
select is((select count(*) from public.recipe_cook_history(current_setting('test.home')::uuid,
  before_at => current_setting('test.cursor_at')::timestamptz,
  before_id => current_setting('test.cursor_id')::uuid, page_size => 100) row
  where (row->>'cookedAt')::timestamptz > current_setting('test.cursor_at')::timestamptz), 0::bigint, 'older page never includes newer cooks');
select throws_ok($$select * from public.recipe_cook_history(current_setting('test.home')::uuid, before_at => now(), page_size => 10)$$, '22023', null, 'history cursor requires both fields');
select throws_ok($$select * from public.recipe_cook_history(current_setting('test.home')::uuid, page_size => 0)$$, '22023', null, 'history page size is bounded');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
select throws_ok($$select * from public.recipe_cook_history(current_setting('test.home')::uuid)$$, '42501', null, 'an outsider cannot read another household history');

-- Starter recipe provisioning
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
select is(public.provision_starter_recipes(current_setting('test.other_home')::uuid), 20, 'provisioning creates all 20 starter recipes');
select is(public.provision_starter_recipes(current_setting('test.other_home')::uuid), 0, 'provisioning is idempotent');
select is((select count(*) from public.dishes where household_id = current_setting('test.other_home')::uuid and starter_slug is not null), 20::bigint, 'starter recipes are stored as dishes');
select is((select count(*) from public.recipe_versions v join public.dishes d on d.id = v.dish_id and d.household_id = v.household_id where d.household_id = current_setting('test.other_home')::uuid), 20::bigint, 'each starter recipe has version 1');
select ok((select count(*) from public.search_recipes(current_setting('test.other_home')::uuid, 'aubergine')) >= 1, 'starter ingredient search works');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select throws_ok($$select public.provision_starter_recipes(current_setting('test.other_home')::uuid)$$, '42501', null, 'only a member can provision into a household');
reset role;
insert into public.household_members (household_id, user_id, role)
values (current_setting('test.other_home')::uuid, '00000000-0000-0000-0000-0000000000b1', 'member')
on conflict (household_id, user_id) do nothing;
set local role authenticated;
select set_config('test.starter_dish', (select id::text from public.dishes where household_id = current_setting('test.other_home')::uuid and starter_slug is not null order by starter_slug limit 1), true);
select throws_ok($$select public.delete_recipe(current_setting('test.other_home')::uuid, current_setting('test.starter_dish')::uuid)$$, '42501', null, 'a member cannot delete a starter recipe with no recorded creator');

-- Persistent household Dishlists and export
select set_config('test.list', (public.create_dishlist(current_setting('test.home')::uuid, 'Sunday')->>'id'), true);
select is((select count(*) from public.dishlists where id = current_setting('test.list')::uuid and household_id = current_setting('test.home')::uuid), 1::bigint, 'a household member can create a shared Dishlist');
select throws_ok($$select public.create_dishlist(current_setting('test.home')::uuid, 'sunday')$$, '23505', null, 'Dishlist names are unique per household');
select lives_ok($$select public.set_dishlist_dish(current_setting('test.home')::uuid, current_setting('test.list')::uuid, current_setting('test.dish2')::uuid, true)$$, 'a dish can be added to a Dishlist');
select is((select count(*) from public.dishlist_dishes where dishlist_id = current_setting('test.list')::uuid and dish_id = current_setting('test.dish2')::uuid), 1::bigint, 'Dishlist membership is stored');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select is((select count(*) from public.get_dishlists(current_setting('test.home')::uuid) row where row->>'id' = current_setting('test.list') and exists (
  select 1 from jsonb_array_elements_text(row->'dishIds') as id(value) where id.value = current_setting('test.dish2')
)), 1::bigint, 'household members see the shared Dishlist');
select lives_ok($$select public.set_dishlist_dish(current_setting('test.home')::uuid, current_setting('test.list')::uuid, current_setting('test.dish2')::uuid, false)$$, 'a household member can update a shared Dishlist');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select is((select count(*) from public.dishlist_dishes where dishlist_id = current_setting('test.list')::uuid and dish_id = current_setting('test.dish2')::uuid), 0::bigint, 'member change is visible to the owner');
select throws_ok($$select public.set_dishlist_dish(current_setting('test.home')::uuid, current_setting('test.list')::uuid, current_setting('test.dish')::uuid, true)$$, '42501', null, 'a deleted recipe cannot be added to a Dishlist');
reset role;
select is(jsonb_array_length(public.export_account_data('00000000-0000-0000-0000-0000000000b1'::uuid) -> 'dishlists'), 1, 'account export includes Dishlists');
set local role authenticated;
select throws_ok($$insert into public.dishlists (household_id, name) values (current_setting('test.home')::uuid, 'Direct')$$, '42501', null, 'authenticated clients cannot write Dishlists directly');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
select is((select count(*) from public.dishlists where household_id = current_setting('test.home')::uuid), 0::bigint, 'RLS hides another household Dishlists');
select throws_ok($$select public.set_dishlist_dish(current_setting('test.home')::uuid, gen_random_uuid(), current_setting('test.dish2')::uuid, true)$$, '42501', null, 'an outsider cannot change another household Dishlist');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select lives_ok($$select public.delete_dishlist(current_setting('test.home')::uuid, current_setting('test.list')::uuid)$$, 'a household member can delete a shared Dishlist');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select is((select count(*) from public.dishlists where id = current_setting('test.list')::uuid), 0::bigint, 'deleting a Dishlist removes it');
select is((select count(*) from public.dishlist_dishes where dishlist_id = current_setting('test.list')::uuid), 0::bigint, 'deleting a Dishlist removes its memberships');

select * from finish();
rollback;
