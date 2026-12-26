begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(55);

insert into auth.users (id, email, email_confirmed_at) values
  ('11111111-1111-1111-1111-111111111111', 'owner@example.test', now()),
  ('22222222-2222-2222-2222-222222222222', 'outsider@example.test', now());

insert into public.households (id, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Allergy group'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Allergy in name'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'Empty ingredients'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4', 'Unverifiable allergy'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'Ranking'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa6', 'Isolation'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7', 'Outsider home'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa8', 'No dishes');

insert into public.household_members (household_id, user_id, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa6', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7', '22222222-2222-2222-2222-222222222222', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa8', '11111111-1111-1111-1111-111111111111', 'owner');

insert into public.people (id, household_id, name, allergies, dislikes, loves) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Sam', array['peanuts'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb02', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Dee', array['dairy'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb03', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Sea', array['shellfish'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb04', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Lee', array[]::text[], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb05', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Sam', array['peanuts'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb06', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'Sam', array['peanuts'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb07', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'Lee', array[]::text[], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb08', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4', 'Pat', array['!!!'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'Ben', array[]::text[], array['mushrooms'], array['roast chicken']),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb10', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa6', 'Iso', array[]::text[], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb11', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa8', 'New', array[]::text[], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb12', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7', 'Out', array[]::text[], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb13', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Nia', array['nuts'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb14', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Seo', array['seafood'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb15', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Shf', array['shell fish'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb16', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Sea2', array['Sea Food'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb17', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'Mar', array['seafood'], array[]::text[], array[]::text[]);

insert into public.dishes (id, household_id, name, current_version_id) values
  ('dddddddd-dddd-dddd-dddd-dddddddddd01', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Peanut butter noodles', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee01'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd02', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Prawn pasta', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee02'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd03', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Butter beans', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee03'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd04', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Plain rice', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee04'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd05', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Peanut noodles', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee05'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd06', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Hidden satay', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee06'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd07', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Steamed rice', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee07'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd08', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'Mystery stew', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee08'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd09', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'Steamed rice', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee09'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd10', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4', 'Steamed rice', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee10'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd11', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'Roast chicken', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee11'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd12', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'Baked fish', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee12'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd13', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'Mushroom risotto', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee13'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd14', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'Old curry', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee14'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd15', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'Recent soup', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee15'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd16', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'Quick toast', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee16'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd17', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'Slow bake', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee17'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd18', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa6', 'Home stew', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee18'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd19', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7', 'Outsider toast', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee19');

insert into public.recipe_versions (id, household_id, dish_id, number, servings, minutes, ingredients, steps) values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'dddddddd-dddd-dddd-dddd-dddddddddd01', 1, 2, 3,
   '[{"id":"i1","name":"Peanut butter","quantity":100,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Cook it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'dddddddd-dddd-dddd-dddd-dddddddddd02', 1, 2, 4,
   '[{"id":"i1","name":"Prawns","quantity":200,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Cook it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee03', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'dddddddd-dddd-dddd-dddd-dddddddddd03', 1, 2, 10,
   '[{"id":"i1","name":"Butter beans","quantity":400,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Cook it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee04', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'dddddddd-dddd-dddd-dddd-dddddddddd04', 1, 2, 25,
   '[{"id":"i1","name":"Rice","quantity":200,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Cook it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee05', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'dddddddd-dddd-dddd-dddd-dddddddddd05', 1, 2, 5,
   '[{"id":"i1","name":"Wheat noodles","quantity":200,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Boil the noodles."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee06', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'dddddddd-dddd-dddd-dddd-dddddddddd06', 1, 2, 4,
   '[{"id":"i1","name":"Chicken","quantity":300,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Stir in peanut sauce."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee07', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'dddddddd-dddd-dddd-dddd-dddddddddd07', 1, 2, 30,
   '[{"id":"i1","name":"Rice","quantity":200,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Cook it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee08', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'dddddddd-dddd-dddd-dddd-dddddddddd08', 1, 2, 5,
   '[]'::jsonb, '[{"id":"s1","text":"Simmer it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee09', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'dddddddd-dddd-dddd-dddd-dddddddddd09', 1, 2, 30,
   '[{"id":"i1","name":"Rice","quantity":200,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Cook it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee10', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4', 'dddddddd-dddd-dddd-dddd-dddddddddd10', 1, 2, 30,
   '[{"id":"i1","name":"Rice","quantity":200,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Cook it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee11', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'dddddddd-dddd-dddd-dddd-dddddddddd11', 1, 2, 40,
   '[{"id":"i1","name":"Chicken","quantity":1000,"unit":"g","estimated":false}]'::jsonb,
   '[{"id":"s1","text":"Heat the oven."},{"id":"s2","text":"Roast it."},{"id":"s3","text":"Rest it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee12', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'dddddddd-dddd-dddd-dddd-dddddddddd12', 1, 2, 20,
   '[{"id":"i1","name":"Fish","quantity":400,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Bake it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee13', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'dddddddd-dddd-dddd-dddd-dddddddddd13', 1, 2, 20,
   '[{"id":"i1","name":"Mushrooms","quantity":300,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Stir it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee14', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'dddddddd-dddd-dddd-dddd-dddddddddd14', 1, 2, 35,
   '[{"id":"i1","name":"Lentils","quantity":300,"unit":"g","estimated":false}]'::jsonb,
   '[{"id":"s1","text":"Soften the onion."},{"id":"s2","text":"Add the lentils."},{"id":"s3","text":"Simmer."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee15', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'dddddddd-dddd-dddd-dddd-dddddddddd15', 1, 2, 15,
   '[{"id":"i1","name":"Carrots","quantity":300,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Simmer it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee16', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'dddddddd-dddd-dddd-dddd-dddddddddd16', 1, 2, 8,
   '[{"id":"i1","name":"Bread","quantity":2,"unit":"piece","estimated":false}]'::jsonb, '[{"id":"s1","text":"Toast it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee17', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'dddddddd-dddd-dddd-dddd-dddddddddd17', 1, 2, 80,
   '[{"id":"i1","name":"Potatoes","quantity":600,"unit":"g","estimated":false}]'::jsonb,
   '[{"id":"s1","text":"Heat the oven."},{"id":"s2","text":"Cut the potatoes."},{"id":"s3","text":"Roast them."},{"id":"s4","text":"Turn halfway."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee18', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa6', 'dddddddd-dddd-dddd-dddd-dddddddddd18', 1, 2, 50,
   '[{"id":"i1","name":"Carrots","quantity":300,"unit":"g","estimated":false}]'::jsonb, '[{"id":"s1","text":"Stew it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee19', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7', 'dddddddd-dddd-dddd-dddd-dddddddddd19', 1, 2, 1,
   '[{"id":"i1","name":"Bread","quantity":1,"unit":"piece","estimated":false}]'::jsonb, '[{"id":"s1","text":"Toast it."}]'::jsonb);

insert into public.cooks (household_id, dish_id, title, cooked_at, eater_ids) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'dddddddd-dddd-dddd-dddd-dddddddddd14', 'Old curry', now() - interval '30 days', array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09']::uuid[]),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'dddddddd-dddd-dddd-dddd-dddddddddd15', 'Recent soup', now() - interval '1 day', array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09']::uuid[]);

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

