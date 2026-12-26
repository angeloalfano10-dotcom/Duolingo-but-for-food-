begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(16);

insert into auth.users (id, email, email_confirmed_at) values
  ('66666666-6666-4666-8666-666666666661', 'safety@example.test', now());

set local role authenticated;
set local request.jwt.claim.sub = '66666666-6666-4666-8666-666666666661';
select set_config('test.home', public.create_household('Safety Home')::text, true);
select set_config('test.ingredients',
  '[{"id":"salt","name":"Salt","quantity":2,"unit":"tsp","estimated":false}]', true);
select set_config('test.steps',
  '[{"id":"roast","text":"Roast the chicken.","timerSeconds":3600,"safetyNote":"Reach 74°C."},{"id":"simmer","text":"Simmer the sauce.","timerSeconds":900},{"id":"serve","text":"Serve hot."}]',
  true);
select set_config('test.changes',
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1.5}]', true);

set local role service_role;
select set_config('test.dish', public.create_recipe(auth.uid(), current_setting('test.home')::uuid,
  'Roast chicken', 4, 70, current_setting('test.ingredients')::jsonb,
  current_setting('test.steps')::jsonb)::text, true);
select set_config('test.version',
  (select current_version_id from public.dishes where id = current_setting('test.dish')::uuid)::text, true);

set local role authenticated;
select set_config('test.cook', public.save_recipe_cook(current_setting('test.home')::uuid,
  'Roast chicken', '2026-12-26T18:00:00Z', current_setting('test.dish')::uuid,
  current_setting('test.version')::uuid,
  mutation_id => '66666666-6666-4666-8666-666666666662')::text, true);

set local role service_role;
select set_config('test.proposal', public.create_recipe_proposal(auth.uid(),
  current_setting('test.cook')::uuid, current_setting('test.version')::uuid,
  current_setting('test.changes')::jsonb, 'Less salt', 'high') ->> 'id', true);

set local role authenticated;

-- Manual acceptance might replace the generated edits with a shorter safety timer.
select throws_ok($$select public.accept_recipe_proposal(
  current_setting('test.proposal')::uuid,
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1.5},
    {"target":"step","targetId":"roast","field":"timerSeconds","from":3600,"to":1800}]'::jsonb)$$,
  '22023', 'A step with a food-safety note cannot be shortened.',
  'manual acceptance cannot shorten a safety-note timer'); -- 1
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,number}', '1',
  'rejected unsafe acceptance leaves version 1 active'); -- 2
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,ingredients,0,quantity}', '2',
  'rejected unsafe acceptance applies none of its edits'); -- 3
select is((select status from public.recipe_proposals where id = current_setting('test.proposal')::uuid),
  'pending', 'rejected unsafe acceptance leaves the proposal pending'); -- 4

-- Legitimate edits still work: extend the safety timer, tweak its wording, edit an ingredient.
select is(public.accept_recipe_proposal(current_setting('test.proposal')::uuid,
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1.5},
    {"target":"step","targetId":"roast","field":"timerSeconds","from":3600,"to":4200},
    {"target":"step","targetId":"roast","field":"text","from":"Roast the chicken.","to":"Roast the chicken until cooked."}]'::jsonb) #>> '{number}',
  '2', 'acceptance can extend a safety timer and edit its wording'); -- 5
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,steps,0,timerSeconds}', '4200',
  'accepted safety timer keeps its longer time'); -- 6
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,steps,0,safetyNote}', 'Reach 74°C.',
  'the safety note is preserved on the new version'); -- 7
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,ingredients,0,quantity}', '1.5',
  'a legitimate ingredient edit still applies'); -- 8
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{previous,steps,0,timerSeconds}', '3600',
  'the original version keeps its original safety timer'); -- 9
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{previous,steps,0,text}', 'Roast the chicken.',
  'the original version keeps its original step text'); -- 10

-- A step without a safety note may still be shortened by hand.
select set_config('test.v2', public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,id}', true);
select set_config('test.cook2', public.save_recipe_cook(current_setting('test.home')::uuid,
  'Roast again', '2026-12-27T18:00:00Z', current_setting('test.dish')::uuid,
  current_setting('test.v2')::uuid,
  mutation_id => '66666666-6666-4666-8666-666666666663')::text, true);
set local role service_role;
select set_config('test.proposal2', public.create_recipe_proposal(auth.uid(),
  current_setting('test.cook2')::uuid, current_setting('test.v2')::uuid,
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":1.5,"to":1.25}]'::jsonb,
  'Less salt again', 'high') ->> 'id', true);
set local role authenticated;
select is(public.accept_recipe_proposal(current_setting('test.proposal2')::uuid,
  '[{"target":"step","targetId":"simmer","field":"timerSeconds","from":900,"to":720}]'::jsonb) #>> '{steps,1,timerSeconds}',
  '720', 'a step without a safety note may be shortened on acceptance'); -- 11
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,number}', '3',
  'the shortened non-safety step becomes version 3'); -- 12

-- Proposal creation enforces the same rule before anything is stored.
select set_config('test.v3', public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,id}', true);
select set_config('test.cook3', public.save_recipe_cook(current_setting('test.home')::uuid,
  'Roast third', '2026-12-28T18:00:00Z', current_setting('test.dish')::uuid,
  current_setting('test.v3')::uuid,
  mutation_id => '66666666-6666-4666-8666-666666666664')::text, true);
set local role service_role;
select throws_ok($$select public.create_recipe_proposal(auth.uid(),
  current_setting('test.cook3')::uuid, current_setting('test.v3')::uuid,
  '[{"target":"step","targetId":"roast","field":"timerSeconds","from":4200,"to":3000}]'::jsonb,
  'Too short', 'high')$$,
  '22023', 'A step with a food-safety note cannot be shortened.',
  'proposal creation rejects a shortened safety timer'); -- 13
select lives_ok($$select public.create_recipe_proposal(auth.uid(),
  current_setting('test.cook3')::uuid, current_setting('test.v3')::uuid,
  '[{"target":"step","targetId":"roast","field":"timerSeconds","from":4200,"to":4200}]'::jsonb,
  'Keep minimum', 'high')$$,
  'a safety timer kept at the same minimum is still allowed'); -- 14
set local role authenticated;
select is((select count(*) from public.recipe_proposals
  where dish_id = current_setting('test.dish')::uuid and reason = 'Too short'),
  0::bigint, 'the rejected proposal is not stored'); -- 15
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,number}', '3',
  'proposal creation checks do not change the active version'); -- 16

select * from finish();
rollback;
