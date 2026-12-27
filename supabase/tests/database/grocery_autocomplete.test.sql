begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(37);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'grocery-owner@example.test', now()),
  ('00000000-0000-0000-0000-0000000000a2', 'grocery-outsider@example.test', now());

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select set_config('test.home', public.create_household('Grocery Home')::text, true);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select set_config('test.other', public.create_household('Grocery Elsewhere')::text, true);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';

-- 1-5: practical grocery units and explicit UI aisles.
select set_config('test.milk', public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Milk',
  quantity => 2, unit => 'bottle', item_aisle => 'Dairy')::text, true);
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'id' = current_setting('test.milk')), '2 bottles', 'bottle units format and merge');
select is((select x->>'aisle' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'id' = current_setting('test.milk')), 'Dairy', 'an explicit aisle override is stored');

select set_config('test.chickpeas', public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Chickpeas',
  quantity => 3, unit => 'can', item_aisle => 'Cupboard')::text, true);
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'id' = current_setting('test.chickpeas')), '3 cans', 'can units format and merge');

select set_config('test.bread', public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Bread',
  quantity => 2, unit => 'loaf', item_aisle => 'Bakery')::text, true);
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'id' = current_setting('test.bread')), '2 loaves', 'loaf units pluralise correctly');

-- 6-8: idempotent replay and conflicting mutation reuse.
select set_config('test.pasta', public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Pasta', quantity => 500, unit => 'g',
  item_aisle => 'Cupboard',
  mutation_id => '10000000-0000-0000-0000-000000000001')::text, true);
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'id' = current_setting('test.pasta')), '500 g', 'grams still merge normally');
select is(public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Pasta', quantity => 500, unit => 'g',
  mutation_id => '10000000-0000-0000-0000-000000000001')::text,
  current_setting('test.pasta'), 'replaying an add returns the original item id');
select is((select x->>'amount' from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'id' = current_setting('test.pasta')), '500 g', 'replaying an add does not double the quantity');
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Pasta', quantity => 250, unit => 'g',
  mutation_id => '10000000-0000-0000-0000-000000000001')$$,
  '23505', null, 'reusing a mutation id with different data is refused');

-- 9-11: regional alias match names merge atomically.
select set_config('test.eggplant', public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Eggplant', quantity => 2, unit => 'piece',
  match_names => array['aubergine', 'eggplant'])::text, true);
select is(public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Aubergine', quantity => 1, unit => 'piece',
  match_names => array['aubergine', 'eggplant'])::text,
  current_setting('test.eggplant'), 'aubergine and eggplant merge into one row');
select is((select amount_text from public.shopping_list_items
  where id = current_setting('test.eggplant')::uuid), '3', 'alias merge sums compatible quantities');
select ok(not exists (
  select 1 from public.shopping_list_items
  where household_id = current_setting('test.home')::uuid and normalized_name = 'aubergine'
), 'no duplicate alias row is created');

-- 12: distinct products stay distinct.
select public.add_shopping_list_item(current_setting('test.home')::uuid, 'Whole milk',
  quantity => 1, unit => 'bottle');
select public.add_shopping_list_item(current_setting('test.home')::uuid, 'Oat milk',
  quantity => 1, unit => 'bottle');
select is((select count(*) from public.shopping_list_items
  where household_id = current_setting('test.home')::uuid
    and name in ('Whole milk', 'Oat milk')), 2::bigint, 'distinct products never merge on a shared word');

-- 13-15: adding to a ticked item restores it to the active list.
select public.tick_shopping_item(current_setting('test.milk')::uuid, true);
select is((select ticked from public.shopping_list_items
  where id = current_setting('test.milk')::uuid), true, 'milk is ticked before the new addition');
select public.add_shopping_list_item(current_setting('test.home')::uuid, 'Milk',
  quantity => 1, unit => 'bottle');
select is((select ticked from public.shopping_list_items
  where id = current_setting('test.milk')::uuid), false, 'adding a ticked item puts it back on the active list');
select is((select amount_text from public.shopping_list_items
  where id = current_setting('test.milk')::uuid), '3 bottles', 'revived item quantity merges');

-- 16-17: undo removes a newly created item and its contribution.
select set_config('test.apples_mut', '10000000-0000-0000-0000-000000000010', true);
select set_config('test.apples', public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Apples', quantity => 4, unit => 'piece',
  mutation_id => current_setting('test.apples_mut')::uuid)::text, true);
select lives_ok($$select public.undo_shopping_list_add(
  current_setting('test.home')::uuid, current_setting('test.apples')::uuid,
  current_setting('test.apples_mut')::uuid)$$, 'undo removes an add contribution');
select is((select count(*) from public.shopping_list_items
  where id = current_setting('test.apples')::uuid), 0::bigint,
  'undo deletes an item with no remaining contributions');

-- 18-20: undo of a merge restores the previous amount.
select set_config('test.merge_mut', '10000000-0000-0000-0000-000000000011', true);
select public.add_shopping_list_item(current_setting('test.home')::uuid, 'Eggplant',
  quantity => 5, unit => 'piece', match_names => array['aubergine', 'eggplant'],
  mutation_id => current_setting('test.merge_mut')::uuid);
