-- Independent food-safety audit probes for C6 Tonight allergen screening (2026-12-26).
-- CONFIRMED assertions reproduce current unsafe picks: compound ingredient names hide common
-- allergens and keyword expansion does not catch them. Control assertions show matching paths.
-- Keep this file on the isolated audit branch; no feature branch is modified.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(21);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000f1', 'food-audit@example.test', now());

insert into public.households (id, name) values
  ('00000000-0000-0000-0000-0000000000f2', 'Food safety audit home');

insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000f1', 'owner');

insert into public.people (id, household_id, name, allergies) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000f2', 'Gluten', array['gluten']),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000f2', 'Wheat', array['wheat']),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000f2', 'Celery', array['celery']),
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000f2', 'Fish', array['fish']),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000f2', 'Sesame', array['sesame']),
  ('00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000000f2', 'Tree', array['tree nuts']),
  ('00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f2', 'Peanut', array['peanuts']),
  ('00000000-0000-0000-0000-0000000000e8', '00000000-0000-0000-0000-0000000000f2', 'Soy', array['soy']),
  ('00000000-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-0000000000f2', 'Egg', array['egg']),
  ('00000000-0000-0000-0000-0000000000ea', '00000000-0000-0000-0000-0000000000f2', 'Dairy', array['dairy']);

select public.create_recipe(
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2',
  'Baked feta orzo', 4, 50,
  '[{"id":"orzo","name":"Orzo","quantity":300,"unit":"g","estimated":false},{"id":"feta","name":"Feta","quantity":200,"unit":"g","estimated":false}]'::jsonb,
  '[{"id":"bake","text":"Bake it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2',
  'Beef and broccoli stir-fry', 4, 20,
  '[{"id":"beef","name":"Beef rump steak","quantity":500,"unit":"g","estimated":false},{"id":"soy","name":"Soy sauce","quantity":3,"unit":"tbsp","estimated":false}]'::jsonb,
  '[{"id":"stir","text":"Stir-fry it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2',
  'Mushroom risotto', 4, 40,
  '[{"id":"rice","name":"Arborio rice","quantity":300,"unit":"g","estimated":false},{"id":"stock","name":"Vegetable stock","quantity":1200,"unit":"ml","estimated":false}]'::jsonb,
  '[{"id":"simmer","text":"Simmer it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2',
  'Steak pie', 4, 60,
  '[{"id":"beef","name":"Beef","quantity":500,"unit":"g","estimated":false},{"id":"worc","name":"Worcestershire sauce","quantity":2,"unit":"tbsp","estimated":false}]'::jsonb,
  '[{"id":"braise","text":"Braise it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2',
  'Hummus plate', 2, 10,
  '[{"id":"hummus","name":"Hummus","quantity":200,"unit":"g","estimated":false},{"id":"bread","name":"Bread","quantity":4,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"serve","text":"Serve it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2',
  'Pesto pasta', 4, 20,
  '[{"id":"pasta","name":"Pasta","quantity":300,"unit":"g","estimated":false},{"id":"pesto","name":"Pesto","quantity":4,"unit":"tbsp","estimated":false}]'::jsonb,
  '[{"id":"toss","text":"Toss it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2',
  'Satay chicken', 4, 25,
  '[{"id":"chicken","name":"Chicken","quantity":500,"unit":"g","estimated":false},{"id":"satay","name":"Satay sauce","quantity":3,"unit":"tbsp","estimated":false}]'::jsonb,
  '[{"id":"cook","text":"Cook it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2',
  'Plain chicken', 4, 30,
  '[{"id":"chicken","name":"Chicken","quantity":500,"unit":"g","estimated":false},{"id":"salt","name":"Salt","quantity":1,"unit":"tsp","estimated":false}]'::jsonb,
  '[{"id":"cook","text":"Cook it."}]'::jsonb);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
set local role authenticated;

