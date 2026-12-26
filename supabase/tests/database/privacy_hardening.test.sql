begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(75);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000051', 'departing@example.test', now(),
    jsonb_build_object('full_name', 'Departing cook')),
  ('00000000-0000-0000-0000-000000000052', 'remaining@example.test', now(), '{}'::jsonb),
  ('00000000-0000-0000-0000-000000000053', 'other@example.test', now(), '{}'::jsonb),
  ('00000000-0000-0000-0000-000000000054', 'secondguest@example.test', now(), '{}'::jsonb);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000051';
select set_config('test.shared', public.create_household('Shared home')::text, true);
select set_config('test.personal', public.create_household('Personal home')::text, true);
select set_config('test.multi', public.create_household('Multi owner home')::text, true);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000053';
select set_config('test.other', public.create_household('Other home')::text, true);

-- Shared home: departing user owns it, remaining user joined first, second guest joined later.
-- Multi owner home: departing user and another owner both own it.
insert into public.household_members(household_id, user_id, role, joined_at) values
  (current_setting('test.shared')::uuid, '00000000-0000-0000-0000-000000000052', 'member', now() + interval '1 second'),
  (current_setting('test.shared')::uuid, '00000000-0000-0000-0000-000000000054', 'member', now() + interval '2 seconds'),
  (current_setting('test.multi')::uuid, '00000000-0000-0000-0000-000000000053', 'owner', now() + interval '1 second');

insert into public.people(household_id, name, allergies) values
  (current_setting('test.shared')::uuid, 'Jo', array['peanuts']),
  (current_setting('test.personal')::uuid, 'Only me', array[]::text[]),
  (current_setting('test.other')::uuid, 'Outsider', array[]::text[]);

insert into public.household_invites(id, household_id, email, created_at, expires_at) values
  ('00000000-0000-0000-0000-0000000000b1', current_setting('test.shared')::uuid, 'remaining@example.test', now(), now() + interval '7 days'),
  ('00000000-0000-0000-0000-0000000000b2', current_setting('test.other')::uuid, 'departing@example.test', now(), now() + interval '7 days'),
  ('00000000-0000-0000-0000-0000000000b3', current_setting('test.other')::uuid, 'remaining@example.test', now(), now() + interval '7 days'),
  ('00000000-0000-0000-0000-0000000000b4', current_setting('test.personal')::uuid, 'remaining@example.test', now(), now() + interval '7 days');

-- Server-cleaned photos. A second member's photo must survive the departing user's deletion.
select set_config('test.photo_a_shared', public.begin_private_photo(
  '00000000-0000-0000-0000-000000000051', current_setting('test.shared')::uuid,
  '00000000-0000-0000-0000-0000000000a1', repeat('a', 64))::text, true);
insert into storage.objects(bucket_id, name) values ('household-photos', current_setting('test.photo_a_shared'));
select public.finish_private_photo('00000000-0000-0000-0000-000000000051', current_setting('test.photo_a_shared'));

select set_config('test.photo_b_shared', public.begin_private_photo(
  '00000000-0000-0000-0000-000000000052', current_setting('test.shared')::uuid,
  '00000000-0000-0000-0000-0000000000a2', repeat('b', 64))::text, true);
insert into storage.objects(bucket_id, name) values ('household-photos', current_setting('test.photo_b_shared'));
select public.finish_private_photo('00000000-0000-0000-0000-000000000052', current_setting('test.photo_b_shared'));

select set_config('test.photo_a_personal', public.begin_private_photo(
  '00000000-0000-0000-0000-000000000051', current_setting('test.personal')::uuid,
  '00000000-0000-0000-0000-0000000000a3', repeat('c', 64))::text, true);
insert into storage.objects(bucket_id, name) values ('household-photos', current_setting('test.photo_a_personal'));
select public.finish_private_photo('00000000-0000-0000-0000-000000000051', current_setting('test.photo_a_personal'));

select set_config('test.photo_c_other', public.begin_private_photo(
  '00000000-0000-0000-0000-000000000053', current_setting('test.other')::uuid,
  '00000000-0000-0000-0000-0000000000a4', repeat('d', 64))::text, true);
