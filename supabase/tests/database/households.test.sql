begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(26);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000011', 'owner@example.test', now()),
  ('00000000-0000-0000-0000-000000000022', 'guest@example.test', now()),
  ('00000000-0000-0000-0000-000000000033', 'other@example.test', now()),
  ('00000000-0000-0000-0000-000000000044', 'pending@example.test', null);

set local role anon;
select throws_ok($$select public.create_household('Anonymous')$$, '42501', null, 'anonymous users cannot create a household');
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select set_config('test.household_a', public.create_household(' Home ')::text, true);
select is((select name from public.households), 'Home', 'creator can read their household');
select is((select role from public.household_members), 'owner', 'creation adds the owner atomically');
select set_config('test.invite', public.create_household_invite(current_setting('test.household_a')::uuid, ' Guest@Example.Test ')::text, true);
select set_config('test.revoked', public.create_household_invite(current_setting('test.household_a')::uuid, 'guest@example.test')::text, true);
select lives_ok($$select public.revoke_household_invite(current_setting('test.household_a')::uuid, current_setting('test.revoked')::uuid)$$, 'owner can revoke an invite');
select set_config('test.unconfirmed', public.create_household_invite(current_setting('test.household_a')::uuid, 'pending@example.test')::text, true);
select set_config('test.expired', public.create_household_invite(current_setting('test.household_a')::uuid, 'guest@example.test')::text, true);
select lives_ok($$select public.save_household_person(current_setting('test.household_a')::uuid, 'Jo', array['peanuts'], array[]::text[], array[]::text[])$$, 'owner can save a household person');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('household-photos', current_setting('test.household_a') || '/first.jpg')$$, '42501', null, 'authenticated uploads use the metadata-removal endpoint');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('household-photos', current_setting('test.household_a') || '/nested/first.jpg')$$, '42501', null, 'upload must use a single filename');
reset role;
insert into storage.objects (bucket_id, name)
values ('household-photos', current_setting('test.household_a') || '/first.jpg');
set local role authenticated;
reset role;

update public.household_invites set created_at = now() - interval '8 days', expires_at = now() - interval '1 day'
where id = current_setting('test.expired')::uuid;
select is((select public from storage.buckets where id = 'household-photos'), false, 'photos use a private bucket');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000033';
select set_config('test.household_b', public.create_household('Elsewhere')::text, true);
select is((select count(*) from public.households), 1::bigint, 'other household is hidden');
select is((select count(*) from public.household_members), 1::bigint, 'other membership is hidden');
select is((select count(*) from public.people), 0::bigint, 'other household allergy data is hidden');
select is((select count(*) from public.household_invites), 0::bigint, 'other invitations are hidden');
select is((select count(*) from storage.objects where bucket_id = 'household-photos'), 0::bigint, 'other household photos are hidden');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('household-photos', current_setting('test.household_a') || '/other.jpg')$$, '42501', null, 'cross-household upload is denied');
select throws_ok($$select public.accept_household_invite(current_setting('test.invite')::uuid)$$, '42501', null, 'a different confirmed email cannot accept');
select throws_ok($$select public.create_household_invite(current_setting('test.household_a')::uuid, 'new@example.test')$$, '42501', null, 'nonmember cannot invite');
select throws_ok($$insert into public.household_members values (current_setting('test.household_a')::uuid, auth.uid(), 'owner', now())$$, '42501', null, 'direct role escalation is denied');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000044';
select throws_ok($$select public.accept_household_invite(current_setting('test.unconfirmed')::uuid)$$, '42501', null, 'unconfirmed email cannot accept');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
select throws_ok($$select public.accept_household_invite(current_setting('test.revoked')::uuid)$$, '42501', null, 'revoked invite cannot be used');
select throws_ok($$select public.accept_household_invite(current_setting('test.expired')::uuid)$$, '42501', null, 'expired invite cannot be used');
select is(public.accept_household_invite(current_setting('test.invite')::uuid)::text, current_setting('test.household_a'), 'matching confirmed email can join');
select throws_ok($$select public.accept_household_invite(current_setting('test.invite')::uuid)$$, '42501', null, 'invite cannot be reused');
select is((select count(*) from storage.objects where bucket_id = 'household-photos'), 1::bigint, 'member can read shared photos');
select is((select allergies from public.people), array['peanuts'], 'member can read their household allergies');
select is((select count(*) from public.household_invites), 0::bigint, 'ordinary members cannot list invite tokens');
select throws_ok($$select public.create_household_invite(current_setting('test.household_a')::uuid, 'new@example.test')$$, '42501', null, 'ordinary members cannot invite');

select * from finish();
rollback;
