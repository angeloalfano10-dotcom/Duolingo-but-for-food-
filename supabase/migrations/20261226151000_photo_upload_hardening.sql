-- Photo upload hardening from the security audit:
-- finish_private_photo now reports whether the upload is still wanted. If account deletion
-- started after this upload began (a stale upload started more than 10 minutes earlier),
-- the Edge Function deletes the just-written object and answers 409 instead of leaving an
-- orphaned photo after account cleanup.

drop function public.finish_private_photo(uuid, text);

create function public.finish_private_photo(actor uuid, photo_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from butterthumb_private.account_deletions where user_id = actor) then
    return false;
  end if;
  update butterthumb_private.photo_uploads set completed_at = clock_timestamp()
  where object_key = photo_key and user_id = actor and exists (
    select 1 from storage.objects where bucket_id = 'household-photos' and name = photo_key
  );
  return found;
end;
$$;

revoke all on function public.finish_private_photo(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.finish_private_photo(uuid, text) to service_role;