-- Allergy filtering happens before ranking and uses ingredient, dish-name and step text.
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01']::uuid[], 'quick',
    array['dddddddd-dddd-dddd-dddd-dddddddddd02','dddddddd-dddd-dddd-dddd-dddddddddd03']::uuid[]) #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd04',
  'peanut allergy filters peanut butter'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb02']::uuid[], 'quick',
    array['dddddddd-dddd-dddd-dddd-dddddddddd01','dddddddd-dddd-dddd-dddd-dddddddddd02']::uuid[]) #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd04',
  'dairy allergy filters butter'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb03']::uuid[], 'quick',
    array['dddddddd-dddd-dddd-dddd-dddddddddd01','dddddddd-dddd-dddd-dddd-dddddddddd03']::uuid[]) #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd04',
  'shellfish allergy filters prawns'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb04']::uuid[], 'quick',
    array['dddddddd-dddd-dddd-dddd-dddddddddd02','dddddddd-dddd-dddd-dddd-dddddddddd03']::uuid[]) #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd01',
  'empty allergy list allows the peanut dish'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb13']::uuid[], 'quick',
    array['dddddddd-dddd-dddd-dddd-dddddddddd02','dddddddd-dddd-dddd-dddd-dddddddddd03']::uuid[]) #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd04',
  'a nut allergy excludes peanut dishes'
);
select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01']::uuid[], 'quick',
    array['dddddddd-dddd-dddd-dddd-dddddddddd02','dddddddd-dddd-dddd-dddd-dddddddddd03','dddddddd-dddd-dddd-dddd-dddddddddd04']::uuid[]) is null,
  'no suitable dish when every remaining dish clashes'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb05']::uuid[], 'quick',
    array['dddddddd-dddd-dddd-dddd-dddddddddd06']::uuid[]) #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd07',
  'peanut allergen in the dish name is filtered'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb05']::uuid[], 'quick',
    array['dddddddd-dddd-dddd-dddd-dddddddddd05']::uuid[]) #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd07',
  'peanut allergen in a step is filtered'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb06']::uuid[], 'quick') #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd09',
  'empty ingredient list is not trusted for an allergic eater'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb07']::uuid[], 'quick') #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd08',
  'empty ingredient list is allowed when nobody has an allergy'
);
select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb08']::uuid[], 'quick') is null,
  'unverifiable allergy text returns no recommendation'
);
select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa8'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb11']::uuid[], 'quick') is null,
  'household with no dishes returns no recommendation'
);

