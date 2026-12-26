-- Food-safety remediation (C4): treat a step as safety-sensitive when it carries a safetyNote
-- or when its text, lookFor or why carries a temperature or food-safety cue. Proposal creation
-- and acceptance then cannot shorten its timer, and a safety-sensitive step without a timer
-- cannot be given a timer alone (the cue or thermometer still decides doneness).

create or replace function butterthumb_private.step_is_safety_sensitive(step jsonb)
returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(btrim(step->>'safetyNote'), '') <> ''
    or concat_ws(' ', step->>'text', step->>'why', step->>'lookFor') ~* (
      '\m(?:thermometer|internal[[:space:]]+temperature|temperature[[:space:]]+check|food[[:space:]]+safety|cross[-[:space:]]?contaminat[a-z]*|cooked[[:space:]]+through|cook(?:ed)?[[:space:]]+(?:all[[:space:]]+the[[:space:]]+way[[:space:]]+)?through|piping[[:space:]]+hot|hot[[:space:]]+all[[:space:]]+the[[:space:]]+way[[:space:]]+through|no[[:space:]]+pink|until[[:space:]]+opaque|opaque[[:space:]]+all[[:space:]]+the[[:space:]]+way|flakes?[[:space:]]+easily|clear[[:space:]]+juices|juices?[[:space:]]+run[[:space:]]+clear|run[[:space:]]+clear|raw[[:space:]]+(?:chicken|meat|beef|pork|lamb|fish|prawns?|eggs?)|wash[[:space:]]+(?:your[[:space:]]+)?hands|hands[[:space:]]+and[[:space:]]+boards?|separate[[:space:]]+boards?|refrigerat[a-z]*|cool[[:space:]]+quickly|reheat)\M'
      || '|\m[0-9]{2,3}[[:space:]]*(?:°[[:space:]]*[CF]|degrees?[[:space:]]*[CF]|[CF])\M'
    );
$$;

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
  target_step jsonb;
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

    -- A food-safety step keeps at least its recorded minimum time and is not given a timer
    -- where no timer was stored; the cue or thermometer still decides doneness.
    if change->>'target' = 'step' and field = 'timerSeconds' then
      target_step := target_list->position;
      if butterthumb_private.step_is_safety_sensitive(target_step)
         and jsonb_typeof(next_value) = 'number' then
        if jsonb_typeof(target_step->'timerSeconds') = 'number' then
          if (next_value #>> '{}')::numeric < (target_step->>'timerSeconds')::numeric then
            raise exception using errcode = '22023',
              message = 'A step with a food-safety note cannot be shortened.';
          end if;
        else
          raise exception using errcode = '22023',
            message = 'A food-safety step cannot have a timer added.';
        end if;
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

revoke all on function butterthumb_private.step_is_safety_sensitive(jsonb)
  from public, anon, authenticated, service_role;
revoke all on function butterthumb_private.apply_recipe_changes(public.recipe_versions, jsonb)
  from public, anon, authenticated, service_role;
