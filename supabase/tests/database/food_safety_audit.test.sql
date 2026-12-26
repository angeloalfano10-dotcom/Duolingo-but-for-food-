-- Food-safety regression probes for C6 Tonight allergen screening (remediation of the
-- 2026-12-26 audit). These assertions are the fixed expectations for the confirmed
-- vulnerabilities: compound/derived ingredients match and unsafe dishes are excluded.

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

-- Compound and derived ingredients now expand from the shared dictionary.
select is(
  butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('orzo'),
  true,
  'FIXED C6: gluten allergy expands to orzo'
);
select is(
  butterthumb_private.allergen_terms('wheat') && butterthumb_private.food_lexemes('Soy sauce'),
  true,
  'FIXED C6: wheat allergy expands to soy sauce'
);
select is(
  butterthumb_private.allergen_terms('celery') && butterthumb_private.food_lexemes('Vegetable stock'),
  true,
  'FIXED C6: celery allergy expands to vegetable stock'
);
select is(
  butterthumb_private.allergen_terms('fish') && butterthumb_private.food_lexemes('Worcestershire sauce'),
  true,
  'FIXED C6: fish allergy expands to Worcestershire sauce'
);
select is(
  butterthumb_private.allergen_terms('sesame') && butterthumb_private.food_lexemes('Hummus'),
  true,
  'FIXED C6: sesame allergy expands to hummus'
);
select is(
  butterthumb_private.allergen_terms('tree nuts') && butterthumb_private.food_lexemes('Pesto'),
  true,
  'FIXED C6: tree-nut allergy expands to pesto'
);
select is(
  butterthumb_private.allergen_terms('peanuts') && butterthumb_private.food_lexemes('Satay sauce'),
  true,
  'FIXED C6: peanut allergy expands to satay sauce'
);
select is(
  butterthumb_private.allergen_terms('egg') && butterthumb_private.food_lexemes('Albumen powder'),
  true,
  'FIXED C6: egg allergy expands to albumen'
);
select is(
  butterthumb_private.allergen_terms('dairy') && butterthumb_private.food_lexemes('Whey powder'),
  true,
  'FIXED C6: dairy allergy expands to whey'
);
select is(
  butterthumb_private.allergen_terms('tree nuts') && butterthumb_private.food_lexemes('Marzipan'),
  true,
  'FIXED C6: tree-nut allergy expands to marzipan'
);
select is(
  butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Malt vinegar'),
  true,
  'FIXED C6: gluten allergy expands to malt vinegar'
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

-- Unsafe dishes are excluded when only that dish remains available for the allergic eater.
select ok(
  public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e1']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Baked feta orzo')
  ) is null,
  'FIXED C6: a gluten allergy is not recommended Baked feta orzo despite Orzo'
);
select ok(
  public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e2']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Beef and broccoli stir-fry')
  ) is null,
  'FIXED C6: a wheat allergy is not recommended Beef and broccoli stir-fry despite Soy sauce'
);
select ok(
  public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e3']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Mushroom risotto')
  ) is null,
  'FIXED C6: a celery allergy is not recommended Mushroom risotto despite Vegetable stock'
);
select ok(
  public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e4']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Steak pie')
  ) is null,
  'FIXED C6: a fish allergy is not recommended Steak pie despite Worcestershire sauce'
);
select ok(
  public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e5']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Hummus plate')
  ) is null,
  'FIXED C6: a sesame allergy is not recommended Hummus plate despite hummus'
);
select ok(
  public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e6']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Pesto pasta')
  ) is null,
  'FIXED C6: a tree-nut allergy is not recommended Pesto pasta despite pesto'
);
select ok(
  public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e7']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Satay chicken')
  ) is null,
  'FIXED C6: a peanut allergy is not recommended Satay chicken despite Satay sauce'
);

-- A pick for an allergic eater carries the label and cross-contamination reminder, without
-- claiming the dish is safe.
select ok(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e1']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Plain chicken')
  ) ->> 'reason') ~* 'label'
  and (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e1']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Plain chicken')
  ) ->> 'reason' ~* 'cross-contamination'
  and (public.tonight_pick(
    '00000000-0000-0000-0000-0000000000f2',
    array['00000000-0000-0000-0000-0000000000e1']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000000f2' and name <> 'Plain chicken')
  ) ->> 'reason' !~* '\m(?:safe|allergen[- ]free|free from)\M',
  'FIXED C6: recommendation reason reminds to check labels and cross-contamination without safety claims'
);

select * from finish();
rollback;