-- Seafood aliases, punctuation/case variations and plurals expand to shellfish and fish words.
select ok(
  butterthumb_private.allergen_terms('seafood') && butterthumb_private.food_lexemes('prawns'),
  'seafood allergy expands to shellfish food words'
);
select ok(
  butterthumb_private.allergen_terms('seafood') && butterthumb_private.food_lexemes('salmon'),
  'seafood allergy expands to fish food words'
);
select ok(
  butterthumb_private.allergen_terms('shell fish') && butterthumb_private.food_lexemes('prawns'),
  'two-word shell fish allergy expands to shellfish food words'
);
select ok(
  butterthumb_private.allergen_terms('shell-fish') && butterthumb_private.food_lexemes('prawns'),
  'hyphenated shell-fish allergy expands to shellfish food words'
);
select ok(
  butterthumb_private.allergen_terms('Sea Food') && butterthumb_private.food_lexemes('prawns'),
  'mixed-case sea food allergy expands to shellfish food words'
);
select ok(
  butterthumb_private.allergen_terms('seafoods') && butterthumb_private.food_lexemes('prawns'),
  'plural seafoods allergy expands to shellfish food words'
);
select ok(
  butterthumb_private.allergen_terms('crustaceans') && butterthumb_private.food_lexemes('prawns'),
  'crustaceans allergy expands to shellfish food words'
);
select ok(
  butterthumb_private.allergen_terms('fish') && butterthumb_private.food_lexemes('Whitefish'),
  'fish allergy catches whitefish spelling'
);
select ok(
  butterthumb_private.allergen_terms('shellfish') && butterthumb_private.food_lexemes('Seafood mix'),
  'shellfish allergy catches seafood food words'
);
select ok(
  butterthumb_private.allergen_terms('seafood') && butterthumb_private.food_lexemes('Sea food stew'),
  'seafood allergy catches a sea food dish name'
);
select ok(
  butterthumb_private.allergen_terms('prawn') && butterthumb_private.food_lexemes('prawns'),
  'singular allergen matches a plural food word'
);
select ok(
  butterthumb_private.allergen_terms('prawns') && butterthumb_private.food_lexemes('prawn'),
  'plural allergen matches a singular food word'
);
select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb14']::uuid[], 'normal',
    array['dddddddd-dddd-dddd-dddd-dddddddddd01','dddddddd-dddd-dddd-dddd-dddddddddd03','dddddddd-dddd-dddd-dddd-dddddddddd04']::uuid[]) is null,
  'a seafood allergy never picks a prawn dish'
);
select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb15']::uuid[], 'normal',
    array['dddddddd-dddd-dddd-dddd-dddddddddd01','dddddddd-dddd-dddd-dddd-dddddddddd03','dddddddd-dddd-dddd-dddd-dddddddddd04']::uuid[]) is null,
  'a shell fish allergy never picks a prawn dish'
);
select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb16']::uuid[], 'normal',
    array['dddddddd-dddd-dddd-dddd-dddddddddd01','dddddddd-dddd-dddd-dddd-dddddddddd03','dddddddd-dddd-dddd-dddd-dddddddddd04']::uuid[]) is null,
  'a Sea Food allergy never picks a prawn dish'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb14']::uuid[], 'quick') #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd01',
  'a seafood allergy still picks a safe dish'
);
select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb17']::uuid[], 'normal',
    array['dddddddd-dddd-dddd-dddd-dddddddddd11','dddddddd-dddd-dddd-dddd-dddddddddd13','dddddddd-dddd-dddd-dddd-dddddddddd14','dddddddd-dddd-dddd-dddd-dddddddddd15','dddddddd-dddd-dddd-dddd-dddddddddd16','dddddddd-dddd-dddd-dddd-dddddddddd17']::uuid[]) is null,
  'a seafood allergy excludes a fish dish as well as shellfish'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb17']::uuid[], 'normal',
    array['dddddddd-dddd-dddd-dddd-dddddddddd12','dddddddd-dddd-dddd-dddd-dddddddddd13','dddddddd-dddd-dddd-dddd-dddddddddd14','dddddddd-dddd-dddd-dddd-dddddddddd15','dddddddd-dddd-dddd-dddd-dddddddddd16','dddddddd-dddd-dddd-dddd-dddddddddd17']::uuid[]) #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd11',
  'a seafood allergy still allows a non-seafood dish'
);

