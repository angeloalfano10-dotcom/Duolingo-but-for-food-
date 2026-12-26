-- Food-safety remediation (C4 database guard): safety-sensitive steps are protected even when
-- the temperature cue is in step text rather than a safetyNote, and a safety step without a
-- stored timer cannot be given a timer through proposal creation or manual acceptance.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

insert into auth.users (id, email, email_confirmed_at) values
  ('77777777-7777-4777-8777-777777777771', 'guards@example.test', now());

set local role authenticated;
set local request.jwt.claim.sub = '77777777-7777-4777-8777-777777777771';
select set_config('test.home', public.create_household('Safety guards home')::text, true);
select set_config('test.ingredients',
  '[{"id":"salt","name":"Salt","quantity":2,"unit":"tsp","estimated":false}]', true);
select set_config('test.steps',
  '[{"id":"cue","text":"Bake the chicken until the centre reaches 74°C.","timerSeconds":2700},{"id":"note","text":"Cook the chicken.","safetyNote":"Reach 74°C."},{"id":"simmer","text":"Simmer the sauce.","timerSeconds":900}]',
  true);

set local role service_role;
select set_config('test.dish', public.create_recipe(auth.uid(), current_setting('test.home')::uuid,
  'Chicken', 4, 70, current_setting('test.ingredients')::jsonb,
  current_setting('test.steps')::jsonb)::text, true);
select set_config('test.version',
  (select current_version_id from public.dishes where id = current_setting('test.dish')::uuid)::text, true);

set local role authenticated;
select set_config('test.cook', public.save_recipe_cook(current_setting('test.home')::uuid,
  'Chicken', '2026-12-26T18:00:00Z', current_setting('test.dish')::uuid,
  current_setting('test.version')::uuid,
  mutation_id => '77777777-7777-4777-8777-777777777772')::text, true);

set local role service_role;
select set_config('test.proposal', public.create_recipe_proposal(auth.uid(),
  current_setting('test.cook')::uuid, current_setting('test.version')::uuid,
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1.5}]'::jsonb,
  'Less salt', 'high') ->> 'id', true);

set local role authenticated;

select throws_ok($$select public.accept_recipe_proposal(
  current_setting('test.proposal')::uuid,
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1.5},
    {"target":"step","targetId":"cue","field":"timerSeconds","from":2700,"to":1200}]'::jsonb)$$,
  '22023', 'A step with a food-safety note cannot be shortened.',
  'manual acceptance cannot shorten a timer protected by a temperature cue'); -- 1
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,number}', '1',
  'rejected acceptance leaves version 1 active'); -- 2
select is((select status from public.recipe_proposals where id = current_setting('test.proposal')::uuid),
  'pending', 'rejected unsafe acceptance leaves the proposal pending'); -- 3

select is(public.accept_recipe_proposal(current_setting('test.proposal')::uuid,
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1.5},
    {"target":"step","targetId":"cue","field":"timerSeconds","from":2700,"to":3000},
    {"target":"step","targetId":"simmer","field":"timerSeconds","from":900,"to":720}]'::jsonb) #>> '{number}',
  '2', 'acceptance may extend a cue timer and shorten a non-safety timer'); -- 4
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,steps,0,timerSeconds}',
  '3000', 'accepted cue timer keeps its extended time'); -- 5
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,steps,2,timerSeconds}',
  '720', 'non-safety timer may be shortened'); -- 6
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,ingredients,0,quantity}',
  '1.5', 'legitimate ingredient edit still applies'); -- 7

select set_config('test.v2', public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,id}', true);
select set_config('test.cook2', public.save_recipe_cook(current_setting('test.home')::uuid,
  'Chicken again', '2026-12-27T18:00:00Z', current_setting('test.dish')::uuid,
  current_setting('test.v2')::uuid,
  mutation_id => '77777777-7777-4777-8777-777777777773')::text, true);

set local role service_role;
select throws_ok($$select public.create_recipe_proposal(auth.uid(),
  current_setting('test.cook2')::uuid, current_setting('test.v2')::uuid,
  '[{"target":"step","targetId":"cue","field":"timerSeconds","from":3000,"to":1500}]'::jsonb,
  'Too short cue', 'high')$$,
  '22023', 'A step with a food-safety note cannot be shortened.',
  'proposal creation rejects shortening a temperature-cue step'); -- 8
select throws_ok($$select public.create_recipe_proposal(auth.uid(),
  current_setting('test.cook2')::uuid, current_setting('test.v2')::uuid,
  '[{"target":"step","targetId":"note","field":"timerSeconds","from":null,"to":600}]'::jsonb,
  'Timer added', 'high')$$,
  '22023', 'A food-safety step cannot have a timer added.',
  'proposal creation rejects a timer added to a safety step without one'); -- 9
set local role authenticated;
select is((select count(*) from public.recipe_proposals
  where dish_id = current_setting('test.dish')::uuid and reason = 'Too short cue'),
  0::bigint, 'the rejected shortened proposal is not stored'); -- 10
set local role authenticated;
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,number}', '2',
  'rejected creation checks leave version 2 active'); -- 11

select * from finish();
rollback;
