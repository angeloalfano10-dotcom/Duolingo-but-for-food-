-- Disposable PostgreSQL/Supabase database only.
begin;
create temp table bench_input as
select n as scale, gen_random_uuid() as actor, gen_random_uuid() as home, gen_random_uuid() as eater
from unnest(array[50,500,2500]) n;
create table public.perf_query_fixture as select * from bench_input;
grant select on public.perf_query_fixture to authenticated;
insert into auth.users(id,email,email_confirmed_at)
select actor, 'perf-' || scale || '@example.test', now() from bench_input;
insert into public.households(id,name) select home, 'Scale ' || scale from bench_input;
insert into public.household_members(user_id,household_id,role) select actor,home,'owner' from bench_input;
insert into public.people(id,household_id,name,allergies,loves,dislikes)
select eater,home,'Test eater',array['shell fish'],array['mushroom','tomato','ginger','garlic','lemon'],
array['onion','pepper','creamed spinach','potato'] from bench_input;

create temp table bench_dishes as
select scale,actor,home,eater,n,gen_random_uuid() as dish,gen_random_uuid() as version
from bench_input cross join lateral generate_series(1,scale) n;
insert into public.dishes(id,household_id,name,current_version_id)
select dish,home,(case when n%10=0 then 'Prawn' else 'Mushroom' end) || ' dinner ' || lpad(n::text,5,'0'),version
from bench_dishes;
insert into public.recipe_versions(id,household_id,dish_id,number,servings,minutes,ingredients,steps)
select version,home,dish,1,2,15+n%40,
  (select jsonb_agg(jsonb_build_object('id','i'||i,'name',
      case when n%10=0 and i=1 then 'prawns' else (array['Mushroom','Tomato','Ginger','Garlic','Lemon'])[1 + (i-1)%5] || ' ' || i end,
      'unit','g','quantity',i,'estimated',false))
   from generate_series(1,case when n between 1 and 24 then 80 else 5 end) i),
  (select jsonb_agg(jsonb_build_object('id','s'||s,'text','Sauté the garlic and add chopped mushroom, ginger and lemon for flavour.',
      'why','Gently soften the vegetables for even cooking.','lookFor','Lightly brown edges.'))
   from generate_series(1,7) s)
from bench_dishes;
insert into public.cooks(household_id,dish_id,version_id,cooked_by,title,cooked_at,eater_ids)
select home,dish,version,actor,'Cooked dinner',now() - make_interval(days => v+n%28),
       case when v%3=0 then array[eater] else '{}'::uuid[] end
from bench_dishes cross join generate_series(1,24) v;
alter table public.perf_query_fixture add column recipe_ids uuid[];
update public.perf_query_fixture f set recipe_ids = (select array_agg(dish order by n) from bench_dishes where home = f.home and n <= 24);
commit;
analyze public.dishes;
analyze public.recipe_versions;
analyze public.cooks;
analyze public.people;