select is((select amount_text from public.shopping_list_items
  where id = current_setting('test.eggplant')::uuid), '8', 'merged amount includes the new contribution');
select lives_ok($$select public.undo_shopping_list_add(
  current_setting('test.home')::uuid, current_setting('test.eggplant')::uuid,
  current_setting('test.merge_mut')::uuid)$$, 'undo works on a merged existing item');
select is((select amount_text from public.shopping_list_items
  where id = current_setting('test.eggplant')::uuid), '3', 'undo restores the previous amount');

-- 21-24: undo of a revived item restores its ticked state and is idempotent.
select set_config('test.basil', public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Basil', quantity => 1, unit => 'bunch')::text, true);
select public.tick_shopping_item(current_setting('test.basil')::uuid, true);
select set_config('test.basil_mut', '10000000-0000-0000-0000-000000000012', true);
select public.add_shopping_list_item(current_setting('test.home')::uuid, 'Basil',
  quantity => 1, unit => 'bunch', mutation_id => current_setting('test.basil_mut')::uuid);
select lives_ok($$select public.undo_shopping_list_add(
  current_setting('test.home')::uuid, current_setting('test.basil')::uuid,
  current_setting('test.basil_mut')::uuid, true)$$, 'undo can restore a revived ticked item');
select is((select ticked from public.shopping_list_items
  where id = current_setting('test.basil')::uuid), true, 'undo restores the ticked state');
select is((select amount_text from public.shopping_list_items
  where id = current_setting('test.basil')::uuid), '1 bunch', 'undo restores the original amount');
select lives_ok($$select public.undo_shopping_list_add(
  current_setting('test.home')::uuid, current_setting('test.basil')::uuid,
  current_setting('test.basil_mut')::uuid, true)$$, 'replaying an undo is a safe no-op');

-- 25-28: manual amount edits replace only the manual portion and are idempotent.
select set_config('test.edit_mut', '10000000-0000-0000-0000-000000000013', true);
select is(public.set_shopping_list_item_amount(
  current_setting('test.home')::uuid, current_setting('test.eggplant')::uuid,
  quantity => 250, unit => 'g', estimated => false,
  mutation_id => current_setting('test.edit_mut')::uuid)::text,
  current_setting('test.eggplant'), 'set amount returns the item id');
select is((select amount_text from public.shopping_list_items
  where id = current_setting('test.eggplant')::uuid), '250 g', 'set amount replaces the manual amount');
select is(public.set_shopping_list_item_amount(
  current_setting('test.home')::uuid, current_setting('test.eggplant')::uuid,
  quantity => 250, unit => 'g', estimated => false,
  mutation_id => current_setting('test.edit_mut')::uuid)::text,
  current_setting('test.eggplant'), 'replaying a set amount is idempotent');
select throws_ok($$select public.set_shopping_list_item_amount(
  current_setting('test.home')::uuid, current_setting('test.eggplant')::uuid,
  quantity => 1, unit => 'g',
  mutation_id => current_setting('test.edit_mut')::uuid)$$,
  '23505', null, 'reusing an edit mutation id with different data is refused');

-- 29-32: validation and bounds.
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Bad unit', unit => 'cups')$$,
  '22023', null, 'unknown units are still refused');
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Too heavy', quantity => 1000001, unit => 'g')$$,
  '22023', null, 'excessive quantities are refused');
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, repeat('a', 121))$$,
  '22023', null, 'overlong item names are refused');
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Bad aisle', item_aisle => 'Narnia')$$,
  '22023', null, 'unknown aisle overrides are refused');

-- 33-37: household isolation and authenticated-only permissions.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select throws_ok($$select public.undo_shopping_list_add(
  current_setting('test.home')::uuid, current_setting('test.eggplant')::uuid,
  current_setting('test.merge_mut')::uuid)$$,
  '42501', null, 'an outsider cannot undo another household addition');
select throws_ok($$select public.set_shopping_list_item_amount(
  current_setting('test.home')::uuid, current_setting('test.eggplant')::uuid,
  1, 'g')$$,
  '42501', null, 'an outsider cannot edit another household amount');
select throws_ok($$select public.set_shopping_list_item_amount(
  current_setting('test.other')::uuid, current_setting('test.eggplant')::uuid,
  1, 'g')$$,
  '42501', 'List item unavailable.', 'a foreign item id is refused in the caller''s own household');

set local role anon;
select throws_ok($$select public.add_shopping_list_item(
  current_setting('test.home')::uuid, 'Anon')$$,
  '42501', null, 'anonymous callers cannot execute the grocery RPCs');

reset role;
select is((select count(*) from public.shopping_list_items
  where id = current_setting('test.eggplant')::uuid and amount_text = '250 g'), 1::bigint,
  'rejected outsider calls leave the household item unchanged');

select * from finish();
rollback;
