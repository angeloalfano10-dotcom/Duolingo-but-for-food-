begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

-- On a C6-only database the C8 shopping-list table may not exist yet. The real table is used
-- unchanged when present; this minimal stand-in lets the missing integration be verified alone.
create table if not exists public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  normalized_name text not null check (normalized_name <> ''),
  aisle text not null check (btrim(aisle) <> ''),
  probably_have boolean not null default false,
  ticked boolean not null default false
);
grant select on public.shopping_list_items to authenticated;

insert into auth.users (id, email, email_confirmed_at) values
  ('11111111-1111-1111-1111-111111111111', 'owner@example.test', now()),
  ('22222222-2222-2222-2222-222222222222', 'outsider@example.test', now());

insert into public.households (id, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Shopping plan'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'No list'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'Other list');

insert into public.household_members (household_id, user_id, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', '22222222-2222-2222-2222-222222222222', 'owner');

insert into public.people (id, household_id, name, allergies, dislikes, loves) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Sam', array[]::text[], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb02', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Lee', array[]::text[], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb03', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Al', array['peanuts'], array[]::text[], array[]::text[]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb04', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'Out', array[]::text[], array[]::text[], array[]::text[]);

insert into public.dishes (id, household_id, name, current_version_id) values
  ('dddddddd-dddd-dddd-dddd-dddddddddd01', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Tomato rice', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee01'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd02', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Lemon rice', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee02');

insert into public.recipe_versions (id, household_id, dish_id, number, servings, minutes, ingredients, steps) values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'dddddddd-dddd-dddd-dddd-dddddddddd01', 1, 2, 20,
   '[
     {"id":"i1","name":"Chopped tomatoes","quantity":400,"unit":"g","estimated":false},
     {"id":"i2","name":"Rice","quantity":200,"unit":"g","estimated":false},
     {"id":"i3","name":"Sea salt","quantity":null,"unit":"to_taste","estimated":false},
     {"id":"i4","name":"Olive oil","quantity":1,"unit":"tbsp","estimated":false},
     {"id":"i5","name":"Lemon","quantity":1,"unit":"piece","estimated":false},
     {"id":"i6","name":" Lemon ","quantity":1,"unit":"piece","estimated":false}
   ]'::jsonb, '[{"id":"s1","text":"Cook it."}]'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'dddddddd-dddd-dddd-dddd-dddddddddd02', 1, 2, 10,
   '[{"id":"i1","name":"Lemon","quantity":1,"unit":"piece","estimated":false}]'::jsonb,
   '[{"id":"s1","text":"Cook it."}]'::jsonb);

insert into public.shopping_list_items
  (household_id, name, normalized_name, aisle, probably_have, ticked) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Tomatoes', 'tomatoes', 'Produce', false, false),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Rice', 'rice', 'Dry goods', true, false),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Sea salt', 'sea salt', 'Spices', false, true),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Lemons', 'lemons', 'Produce', false, false),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Milk', 'milk', 'Dairy', false, false),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'Rice', 'rice', 'Dry goods', false, false),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'Lemons', 'lemons', 'Produce', false, false);

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

select set_config('test.shopping_pick', public.tonight_pick(
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
  array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01']::uuid[], 'normal'
)::text, true);
select is(current_setting('test.shopping_pick')::jsonb #>> '{dishId}',
  'dddddddd-dddd-dddd-dddd-dddddddddd01',
  'shopping-list items do not change the chosen dish');
select is(current_setting('test.shopping_pick')::jsonb -> 'missing',
  '["chopped tomatoes","lemon"]'::jsonb,
  'missing lists unchecked overlapping ingredients in recipe order, deduplicated');
select ok((current_setting('test.shopping_pick')::jsonb ? 'reason')
  and (current_setting('test.shopping_pick')::jsonb ->> 'minutes') = '20'
  and jsonb_typeof(current_setting('test.shopping_pick')::jsonb -> 'missing') = 'array',
  'the pick keeps the shared TonightPick shape');
select ok((public.tonight_pick(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb03']::uuid[], 'normal') -> 'missing')
    = '["chopped tomatoes","lemon"]'::jsonb
  and (public.tonight_pick(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb03']::uuid[], 'normal') ->> 'reason')
    like '%Check product labels%',
  'missing still computes when an allergy reminder is added');

reset role;
update public.shopping_list_items set ticked = true
where household_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1' and name = 'Lemons';
set local role authenticated;
select is(public.tonight_pick(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01']::uuid[], 'normal') -> 'missing',
  '["chopped tomatoes"]'::jsonb,
  'ticked shopping items no longer count as missing');

reset role;
update public.shopping_list_items set probably_have = true
where household_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1' and name = 'Tomatoes';
set local role authenticated;
select is(public.tonight_pick(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01']::uuid[], 'normal') -> 'missing',
  '[]'::jsonb,
  'probably-have shopping items no longer count as missing');

select is(public.tonight_pick(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb02']::uuid[], 'normal') -> 'missing',
  '[]'::jsonb,
  'another household''s unchecked items never mark this household''s dish missing');

set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select throws_ok(
  $$select public.tonight_pick(
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'::uuid,
    array['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01']::uuid[], 'normal')$$,
  '42501', 'Household unavailable.',
  'a nonmember still cannot compute missing ingredients for another household');

select * from finish();
rollback;
