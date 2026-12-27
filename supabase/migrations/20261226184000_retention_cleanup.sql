-- 184000: bounded, operator-triggered retention cleanup.
--
-- Deletes only metadata that cannot affect financial caps, food-safety, privacy deletion, or
-- lifetime allowance accounting: old tick idempotency rows, old expired/decided household invites,
-- abandoned incomplete photo uploads with no stored object, stale rate-limit buckets, and old
-- completed/stale AI idempotency records. Each call deletes at most p_batch_limit rows per table
-- so operators can schedule frequent small batches without long locks. ai_requests (used to count
-- lifetime free allowances) and ai_spend_ledger (financial/cap history, survives account deletion)
-- are intentionally not pruned here; see PRODUCTION_READINESS_REPORT.md for the retention policy.

create index if not exists shopping_tick_requests_by_created
  on public.shopping_list_tick_requests (created_at);
create index if not exists household_invites_by_expiry
  on public.household_invites (expires_at);
create index if not exists photo_uploads_incomplete_by_started
  on butterthumb_private.photo_uploads (started_at)
  where completed_at is null;

create or replace function public.run_retention_cleanup(
  p_tick_request_days integer default 90,
  p_invite_days integer default 30,
  p_photo_grace_minutes integer default 60,
  p_rate_bucket_minutes integer default 1440,
  p_idempotency_days integer default 30,
  p_batch_limit integer default 5000
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  deleted_ticks integer := 0;
  deleted_invites integer := 0;
  deleted_uploads integer := 0;
  deleted_buckets integer := 0;
  deleted_idempotency integer := 0;
begin
  if p_tick_request_days is null or p_tick_request_days < 1 or p_tick_request_days > 3650
     or p_invite_days is null or p_invite_days < 1 or p_invite_days > 3650
     or p_photo_grace_minutes is null or p_photo_grace_minutes < 1 or p_photo_grace_minutes > 525600
     or p_rate_bucket_minutes is null or p_rate_bucket_minutes < 1 or p_rate_bucket_minutes > 525600
     or p_idempotency_days is null or p_idempotency_days < 1 or p_idempotency_days > 3650
     or p_batch_limit is null or p_batch_limit < 1 or p_batch_limit > 100000 then
    raise exception using errcode = '22023', message = 'Retention bounds are invalid.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('butterthumb-retention', 0));

  with candidates as (
    select t.ctid as target_ctid
    from public.shopping_list_tick_requests t
    where t.created_at < now() - make_interval(days => p_tick_request_days)
    order by t.created_at
    limit p_batch_limit
  ), deleted as (
    delete from public.shopping_list_tick_requests t
    using candidates c
    where t.ctid = c.target_ctid
    returning 1
  )
  select count(*)::integer into deleted_ticks from deleted;

  with candidates as (
    select i.ctid as target_ctid
    from public.household_invites i
    where (i.accepted_at is not null or i.revoked_at is not null or i.expires_at < now())
      and i.expires_at < now() - make_interval(days => p_invite_days)
    order by i.expires_at
    limit p_batch_limit
  ), deleted as (
    delete from public.household_invites i
    using candidates c
    where i.ctid = c.target_ctid
    returning 1
  )
  select count(*)::integer into deleted_invites from deleted;

  with candidates as (
    select p.ctid as target_ctid
    from butterthumb_private.photo_uploads p
    where p.completed_at is null
      and p.started_at < now() - make_interval(mins => p_photo_grace_minutes)
      and not exists (
        select 1 from storage.objects o
        where o.bucket_id = 'household-photos' and o.name = p.object_key
      )
    order by p.started_at
    limit p_batch_limit
  ), deleted as (
    delete from butterthumb_private.photo_uploads p
    using candidates c
    where p.ctid = c.target_ctid
    returning 1
  )
  select count(*)::integer into deleted_uploads from deleted;

  with candidates as (
    select b.ctid as target_ctid
    from butterthumb_private.rate_limit_buckets b
    where b.window_start < now() - make_interval(mins => p_rate_bucket_minutes)
    order by b.window_start
    limit p_batch_limit
  ), deleted as (
    delete from butterthumb_private.rate_limit_buckets b
    using candidates c
    where b.ctid = c.target_ctid
    returning 1
  )
  select count(*)::integer into deleted_buckets from deleted;

  with candidates as (
    select r.ctid as target_ctid
    from butterthumb_private.ai_request_idempotency r
    where (r.completed_at is not null
           and r.completed_at < now() - make_interval(days => p_idempotency_days))
       or (r.completed_at is null and r.started_at < now() - interval '1 day')
    order by r.started_at
    limit p_batch_limit
  ), deleted as (
    delete from butterthumb_private.ai_request_idempotency r
    using candidates c
    where r.ctid = c.target_ctid
    returning 1
  )
  select count(*)::integer into deleted_idempotency from deleted;

  return jsonb_build_object(
    'ran_at', now(),
    'batch_limit', p_batch_limit,
    'tick_requests_deleted', deleted_ticks,
    'household_invites_deleted', deleted_invites,
    'abandoned_photo_uploads_deleted', deleted_uploads,
    'rate_limit_buckets_deleted', deleted_buckets,
    'ai_idempotency_deleted', deleted_idempotency
  );
end;
$$;

revoke all on function public.run_retention_cleanup(integer, integer, integer, integer, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.run_retention_cleanup(integer, integer, integer, integer, integer, integer)
  to service_role;
