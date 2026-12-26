begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(21);

insert into auth.users (id, email, email_confirmed_at) values
  ('22222222-2222-4222-8222-000000000001', 'qa-recipe-owner@example.test', now()),
  ('22222222-2222-4222-8222-000000000002', 'qa-recipe-outsider@example.test', now());

set local role authenticated;
set local request.jwt.claim.sub = '22222222-2222-4222-8222-000000000001';
select set_config('qa.home', public.create_household('QA Recipes')::text, true);
select set_config('qa.ingredients',
  '[{"id":"salt","name":"Salt","quantity":null,"unit":"to_taste","estimated":false},{"id":"stock","name":"Stock","quantity":null,"unit":"ml","estimated":true}]',
  true);
select set_config('qa.steps',
  '[{"id":"simmer","text":"Simmer gently.","why":"Build flavour.","lookFor":"Small bubbles.","safetyNote":"Hot liquid.","timerSeconds":900}]',
  true);

set local role service_role;
select lives_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'QA baseline', 2, 20, current_setting('qa.ingredients')::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  'valid recipe with optional fields and to-taste amount is accepted'); -- 1

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Bad ingredients', 2, 20, '{"id":"salt"}'::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '22023', null, 'ingredient payload must be an array'); -- 2

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Empty steps', 2, 20, current_setting('qa.ingredients')::jsonb, '[]'::jsonb)$$,
  '22023', null, 'recipe needs at least one step'); -- 3

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Unknown unit', 2, 20,
  '[{"id":"salt","name":"Salt","quantity":1,"unit":"cups","estimated":false}]'::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '22023', null, 'unknown ingredient units are rejected'); -- 4

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Zero quantity', 2, 20,
  '[{"id":"stock","name":"Stock","quantity":0,"unit":"g","estimated":false}]'::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '22023', null, 'zero quantity is rejected'); -- 5

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Negative quantity', 2, 20,
  '[{"id":"stock","name":"Stock","quantity":-1,"unit":"g","estimated":false}]'::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '22023', null, 'negative quantity is rejected'); -- 6

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'String quantity', 2, 20,
  '[{"id":"stock","name":"Stock","quantity":"2","unit":"g","estimated":false}]'::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '22023', null, 'non-numeric quantity is rejected'); -- 7

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'To taste quantity', 2, 20,
  '[{"id":"salt","name":"Salt","quantity":1,"unit":"to_taste","estimated":false}]'::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '22023', null, 'to-taste ingredients cannot also carry a number'); -- 8

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Duplicate ingredients', 2, 20,
  '[{"id":"salt","name":"Salt","quantity":1,"unit":"tsp","estimated":false},
    {"id":"salt","name":"Sea salt","quantity":1,"unit":"tsp","estimated":false}]'::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '22023', null, 'duplicate ingredient ids are rejected'); -- 9

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Extra ingredient field', 2, 20,
  '[{"id":"salt","name":"Salt","quantity":1,"unit":"tsp","estimated":false,"note":"x"}]'::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '22023', null, 'unknown ingredient fields are rejected'); -- 10

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Missing estimate flag', 2, 20,
  '[{"id":"salt","name":"Salt","quantity":1,"unit":"tsp"}]'::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '22023', null, 'ingredients must declare whether the amount is estimated'); -- 11

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Blank ingredient name', 2, 20,
  '[{"id":"salt","name":"  ","quantity":1,"unit":"tsp","estimated":false}]'::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '22023', null, 'blank ingredient names are rejected'); -- 12

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Duplicate steps', 2, 20, current_setting('qa.ingredients')::jsonb,
  '[{"id":"simmer","text":"Simmer."},{"id":"simmer","text":"Stir."}]'::jsonb)$$,
  '22023', null, 'duplicate step ids are rejected'); -- 13

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Blank step text', 2, 20, current_setting('qa.ingredients')::jsonb,
  '[{"id":"simmer","text":"   "}]'::jsonb)$$,
  '22023', null, 'blank step text is rejected'); -- 14

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Fractional timer', 2, 20, current_setting('qa.ingredients')::jsonb,
  '[{"id":"simmer","text":"Simmer.","timerSeconds":1.5}]'::jsonb)$$,
  '22023', null, 'fractional step timers are rejected'); -- 15

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Null timer', 2, 20, current_setting('qa.ingredients')::jsonb,
  '[{"id":"simmer","text":"Simmer.","timerSeconds":null}]'::jsonb)$$,
  '22023', null, 'null step timers are rejected'); -- 16

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Extra step field', 2, 20, current_setting('qa.ingredients')::jsonb,
  '[{"id":"simmer","text":"Simmer.","image":"x"}]'::jsonb)$$,
  '22023', null, 'unknown step fields are rejected'); -- 17

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Blank step hint', 2, 20, current_setting('qa.ingredients')::jsonb,
  '[{"id":"simmer","text":"Simmer.","why":"   "}]'::jsonb)$$,
  '22023', null, 'blank optional step hints are rejected'); -- 18

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000002', current_setting('qa.home')::uuid,
  'Outsider import', 2, 20, current_setting('qa.ingredients')::jsonb,
  current_setting('qa.steps')::jsonb)$$,
  '42501', null, 'service role imports still require household membership'); -- 19

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Foreign photo', 2, 20, current_setting('qa.ingredients')::jsonb,
  current_setting('qa.steps')::jsonb,
  photo => '33333333-3333-4333-8333-000000000001/photo.jpg')$$,
  '22023', null, 'recipe photo keys must belong to the same household'); -- 20

select throws_ok($$select public.create_recipe(
  '22222222-2222-4222-8222-000000000001', current_setting('qa.home')::uuid,
  'Missing photo', 2, 20, current_setting('qa.ingredients')::jsonb,
  current_setting('qa.steps')::jsonb,
  photo => current_setting('qa.home') || '/missing.jpg')$$,
  '22023', null, 'recipe photo keys must exist in Storage'); -- 21

select * from finish();
rollback;
