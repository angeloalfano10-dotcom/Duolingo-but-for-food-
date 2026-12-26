begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(90);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000011', 'ben@example.test', now()),
  ('00000000-0000-0000-0000-000000000022', 'sam@example.test', now()),
  ('00000000-0000-0000-0000-000000000033', 'outsider@example.test', now());

-- Household A has Ben (owner) and Sam (accepted member). Household B belongs to the outsider.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select set_config('test.home', public.create_household('Home')::text, true);
select set_config('test.invite',
  public.create_household_invite(current_setting('test.home')::uuid, 'sam@example.test')::text, true);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
select set_config('test.joined',
  public.accept_household_invite(current_setting('test.invite')::uuid)::text, true);
select is(current_setting('test.joined')::uuid, current_setting('test.home')::uuid,
  'a household member can join the shared list');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000033';
select set_config('test.other', public.create_household('Elsewhere')::text, true);

-- Create recipes with overlapping, compatible and incompatible ingredient units.
set local role service_role;
select set_config('test.dish_a', public.create_recipe(
  '00000000-0000-0000-0000-000000000011',
  current_setting('test.home')::uuid, 'Onion soup', 4, 40,
  '[
    {"id":"onion","name":"Onion","quantity":2,"unit":"piece","estimated":false},
    {"id":"salt","name":"Salt","quantity":1,"unit":"tsp","estimated":false},
    {"id":"oil","name":"Olive oil","quantity":1,"unit":"tbsp","estimated":false},
    {"id":"lemon","name":"Lemon","quantity":2,"unit":"piece","estimated":true},
    {"id":"parsley","name":"Parsley","quantity":null,"unit":"piece","estimated":true},
    {"id":"stock","name":"Stock","quantity":500,"unit":"ml","estimated":false}
  ]'::jsonb,
  '[{"id":"step_a","text":"Cook the soup."}]')::text, true);

select set_config('test.dish_b', public.create_recipe(
  '00000000-0000-0000-0000-000000000011',
  current_setting('test.home')::uuid, 'Chickpea curry', 4, 35,
  '[
    {"id":"onion_b","name":"Onions","quantity":1,"unit":"piece","estimated":false},
    {"id":"tomatoes","name":"Chopped tomatoes","quantity":400,"unit":"g","estimated":false},
    {"id":"salt_b","name":"Salt","quantity":2,"unit":"tsp","estimated":false},
    {"id":"coconut","name":"Coconut milk","quantity":200,"unit":"ml","estimated":false},
    {"id":"garam","name":"Garam masala","quantity":2,"unit":"tsp","estimated":false},
    {"id":"chickpeas","name":"Chickpeas","quantity":2,"unit":"piece","estimated":false},
    {"id":"lemon_b","name":"Lemon","quantity":1,"unit":"piece","estimated":false}
  ]'::jsonb,
  '[{"id":"step_b","text":"Simmer the curry."}]')::text, true);

select set_config('test.dish_c', public.create_recipe(
  '00000000-0000-0000-0000-000000000011',
  current_setting('test.home')::uuid, 'Roast chicken', 4, 80,
  '[
    {"id":"onion_c","name":"Onion","quantity":200,"unit":"g","estimated":false},
    {"id":"salt_c","name":"Salt","quantity":null,"unit":"to_taste","estimated":true},
    {"id":"stock_c","name":"Stock","quantity":200,"unit":"g","estimated":false},
    {"id":"chicken","name":"Whole chicken","quantity":1600,"unit":"g","estimated":false},
    {"id":"butter","name":"Butter","quantity":40,"unit":"g","estimated":false}
  ]'::jsonb,
  '[{"id":"step_c","text":"Roast the chicken."}]')::text, true);

select set_config('test.dish_d', public.create_recipe(
  '00000000-0000-0000-0000-000000000011',
  current_setting('test.home')::uuid, 'Garlic toast', 2, 10,
  '[
    {"id":"garlic","name":"Garlic","quantity":2,"unit":"clove","estimated":false},
    {"id":"oil_d","name":"Olive oil","quantity":2,"unit":"tsp","estimated":false},
    {"id":"bread","name":"Bread","quantity":2,"unit":"piece","estimated":false}
  ]'::jsonb,
  '[{"id":"step_d","text":"Toast it."}]')::text, true);