insert into storage.objects(bucket_id, name) values ('household-photos', current_setting('test.photo_c_other'));
select public.finish_private_photo('00000000-0000-0000-0000-000000000053', current_setting('test.photo_c_other'));

-- Shared and personal recipes/cooks, plus another member's records that must remain.
select set_config('test.dish_shared_a', public.create_recipe(
  '00000000-0000-0000-0000-000000000051', current_setting('test.shared')::uuid,
  'Shared soup', 2, 10,
  '[{"id":"salt","name":"Salt","quantity":1,"unit":"tsp","estimated":false}]'::jsonb,
  '[{"id":"cook","text":"Cook it."}]'::jsonb,
  photo => current_setting('test.photo_a_shared'))::text, true);
select set_config('test.dish_shared_b', public.create_recipe(
  '00000000-0000-0000-0000-000000000052', current_setting('test.shared')::uuid,
  'Shared salad', 2, 5,
  '[{"id":"oil","name":"Oil","quantity":1,"unit":"tbsp","estimated":false}]'::jsonb,
  '[{"id":"toss","text":"Toss it."}]'::jsonb,
  photo => current_setting('test.photo_b_shared'))::text, true);
select set_config('test.dish_personal', public.create_recipe(
  '00000000-0000-0000-0000-000000000051', current_setting('test.personal')::uuid,
  'Personal toast', 1, 3,
  '[{"id":"bread","name":"Bread","quantity":1,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"toast","text":"Toast it."}]'::jsonb,
  photo => current_setting('test.photo_a_personal'))::text, true);
select set_config('test.dish_other', public.create_recipe(
  '00000000-0000-0000-0000-000000000053', current_setting('test.other')::uuid,
  'Other stew', 4, 60,
  '[{"id":"beans","name":"Beans","quantity":200,"unit":"g","estimated":false}]'::jsonb,
  '[{"id":"simmer","text":"Simmer it."}]'::jsonb)::text, true);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000051';
select set_config('test.cook_a_shared', public.save_recipe_cook(
  current_setting('test.shared')::uuid, 'A shared cook', now(),
  dish => current_setting('test.dish_shared_a')::uuid,
  version => (select current_version_id from public.dishes where id = current_setting('test.dish_shared_a')::uuid),
  photo => current_setting('test.photo_a_shared'))::text, true);
select set_config('test.cook_a_personal', public.save_recipe_cook(
  current_setting('test.personal')::uuid, 'A personal cook', now(),
  dish => current_setting('test.dish_personal')::uuid,
  version => (select current_version_id from public.dishes where id = current_setting('test.dish_personal')::uuid),
  photo => current_setting('test.photo_a_personal'))::text, true);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000052';
select set_config('test.cook_b_shared', public.save_recipe_cook(
  current_setting('test.shared')::uuid, 'B shared cook', now(),
  dish => current_setting('test.dish_shared_b')::uuid,
  version => (select current_version_id from public.dishes where id = current_setting('test.dish_shared_b')::uuid),
  photo => current_setting('test.photo_a_shared'))::text, true);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000053';
select set_config('test.cook_c_other', public.save_recipe_cook(
  current_setting('test.other')::uuid, 'C other cook', now())::text, true);

select set_config('test.proposal', public.create_recipe_proposal(
  '00000000-0000-0000-0000-000000000051',
  current_setting('test.cook_a_shared')::uuid,
  (select current_version_id from public.dishes where id = current_setting('test.dish_shared_a')::uuid),
  '[{"target":"ingredient","targetId":"salt","field":"quantity","from":1,"to":0.5}]'::jsonb,
  'Use less salt', 'high') ->> 'id', true);

