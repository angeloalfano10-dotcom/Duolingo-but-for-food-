begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000051', 'owner-remove@example.test', now()),
  ('00000000-0000-0000-0000-000000000052', 'outsider-remove@example.test', now());

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000051';
select set_config('test.remove_household', public.create_household(' Home ')::text, true);
select lives_ok(
  $$select public.save_household_person(current_setting('test.remove_household')::uuid, 'Jo', array['peanuts'], array[]::text[], array[]::text[])$$,
  'owner can save a person'
);
select set_config('test.remove_person', (select id::text from public.people where name = 'Jo'), true);

select throws_ok(
  $$delete from public.people where id = current_setting('test.remove_person')::uuid$$,
  '42501', null, 'direct delete is denied; removal must use the RPC'
);
select lives_ok(
  $$select public.remove_household_person(current_setting('test.remove_household')::uuid, current_setting('test.remove_person')::uuid)$$,
  'member can remove a household person'
);
select is((select count(*) from public.people), 0::bigint, 'removed person is gone');
select throws_ok(
  $$select public.remove_household_person(current_setting('test.remove_household')::uuid, current_setting('test.remove_person')::uuid)$$,
  '42501', 'Person unavailable.', 'removing a missing person is refused'
);

select lives_ok(
  $$select public.save_household_person(current_setting('test.remove_household')::uuid, 'Sam', array['shellfish'], array[]::text[], array[]::text[])$$,
  'owner can save a second person'
);
select set_config('test.remove_person2', (select id::text from public.people where name = 'Sam'), true);
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000052';
select set_config('test.other_household', public.create_household('Elsewhere')::text, true);
select throws_ok(
  $$select public.remove_household_person(current_setting('test.remove_household')::uuid, current_setting('test.remove_person2')::uuid)$$,
  '42501', 'Household unavailable.', 'outsider cannot remove another household person'
);
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000051';
select is((select count(*) from public.people), 1::bigint, 'outsider failed removal left the person intact');
select lives_ok(
  $$select public.remove_household_person(current_setting('test.remove_household')::uuid, current_setting('test.remove_person2')::uuid)$$,
  'owner can still remove the person after an outsider attempt'
);
select is((select count(*) from public.people), 0::bigint, 'person removed after outsider attempt');

select * from finish();
rollback;