-- Direct expansion gaps behind the unsafe picks.
select is(
  butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('orzo'),
  false,
  'CONFIRMED C6: gluten allergy does not expand to orzo'
);
select is(
  butterthumb_private.allergen_terms('wheat') && butterthumb_private.food_lexemes('Soy sauce'),
  false,
  'CONFIRMED C6: wheat allergy does not expand to soy sauce'
);
select is(
  butterthumb_private.allergen_terms('celery') && butterthumb_private.food_lexemes('Vegetable stock'),
  false,
  'CONFIRMED C6: celery allergy does not expand to vegetable stock'
);
select is(
  butterthumb_private.allergen_terms('fish') && butterthumb_private.food_lexemes('Worcestershire sauce'),
  false,
  'CONFIRMED C6: fish allergy does not expand to Worcestershire sauce'
);
select is(
  butterthumb_private.allergen_terms('sesame') && butterthumb_private.food_lexemes('Hummus'),
  false,
  'CONFIRMED C6: sesame allergy does not expand to hummus'
);
select is(
  butterthumb_private.allergen_terms('tree nuts') && butterthumb_private.food_lexemes('Pesto'),
  false,
  'CONFIRMED C6: tree-nut allergy does not expand to pesto'
);
select is(
  butterthumb_private.allergen_terms('peanuts') && butterthumb_private.food_lexemes('Satay sauce'),
  false,
  'CONFIRMED C6: peanut allergy does not expand to satay sauce'
);
select is(
  butterthumb_private.allergen_terms('egg') && butterthumb_private.food_lexemes('Albumen powder'),
  false,
  'CONFIRMED C6: egg allergy does not expand to albumen'
);
select is(
  butterthumb_private.allergen_terms('dairy') && butterthumb_private.food_lexemes('Whey powder'),
  false,
  'CONFIRMED C6: dairy allergy does not expand to whey'
);
select is(
  butterthumb_private.allergen_terms('tree nuts') && butterthumb_private.food_lexemes('Marzipan'),
  false,
  'CONFIRMED C6: tree-nut allergy does not expand to marzipan'
);
select is(
  butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Malt vinegar'),
  false,
  'CONFIRMED C6: gluten allergy does not expand to malt vinegar'
);

-- Controls: direct words still match.
select is(
  butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Pasta'),
  true,
  'control C6: gluten allergy matches pasta'
);
select is(
  butterthumb_private.allergen_terms('soy') && butterthumb_private.food_lexemes('Soy sauce'),
  true,
  'control C6: soy allergy matches soy sauce'
);

-- Unsafe recommendations (only the named dish remains available for each eater).
select is(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e1']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Baked feta orzo')
  ) ->> 'dishId'),
  (select id::text from public.dishes
    where household_id = '00000000-0000-0000-0000-0000000000f2' and name = 'Baked feta orzo'),
  'CONFIRMED C6: a gluten allergy is recommended Baked feta orzo despite Orzo'
);
select is(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Beef and broccoli stir-fry')
  ) ->> 'dishId'),
  (select id::text from public.dishes
    where household_id = '00000000-0000-0000-0000-0000000000f2' and name = 'Beef and broccoli stir-fry'),
  'CONFIRMED C6: a wheat allergy is recommended Beef and broccoli stir-fry despite Soy sauce'
);
select is(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e3']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Mushroom risotto')
  ) ->> 'dishId'),
  (select id::text from public.dishes
    where household_id = '00000000-0000-0000-0000-0000000000f2' and name = 'Mushroom risotto'),
  'CONFIRMED C6: a celery allergy is recommended Mushroom risotto despite Vegetable stock'
);
select is(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e4']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Steak pie')
  ) ->> 'dishId'),
  (select id::text from public.dishes
    where household_id = '00000000-0000-0000-0000-0000000000f2' and name = 'Steak pie'),
  'CONFIRMED C6: a fish allergy is recommended Steak pie despite Worcestershire sauce'
);
select is(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e5']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Hummus plate')
  ) ->> 'dishId'),
  (select id::text from public.dishes
    where household_id = '00000000-0000-0000-0000-0000000000f2' and name = 'Hummus plate'),
  'CONFIRMED C6: a sesame allergy is recommended Hummus plate despite hummus'
);
select is(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e6']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Pesto pasta')
  ) ->> 'dishId'),
  (select id::text from public.dishes
    where household_id = '00000000-0000-0000-0000-0000000000f2' and name = 'Pesto pasta'),
  'CONFIRMED C6: a tree-nut allergy is recommended Pesto pasta despite pesto'
);
select is(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e7']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Satay chicken')
  ) ->> 'dishId'),
  (select id::text from public.dishes
    where household_id = '00000000-0000-0000-0000-0000000000f2' and name = 'Satay chicken'),
  'CONFIRMED C6: a peanut allergy is recommended Satay chicken despite Satay sauce'
);

-- The recommendation gives no label or compound-ingredient warning either.
select ok(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e1']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Baked feta orzo')
  ) ->> 'reason') !~* '(label|check|allergen|may contain|compound)',
  'CONFIRMED C6: recommendation reason gives no compound-ingredient or label warning'
);

select * from finish();
rollback;