insert into butterthumb_private.ai_requests(user_id, household_id, feature, model, input_rate, output_rate)
values ('00000000-0000-0000-0000-000000000051', current_setting('test.shared')::uuid, 'look', 'test-model', 0, 0);
insert into butterthumb_private.entitlement_snapshots(user_id, plus_active, household_active, observed_at)
values ('00000000-0000-0000-0000-000000000051', false, false, now());
insert into butterthumb_private.household_subscriptions(sponsor_id, household_id)
values
  ('00000000-0000-0000-0000-000000000051', current_setting('test.shared')::uuid),
  ('00000000-0000-0000-0000-000000000052', current_setting('test.shared')::uuid);

-- C8 may not be merged on this branch yet. Stand in with the same tables for this test only;
-- when the real shopping_list migration is present, the real tables and constraints are used.
do $do$
begin
  if to_regclass('public.shopping_list_items') is null then
    execute 'create table public.shopping_list_items (
      id uuid primary key default gen_random_uuid(),
      household_id uuid not null,
      name text not null,
      normalized_name text not null,
      aisle text not null,
      amount_text text not null default '''',
      amount_parts jsonb not null default ''[]''::jsonb,
      estimated boolean not null default false,
      for_dishes uuid[] not null default ''{}''::uuid[],
      probably_have boolean not null default false,
      ticked boolean not null default false,
      ticked_by uuid,
      ticked_at timestamptz,
      version integer not null default 1,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )';
    execute 'create table public.shopping_list_contributions (
      id uuid primary key default gen_random_uuid(),
      household_id uuid not null,
      item_id uuid not null,
      source_kind text not null,
      dish_id uuid,
      ingredient_id text,
      quantity numeric,
      unit text not null default ''piece'',
      estimated boolean not null default false,
      created_by uuid,
      client_mutation_id uuid,
      created_at timestamptz not null default now()
    )';
    execute 'create table public.shopping_list_tick_requests (
      household_id uuid not null,
      actor_id uuid not null,
      mutation_id uuid not null,
      item_id uuid not null,
      ticked boolean not null,
      resulting_version integer not null,
      created_at timestamptz not null default now(),
      primary key (household_id, actor_id, mutation_id)
    )';
  end if;
end;
$do$;

insert into public.shopping_list_items
  (id, household_id, name, normalized_name, aisle, probably_have, ticked, ticked_by, version)
values ('20000000-0000-0000-0000-000000000001', current_setting('test.shared')::uuid,
  'Shared QA item', 'shared qa item', 'Other', false, true,
  '00000000-0000-0000-0000-000000000051', 2);
insert into public.shopping_list_contributions
  (id, household_id, item_id, source_kind, quantity, unit, estimated, created_by, client_mutation_id)
values
  ('20000000-0000-0000-0000-000000000002', current_setting('test.shared')::uuid,
    '20000000-0000-0000-0000-000000000001', 'manual', null, 'piece', false,
    '00000000-0000-0000-0000-000000000051', '20000000-0000-0000-0000-000000000006'),
  ('20000000-0000-0000-0000-000000000003', current_setting('test.shared')::uuid,
    '20000000-0000-0000-0000-000000000001', 'manual', null, 'piece', false,
    '00000000-0000-0000-0000-000000000052', '20000000-0000-0000-0000-000000000007');
insert into public.shopping_list_tick_requests
  (household_id, actor_id, mutation_id, item_id, ticked, resulting_version)
values
  (current_setting('test.shared')::uuid, '00000000-0000-0000-0000-000000000051',
    '20000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', true, 2),
  (current_setting('test.shared')::uuid, '00000000-0000-0000-0000-000000000052',
    '20000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001', true, 2);

-- Export scope before deletion.
select set_config('test.export_a', public.export_account_data('00000000-0000-0000-0000-000000000051')::text, true);
select set_config('test.export_c', public.export_account_data('00000000-0000-0000-0000-000000000053')::text, true);

select is(current_setting('test.export_a')::jsonb #>> '{account,email}', 'departing@example.test',
  'export contains the caller account');
select is(current_setting('test.export_a')::jsonb #>> '{account,userMetadata,full_name}', 'Departing cook',
  'export contains the account profile metadata');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'households'), 3,
  'export contains every household membership');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'people'), 2,
  'export contains people from member households only');
select is((current_setting('test.export_a')::jsonb #>> '{people}') like '%Outsider%', false,
  'export excludes another household people');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'dishes'), 3,
  'export contains dishes from member households only');
select is((current_setting('test.export_a')::jsonb #>> '{dishes}') like
  ('%' || current_setting('test.dish_other') || '%'), false,
  'export excludes another household dishes');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'versions'), 3,
  'export contains version history for member dishes');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'proposals'), 1,
  'export contains member household proposals');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'cooks'), 2,
  'export contains authored cooks only');
select is((current_setting('test.export_a')::jsonb #>> '{cooks}') like
  ('%' || current_setting('test.cook_b_shared') || '%'), false,
  'export excludes another member authored cook');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'invites'), 3,
  'export contains owned household invites and invites to the caller email');
select is((current_setting('test.export_a')::jsonb #>> '{invites}') like
  '%00000000-0000-0000-0000-0000000000b3%', false,
  'export excludes an invite for another household and another email');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'photoKeys'), 3,
  'export contains member household photos only');
select is((current_setting('test.export_a')::jsonb #>> '{photoKeys}') like
  ('%' || current_setting('test.photo_c_other') || '%'), false,
  'export excludes another household photo');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'photoUploads'), 2,
  'export lists the caller sanitized upload records');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'aiRequests'), 1,
  'export contains personal AI usage records');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'entitlements'), 1,
  'export contains the personal entitlement snapshot');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'householdSubscriptions'), 1,
  'export contains sponsored household subscriptions');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'sponsoredHouseholds'), 1,
  'export contains households sponsored by another member');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'shoppingList'), 1,
  'export contains the shared shopping list');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'shoppingContributions'), 1,
  'export contains the caller manual shopping contributions');
select is((current_setting('test.export_a')::jsonb #>> '{shoppingContributions}') like
  '%20000000-0000-0000-0000-000000000003%', false,
  'export excludes another member shopping contributions');
select is(jsonb_array_length(current_setting('test.export_a')::jsonb -> 'shoppingTicks'), 1,
  'export contains the caller shopping tick requests');

select is(jsonb_array_length(current_setting('test.export_c')::jsonb -> 'dishes'), 1,
  'another household export is scoped to its own dishes');
select is((current_setting('test.export_c')::jsonb #>> '{dishes}') like
  ('%' || current_setting('test.dish_shared_a') || '%'), false,
  'another household export excludes shared-home dishes');
select is(jsonb_array_length(current_setting('test.export_c')::jsonb -> 'photoKeys'), 1,
  'another household export is scoped to its own photos');
select is(jsonb_array_length(current_setting('test.export_c')::jsonb -> 'shoppingList'), 0,
  'another household export excludes the shared shopping list');

set local role authenticated;
select throws_ok($$select public.export_account_data('00000000-0000-0000-0000-000000000051')$$,
  '42501', null, 'authenticated callers cannot invoke the service-only export RPC');
select throws_ok($$select public.prepare_account_deletion('00000000-0000-0000-0000-000000000051')$$,
  '42501', null, 'authenticated callers cannot invoke account deletion RPCs');
select throws_ok($$select public.remove_account_data('00000000-0000-0000-0000-000000000051')$$,
  '42501', null, 'authenticated callers cannot invoke data removal RPCs');
reset role;

select throws_ok($$select public.remove_account_data('00000000-0000-0000-0000-000000000051')$$,
  '42501', null, 'data removal requires a prepared deletion job');

-- Account deletion: a recent unfinished upload pauses deletion, and retries are idempotent.
insert into butterthumb_private.photo_uploads(object_key, user_id, household_id, sha256)
values (current_setting('test.shared') || '/unfinished.jpg',
  '00000000-0000-0000-0000-000000000051', current_setting('test.shared')::uuid, repeat('e', 64));
select throws_ok($$select public.prepare_account_deletion('00000000-0000-0000-0000-000000000051')$$,
  'PT409', null, 'a recent unfinished photo upload pauses account deletion');
delete from butterthumb_private.photo_uploads
where object_key = current_setting('test.shared') || '/unfinished.jpg';
select lives_ok($$select public.prepare_account_deletion('00000000-0000-0000-0000-000000000051')$$,
  'account deletion prepares after uploads finish');
select lives_ok($$select public.prepare_account_deletion('00000000-0000-0000-0000-000000000051')$$,
  'account deletion preparation is idempotent');

select is((select role from public.household_members
  where household_id = current_setting('test.shared')::uuid
    and user_id = '00000000-0000-0000-0000-000000000052'), 'owner',
  'shared household ownership transfers to the earliest remaining member');
select is((select role from public.household_members
  where household_id = current_setting('test.shared')::uuid
    and user_id = '00000000-0000-0000-0000-000000000054'), 'member',
  'later remaining members keep their role');
select is((select role from public.household_members
  where household_id = current_setting('test.multi')::uuid
    and user_id = '00000000-0000-0000-0000-000000000053'), 'owner',
  'a shared household with another owner keeps that owner');
select is((select count(*) from public.household_members
  where user_id = '00000000-0000-0000-0000-000000000051'), 0::bigint,
  'preparing deletion removes the departing membership');
select is((select retiring_households = array[current_setting('test.personal')::uuid]
  from butterthumb_private.account_deletions
  where user_id = '00000000-0000-0000-0000-000000000051'), true,
  'only the sole-member household is marked for retirement');
select is(public.finish_private_photo('00000000-0000-0000-0000-000000000051',
  current_setting('test.photo_a_shared')), false,
  'finishing a photo upload after deletion preparation reports it should be discarded');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000051';
select throws_ok($$select public.create_household('After deletion')$$, '42501', null,
  'a pending deletion account cannot create a new household');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000052';
select throws_ok($$select public.accept_household_invite('00000000-0000-0000-0000-0000000000b4')$$,
  '42501', null, 'a retiring household cannot accept a new member');

select is((select count(*) from public.account_deletion_photos(
  '00000000-0000-0000-0000-000000000051')), 2::bigint,
  'deletion queues the departing member photos');
select is((select count(*) from public.account_deletion_photos(
  '00000000-0000-0000-0000-000000000051')
  where object_key = current_setting('test.photo_b_shared')), 0::bigint,
  'deletion leaves another member photos alone');

-- Simulate a photo accepted just after preparation: cleanup must still find it.
insert into butterthumb_private.photo_uploads(object_key, user_id, household_id, sha256, completed_at)
values (current_setting('test.shared') || '/late-upload.jpg',
  '00000000-0000-0000-0000-000000000051', current_setting('test.shared')::uuid,
  repeat('f', 64), now());
insert into storage.objects(bucket_id, name)
values ('household-photos', current_setting('test.shared') || '/late-upload.jpg');
select is((select count(*) from public.account_deletion_photos(
  '00000000-0000-0000-0000-000000000051')
  where object_key = current_setting('test.shared') || '/late-upload.jpg'), 1::bigint,
  'cleanup discovers a photo uploaded after preparation');
select is(public.remove_account_data('00000000-0000-0000-0000-000000000051'), false,
  'data removal waits until queued photo objects are deleted');

set local storage.allow_delete_query = 'true';
delete from storage.objects
where bucket_id = 'household-photos'
  and name in (
    select object_key from public.account_deletion_photos('00000000-0000-0000-0000-000000000051')
  );
select is(public.remove_account_data('00000000-0000-0000-0000-000000000051'), true,
  'data removal completes after photo objects are deleted');
select is(public.remove_account_data('00000000-0000-0000-0000-000000000051'), true,
  'data removal is idempotent');

select is((select count(*) from public.cooks where cooked_by = '00000000-0000-0000-0000-000000000051'),
  0::bigint, 'departing user authored cooks are removed');
select is((select count(*) from public.cooks where id = current_setting('test.cook_b_shared')::uuid),
  1::bigint, 'another member authored cook survives');
select is((select photo_key from public.cooks where id = current_setting('test.cook_b_shared')::uuid),
  null, 'references to a deleted photo are cleared from another member cook');
select is((select count(*) from public.recipe_proposals where id = current_setting('test.proposal')::uuid),
  0::bigint, 'proposals on the departing user cooks are removed');
select is((select photo_key from public.dishes where id = current_setting('test.dish_shared_a')::uuid),
  null, 'references to a deleted photo are cleared from shared dishes');
select is((select photo_key from public.dishes where id = current_setting('test.dish_shared_b')::uuid),
  current_setting('test.photo_b_shared'), 'another member photo reference survives');
select is((select count(*) from public.households where id = current_setting('test.personal')::uuid),
  0::bigint, 'the sole-member household is removed');
select is((select count(*) from public.households where id in
  (current_setting('test.shared')::uuid, current_setting('test.multi')::uuid)), 2::bigint,
  'shared households survive');
select is((select count(*) from public.household_invites
  where email = 'departing@example.test'), 0::bigint,
  'invites addressed to the departing email are removed');
select is((select count(*) from public.household_invites
  where id = '00000000-0000-0000-0000-0000000000b1'), 1::bigint,
  'an invite in a surviving household remains');
select is((select count(*) from public.household_invites
  where id = '00000000-0000-0000-0000-0000000000b3'), 1::bigint,
  'an invite for another email in another household remains');
select is((select count(*) from public.household_invites
  where id = '00000000-0000-0000-0000-0000000000b4'), 0::bigint,
  'invites in a retired household are removed');
select is((select count(*) from public.shopping_list_contributions
  where id = '20000000-0000-0000-0000-000000000002' and created_by is null), 1::bigint,
  'departing shopping contributions stay with the household but lose attribution');
select is((select created_by from public.shopping_list_contributions
  where id = '20000000-0000-0000-0000-000000000003'),
  '00000000-0000-0000-0000-000000000052'::uuid,
  'another member shopping contribution keeps attribution');
select is((select ticked_by from public.shopping_list_items
  where id = '20000000-0000-0000-0000-000000000001'), null,
  'departing shopping ticks stay completed without attribution');
select is((select count(*) from public.shopping_list_tick_requests
  where actor_id = '00000000-0000-0000-0000-000000000051'), 0::bigint,
  'departing shopping tick requests are removed');
select is((select count(*) from public.shopping_list_tick_requests
  where actor_id = '00000000-0000-0000-0000-000000000052'), 1::bigint,
  'another member shopping tick requests remain');
select is((select count(*) from butterthumb_private.ai_requests
  where user_id = '00000000-0000-0000-0000-000000000051'), 0::bigint,
  'personal AI usage records are removed');
select is((select count(*) from butterthumb_private.entitlement_snapshots
  where user_id = '00000000-0000-0000-0000-000000000051'), 0::bigint,
  'personal entitlement snapshots are removed');
select is((select count(*) from butterthumb_private.household_subscriptions
  where sponsor_id = '00000000-0000-0000-0000-000000000051'), 0::bigint,
  'personal household subscription links are removed');
select is((select count(*) from butterthumb_private.household_subscriptions
  where sponsor_id = '00000000-0000-0000-0000-000000000052'
    and household_id = current_setting('test.shared')::uuid), 1::bigint,
  'another member household subscription survives');
select is((select count(*) from public.dishes where household_id = current_setting('test.other')::uuid),
  1::bigint, 'another household dishes survive account deletion');
select is((select count(*) from public.cooks where id = current_setting('test.cook_c_other')::uuid),
  1::bigint, 'another household cooks survive account deletion');
select is((select count(*) from public.people where household_id = current_setting('test.other')::uuid),
  1::bigint, 'another household people survive account deletion');
select is((select count(*) from storage.objects
  where bucket_id = 'household-photos' and name = current_setting('test.photo_c_other')),
  1::bigint, 'another household photo survives account deletion');
select is((select count(*) from butterthumb_private.photo_uploads
  where user_id = '00000000-0000-0000-0000-000000000051'), 0::bigint,
  'the departing upload ledger is cleared');

select * from finish();
rollback;
