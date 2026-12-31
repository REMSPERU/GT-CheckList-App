-- Match getChecklistWeightedScore, including old answers without stored weights.
create or replace function public.response_percentage(row_data public.checklist_response)
returns numeric language sql stable security invoker set search_path='' as $$
  select case row_data.respuestas_json #>> '{resumen,estado_operatividad}'
    when 'stand_by' then 100 when 'inoperativo' then 0
    else (
      select round(100 * sum(case when ok then w else 0 end)/nullif(sum(w),0),2)
      from (
        select a->>'status_ok'='true' ok,
          (case when not (a ? 'ponderado') then
             (select p.ponderado::numeric from public.preguntas_equipamento p where p.id::text=a->>'pregunta_id')
           when a->>'ponderado' ~ '^[0-9]+([.][0-9]+)?$' then (a->>'ponderado')::numeric
           else 0 end) * case when a->>'weight_unit'='fraction' then 100 else 1 end w
        from jsonb_array_elements(case when jsonb_typeof(row_data.respuestas_json->'respuestas')='array' then row_data.respuestas_json->'respuestas' else '[]'::jsonb end) a
      ) weights
    ) end;
$$;
revoke all on function public.response_percentage(public.checklist_response) from public,anon;
grant execute on function public.response_percentage(public.checklist_response) to authenticated;