-- Add the first recipe: amounts are formatted safely and sorted later by aisle.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select lives_ok($$select public.add_recipe_to_list(current_setting('test.home')::uuid,
  current_setting('test.dish_a')::uuid)$$, 'a member can add a recipe to the list');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Onion'), '2', 'a quantity with pieces keeps its count');
select is((select x->>'aisle' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Onion'), 'Produce', 'onions sort to Produce');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Salt'), '5 ml', 'a teaspoon is normalized to millilitres');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Parsley'), 'a bit', 'an unknown amount stays clearly unknown');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Lemon'), 'about 2', 'an estimated quantity is marked as approximate');
select is((select count(*) from public.get_shopping_list(current_setting('test.home')::uuid)),
  6::bigint, 'each recipe ingredient creates one shopping line');

-- A second household member adds another recipe: 2 onions + 1 onion becomes 3.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
select lives_ok($$select public.add_recipe_to_list(current_setting('test.home')::uuid,
  current_setting('test.dish_b')::uuid)$$, 'a second household member can add to the same list');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Onion'), '3', '2 onions plus 1 onion becomes 3 onions');
select is((select count(*) from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Onion'), 1::bigint, 'compatible names merge into one line');
select is((select jsonb_array_length(x->'forDishes')
  from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Onion'), 2, 'a merged item names both dishes once');
select is((select (x->'forDishes') @> jsonb_build_array(
    current_setting('test.dish_a')::uuid, current_setting('test.dish_b')::uuid)
  from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Onion'), true, 'the merged item links to both source dishes');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Salt'), '15 ml', '1 tsp plus 2 tsp becomes 15 ml');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Lemon'), 'about 3', 'mixed estimated and exact amounts stay estimated');
select is((select estimated from public.shopping_list_items
  where household_id = current_setting('test.home')::uuid and name = 'Lemon'), true,
  'an estimated contribution keeps the item estimated');
select is((select x->>'aisle' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Coconut milk'), 'Dry goods', 'coconut milk is categorized as Dry goods');
select is((select x->>'aisle' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Chopped tomatoes'), 'Produce', 'tomatoes are categorized as Produce');

-- Re-adding the same dish is idempotent and never doubles its contribution.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select lives_ok($$select public.add_recipe_to_list(current_setting('test.home')::uuid,
  current_setting('test.dish_a')::uuid)$$, 're-adding the same dish succeeds');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Onion'), '3', 're-adding a dish does not double onions');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Salt'), '15 ml', 're-adding a dish does not double salt');
select is((select count(*) from public.shopping_list_contributions
  where household_id = current_setting('test.home')::uuid
    and dish_id = current_setting('test.dish_a')::uuid),
  6::bigint, 'a dish keeps one contribution per ingredient');

-- A revised recipe replaces its old contribution instead of stacking on it.
select set_config('test.cook', public.save_recipe_cook(
  current_setting('test.home')::uuid, 'Onion soup', '2026-12-11T00:00:00Z',
  current_setting('test.dish_a')::uuid,
  (select current_version_id from public.dishes
    where id = current_setting('test.dish_a')::uuid))::text, true);

set local role service_role;
select set_config('test.proposal', public.create_recipe_proposal(
  '00000000-0000-0000-0000-000000000011',
  current_setting('test.cook')::uuid,
  (select current_version_id from public.dishes
    where id = current_setting('test.dish_a')::uuid),
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":1,"to":3}]'::jsonb,
  'More salt', 'high') ->> 'id', true);

set local role authenticated;
select set_config('test.accepted', (public.accept_recipe_proposal(
  current_setting('test.proposal')::uuid) ->> 'number'), true);
select lives_ok($$select public.add_recipe_to_list(current_setting('test.home')::uuid,
  current_setting('test.dish_a')::uuid)$$, 're-adding a revised recipe refreshes its contribution');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Salt'), '25 ml', 'a revised recipe amount replaces rather than stacks');
select is((select count(*) from public.shopping_list_contributions
  where household_id = current_setting('test.home')::uuid
    and dish_id = current_setting('test.dish_a')::uuid),
  6::bigint, 'revising a dish does not duplicate contributions');

-- Incompatible units stay visible side by side instead of being guessed together.
select lives_ok($$select public.add_recipe_to_list(current_setting('test.home')::uuid,
  current_setting('test.dish_c')::uuid)$$, 'a third recipe with incompatible units can be added');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Onion'), '3 + 200 g', 'piece and gram amounts for onions stay separate');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Salt'), '25 ml + to taste', 'measured salt and to-taste salt stay separate');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Stock'), '200 g + 500 ml', 'mass and volume for stock stay separate');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Whole chicken'), '1.6 kg', 'large gram amounts read as kilograms');
select is((select x->>'aisle' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Whole chicken'), 'Meat', 'chicken is categorized as Meat');
select is((select x->>'aisle' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Butter'), 'Dairy', 'butter is categorized as Dairy');

-- Tablespoon and teaspoon amounts merge into millilitres.
select lives_ok($$select public.add_recipe_to_list(current_setting('test.home')::uuid,
  current_setting('test.dish_d')::uuid)$$, 'a fourth recipe can be added');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Olive oil'), '25 ml', '1 tbsp plus 2 tsp becomes 25 ml');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Garlic'), '2 cloves', 'cloves keep their count and unit');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Bread'), '2', 'pieces keep their count');

-- Manual items merge by normalized name and are idempotent through mutation IDs.
select set_config('test.onion_id', (select id::text from public.shopping_list_items
  where household_id = current_setting('test.home')::uuid and name = 'Onion'), true);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
select set_config('test.manual_onion', public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Onions',
  quantity => 1, unit => 'piece',
  mutation_id => '10000000-0000-0000-0000-000000000001')::text, true);
select is(current_setting('test.manual_onion'), current_setting('test.onion_id'),
  'a manual item merges into the matching recipe line');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Onion'), '4 + 200 g', 'manual onions add to the compatible piece amount');
select is(public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Onions',
  quantity => 1, unit => 'piece',
  mutation_id => '10000000-0000-0000-0000-000000000001')::text,
  current_setting('test.manual_onion'), 'a manual item retry returns the original line');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Onion'), '4 + 200 g', 'a manual item retry does not add the amount twice');
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Onions',
  quantity => 2, unit => 'piece',
  mutation_id => '10000000-0000-0000-0000-000000000001')$$,
  '23505', null, 'reusing a mutation ID with different data is refused');

