-- Property inbox, its daily chart and the single-response route share one
-- permission and ownership check. Never scope a response by a building name.
-- Remove the earlier signature so calls with omitted defaults stay unambiguous.
drop function if exists public.get_property_checklist_responses(uuid,integer,text,uuid,date,date,text,boolean,date,uuid);
create or replace function public.get_property_checklist_responses(
  p_property uuid,
  p_page integer default 1,
  p_search text default null,
  p_technician uuid default null,
  p_from date default null,
  p_to date default null,
  p_status text default 'all',
  p_photos boolean default false,
  p_activity_end date default null,
  p_response uuid default null,
  p_category uuid default null,
  p_day date default null,
  p_hour integer default null
) returns jsonb
language plpgsql stable security invoker set search_path=''
as $$
declare
  term text := lower(nullif(trim(p_search),''));
  result jsonb;
begin
  if p_property is null or p_page is null or p_page<1 or length(p_search)>80
      or p_status is null or p_status not in ('all','observed','down','reserve','normal','noted','none')
      or p_from>p_to or not isfinite(p_from) or not isfinite(p_to)
      or not isfinite(p_activity_end) or not isfinite(p_day)
      or (p_hour is not null and (p_day is null or p_hour not between 0 and 23)) then
    raise invalid_parameter_value;
  end if;
  if coalesce(public.get_user_role()::text,'') not in ('SUPERADMIN','SUPERVISOR','TECNICO','AUDITOR')
     or not coalesce(public.can_read_property(p_property),false) then
    raise insufficient_privilege;
  end if;

  with owned as not materialized (
    -- Use the schedule index for ordinary work. Unscheduled rows are the
    -- only ones that need a historical asset lookup.
    select r.* from public.checklist_schedules s
    join public.checklist_response r on r.checklist_schedule_id=s.id
    where s.property_id=p_property
    union all
    select r.* from public.checklist_response r
    where r.checklist_schedule_id is null
      and coalesce((
        select (h.new_data->>'id_property')::uuid from public.equipos_historial h
        where h.equipo_id=r.equipo_id and h.changed_at<=r.submitted_at
        order by h.changed_at desc,h.version desc limit 1
      ),(select e.id_property from public.equipos e where e.id=r.equipo_id))=p_property
  ), scoped as materialized (
    select r.id,r.user_created,r.submitted_at,r.equipo_codigo,r.equipamento_nombre,
      t.id_sistema category_id,
      r.total_photos>0 photos,r.total_observed>0 observed,
      case r.respuestas_json #>> '{resumen,estado_operatividad}'
        when 'inoperativo' then 'down'
        when 'stand_by' then 'reserve'
        else case when r.total_observed>0 then 'noted'
          when coalesce(r.total_questions,0)>0 then 'normal' else 'none' end
      end state
    from owned r
    -- Match Cumplimiento's category for a component (e.g. a split). Preserve
    -- older responses even when the asset or its parent is no longer visible.
    left join public.equipos e on e.id=r.equipo_id and e.id_property=p_property
    left join public.equipos root on root.id=e.checklist_parent_id and root.id_property=p_property
    left join public.equipamentos t on t.id=coalesce(root.id_equipamento,r.equipamento_id,e.id_equipamento)
    where p_response is null or r.id=p_response
  ), categories as (
    select sys.id,sys.nombre as name
    from public.sistemas sys join (select distinct category_id from scoped) c on c.category_id=sys.id
  ), authors as (
    select u.id,coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),
      nullif(trim(u.username),'')) name
    from public.users u join (select distinct user_created from scoped) a on a.user_created=u.id
  ), matched as materialized (
    select s.id,s.submitted_at,(s.submitted_at at time zone 'America/Lima')::date local_day,
      extract(hour from s.submitted_at at time zone 'America/Lima')::integer local_hour,
      s.user_created,s.observed,s.state,s.photos,
      case p_status when 'all' then true when 'observed' then s.observed
        else s.state=p_status end in_status
    from scoped s
    where (p_technician is null or s.user_created=p_technician)
      and (p_category is null or s.category_id=p_category)
      and (not p_photos or s.photos)
      and (term is null or strpos(lower(s.equipo_codigo),term)>0
        or strpos(lower(s.equipamento_nombre),term)>0)
  ), dated as materialized (
    select * from matched
    where (p_from is null or local_day>=p_from) and (p_to is null or local_day<=p_to)
  ), selected as materialized (
    -- The hour limits the list and its totals, never the day's chart.
    select * from dated
    where (p_day is null or local_day=p_day) and (p_hour is null or local_hour=p_hour)
  ), items as (
    select d.id,r.client_submission_id,r.user_created,d.submitted_at,r.created_at,
      r.form_started_at,r.first_interaction_at,r.duration_seconds,r.interaction_count,
      r.equipo_id,r.building_name,r.equipamento_nombre,r.equipo_codigo,r.frequency,
      r.period_start,r.total_questions,r.total_ok,r.total_observed,r.total_photos,
      r.evidencia_general_fotos,r.respuestas_json #- '{verification,location}' respuestas_json
    from (
      select id,submitted_at from selected where in_status
      order by submitted_at desc,id desc limit 20 offset (p_page::bigint-1)*20
    ) d join public.checklist_response r on r.id=d.id
  ), activity as (
    -- The activity chart is a separate seven-day window, never narrowed to
    -- the selected day. Dates without responses still have a zero-height bar.
    select d.day,count(m.id) as count
    from (select p_activity_end-i as day from generate_series(0,6) i
      where p_activity_end is not null) d
    left join matched m on m.local_day=d.day and m.in_status
    group by d.day
  )
  select jsonb_build_object(
    'total',count(*) filter(where in_status),
    'photoCount',count(*) filter(where in_status and photos),
    'firstAt',min(submitted_at) filter(where in_status),
    'lastAt',max(submitted_at) filter(where in_status),
    'technicianCount',count(distinct user_created) filter(where in_status),
    'counts',jsonb_build_object('all',count(*),'observed',count(*) filter(where observed),
      'down',count(*) filter(where state='down'),'reserve',count(*) filter(where state='reserve'),
      'normal',count(*) filter(where state='normal'),'noted',count(*) filter(where state='noted'),
      'none',count(*) filter(where state='none')),
    'days',coalesce((select jsonb_agg(v order by v.day) from (
      -- Keep dates outside the chosen range available for calendar navigation.
      select local_day as day, count(*) as count from matched
      where in_status and local_day is not null and p_response is null
      group by local_day
    ) v),'[]'::jsonb),
    'hours',coalesce((select jsonb_agg(v order by v.hour) from (
      select local_hour as hour, count(*) as count from dated
      where in_status and local_day=p_day
      group by local_hour
    ) v),'[]'::jsonb),
    'categories',coalesce((select jsonb_agg(c order by c.name,c.id) from categories c),'[]'::jsonb),
    'technicians',coalesce((select jsonb_agg(a order by a.name,a.id) from authors a where a.name is not null),'[]'::jsonb),
    'activity',coalesce((select jsonb_agg(v order by v.day) from activity v),'[]'::jsonb),
    'items',coalesce((select jsonb_agg(i order by i.submitted_at desc,i.id desc) from items i),'[]'::jsonb)
  ) into result from selected;
  return result;
end $$;

revoke all on function public.get_property_checklist_responses(uuid,integer,text,uuid,date,date,text,boolean,date,uuid,uuid,date,integer)
  from public,anon;
grant execute on function public.get_property_checklist_responses(uuid,integer,text,uuid,date,date,text,boolean,date,uuid,uuid,date,integer)
  to authenticated;
notify pgrst, 'reload schema';
