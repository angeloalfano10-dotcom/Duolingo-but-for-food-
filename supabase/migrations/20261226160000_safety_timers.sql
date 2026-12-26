-- C4 safety follow-up: manual proposal acceptance must not bypass the engine's
-- food-safety timer rule. A step that carries a safetyNote keeps at least its
-- recorded timerSeconds; applying the rule in apply_recipe_changes covers both
-- create_recipe_proposal and accept_recipe_proposal (including client edits).
-- Version history stays append-only: this only validates the proposed change set.

create or replace function butterthumb_private.apply_recipe_changes(base public.recipe_versions, edits jsonb)
returns public.recipe_versions
language plpgsql immutable set search_path = ''
as $$
declare
  change jsonb;
  target_list jsonb;
  position integer;
  field text;
  current_value jsonb;
  next_value jsonb;
begin
  if jsonb_typeof(edits) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Recipe changes must be an array.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(edits) as edit(item)
    group by item->>'target', item->>'targetId', item->>'field' having count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'Edit each recipe field at most once.';
  end if;

  for change in select value from jsonb_array_elements(edits) loop
    field := change->>'field';
    if change->>'target' = 'ingredient' and field = 'quantity' then
      target_list := base.ingredients;
    elsif change->>'target' = 'step' and field in ('timerSeconds', 'text') then
      target_list := base.steps;
    else
      raise exception using errcode = '22023', message = 'Unsupported recipe change.';
    end if;
    select ordinal::integer - 1 into position
    from jsonb_array_elements(target_list) with ordinality as entry(item, ordinal)
    where item->>'id' = change->>'targetId' and jsonb_typeof(change->'targetId') = 'string';
    if not found then
      raise exception using errcode = '22023', message = 'Recipe change target does not exist.';
    end if;

    current_value := coalesce(target_list->position->field, 'null'::jsonb);
    if change->'from' is distinct from current_value then
      raise exception using errcode = '22023', message = 'Recipe change does not match the base value.';
    end if;
    next_value := change->'to';
    if field <> 'text' and jsonb_typeof(next_value) = 'string' and change->>'to' ~ '^[0-9]+([.][0-9]+)?$' then
      next_value := to_jsonb((change->>'to')::numeric);
    end if;
    if next_value is null then
      raise exception using errcode = '22023', message = 'Recipe change needs a replacement value.';
    end if;

    -- A step with a food-safety note keeps at least its recorded minimum time,
    -- and cannot have a new timer invented when it has no stored timer.
    if change->>'target' = 'step' and field = 'timerSeconds'
       and btrim(coalesce(target_list->position->>'safetyNote', '')) <> '' then
      if jsonb_typeof(target_list->position->'timerSeconds') is distinct from 'number' then
        raise exception using errcode = '22023',
          message = 'A step with a food-safety note cannot add an unverified timer.';
      end if;
      if jsonb_typeof(next_value) = 'number'
         and (next_value #>> '{}')::numeric < (target_list->position->>'timerSeconds')::numeric then
        raise exception using errcode = '22023',
          message = 'A step with a food-safety note cannot be shortened.';
      end if;
    end if;

    target_list := jsonb_set(target_list, array[position::text, field], next_value);
    if change->>'target' = 'ingredient' then
      base.ingredients := target_list;
    else
      base.steps := target_list;
    end if;
  end loop;
  perform butterthumb_private.assert_recipe(base.ingredients, base.steps);
  return base;
end;
$$;