select set_config('test.soap_id', public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Dish soap',
  probably_have => true,
  mutation_id => '10000000-0000-0000-0000-000000000002')::text, true);
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Dish soap'), 'a bit', 'a manual item without an amount is shown as unknown');
select is((select x->>'aisle' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Dish soap'), 'Other', 'an unclassified manual item goes to Other');
select is((select (x->>'probablyHave')::boolean
  from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Dish soap'), true, 'a manual item can be marked probably-have');
select is(public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Dish soap',
  probably_have => true,
  mutation_id => '10000000-0000-0000-0000-000000000002')::text,
  current_setting('test.soap_id'), 'a retried manual item keeps the same identifier');

select public.add_shopping_list_item(current_setting('test.home')::uuid, 'Paprika',
  quantity => 2, unit => 'tsp', estimated => true);
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Paprika'), 'about 10 ml', 'an estimated manual item normalizes units and stays approximate');
select is((select x->>'aisle' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Paprika'), 'Dry goods', 'paprika is categorized as Dry goods');

select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Bad quantity', quantity => -1)$$,
  '22023', null, 'a manual item quantity must be positive');
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Bad taste', quantity => 1, unit => 'to_taste')$$,
  '22023', null, 'to_taste cannot carry a quantity');
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Bad unit', unit => 'cups')$$,
  '22023', null, 'an unknown unit is refused');
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, '   ')$$,
  '22023', null, 'an empty manual item name is refused');

select public.add_shopping_list_item(current_setting('test.home')::uuid, 'Prawns',
  quantity => 100, unit => 'g');
select public.add_shopping_list_item(current_setting('test.home')::uuid, 'Milk',
  quantity => 500, unit => 'ml');
select public.add_shopping_list_item(current_setting('test.home')::uuid, 'Frozen peas',
  quantity => 300, unit => 'g');
select public.add_shopping_list_item(current_setting('test.home')::uuid, 'Orange juice',
  quantity => 500, unit => 'ml');
select is((
  select array_agg(x->>'aisle' order by x->>'name')
  from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' in ('Prawns', 'Milk', 'Frozen peas', 'Orange juice')
), array['Frozen', 'Dairy', 'Drinks', 'Fish'],
  'Fish, Dairy, Frozen and Drinks aisles are categorized');