-- Both views use the same RLS-visible history. Separate periods at different properties.
create or replace function public.checklist_response_incidents(p_ids uuid[])
returns jsonb language sql stable strict security invoker set search_path='' as $$
  with targets as (
    select distinct equipo_id from public.checklist_response where id=any(p_ids) and equipo_id is not null
  ), history as materialized (
    select r.id,case when r.checklist_schedule_id is not null then sch.property_id
      else coalesce((
        select (h.new_data->>'id_property')::uuid from public.equipos_historial h
        where h.equipo_id=r.equipo_id and h.changed_at<=r.submitted_at
        order by h.changed_at desc,h.version desc limit 1
      ),(select e.id_property from public.equipos e where e.id=r.equipo_id)) end site,
      case r.respuestas_json #>> '{resumen,estado_operatividad}'
        when 'inoperativo' then 'down'
        when 'stand_by' then 'reserve'
        else case when r.total_observed>0 then 'noted'
          when coalesce(r.total_questions,0)>0 then 'normal' else 'none' end
      end state
    from public.checklist_response r join targets t on t.equipo_id=r.equipo_id
    left join public.checklist_schedules sch on sch.id=r.checklist_schedule_id
    where r.submitted_at is not null
  ), checks as materialized (
    -- Classify using the full authorized history, including passing checks
    -- excluded by the date, technician, photo or status filter.
    select s.site,p.name building,r.equipo_id,r.equipo_codigo,r.id,r.submitted_at,
      r.id=any(p_ids) matched,x.kind,x.topic,x.failed,x.note
    from history s join public.checklist_response r on r.id=s.id
    join public.properties p on p.id=s.site and public.can_read_property(p.id)
    cross join lateral (
      select 'down' kind,'Inoperativo' topic,s.state='down' failed,
        case when s.state='down' then coalesce(nullif(trim(r.respuestas_json#>>'{resumen,comentario_operatividad}'),''),
          regexp_replace(r.respuestas_json#>>'{respuestas,0,observacion}','^Equipo inoperativo: *','','i')) end note
      where s.state='down' or r.respuestas_json#>>'{resumen,estado_operatividad}'='operativo'
      union all
      select 'q:'||coalesce(nullif(a->>'pregunta_id',''),lower(trim(a->>'pregunta'))),
        trim(a->>'pregunta'),a->>'status_ok'='false',trim(a->>'observacion')
      from jsonb_array_elements(case when jsonb_typeof(r.respuestas_json->'respuestas')='array' then r.respuestas_json->'respuestas' else '[]'::jsonb end) a
      where s.state in ('noted','normal') and a->>'status_ok' in ('true','false')
        and lower(trim(coalesce(a->>'observacion',''))) !~ '^(no aplica|n/a)[. ]*$'
    ) x
    where x.topic<>''
  ), numbered as (
    select c.*,
      count(*) filter(where not failed) over (partition by site,equipo_id,kind order by submitted_at,id
        rows between unbounded preceding and 1 preceding) phase,
      count(*) filter(where failed) over (partition by site,equipo_id,kind) failures
    from checks c
  ), episodes as (
    select site,building,equipo_id,kind,phase,
      (array_agg(topic order by submitted_at,id))[1] topic,
      (array_agg(equipo_codigo order by submitted_at desc,id desc))[1] code,
      bool_or(matched and failed) visible,
      count(*) filter(where failed) n,max(submitted_at) latest,
      jsonb_agg(jsonb_build_object('id',id,'at',submitted_at,'note',note,'recovered',not failed)
        order by submitted_at desc,id desc) events
    from numbered
    where kind='down' or failures>1
    group by site,building,equipo_id,kind,phase having bool_or(failed)
  ), repeated as (
    select * from (
      select e.*,lag(latest) over(partition by site,equipo_id,kind order by phase) previous_recovery,
        row_number() over(partition by site,equipo_id,kind order by phase) episode
      from episodes e
    ) numbered_episodes where visible
  )
  select coalesce((select jsonb_agg(v order by v.n desc,v.latest desc,v.code,v.topic) from repeated v),'[]'::jsonb);
$$;
revoke all on function public.checklist_response_incidents(uuid[]) from public,anon;
grant execute on function public.checklist_response_incidents(uuid[]) to authenticated;

drop function if exists public.get_property_checklist_responses(uuid,integer,text,uuid,date,date,text,boolean,date,uuid,uuid,date,integer);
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
  p_hour integer default null,
  p_order text default 'recent',
  p_repeats boolean default false,
  p_type uuid default null
) returns jsonb
language plpgsql stable security invoker set search_path=''
as $$
declare
  term text := lower(nullif(trim(p_search),''));
  result jsonb;
begin
  if p_order not in ('recent','asc','desc','oldest','az','za') or p_property is null or p_page is null or p_page<1 or length(p_search)>80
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
      t.id_sistema category_id,t.id type_id,t.nombre type_name,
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
      and (p_type is null or s.type_id=p_type)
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
  ), ranked as (
    select s.id,s.submitted_at,r.equipo_codigo,case when p_order in ('asc','desc') then public.response_percentage(r) end score
    from selected s join public.checklist_response r on r.id=s.id where s.in_status
  ), items as (
    select d.id,d.position,r.client_submission_id,r.user_created,d.submitted_at,r.created_at,
      r.form_started_at,r.first_interaction_at,r.duration_seconds,r.interaction_count,
      r.equipo_id,r.building_name,r.equipamento_nombre,r.equipo_codigo,r.frequency,
      r.period_start,r.total_questions,r.total_ok,r.total_observed,r.total_photos,
      r.evidencia_general_fotos,r.respuestas_json #- '{verification,location}' respuestas_json
    from (
      select id,submitted_at,row_number() over (
        order by case when p_order='asc' then score end asc nulls last,
          case when p_order='desc' then score end desc nulls last,
          case when p_order='az' then equipo_codigo end asc nulls last,
          case when p_order='za' then equipo_codigo end desc nulls last,
          case when p_order='oldest' then submitted_at end asc nulls last,
          submitted_at desc,id desc
      ) as position from ranked order by position limit 20 offset (p_page::bigint-1)*20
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
    'equipmentTypes',coalesce((select jsonb_agg(v order by v.name,v.id) from (
      select distinct type_id id,type_name name from scoped where type_id is not null
      and (p_category is null or category_id=p_category)) v),'[]'::jsonb),
    'categories',coalesce((select jsonb_agg(c order by c.name,c.id) from categories c),'[]'::jsonb),
    'technicians',coalesce((select jsonb_agg(a order by a.name,a.id) from authors a where a.name is not null),'[]'::jsonb),
    'activity',coalesce((select jsonb_agg(v order by v.day) from activity v),'[]'::jsonb),
    'repeats',case when p_repeats and p_response is null then
      coalesce(public.checklist_response_incidents(array_agg(id) filter(where in_status and (state='down' or observed))),'[]'::jsonb) else '[]'::jsonb end,
    'items',coalesce((select jsonb_agg(to_jsonb(i)-'position' order by i.position) from items i),'[]'::jsonb)
  ) into result from selected;
  return result;
end $$;

revoke all on function public.get_property_checklist_responses(uuid,integer,text,uuid,date,date,text,boolean,date,uuid,uuid,date,integer,text,boolean,uuid)
  from public,anon;
grant execute on function public.get_property_checklist_responses(uuid,integer,text,uuid,date,date,text,boolean,date,uuid,uuid,date,integer,text,boolean,uuid)
  to authenticated;

drop function if exists public.checklist_response_activity(date,date,date,text,uuid[],text,text);
create or replace function public.checklist_response_activity(
  p_from date,p_to date,p_day date,p_building text,p_types uuid[],p_review text,p_search text,
  p_hour integer default null,p_repeats boolean default false
) returns jsonb language sql stable security invoker set search_path='' as $$
  with source as materialized (
    select id,(total_observed>0 or respuestas_json#>>'{resumen,estado_operatividad}'='inoperativo') issue,
      submitted_at as ts, user_created, submitted_at at time zone 'America/Lima' as local_time
    from public.checklist_response
    where submitted_at is not null
      and (p_from is null or submitted_at>=p_from::timestamp at time zone 'America/Lima')
      and (p_to is null or submitted_at<(p_to+1)::timestamp at time zone 'America/Lima')
      and (p_building is null or building_name=p_building)
      and (p_types is null or equipamento_id=any(p_types))
      and (p_review is null or (p_review='observed' and total_observed>0) or (p_review='photos' and total_photos>0))
      and (p_search is null or building_name ilike '%'||p_search||'%' or equipamento_nombre ilike '%'||p_search||'%'
        or equipo_codigo ilike '%'||p_search||'%' or frequency ilike '%'||p_search||'%')
  ), selected as (select * from source where p_day is null or local_time::date=p_day), days as (select local_time::date as day,count(*) as count from source group by 1),
  hours as (select extract(hour from local_time)::int as hour,count(*) as count from selected where p_day is not null group by 1)
  select jsonb_build_object('total',count(*),'firstAt',min(ts),'lastAt',max(ts),'technicianCount',count(distinct user_created),
    'repeats',case when p_repeats then coalesce(public.checklist_response_incidents(
      array_agg(id) filter(where issue and (p_hour is null or extract(hour from local_time)=p_hour))
    ),'[]'::jsonb) else '[]'::jsonb end,
    'days',coalesce((select jsonb_agg(d order by d.day) from days d),'[]'::jsonb),
    'hours',coalesce((select jsonb_agg(h order by h.hour) from hours h),'[]'::jsonb)) from selected;
$$;

revoke all on function public.checklist_response_activity(date,date,date,text,uuid[],text,text,integer,boolean) from public,anon;
grant execute on function public.checklist_response_activity(date,date,date,text,uuid[],text,text,integer,boolean) to authenticated;
notify pgrst, 'reload schema';
