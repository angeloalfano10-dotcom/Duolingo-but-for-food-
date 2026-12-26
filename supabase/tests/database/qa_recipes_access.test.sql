begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(31);

insert into auth.users (id, email, email_confirmed_at) values
  ('44444444-4444-4444-8444-000000000001', 'qa-access-owner@example.test', now()),
  ('44444444-4444-4444-8444-000000000002', 'qa-access-member@example.test', now()),
  ('44444444-4444-4444-8444-000000000003', 'qa-access-outsider@example.test', now());

set local role authenticated;
set local request.jwt.claim.sub = '44444444-4444-4444-8444-000000000001';
select set_config('qa.home', public.create_household('QA Access Home')::text, true);
select set_config('qa.ingredients',
  '[{"id":"salt","name":"Salt","quantity":2,"unit":"tsp","estimated":false}]', true);
select set_config('qa.steps',
  '[{"id":"roast","text":"Roast it.","timerSeconds":3600}]', true);
select set_config('qa.changes',
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1.5}]', true);

set local request.jwt.claim.sub = '44444444-4444-4444-8444-000000000003';
select set_config('qa.elsewhere', public.create_household('QA Access Elsewhere')::text, true);
select set_config('qa.other_person', saved.id::text, true)
from public.save_household_person(
  current_setting('qa.elsewhere')::uuid, 'Other Jo', array['shellfish'],
  array[]::text[], array[]::text[]
) as saved;

reset role;
insert into public.household_members (household_id, user_id, role)
values (current_setting('qa.home')::uuid, '44444444-4444-4444-8444-000000000002', 'member');

set local role service_role;
select set_config('qa.dish', public.create_recipe(
  '44444444-4444-4444-8444-000000000001', current_setting('qa.home')::uuid,
  'QA Chicken', 4, 60, current_setting('qa.ingredients')::jsonb,
  current_setting('qa.steps')::jsonb)::text, true);
select set_config('qa.version', (select current_version_id from public.dishes
  where id = current_setting('qa.dish')::uuid)::text, true);

set local role authenticated;
set local request.jwt.claim.sub = '44444444-4444-4444-8444-000000000001';
select set_config('qa.mutation', '55555555-5555-4555-8555-000000000001', true);
select set_config('qa.cook', public.save_recipe_cook(
  current_setting('qa.home')::uuid, 'QA Chicken', '2026-12-11T00:00:00Z',
  current_setting('qa.dish')::uuid, current_setting('qa.version')::uuid,
  mutation_id => current_setting('qa.mutation')::uuid)::text, true);

select is(public.save_recipe_cook(
  current_setting('qa.home')::uuid, 'QA Chicken', '2026-12-11T00:00:00Z',
  current_setting('qa.dish')::uuid, current_setting('qa.version')::uuid,
  mutation_id => current_setting('qa.mutation')::uuid)::text,
  current_setting('qa.cook'), 'identical retry returns the original cook'); -- 1

select lives_ok($$select public.save_recipe_cook(
  current_setting('qa.home')::uuid, 'QA null mutation', '2026-12-02T00:00:00Z')$$,
  'a cook without a mutation id can be saved'); -- 2
select lives_ok($$select public.save_recipe_cook(
  current_setting('qa.home')::uuid, 'QA null mutation', '2026-12-02T00:00:00Z')$$,
  'a second cook without a mutation id is allowed'); -- 3
select is((select count(*) from public.cooks
  where household_id = current_setting('qa.home')::uuid and title = 'QA null mutation'),
  2::bigint, 'null mutation ids do not deduplicate'); -- 4

select set_config('qa.trim_cook', public.save_recipe_cook(
  current_setting('qa.home')::uuid, '  QA Trimmed  ', '2026-12-03T00:00:00Z',
  mutation_id => '55555555-5555-4555-8555-000000000002')::text, true);
