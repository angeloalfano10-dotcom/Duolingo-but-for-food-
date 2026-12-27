begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

insert into auth.users(id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000071', 'query-owner@example.test', now()),
  ('00000000-0000-0000-0000-000000000072', 'query-other@example.test', now());
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000071';
select set_config('test.home', public.create_household('Query test')::text, true);
select set_config('test.eater', (public.save_household_person(current_setting('test.home')::uuid,
  'Tester', array['shell fish'], '{}', '{}')).id::text, true);
select set_config('test.dish', public.create_recipe(auth.uid(), current_setting('test.home')::uuid, 'Starter %_ bowl',
  2, 25, '[{"id":"rice","name":"rice","unit":"g","quantity":100,"estimated":false}]', '[{"id":"steam","text":"Steam rice."}]')::text, true);
select set_config('test.version', (select current_version_id from public.dishes where id = current_setting('test.dish')::uuid)::text, true);
select set_config('test.cook', public.save_recipe_cook(current_setting('test.home')::uuid, 'Starter', now() - interval '10 days',
  current_setting('test.dish')::uuid, current_setting('test.version')::uuid)::text, true);

set local role authenticated;
select is((select count(*) from public.search_recipes(current_setting('test.home')::uuid, '%_')), 1::bigint,
  'search treats wildcard characters literally');
select is((select item->'dish'->>'timesMade' from public.search_recipe_summaries(current_setting('test.home')::uuid, '%_', page_size => 1) item),
  '1', 'paged summary includes cook count');
select is((select item->>'minutes' from public.search_recipe_summaries(current_setting('test.home')::uuid, '', page_size => 1) item),
  '25', 'paged summary includes recipe minutes');
select is((select count(*) from public.search_recipe_summaries(current_setting('test.home')::uuid, '', 'starter %_ bowl',
  current_setting('test.dish')::uuid, 1)), 0::bigint, 'cursor excludes the prior result');
select is(public.get_proposal_context(current_setting('test.cook')::uuid)->'version'->>'id', current_setting('test.version'),
  'proposal context includes the authorized current version');
select is((public.tonight_pick(current_setting('test.home')::uuid, array[current_setting('test.eater')::uuid], 'normal'))->>'dishId',
  current_setting('test.dish'), 'active recipe facts are present for an initially safe recipe');
reset role;

update public.dishes set name = 'Prawn starter' where id = current_setting('test.dish')::uuid;
set local role authenticated;
select is(public.tonight_pick(current_setting('test.home')::uuid, array[current_setting('test.eater')::uuid], 'normal'), null::jsonb,
  'renaming a dish refreshes allergen safety facts');
reset role;

update public.dishes set name = 'Rice bowl' where id = current_setting('test.dish')::uuid;
insert into public.recipe_versions(household_id, dish_id, number, minutes, servings, ingredients, steps)
values (current_setting('test.home')::uuid, current_setting('test.dish')::uuid, 2, 25, 2,
  '[{"id":"rice","name":"rice","unit":"g","quantity":100,"estimated":false}]',
  '[{"id":"steam","text":"Steam it.","safetyNote":"Check contains prawns."}]');
update public.dishes set current_version_id = (select id from public.recipe_versions where number = 2 and dish_id = current_setting('test.dish')::uuid)
where id = current_setting('test.dish')::uuid;

set local role authenticated;
select is(public.tonight_pick(current_setting('test.home')::uuid, array[current_setting('test.eater')::uuid], 'normal'), null::jsonb,
  'new current versions refresh safety-note lexemes');
select public.add_recipe_to_list(current_setting('test.home')::uuid, current_setting('test.dish')::uuid);
select is((select entry->>'version' from public.get_shopping_list_snapshot(current_setting('test.home')::uuid) entry),
  '2', 'one list snapshot includes the item revision');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000072';
select is(public.get_proposal_context(current_setting('test.cook')::uuid), null::jsonb, 'proposal context denies an outsider');
select is((select count(*) from public.search_recipe_summaries(current_setting('test.home')::uuid, '')), 0::bigint, 'summaries deny an outsider');
select * from finish();
rollback;
