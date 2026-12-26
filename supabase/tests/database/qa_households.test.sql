begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
set local storage.allow_delete_query = 'true';
select plan(20);

insert into auth.users (id, email, email_confirmed_at) values
  ('11111111-1111-4111-8111-000000000001', 'qa-owner@example.test', now()),
  ('11111111-1111-4111-8111-000000000002', 'qa-member@example.test', now()),
  ('11111111-1111-4111-8111-000000000003', 'qa-outsider@example.test', now());

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-000000000001';
select set_config('qa.home', public.create_household('QA Home')::text, true);
select set_config('qa.person', saved.id::text, true)
from public.save_household_person(
  current_setting('qa.home')::uuid, 'Jo', array['peanuts'], array[]::text[], array[]::text[]
) as saved;

select is((select allergies from public.people where id = current_setting('qa.person')::uuid),
  array['peanuts'], 'saved household allergy data is readable'); -- 1

select lives_ok($$select public.save_household_person(
  current_setting('qa.home')::uuid, 'Jo', array['peanuts', 'tree nuts'],
  array['mushrooms'], array['lentils'], current_setting('qa.person')::uuid)$$,
  'an existing household person can be updated'); -- 2
select is((select allergies from public.people where id = current_setting('qa.person')::uuid),
  array['peanuts', 'tree nuts'], 'updating a person replaces the allergies array'); -- 3
select is((select count(*) from public.people where household_id = current_setting('qa.home')::uuid),
  1::bigint, 'updating a person does not add a duplicate row'); -- 4
select throws_ok($$select public.save_household_person(
  current_setting('qa.home')::uuid, 'Jo', array[' '], array[]::text[], array[]::text[])$$,
  '22023', null, 'blank allergy entries are rejected'); -- 5

select set_config('qa.invite', public.create_household_invite(
  current_setting('qa.home')::uuid, 'qa-member@example.test')::text, true);

set local request.jwt.claim.sub = '11111111-1111-4111-8111-000000000002';
select is(public.accept_household_invite(current_setting('qa.invite')::uuid)::text,
  current_setting('qa.home'), 'invited member joins the household'); -- 6
select lives_ok($$select public.save_household_person(
  current_setting('qa.home')::uuid, 'Sam', array['shellfish'],
  array[]::text[], array[]::text[])$$,
  'ordinary member can save a household person'); -- 7
select is((select count(*) from public.people where household_id = current_setting('qa.home')::uuid),
  2::bigint, 'member can read both household people'); -- 8
select is((select allergies from public.people where name = 'Sam'),
  array['shellfish'], 'member allergy data is readable by the household'); -- 9

set local request.jwt.claim.sub = '11111111-1111-4111-8111-000000000003';
select set_config('qa.elsewhere', public.create_household('QA Elsewhere')::text, true);
select is((select count(*) from public.people where household_id = current_setting('qa.home')::uuid),
  0::bigint, 'outsider cannot read household people directly'); -- 10
select throws_ok($$select public.save_household_person(
  current_setting('qa.home')::uuid, 'Intruder', array[]::text[], array[]::text[], array[]::text[])$$,
  '42501', null, 'outsider cannot add a person to another household'); -- 11
select throws_ok($$select public.save_household_person(
  current_setting('qa.elsewhere')::uuid, 'Jo', array[]::text[], array[]::text[], array[]::text[],
  current_setting('qa.person')::uuid)$$,
  '42501', null, 'outsider cannot update a person from another household'); -- 12

set local request.jwt.claim.sub = '11111111-1111-4111-8111-000000000001';
select throws_ok($$insert into storage.objects (bucket_id, name)
  values ('household-photos', current_setting('qa.home') || '/../escape.jpg')$$,
  '42501', null, 'photo uploads reject path traversal keys'); -- 13

reset role;
insert into storage.objects (bucket_id, name, owner_id) values
  ('household-photos', current_setting('qa.home') || '/owner.jpg',
    '11111111-1111-4111-8111-000000000001'),
  ('household-photos', current_setting('qa.home') || '/member.jpg',
    '11111111-1111-4111-8111-000000000002'),
  ('household-photos', current_setting('qa.home') || '/member2.jpg',
    '11111111-1111-4111-8111-000000000002'),
  ('household-photos', current_setting('qa.elsewhere') || '/outsider.jpg',
    '11111111-1111-4111-8111-000000000003');

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-000000000003';
select is((select count(*) from storage.objects
  where bucket_id = 'household-photos' and name like current_setting('qa.home') || '/%'),
  0::bigint, 'outsider cannot read another household''s photos'); -- 14
delete from storage.objects
where bucket_id = 'household-photos' and name = current_setting('qa.home') || '/owner.jpg';
reset role;
select is((select count(*) from storage.objects
  where bucket_id = 'household-photos' and name = current_setting('qa.home') || '/owner.jpg'),
  1::bigint, 'outsider cannot delete another household''s photo'); -- 15

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-000000000002';
select is((select count(*) from storage.objects
  where bucket_id = 'household-photos' and name like current_setting('qa.home') || '/%'),
  3::bigint, 'household member can read shared photos'); -- 16
delete from storage.objects
where bucket_id = 'household-photos' and name = current_setting('qa.home') || '/owner.jpg';
select is((select count(*) from storage.objects
  where bucket_id = 'household-photos' and name = current_setting('qa.home') || '/owner.jpg'),
  1::bigint, 'ordinary member cannot delete another member''s photo'); -- 17
delete from storage.objects
where bucket_id = 'household-photos' and name = current_setting('qa.home') || '/member.jpg';
select is((select count(*) from storage.objects
  where bucket_id = 'household-photos' and name = current_setting('qa.home') || '/member.jpg'),
  0::bigint, 'uploader can delete their own photo'); -- 18

set local request.jwt.claim.sub = '11111111-1111-4111-8111-000000000001';
delete from storage.objects
where bucket_id = 'household-photos' and name = current_setting('qa.home') || '/member2.jpg';
select is((select count(*) from storage.objects
  where bucket_id = 'household-photos' and name = current_setting('qa.home') || '/member2.jpg'),
  0::bigint, 'household owner can delete a member''s photo'); -- 19
select is((select count(*) from storage.objects
  where bucket_id = 'household-photos' and name like current_setting('qa.home') || '/%'),
  1::bigint, 'photo deletion leaves unrelated household objects intact'); -- 20

select * from finish();
rollback;
