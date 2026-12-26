begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(19);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000011', 'owner@example.test', now(),
    '{"display_name":"  Ben  "}'::jsonb),
  ('00000000-0000-0000-0000-000000000022', 'sam@example.test', now(),
    '{"full_name":"  Sam Lee  ","name":"sammy"}'::jsonb),
  ('00000000-0000-0000-0000-000000000033', 'outsider@example.test', now(),
    '{"display_name":"Casey"}'::jsonb),
  ('00000000-0000-0000-0000-000000000044', 'noname@example.test', now(),
    '{"full_name":"   ","name":""}'::jsonb);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select set_config('test.home', public.create_household('Home')::text, true);
select set_config('test.sam_invite',
  public.create_household_invite(current_setting('test.home')::uuid, 'sam@example.test')::text, true);
select set_config('test.noname_invite',
  public.create_household_invite(current_setting('test.home')::uuid, 'noname@example.test')::text, true);

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
select is(public.accept_household_invite(current_setting('test.sam_invite')::uuid)::text,
  current_setting('test.home'), 'a named member joins the shared list');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000044';
select is(public.accept_household_invite(current_setting('test.noname_invite')::uuid)::text,
  current_setting('test.home'), 'a member without a display name joins the shared list');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000033';
select set_config('test.other', public.create_household('Elsewhere')::text, true);
select set_config('test.coffee', public.add_shopping_list_item(
  current_setting('test.other')::uuid, 'Coffee', quantity => 100, unit => 'g')::text, true);

reset role;
insert into public.shopping_list_items (id, household_id, name, normalized_name, aisle) values
  ('30000000-0000-0000-0000-000000000001', current_setting('test.home')::uuid,
    'Tomatoes', 'tomatoes', 'Produce'),
  ('30000000-0000-0000-0000-000000000002', current_setting('test.home')::uuid,
    'Bread', 'bread', 'Bakery'),
  ('30000000-0000-0000-0000-000000000003', current_setting('test.home')::uuid,
    'Milk', 'milk', 'Dairy'),
  ('30000000-0000-0000-0000-000000000004', current_setting('test.home')::uuid,
    'Eggs', 'eggs', 'Dairy');

-- A member ticks an item: the shared list shows their trimmed display name only.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
select is(public.tick_shopping_item('30000000-0000-0000-0000-000000000001', true), 2,
  'a household member can tick a list item');
select is((select x->>'tickedByName' from public.get_shopping_list(
  current_setting('test.home')::uuid) x where x->>'name' = 'Tomatoes'),
  'Sam Lee', 'a tick exposes the ticker''s full name trimmed');
select ok((select not (x ? 'tickedBy')
    and position('sam@example.test' in x::text) = 0
    and position('00000000-0000-0000-0000-000000000022' in x::text) = 0
  from public.get_shopping_list(current_setting('test.home')::uuid) x
  where x->>'name' = 'Tomatoes'),
  'only the display name is shared, never the ticker email or account id');

-- The owner's metadata only has display_name; a second member sees it too.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select is(public.tick_shopping_item('30000000-0000-0000-0000-000000000002', true), 2,
  'another household member can tick a different item');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000022';
select is((select x->>'tickedByName' from public.get_shopping_list(
  current_setting('test.home')::uuid) x where x->>'name' = 'Bread'),
  'Ben', 'household members see the display name of whoever ticked an item');

-- A member with blank or missing metadata gets no display name, never an email.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000044';
select is(public.tick_shopping_item('30000000-0000-0000-0000-000000000003', true), 2,
  'a member without a display name can still tick an item');
select ok((select not (x ? 'tickedByName') from public.get_shopping_list(
  current_setting('test.home')::uuid) x where x->>'name' = 'Milk'),
  'a blank display name omits tickedByName instead of falling back to an email');
select ok((select not (x ? 'tickedByName') from public.get_shopping_list(
  current_setting('test.home')::uuid) x where x->>'name' = 'Eggs'),
  'an unticked item never names a ticker');

-- Unticking clears the ticker name again.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select is(public.tick_shopping_item('30000000-0000-0000-0000-000000000001', false), 3,
  'a household member can untick an item');
select ok((select not (x ? 'tickedByName') from public.get_shopping_list(
  current_setting('test.home')::uuid) x where x->>'name' = 'Tomatoes'),
  'unticking removes the ticker name from the list');
select set_config('test.bread_version',
  (select version::text from public.shopping_list_items
    where id = '30000000-0000-0000-0000-000000000002'), true);

-- Existing and unknown items produce the same refusal for an outsider.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000033';
select throws_ok($$select public.tick_shopping_item(
  '30000000-0000-0000-0000-000000000002'::uuid, true)$$,
  '42501', 'List item unavailable.',
  'an outsider ticking another household item gets the unavailable error');
select throws_ok($$select public.tick_shopping_item(
  '00000000-0000-0000-0000-00000000ffff'::uuid, true)$$,
  '42501', 'List item unavailable.',
  'an unknown item returns the same error as another household''s item');
select throws_ok($$select public.get_shopping_list(current_setting('test.home')::uuid)$$,
  '42501', 'Household unavailable.',
  'an outsider cannot read another household list or its ticker names');
select is(public.tick_shopping_item(current_setting('test.coffee')::uuid, true), 3,
  'an outsider can tick an item in their own household');
select is((select x->>'tickedByName' from public.get_shopping_list(
  current_setting('test.other')::uuid) x where x->>'name' = 'Coffee'),
  'Casey', 'a household sees the ticker name on its own list');

-- The rejected outsider tick left the other household item untouched.
reset role;
select ok((select ticked_by = '00000000-0000-0000-0000-000000000011'::uuid
    and version = current_setting('test.bread_version')::integer
  from public.shopping_list_items
  where id = '30000000-0000-0000-0000-000000000002'),
  'an outsider tick does not change the item or its version');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select is((select count(*) from public.get_shopping_list(
  current_setting('test.home')::uuid) x where x ? 'tickedByName'), 1::bigint,
  'only ticked items with a shared display name expose a ticker name');

select * from finish();
rollback;
