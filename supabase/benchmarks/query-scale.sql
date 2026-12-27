\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
select set_config('perf.scale', :'scale', false);
delete from public.shopping_list_items using public.perf_query_fixture f where household_id = f.home and f.scale = :'scale'::int;
delete from public.shopping_lists using public.perf_query_fixture f where household_id = f.home and f.scale = :'scale'::int;
select set_config('request.jwt.claim.sub', actor::text, false)
from public.perf_query_fixture where scale = :'scale'::int;
set role authenticated;

create function pg_temp.query_perf(operation text, repetition int)
returns table(metric text, ms numeric, result_bytes int) language plpgsql as $$
declare f public.perf_query_fixture; started timestamptz; result jsonb;
begin
  select * into strict f from public.perf_query_fixture where scale = current_setting('perf.scale')::int;
  started := clock_timestamp();
  case operation
    when 'tonight' then
      result := public.tonight_pick(f.home, array[f.eater], 'normal');
    when 'search-all' then
      select jsonb_agg(row_value) into result from public.search_recipes(f.home, '') row_value;
    when 'search-selective' then
      select jsonb_agg(row_value) into result from public.search_recipes(f.home, 'dinner 00031') row_value;
    when 'list-insert' then
      perform public.add_recipe_to_list(f.home, f.recipe_ids[repetition]);
    when 'list-replay' then
      perform public.add_recipe_to_list(f.home, f.recipe_ids[repetition]);
  end case;
  return query select operation, round(extract(epoch from clock_timestamp()-started)*1000,3), coalesce(octet_length(result::text),0);
end;
$$;
select metric, ms, result_bytes from generate_series(1,21) n cross join lateral pg_temp.query_perf('tonight',n);
select metric, ms, result_bytes from generate_series(1,21) n cross join lateral pg_temp.query_perf('search-all',n);
select metric, ms, result_bytes from generate_series(1,21) n cross join lateral pg_temp.query_perf('search-selective',n);
select metric, ms, result_bytes from generate_series(1,21) n cross join lateral pg_temp.query_perf('list-insert',n);
select metric, ms, result_bytes from generate_series(1,21) n cross join lateral pg_temp.query_perf('list-replay',n);
explain (analyze, buffers, costs off)
select public.tonight_pick(home, array[eater], 'normal') from public.perf_query_fixture where scale = :'scale'::int;
explain (analyze, buffers, costs off)
select jsonb_agg(row_value) from public.perf_query_fixture f
cross join lateral public.search_recipes(f.home, '') row_value where scale = :'scale'::int;
