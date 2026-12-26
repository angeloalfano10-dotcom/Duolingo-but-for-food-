-- C2 follow-up: remove a person from a household.
-- The people table only grants SELECT to authenticated users, so removal goes through this
-- membership-checked SECURITY DEFINER RPC. It never reveals whether a person id exists in
-- another household.

create function public.remove_household_person(household uuid, person uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not butterthumb_private.is_household_member(household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;

  delete from public.people
  where id = person and household_id = household;

  if not found then
    raise exception using errcode = '42501', message = 'Person unavailable.';
  end if;
end;
$$;

revoke all on function public.remove_household_person(uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_household_person(uuid, uuid) to authenticated;
