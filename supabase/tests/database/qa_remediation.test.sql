begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(16);

-- Independent QA verification of remediation findings from the security and food-safety audits.
-- C6/C4 compound allergen aliases (food-safety H1/M5) are exercised through the real database
-- helper used by tonight_pick.
select ok(butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Orzo'),
  'C6 compound: gluten allergy covers orzo');
select ok(butterthumb_private.allergen_terms('wheat') && butterthumb_private.food_lexemes('Soy sauce'),
  'C6 compound: wheat allergy covers soy sauce');
select ok(butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Soy sauce'),
  'C6 compound: gluten allergy covers soy sauce');
select ok(butterthumb_private.allergen_terms('celery') && butterthumb_private.food_lexemes('Vegetable stock'),
  'C6 compound: celery allergy covers vegetable stock');
select ok(butterthumb_private.allergen_terms('fish') && butterthumb_private.food_lexemes('Worcestershire sauce'),
  'C6 compound: fish allergy covers Worcestershire sauce');
select ok(butterthumb_private.allergen_terms('sesame') && butterthumb_private.food_lexemes('Hummus'),
  'C6 compound: sesame allergy covers hummus');
select ok(butterthumb_private.allergen_terms('tree nuts') && butterthumb_private.food_lexemes('Pesto'),
  'C6 compound: tree nut allergy covers pesto');
select ok(butterthumb_private.allergen_terms('peanuts') && butterthumb_private.food_lexemes('Satay sauce'),
  'C6 compound: peanut allergy covers satay sauce');
select ok(butterthumb_private.allergen_terms('egg') && butterthumb_private.food_lexemes('Albumen powder'),
  'C6 alias: egg allergy covers albumen');
select ok(butterthumb_private.allergen_terms('dairy') && butterthumb_private.food_lexemes('Whey powder'),
  'C6 alias: dairy allergy covers whey');
select ok(butterthumb_private.allergen_terms('dairy') && butterthumb_private.food_lexemes('Casein'),
  'C6 alias: dairy allergy covers casein');
select ok(butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Malt vinegar'),
  'C6 alias: gluten allergy covers malt vinegar');
select ok(not (butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Tamari')),
  'C6 control: tamari stays gluten-free');
select ok(not (butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Vinegar')),
  'C6 control: plain vinegar is not flagged as gluten');

-- C8 oracle (security finding 5): an outsider sees the same error for an unknown item UUID and
-- for an existing item in another household.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'qa-owner@example.test', now()),
  ('00000000-0000-0000-0000-0000000000e2', 'qa-outsider@example.test', now());
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select set_config('qa.home', public.create_household('QA remediation home')::text, true);
select set_config('qa.item', public.add_shopping_list_item(
  current_setting('qa.home')::uuid, 'Milk', quantity => 1, unit => 'l',
  mutation_id => '30000000-0000-0000-0000-000000000001')::text, true);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select set_config('qa.other', public.create_household('QA outsider home')::text, true);
select throws_ok(
  $$select public.tick_shopping_item('00000000-0000-0000-0000-00000000ffff', true)$$,
  '42501', 'List item unavailable.',
  'C8 oracle: unknown item UUID reports List item unavailable');
select throws_ok(
  format('select public.tick_shopping_item(%L::uuid, true)', current_setting('qa.item')),
  '42501', 'List item unavailable.',
  'C8 oracle: foreign household item reports the same List item unavailable message');

select * from finish();
rollback;