select is(public.save_recipe_cook(
  current_setting('qa.home')::uuid, 'QA Trimmed', '2026-12-03T00:00:00Z',
  mutation_id => '55555555-5555-4555-8555-000000000002')::text,
  current_setting('qa.trim_cook'), 'retry compares the trimmed cook title'); -- 5

select throws_ok($$select public.save_recipe_cook(
  current_setting('qa.home')::uuid, 'Foreign eater', '2026-12-04T00:00:00Z',
  eaters => array[current_setting('qa.other_person')::uuid])$$,
  '22023', null, 'a cook cannot tag a person from another household'); -- 6

select throws_ok($$select public.save_recipe_cook(
  current_setting('qa.home')::uuid, 'Foreign photo', '2026-12-04T00:00:00Z',
  photo => current_setting('qa.elsewhere') || '/cook.jpg')$$,
  '22023', null, 'a cook cannot use a photo key from another household'); -- 7

select throws_ok($$delete from public.recipe_versions
  where id = current_setting('qa.version')::uuid$$,
  '42501', null, 'clients cannot delete recipe versions'); -- 8

set local role service_role;
select set_config('qa.low', public.create_recipe_proposal(
  '44444444-4444-4444-8444-000000000001', current_setting('qa.cook')::uuid,
  current_setting('qa.version')::uuid, '[]'::jsonb, 'Not sure yet', 'low') ->> 'id', true);

set local role authenticated;
set local request.jwt.claim.sub = '44444444-4444-4444-8444-000000000001';
select is((select status from public.recipe_proposals
  where id = current_setting('qa.low')::uuid),
  'pending', 'a low-confidence clarification proposal may have no changes'); -- 9

set local role service_role;
select throws_ok($$select public.create_recipe_proposal(
  '44444444-4444-4444-8444-000000000001', current_setting('qa.cook')::uuid,
  current_setting('qa.version')::uuid, '[]'::jsonb, 'Confident but empty', 'high')$$,
  '22023', null, 'a high-confidence proposal needs at least one change'); -- 10

select throws_ok($$select public.create_recipe_proposal(
  '44444444-4444-4444-8444-000000000001', current_setting('qa.cook')::uuid,
  current_setting('qa.version')::uuid, '{"target":"ingredient"}'::jsonb,
  'Not an array', 'high')$$,
  '22023', null, 'recipe changes must be an array'); -- 11

select throws_ok($$select public.create_recipe_proposal(
  '44444444-4444-4444-8444-000000000001', current_setting('qa.cook')::uuid,
  current_setting('qa.version')::uuid,
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1.5},
    {"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1}]'::jsonb,
  'Duplicate edit', 'high')$$,
  '22023', null, 'a field can only be edited once per proposal'); -- 12

select throws_ok($$select public.create_recipe_proposal(
  '44444444-4444-4444-8444-000000000001', current_setting('qa.cook')::uuid,
  current_setting('qa.version')::uuid,
  '[{"target":"ingredient","targetId":"salt","field":"name","from":"Salt","to":"Sea salt"}]'::jsonb,
  'Rename ingredient', 'high')$$,
  '22023', null, 'unsupported edit fields are rejected before persistence'); -- 13

select throws_ok($$select public.create_recipe_proposal(
  '44444444-4444-4444-8444-000000000001', current_setting('qa.cook')::uuid,
  current_setting('qa.version')::uuid,
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":3,"to":1}]'::jsonb,
  'Stale from value', 'high')$$,
  '22023', null, 'a change must match the base recipe value'); -- 14

select set_config('qa.proposal', public.create_recipe_proposal(
  '44444444-4444-4444-8444-000000000001', current_setting('qa.cook')::uuid,
  current_setting('qa.version')::uuid, current_setting('qa.changes')::jsonb,
  'Less salt', 'high') ->> 'id', true);
select set_config('qa.reject', public.create_recipe_proposal(
  '44444444-4444-4444-8444-000000000001', current_setting('qa.cook')::uuid,
  current_setting('qa.version')::uuid, current_setting('qa.changes')::jsonb,
  'Discard', 'high') ->> 'id', true);