select is((
  select count(*) from (
    select rank, lag(rank) over () as previous_rank
    from (
      select case x->>'aisle'
        when 'Produce' then 10
        when 'Meat' then 20
        when 'Fish' then 30
        when 'Dairy' then 40
        when 'Bakery' then 50
        when 'Dry goods' then 60
        when 'Frozen' then 70
        when 'Drinks' then 80
        else 90
      end as rank
      from public.get_shopping_list(current_setting('test.home')::uuid) x
    ) ranked
  ) compared
  where previous_rank > rank
), 0::bigint, 'the list is sorted in store-aisle order');
select is((select x->>'aisle' from public.get_shopping_list(current_setting('test.home')::uuid) x
  limit 1), 'Produce', 'Produce starts the store route');

-- Completion and shared tick synchronization.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
select set_config('test.bread_id', (select id::text from public.shopping_list_items
  where household_id = current_setting('test.home')::uuid and name = 'Bread'), true);
select set_config('test.bread_version', (select version::text from public.shopping_list_items
  where id = current_setting('test.bread_id')::uuid), true);
select is(public.tick_shopping_item(
  current_setting('test.bread_id')::uuid, true),
  current_setting('test.bread_version')::integer + 1,
  'ticking an item advances its version');
select is((select ticked from public.shopping_list_items
  where id = current_setting('test.bread_id')::uuid), true, 'the ticked state is saved');
select is((select ticked_by from public.shopping_list_items
  where id = current_setting('test.bread_id')::uuid),
  '00000000-0000-0000-0000-000000000022'::uuid, 'the tick records who completed the item');
select ok((select ticked_at is not null from public.shopping_list_items
  where id = current_setting('test.bread_id')::uuid), 'the tick records when the item was completed');
select set_config('test.bread_ticked_version', (select version::text from public.shopping_list_items
  where id = current_setting('test.bread_id')::uuid), true);
select is(public.tick_shopping_item(current_setting('test.bread_id')::uuid, true),
  current_setting('test.bread_ticked_version')::integer,
  'repeating the same tick does not change the version');

select set_config('test.milk_id', (select id::text from public.shopping_list_items
  where household_id = current_setting('test.home')::uuid and name = 'Milk'), true);
select set_config('test.milk_version', (select version::text from public.shopping_list_items
  where id = current_setting('test.milk_id')::uuid), true);
select set_config('test.milk_v1', public.tick_shopping_item(
  current_setting('test.milk_id')::uuid, true,
  expected_version => current_setting('test.milk_version')::integer,
  mutation_id => '20000000-0000-0000-0000-000000000001')::text, true);
select is(current_setting('test.milk_v1')::integer,
  current_setting('test.milk_version')::integer + 1,
  'an expected version allows a tick and advances it');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select set_config('test.milk_v2', public.tick_shopping_item(
  current_setting('test.milk_id')::uuid, false,
  expected_version => current_setting('test.milk_v1')::integer)::text, true);
select is(current_setting('test.milk_v2')::integer,
  current_setting('test.milk_v1')::integer + 1,
  'another household phone can untick the item');
select is((select ticked from public.shopping_list_items
  where id = current_setting('test.milk_id')::uuid), false, 'the unticked state is saved');
select ok((select ticked_by is null and ticked_at is null from public.shopping_list_items
  where id = current_setting('test.milk_id')::uuid), 'unticking clears completion details');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
select set_config('test.milk_replay', public.tick_shopping_item(
  current_setting('test.milk_id')::uuid, true,
  expected_version => current_setting('test.milk_version')::integer,
  mutation_id => '20000000-0000-0000-0000-000000000001')::text, true);
select is(current_setting('test.milk_replay')::integer,
  current_setting('test.milk_v1')::integer,
  'retrying a tick mutation returns the original resulting version');
select is((select ticked from public.shopping_list_items
  where id = current_setting('test.milk_id')::uuid), false,
  'retrying an old tick does not overwrite a newer change from another phone');
select throws_ok($$select public.tick_shopping_item(
  current_setting('test.milk_id')::uuid, false,
  mutation_id => '20000000-0000-0000-0000-000000000001')$$,
  '23505', null, 'reusing a tick mutation ID with different data is refused');