-- Missing or invalid eater input is handled without dropping restrictions.
select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array[]::uuid[], 'normal') is null,
  'empty eater list returns no recommendation'
);
select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    null::uuid[], 'normal') is null,
  'missing eater list returns no recommendation'
);
select throws_ok(
  $$select public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid, array[null::uuid], 'normal')$$,
  '22023', null, 'null eater is rejected'
);
select throws_ok(
  $$select public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid, array['99999999-9999-9999-9999-999999999999'::uuid], 'normal')$$,
  '22023', null, 'unknown eater is rejected'
);
select throws_ok(
  $$select public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid, array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb12'::uuid], 'normal')$$,
  '22023', null, 'eater from another household is rejected'
);
select throws_ok(
  $$select public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid, array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb04'::uuid], 'slow')$$,
  '22023', null, 'unsupported mode is rejected'
);
select throws_ok(
  $$select public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid, array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb04'::uuid], 'normal', array[null::uuid])$$,
  '22023', null, 'null excluded dish is rejected'
);

-- Household scoping and exclusions.
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa6'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb10']::uuid[], 'normal') #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd18',
  'another household faster dish is not considered'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa6'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb10']::uuid[], 'normal',
    array['dddddddd-dddd-dddd-dddd-dddddddddd19']::uuid[]) #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd18',
  'excluding another household dish leaves the own dish available'
);

set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select throws_ok(
  $$select public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid, array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09'::uuid], 'normal')$$,
  '42501', null, 'nonmember cannot request tonight for a household'
);
select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb12']::uuid[], 'normal') #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd19',
  'member sees their own household recommendation'
);
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