set local role authenticated;
set local request.jwt.claim.sub = '44444444-4444-4444-8444-000000000001';
select is(public.accept_recipe_proposal(current_setting('qa.proposal')::uuid) #>> '{number}',
  '2', 'accepting a proposal appends version 2'); -- 15
select throws_ok($$select public.accept_recipe_proposal(
  current_setting('qa.proposal')::uuid)$$,
  '40001', null, 'an accepted proposal cannot be accepted twice'); -- 16
select throws_ok($$select public.reject_recipe_proposal(
  current_setting('qa.proposal')::uuid)$$,
  '40001', null, 'an accepted proposal cannot be rejected afterwards'); -- 17
select lives_ok($$select public.reject_recipe_proposal(
  current_setting('qa.reject')::uuid)$$,
  'members can reject a pending proposal'); -- 18
select is(public.restore_recipe_version(current_setting('qa.dish')::uuid,
  current_setting('qa.version')::uuid) #>> '{number}',
  '3', 'restoring an old version appends a new version'); -- 19
select is(public.restore_recipe_version(current_setting('qa.dish')::uuid,
  current_setting('qa.version')::uuid) #>> '{number}',
  '4', 'restoring the same old version again appends another version'); -- 20
select is((select count(*) from public.recipe_versions
  where dish_id = current_setting('qa.dish')::uuid),
  4::bigint, 'immutable history keeps every appended version'); -- 21
select is((select ingredients->0->>'quantity' from public.recipe_versions
  where id = current_setting('qa.version')::uuid),
  '2', 'restoring does not rewrite the original version'); -- 22

set local request.jwt.claim.sub = '44444444-4444-4444-8444-000000000002';
select set_config('qa.member_cook', public.save_recipe_cook(
  current_setting('qa.home')::uuid, 'QA Chicken', '2026-12-11T00:00:00Z',
  current_setting('qa.dish')::uuid, current_setting('qa.version')::uuid,
  mutation_id => current_setting('qa.mutation')::uuid)::text, true);
select is((select count(*) from public.cooks
  where household_id = current_setting('qa.home')::uuid
    and client_mutation_id = current_setting('qa.mutation')::uuid),
  2::bigint, 'the same mutation id by another author is a separate cook'); -- 23

set local request.jwt.claim.sub = '44444444-4444-4444-8444-000000000003';
select is((select count(*) from public.search_recipes(
  current_setting('qa.home')::uuid, 'QA')),
  0::bigint, 'outsider search returns no recipes from another household'); -- 24
select is((select count(*) from public.recipe_cooks(
  current_setting('qa.home')::uuid, '2026-12')),
  0::bigint, 'outsider month history is scoped by RLS'); -- 25
select throws_ok($$select public.save_recipe_cook(
  current_setting('qa.home')::uuid, 'Outsider cook', '2026-12-12T00:00:00Z')$$,
  '42501', null, 'outsider cannot log a cook in another household'); -- 26
select is((select count(*) from public.recipe_proposals
  where household_id = current_setting('qa.home')::uuid),
  0::bigint, 'outsider cannot read proposal history'); -- 27
select throws_ok($$select public.accept_recipe_proposal(
  current_setting('qa.reject')::uuid)$$,
  '42501', null, 'outsider cannot accept another household proposal'); -- 28
select throws_ok($$select public.restore_recipe_version(
  current_setting('qa.dish')::uuid, current_setting('qa.version')::uuid)$$,
  '42501', null, 'outsider cannot restore another household recipe'); -- 29

set local role anon;
select throws_ok($$select public.get_recipe(current_setting('qa.dish')::uuid)$$,
  '42501', null, 'anonymous users cannot read a recipe'); -- 30
select throws_ok($$select public.save_recipe_cook(
  current_setting('qa.home')::uuid, 'Anon cook', '2026-12-12T00:00:00Z')$$,
  '42501', null, 'anonymous users cannot save a cook'); -- 31

select * from finish();
rollback;
