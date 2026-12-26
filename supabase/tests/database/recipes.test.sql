begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(30);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000011', 'cook@example.test', now()),
  ('00000000-0000-0000-0000-000000000022', 'outsider@example.test', now());

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select set_config('test.home', public.create_household('Home')::text, true);
select set_config('test.ingredients', '[{"id":"salt","name":"Salt","quantity":2,"unit":"tsp","estimated":false}]', true);
select set_config('test.steps', '[{"id":"roast","text":"Roast it.","timerSeconds":3600}]', true);
select set_config('test.changes', '[{"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1.5}]', true);
select throws_ok($$select public.create_recipe(auth.uid(), current_setting('test.home')::uuid, 'Chicken', 4, 60,
  current_setting('test.ingredients')::jsonb, current_setting('test.steps')::jsonb)$$, '42501', null, 'clients cannot create trusted imports');

set local role service_role;
select set_config('test.dish', public.create_recipe(auth.uid(), current_setting('test.home')::uuid, 'Chicken', 4, 60,
  current_setting('test.ingredients')::jsonb, current_setting('test.steps')::jsonb, 'https://example.test/recipe')::text, true);
select set_config('test.version', (select current_version_id from public.dishes where id = current_setting('test.dish')::uuid)::text, true);

set local role authenticated;
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{dish,sourceUrl}', 'https://example.test/recipe', 'import stores its source');
select is((select count(*) from public.search_recipes(current_setting('test.home')::uuid, 'chick')), 1::bigint, 'search returns household matches');
select set_config('test.cook', public.save_recipe_cook(current_setting('test.home')::uuid, 'Chicken', '2026-12-11T00:00:00Z',
  current_setting('test.dish')::uuid, current_setting('test.version')::uuid,
  mutation_id => '00000000-0000-0000-0000-000000000011')::text, true);
select is(public.save_recipe_cook(current_setting('test.home')::uuid, 'Chicken', '2026-12-11T00:00:00Z',
  current_setting('test.dish')::uuid, current_setting('test.version')::uuid,
  mutation_id => '00000000-0000-0000-0000-000000000011')::text, current_setting('test.cook'), 'a retry returns the original cook id');
select throws_ok($$select public.save_recipe_cook(current_setting('test.home')::uuid, 'Different', '2026-12-11T00:00:00Z',
  current_setting('test.dish')::uuid, current_setting('test.version')::uuid,
  mutation_id => '00000000-0000-0000-0000-000000000011')$$, '23505', null, 'a retry cannot silently change a saved cook');
