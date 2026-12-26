begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000000031', 'billing@example.test', now());
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000031';
select set_config('test.billing_home', public.create_household('Billing test')::text, true);
select throws_ok($$select public.reserve_ai_request(auth.uid(), current_setting('test.billing_home')::uuid, 'look', 'fixture-model')$$,
  'PT503', null, 'new deployments fail closed');
update butterthumb_private.ai_settings set enabled = true, paid_look_daily_limit = 10;
insert into butterthumb_private.ai_model_rates values ('fixture-model', 1, 2);

set local role authenticated;
select throws_ok($$select public.reserve_ai_request(auth.uid(), current_setting('test.billing_home')::uuid, 'look', 'fixture-model')$$,
  '42501', null, 'a mobile caller cannot reserve or forge usage directly');
reset role;

select set_config('test.first_request', public.reserve_ai_request(auth.uid(), current_setting('test.billing_home')::uuid, 'look', 'fixture-model')::text, true);
select public.finish_ai_request(current_setting('test.first_request')::uuid, 'unanswered', 20, 5);
select is((select cost_usd from butterthumb_private.ai_requests where id = current_setting('test.first_request')::uuid),
  0.00003::numeric, 'failed visual assessment can still carry billed usage');

do $$
begin
  for i in 1..5 loop
    perform public.finish_ai_request(public.reserve_ai_request(auth.uid(),
      current_setting('test.billing_home')::uuid, 'look', 'fixture-model'), 'answered', 1, 1);
  end loop;
end;
$$;
select is((select count(*) from butterthumb_private.ai_requests where outcome = 'answered'), 5::bigint,
  'only successful visual assessments consume the free allowance');
select throws_ok($$select public.reserve_ai_request(auth.uid(), current_setting('test.billing_home')::uuid, 'look', 'fixture-model')$$,
  'PT402', null, 'the sixth successful free assessment is denied');
select public.record_revenuecat_entitlements(auth.uid(), true, now() + interval '1 day', false, null, now());
select public.record_revenuecat_entitlements(auth.uid(), false, null, false, null, now() - interval '1 hour');
select lives_ok($$select public.reserve_ai_request(auth.uid(), current_setting('test.billing_home')::uuid, 'look', 'fixture-model')$$,
  'older RevenueCat snapshots cannot overwrite paid access');
select public.record_revenuecat_entitlements(auth.uid(), true, now() - interval '1 minute', false, null, now() + interval '1 minute');
select throws_ok($$select public.reserve_ai_request(auth.uid(), current_setting('test.billing_home')::uuid, 'look', 'fixture-model')$$,
  'PT402', null, 'expired paid access cannot bypass free limits');
update butterthumb_private.ai_settings set enabled = false;
select throws_ok($$select public.reserve_ai_request(auth.uid(), current_setting('test.billing_home')::uuid, 'look', 'fixture-model')$$,
  'PT503', null, 'the kill switch takes effect before reservation');

select * from finish();
rollback;