select throws_ok($$select public.tick_shopping_item(
  current_setting('test.milk_id')::uuid, true,
  expected_version => current_setting('test.milk_version')::integer,
  mutation_id => '20000000-0000-0000-0000-000000000002')$$,
  '40001', null, 'a stale expected version is rejected');
select is(public.tick_shopping_item(
  current_setting('test.milk_id')::uuid, true,
  expected_version => current_setting('test.milk_v2')::integer,
  mutation_id => '20000000-0000-0000-0000-000000000002'),
  current_setting('test.milk_v2')::integer + 1,
  'the current expected version succeeds after conflict');
select throws_ok($$select public.tick_shopping_item(
  current_setting('test.bread_id')::uuid, null)$$,
  '22023', null, 'a tick needs a boolean state');
select throws_ok($$select public.tick_shopping_item(
  '00000000-0000-0000-0000-00000000ffff', true)$$,
  '42501', null, 'ticking a missing item reports it unavailable');

-- Cross-household isolation: the outsider belongs to household B, not A.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000033';
select throws_ok($$select public.get_shopping_list(current_setting('test.home')::uuid)$$,
  '42501', null, 'an outsider cannot read another household list');
select is((select count(*) from public.shopping_list_items), 0::bigint,
  'an outsider sees no shopping items through RLS');
select is((select count(*) from public.shopping_list_contributions), 0::bigint,
  'an outsider sees no shopping contributions through RLS');
select is((select count(*) from public.shopping_lists), 0::bigint,
  'an outsider sees no list header through RLS');
select is((select count(*) from public.shopping_list_tick_requests), 0::bigint,
  'an outsider sees no tick requests through RLS');
select throws_ok($$select public.add_recipe_to_list(
  current_setting('test.home')::uuid, current_setting('test.dish_a')::uuid)$$,
  '42501', null, 'an outsider cannot add a recipe to another household list');
select throws_ok($$select public.add_recipe_to_list(
  current_setting('test.other')::uuid, current_setting('test.dish_a')::uuid)$$,
  '42501', null, 'a household cannot add a dish that belongs to another household');
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Intruder')$$,
  '42501', null, 'an outsider cannot add a manual item to another household');
select throws_ok($$select public.tick_shopping_item(
  current_setting('test.bread_id')::uuid, true)$$,
  '42501', null, 'an outsider cannot tick another household item');
select throws_ok($$insert into public.shopping_list_items
  (household_id, name, normalized_name, aisle)
  values (current_setting('test.home')::uuid, 'Intruder', 'intruder', 'Other')$$,
  '42501', null, 'clients cannot insert shopping items directly');
select throws_ok($$update public.shopping_list_items set ticked = true
  where id = current_setting('test.bread_id')::uuid$$,
  '42501', null, 'clients cannot update shopping items directly');
select is((select count(*) from public.get_shopping_list(
  current_setting('test.other')::uuid)), 0::bigint, 'a household can read its own empty list');
select lives_ok($$select public.add_shopping_list_item(
  current_setting('test.other')::uuid, 'Coffee', quantity => 100, unit => 'g')$$,
  'a household can add to its own list');
select is((select count(*) from public.get_shopping_list(
  current_setting('test.other')::uuid)), 1::bigint, 'the new household sees only its own item');
select is((select x->>'name' from public.get_shopping_list(
  current_setting('test.other')::uuid) x), 'Coffee', 'the household list contains its own item');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select is((select count(*) from public.get_shopping_list(
  current_setting('test.home')::uuid) x where x->>'name' = 'Coffee'), 0::bigint,
  'another household item never leaks into this list');
select ok((select count(*) from public.shopping_list_items) > 0,
  'members can read shopping rows for Realtime');

set local role anon;
select throws_ok($$select public.get_shopping_list(current_setting('test.home')::uuid)$$,
  '42501', null, 'anonymous users cannot call the shopping list API');

reset role;
select is((select count(*) from pg_publication_tables
  where pubname = 'supabase_realtime' and schemaname = 'public'
    and tablename = 'shopping_list_items'), 1::bigint,
  'shopping list items are published for Realtime');
select is((select relreplident::text from pg_class
  where oid = 'public.shopping_list_items'::regclass), 'f',
  'Realtime receives full shopping item rows');

select * from finish();
rollback;