-- Ranking: love, dislike, history, mode and exclusions.
select set_config('test.love_pick', public.tonight_pick(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid,
  array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09']::uuid[], 'normal',
  array['dddddddd-dddd-dddd-dddd-dddddddddd13','dddddddd-dddd-dddd-dddd-dddddddddd14','dddddddd-dddd-dddd-dddd-dddddddddd15','dddddddd-dddd-dddd-dddd-dddddddddd16','dddddddd-dddd-dddd-dddd-dddddddddd17']::uuid[]
)::text, true);
select is(current_setting('test.love_pick')::jsonb #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd11', 'loved dish wins a close ranking');
select is(current_setting('test.love_pick')::jsonb #>> '{reason}',
  '40 minutes. Ben loves roast chicken.', 'reason cites the stored love and real time');

select set_config('test.dislike_pick', public.tonight_pick(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid,
  array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09']::uuid[], 'normal',
  array['dddddddd-dddd-dddd-dddd-dddddddddd11','dddddddd-dddd-dddd-dddd-dddddddddd14','dddddddd-dddd-dddd-dddd-dddddddddd15','dddddddd-dddd-dddd-dddd-dddddddddd16','dddddddd-dddd-dddd-dddd-dddddddddd17']::uuid[]
)::text, true);
select is(current_setting('test.dislike_pick')::jsonb #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd12', 'disliked dish loses a close ranking');
select is(current_setting('test.dislike_pick')::jsonb #>> '{reason}',
  '20 minutes. You''ve never made this one.', 'reason states the real never-made fact');

select set_config('test.history_pick', public.tonight_pick(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid,
  array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09']::uuid[], 'normal',
  array['dddddddd-dddd-dddd-dddd-dddddddddd11','dddddddd-dddd-dddd-dddd-dddddddddd12','dddddddd-dddd-dddd-dddd-dddddddddd13','dddddddd-dddd-dddd-dddd-dddddddddd16','dddddddd-dddd-dddd-dddd-dddddddddd17']::uuid[]
)::text, true);
select is(current_setting('test.history_pick')::jsonb #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd14', 'long-ago dish beats a dish made yesterday');
select is(current_setting('test.history_pick')::jsonb #>> '{reason}',
  '35 minutes. Last made on ' || to_char((now() - interval '30 days') at time zone 'UTC', 'YYYY-MM-DD') || '.',
  'reason cites the real last-made date');
select ok((current_setting('test.history_pick')::jsonb #> '{missing}') = '[]'::jsonb,
  'missing stays empty without a shopping-list source');

select set_config('test.quick_pick', public.tonight_pick(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid,
  array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09']::uuid[], 'quick',
  array['dddddddd-dddd-dddd-dddd-dddddddddd11','dddddddd-dddd-dddd-dddd-dddddddddd13','dddddddd-dddd-dddd-dddd-dddddddddd14','dddddddd-dddd-dddd-dddd-dddddddddd15','dddddddd-dddd-dddd-dddd-dddddddddd17']::uuid[]
)::text, true);
select is(current_setting('test.quick_pick')::jsonb #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd16', 'quick mode prefers the faster suitable dish');
select is(current_setting('test.quick_pick')::jsonb #>> '{reason}',
  '8 minutes. Quick enough for tonight. You''ve never made this one.',
  'quick reason uses only real time and history');

select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09']::uuid[], 'quick',
    array['dddddddd-dddd-dddd-dddd-dddddddddd11','dddddddd-dddd-dddd-dddd-dddddddddd12','dddddddd-dddd-dddd-dddd-dddddddddd13','dddddddd-dddd-dddd-dddd-dddddddddd14','dddddddd-dddd-dddd-dddd-dddddddddd15','dddddddd-dddd-dddd-dddd-dddddddddd16']::uuid[]) is null,
  'quick mode returns nothing when no dish fits the time'
);

select set_config('test.cant_pick', public.tonight_pick(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid,
  array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09']::uuid[], 'cant_be_bothered',
  array['dddddddd-dddd-dddd-dddd-dddddddddd11','dddddddd-dddd-dddd-dddd-dddddddddd12','dddddddd-dddd-dddd-dddd-dddddddddd13','dddddddd-dddd-dddd-dddd-dddddddddd14','dddddddd-dddd-dddd-dddd-dddddddddd15']::uuid[]
)::text, true);
select is(current_setting('test.cant_pick')::jsonb #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd16', 'cant-be-bothered mode prefers fewer steps and minutes');
select is(current_setting('test.cant_pick')::jsonb #>> '{reason}',
  '8 minutes, 1 step. You''ve never made this one.',
  'cant-be-bothered reason cites real steps and time');

select is(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09']::uuid[], 'quick',
    array['dddddddd-dddd-dddd-dddd-dddddddddd16']::uuid[]) #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd12',
  'excluding a dish moves to the next ranked option'
);
select ok(
  public.tonight_pick('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb09']::uuid[], 'normal',
    array['dddddddd-dddd-dddd-dddd-dddddddddd11','dddddddd-dddd-dddd-dddd-dddddddddd12','dddddddd-dddd-dddd-dddd-dddddddddd13','dddddddd-dddd-dddd-dddd-dddddddddd14','dddddddd-dddd-dddd-dddd-dddddddddd15','dddddddd-dddd-dddd-dddd-dddddddddd16','dddddddd-dddd-dddd-dddd-dddddddddd17']::uuid[]) is null,
  'excluding every dish returns no recommendation'
);

select * from finish();
rollback;
