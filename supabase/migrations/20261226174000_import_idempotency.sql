-- C5 import idempotency follow-up: a client retry after a lost response must not create a
-- second dish/version 1. The Edge Function sends an optional client mutation UUID and calls
-- create_recipe_import instead of create_recipe; a repeated (household, actor, mutation) returns
-- the original dish id, while a null mutation keeps the original create-every-time behavior.
-- The stored draft lets a replay return the same { dishId, draft } response without fetching or
-- transcribing the source again. Rows live in the private schema and cascade with the household,
-- dish or Auth user, so account deletion and household cleanup need no extra table handling.

create table butterthumb_private.import_requests (
  household_id uuid not null references public.households(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  client_mutation_id uuid not null,
  dish_id uuid not null,
  recipe_draft jsonb,
  created_at timestamptz not null default now(),
  primary key (household_id, actor_id, client_mutation_id),
  foreign key (household_id, dish_id) references public.dishes(household_id, id) on delete cascade
);

create index import_requests_by_actor on butterthumb_private.import_requests (actor_id);

alter table butterthumb_private.import_requests enable row level security;
revoke all on butterthumb_private.import_requests from public, anon, authenticated, service_role;

create function public.find_recipe_import(actor uuid, household uuid, mutation_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  existing butterthumb_private.import_requests;
begin
  perform butterthumb_private.assert_actor_membership(actor, household);
  if mutation_id is null then
    return null;
  end if;
  select * into existing from butterthumb_private.import_requests r
  where r.household_id = household and r.actor_id = actor and r.client_mutation_id = mutation_id;
  if not found then
    return null;
  end if;
  return jsonb_build_object('dishId', existing.dish_id, 'draft', existing.recipe_draft);
end;
$$;

create function public.create_recipe_import(
  actor uuid,
  household uuid,
  dish_name text,
  serving_count integer,
  total_minutes integer,
  ingredient_list jsonb,
  step_list jsonb,
  source text default null,
  photo text default null,
  mutation_id uuid default null,
  draft jsonb default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  dish_key uuid := gen_random_uuid();
  first_version uuid := gen_random_uuid();
  existing butterthumb_private.import_requests;
begin
  perform butterthumb_private.assert_actor_membership(actor, household);

  if mutation_id is not null then
    -- Serialize concurrent retries for the same client mutation before checking for a winner.
    perform pg_advisory_xact_lock(hashtextextended(
      'import_recipe:' || actor::text || ':' || household::text || ':' || mutation_id::text, 0));
    select * into existing from butterthumb_private.import_requests r
    where r.household_id = household and r.actor_id = actor and r.client_mutation_id = mutation_id;
    if found then
      return existing.dish_id;
    end if;
  end if;

  perform butterthumb_private.assert_recipe(ingredient_list, step_list);
  perform butterthumb_private.assert_photo(household, photo);
  insert into public.dishes (id, household_id, name, photo_key, source_url, current_version_id)
  values (dish_key, household, btrim(dish_name), photo, nullif(btrim(source), ''), first_version);
  insert into public.recipe_versions (id, household_id, dish_id, number, servings, minutes, ingredients, steps)
  values (first_version, household, dish_key, 1, serving_count, total_minutes, ingredient_list, step_list);
  if mutation_id is not null then
    insert into butterthumb_private.import_requests
      (household_id, actor_id, client_mutation_id, dish_id, recipe_draft)
    values (household, actor, mutation_id, dish_key, draft);
  end if;
  return dish_key;
end;
$$;

revoke all on function public.find_recipe_import(uuid, uuid, uuid),
  public.create_recipe_import(uuid, uuid, text, integer, integer, jsonb, jsonb, text, text, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.find_recipe_import(uuid, uuid, uuid),
  public.create_recipe_import(uuid, uuid, text, integer, integer, jsonb, jsonb, text, text, uuid, jsonb)
  to service_role;