select lives_ok($$select public.save_recipe_cook(current_setting('test.home')::uuid, 'Earlier', '2026-12-01T00:00:00Z',
  current_setting('test.dish')::uuid, current_setting('test.version')::uuid)$$, 'out-of-order cook can be logged');
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{dish,timesMade}', '2', 'each cook counts once');
select is((public.get_recipe(current_setting('test.dish')::uuid) #>> '{dish,lastMadeAt}')::timestamptz, '2026-12-11T00:00:00Z'::timestamptz, 'older cook cannot move last cooked date backwards');
select is((select count(*) from public.recipe_cooks(current_setting('test.home')::uuid, '2026-12')), 2::bigint, 'cook history is scoped to the given month');
select is((select count(*) from public.recipe_cooks(current_setting('test.home')::uuid, '2026-11')), 0::bigint, 'another month has no cooks');

select lives_ok($$select public.save_recipe_cook(current_setting('test.home')::uuid, 'Standalone', '2026-10-11T00:00:00Z')$$,
  'standalone cooks do not require a dish');
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{dish,timesMade}', '2', 'standalone cook does not change dish totals');
select throws_ok($$select public.save_recipe_cook(current_setting('test.home')::uuid, 'Bad version', '2026-12-11T00:00:00Z',
  version => current_setting('test.version')::uuid)$$, '22023', null, 'a version link requires its own dish');

reset role;
insert into storage.objects (bucket_id, name)
values ('household-photos', current_setting('test.home') || '/cook.jpg');
set local role authenticated;
select set_config('test.photo_cook', public.save_recipe_cook(current_setting('test.home')::uuid,
  'Photo cook', '2026-10-12T00:00:00Z', photo => current_setting('test.home') || '/cook.jpg',
  mutation_id => '00000000-0000-0000-0000-000000000012')::text, true);

reset role;
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'household-photos' and name = current_setting('test.home') || '/cook.jpg';
set local role authenticated;

select is(public.save_recipe_cook(current_setting('test.home')::uuid,
  'Photo cook', '2026-10-12T00:00:00Z', photo => current_setting('test.home') || '/cook.jpg',
  mutation_id => '00000000-0000-0000-0000-000000000012')::text,
  current_setting('test.photo_cook'), 'a saved mutation still resolves after its photo is deleted');
select throws_ok($$select public.save_recipe_cook(current_setting('test.home')::uuid,
  'Changed caption', '2026-10-12T00:00:00Z', photo => current_setting('test.home') || '/cook.jpg',
  mutation_id => '00000000-0000-0000-0000-000000000012')$$,
  '23505', null, 'an altered retry still raises a conflict when its photo is deleted');
select throws_ok($$select public.save_recipe_cook(current_setting('test.home')::uuid,
  'Different cook', '2026-10-12T00:00:00Z', photo => current_setting('test.home') || '/cook.jpg',
  mutation_id => '00000000-0000-0000-0000-000000000013')$$,
  '22023', null, 'a new cook still requires an available photo');

set local role service_role;
select set_config('test.proposal', public.create_recipe_proposal(auth.uid(), current_setting('test.cook')::uuid, current_setting('test.version')::uuid,
  current_setting('test.changes')::jsonb, 'Less salt', 'high') ->> 'id', true);
select set_config('test.competing', public.create_recipe_proposal(auth.uid(), current_setting('test.cook')::uuid, current_setting('test.version')::uuid,
  current_setting('test.changes')::jsonb, 'Another edit', 'high') ->> 'id', true);
select set_config('test.reject', public.create_recipe_proposal(auth.uid(), current_setting('test.cook')::uuid, current_setting('test.version')::uuid,
  current_setting('test.changes')::jsonb, 'Discard this', 'high') ->> 'id', true);
select throws_ok($$select public.create_recipe_proposal(auth.uid(), current_setting('test.cook')::uuid, current_setting('test.version')::uuid,
  '[{"target":"ingredient","targetId":"fiction","field":"quantity","from":2,"to":1.5}]', 'Unknown ingredient', 'high')$$,
  '22023', null, 'server rejects a proposal for an invented ingredient');

select throws_ok($$select public.create_recipe_proposal(auth.uid(), current_setting('test.cook')::uuid,
  '00000000-0000-0000-0000-000000000011', current_setting('test.changes')::jsonb, 'Wrong version', 'high')$$,
  '40001', null, 'the proposed edit must identify the version used to draft it');

set local role authenticated;
select lives_ok($$select public.reject_recipe_proposal(current_setting('test.reject')::uuid)$$, 'members can reject a proposal');
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,number}', '1', 'reject does not advance the version');
select throws_ok($$select public.accept_recipe_proposal(current_setting('test.proposal')::uuid,
  '[{"target":"step","targetId":"roast","field":"timerSeconds","from":3600,"to":1.5}]')$$,
  '22023', null, 'invalid edits cannot advance a recipe or consume the proposal');
select is(public.accept_recipe_proposal(current_setting('test.proposal')::uuid,
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":2,"to":1.25}]') #>> '{ingredients,0,quantity}',
  '1.25', 'acceptance applies edited changes');
select throws_ok($$select public.accept_recipe_proposal(current_setting('test.competing')::uuid)$$, '40001', null, 'stale proposal cannot overwrite current changes');
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{previous,ingredients,0,quantity}', '2', 'previous recipe is preserved');
select throws_ok($$update public.recipe_versions set number = 9 where id = current_setting('test.version')::uuid$$, '42501', null, 'a client cannot rewrite a recipe version');
select is(public.restore_recipe_version(current_setting('test.dish')::uuid, current_setting('test.version')::uuid) #>> '{number}',
  '3', 'restoring a previous recipe creates a third version');
select is(public.get_recipe(current_setting('test.dish')::uuid) #>> '{version,ingredients,0,quantity}', '2', 'restore uses the historical recipe');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
select throws_ok($$select public.get_recipe(current_setting('test.dish')::uuid)$$, '42501', null, 'outsider cannot read a dish');
select is((select count(*) from public.recipe_versions), 0::bigint, 'outsider cannot read versions directly');
select is((select count(*) from public.cooks), 0::bigint, 'outsider cannot read cooking history');

select * from finish();
rollback;
