-- Release readiness: C12 starter recipe provisioning.
-- Stores the repository's content/starter-recipes.json as backend-owned seed content and lets a
-- household member provision all missing starter recipes once. Idempotent per household/slug.

alter table public.dishes add column if not exists starter_slug text;
create unique index if not exists dishes_household_starter_slug
  on public.dishes (household_id, starter_slug)
  where starter_slug is not null;

create table butterthumb_private.starter_recipes (
  slug text primary key check (slug ~ '^[a-z0-9-]+$'),
  position integer not null unique check (position > 0),
  recipe jsonb not null check (jsonb_typeof(recipe) = 'object')
);
revoke all on butterthumb_private.starter_recipes from public, anon, authenticated, service_role;

insert into butterthumb_private.starter_recipes (slug, position, recipe) values
-- __STARTER_ROWS__
;

create function public.provision_starter_recipes(household uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  entry butterthumb_private.starter_recipes;
  recipe jsonb;
  dish_key uuid;
  version_key uuid;
  created integer := 0;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'provision-starter-recipes', 10, 60);
  perform pg_advisory_xact_lock(hashtextextended('butterthumb-starters:' || household::text, 0));
  for entry in select * from butterthumb_private.starter_recipes s order by s.position
  loop
    if exists (
      select 1 from public.dishes d where d.household_id = household and d.starter_slug = entry.slug
    ) then
      continue;
    end if;
    recipe := entry.recipe;
    if btrim(coalesce(recipe->>'name', '')) = ''
       or jsonb_typeof(recipe->'servings') is distinct from 'number'
       or jsonb_typeof(recipe->'minutes') is distinct from 'number'
       or (recipe->>'servings')::integer < 1
       or (recipe->>'minutes')::integer < 1 then
      raise exception using errcode = '22023', message = 'Starter recipe is invalid.';
    end if;
    perform butterthumb_private.assert_recipe(recipe->'ingredients', recipe->'steps');
    dish_key := gen_random_uuid();
    version_key := gen_random_uuid();
    insert into public.dishes
      (id, household_id, name, current_version_id, starter_slug)
    values
      (dish_key, household, btrim(recipe->>'name'), version_key, entry.slug);
    insert into public.recipe_versions
      (id, household_id, dish_id, number, servings, minutes, ingredients, steps, reason)
    values
      (version_key, household, dish_key, 1, (recipe->>'servings')::integer,
       (recipe->>'minutes')::integer, recipe->'ingredients', recipe->'steps', 'Starter recipe');
    created := created + 1;
  end loop;
  return created;
end;
$$;

revoke all on function public.provision_starter_recipes(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.provision_starter_recipes(uuid) to authenticated;
