begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000041', 'departing@example.test', now()),
  ('00000000-0000-0000-0000-000000000042', 'remaining@example.test', now());
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000041';
select set_config('test.privacy_shared', public.create_household('Shared')::text, true);
select set_config('test.privacy_sole', public.create_household('Personal')::text, true);
insert into public.household_members(household_id, user_id, role)
values (current_setting('test.privacy_shared')::uuid, '00000000-0000-0000-0000-000000000042', 'member');
select set_config('test.clean_key', public.begin_private_photo(auth.uid(), current_setting('test.privacy_shared')::uuid,
  '00000000-0000-0000-0000-000000000043', repeat('a', 64)), true);
insert into storage.objects(bucket_id, name) values ('household-photos', current_setting('test.clean_key'));
select is(public.finish_private_photo(auth.uid(), current_setting('test.clean_key')), true,
  'finishing an active photo upload reports the object should be kept');
select is(jsonb_array_length(public.export_account_data(auth.uid())->'households'), 2, 'export includes own household access');
select is(jsonb_array_length(public.export_account_data(auth.uid())->'photoKeys'), 1, 'export enumerates authorized photo downloads');

set local role authenticated;
select throws_ok($$insert into storage.objects(bucket_id, name) values ('household-photos', current_setting('test.privacy_shared') || '/bypass.jpg')$$,
  '42501', null, 'mobile users cannot bypass the metadata-removal upload');
select throws_ok($$select public.export_account_data('00000000-0000-0000-0000-000000000042')$$,
  '42501', null, 'only the authenticated export endpoint can request an account export');
reset role;

select public.prepare_account_deletion(auth.uid());
select is((select role from public.household_members where household_id = current_setting('test.privacy_shared')::uuid),
  'owner', 'the remaining household member retains ownership');
select is((select object_key from public.account_deletion_photos(auth.uid())),
  current_setting('test.clean_key'), 'deletion includes server-uploaded photos belonging to the account');
select is(public.remove_account_data(auth.uid()), false, 'account data cleanup waits for the Storage deletion');
select throws_ok($$select public.create_household('After deletion')$$, '42501', null, 'pending deletion cannot create a new household');
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'household-photos' and name = current_setting('test.clean_key');
select is(public.remove_account_data(auth.uid()), true, 'account data cleanup resumes after the photo is removed');
select is((select count(*) from public.households where id in
  (current_setting('test.privacy_shared')::uuid, current_setting('test.privacy_sole')::uuid)),
  1::bigint, 'personal household is removed and the shared household survives');

select * from finish();
rollback;
