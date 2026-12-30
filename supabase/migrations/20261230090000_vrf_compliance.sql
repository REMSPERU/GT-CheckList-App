-- Mantener la identidad del sistema al consultar el cumplimiento, sin reescribir cierres.
-- property_checklist_slots comprueba permisos, alcance del inmueble y fechas.
create or replace function public.property_checklist_entries(p_property uuid,p_from date,p_to date)
 RETURNS TABLE(property_id uuid, property_name text, system_id uuid, specialty text, category text, component text, root_id uuid, asset_id uuid, code text, frequency text, period_start date, deadline timestamp without time zone, seq integer, response_id uuid, submitted timestamp without time zone, submitted_day date, status text, closed boolean, vrf jsonb)
language sql stable security definer set search_path = '' as $$
  with systems as materialized (
    select s.checklist_id,s.num,s.removed,
      concat_ws('-',nullif(upper(trim(p.code)),''),'AA','VRV',case when s.num<10 then '0' else '' end || s.num) label,
      count(*) filter(where e.equipment_detail->>'tipo'='condensador') outside_count,
      count(*) filter(where e.equipment_detail->>'tipo'='evaporador_interior') inside_count
    from gema_internal.vrf_systems s
    join public.properties p on p.id=s.site
    left join gema_internal.vrf_links l on l.site=s.site and l.num=s.num
    left join public.equipos e on e.id=l.asset and e.id_property=s.site and not gema_internal.retired(e.estatus)
    where s.site=p_property
    group by s.checklist_id,s.num,s.removed,p.code
  )
  select c.property_id,c.property_name,c.system_id,c.specialty,c.category,c.component,
    c.root_id,c.asset_id,coalesce(v.label,c.code),c.frequency,c.period_start,c.deadline,
    c.seq,c.response_id,c.submitted,c.submitted_day,c.status,c.closed,
    case when v.num is not null then jsonb_strip_nulls(jsonb_build_object(
      'num',v.num,'removed',v.removed,
      -- Nunca atribuir las unidades de hoy a una obligación histórica sin respuesta.
      'outside',case when r.units is not null then jsonb_array_length(jsonb_path_query_array(r.units,'$[*] ? (@.out == true)'))
                     when c.status='pending' and p_to=(statement_timestamp() at time zone 'America/Lima')::date then v.outside_count end,
      'inside',case when r.units is not null then jsonb_array_length(jsonb_path_query_array(r.units,'$[*] ? (@.out == false)'))
                     when c.status='pending' and p_to=(statement_timestamp() at time zone 'America/Lima')::date then v.inside_count end,
      'response',r.lead_response,'submitted',r.submitted
    )) end
  from public.property_checklist_slots(p_property,p_from,p_to) c
  left join systems v on v.checklist_id=c.root_id
  left join gema_internal.vrf_runs r on r.system_id=v.checklist_id and r.lead_response=c.response_id;
$$;
revoke all on function public.property_checklist_entries(uuid,date,date) from public,anon;
grant execute on function public.property_checklist_entries(uuid,date,date) to authenticated,service_role;

-- Un envío concreto, incluso si el sistema ya cambió o hubo varios turnos.
create or replace function public.gema_vrf_compliance_entry(p_property uuid,p_response uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform public.compliance_require_admin(p_property);
  -- Conservar el código al registro y resolver el vigente por la respuesta, no por la composición actual.
  return (select jsonb_build_object('units',(
      select jsonb_agg(case when e.codigo is not null and e.codigo<>u.item->>'code'
        then u.item || jsonb_build_object('current_code',e.codigo) else u.item end order by u.ord)
      from jsonb_array_elements(r.units) with ordinality u(item,ord)
      left join public.checklist_response a on a.id=(u.item->>'id')::uuid
      left join public.equipos e on e.id=a.equipo_id and e.id_property=p_property
    ),'submitted',r.submitted,'score',r.score)
    from gema_internal.vrf_runs r join gema_internal.vrf_systems s on s.checklist_id=r.system_id
    where s.site=p_property and r.lead_response=p_response);
end $$;
revoke all on function public.gema_vrf_compliance_entry(uuid,uuid) from public,anon;
grant execute on function public.gema_vrf_compliance_entry(uuid,uuid) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.get_property_checklist_overview(p_property uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with assets as (
    select specialty,category,component,frequency,period_start,deadline,closed,root_id,code,
      jsonb_agg(vrf || jsonb_build_object('code',code,'status',status,'seq',seq)
        order by seq) filter(where vrf is not null) vrf_rows,
      count(*) filter(where status='on_time') on_time,
      count(*) filter(where status='late') late,
      count(*) filter(where status in ('overdue','pending')) remaining
    from public.property_checklist_entries(p_property,p_from,p_to)
    group by specialty,category,component,frequency,period_start,deadline,closed,root_id,code
  ), grouped as (
    select specialty,category,component,frequency,period_start,deadline,closed,
      sum(on_time) on_time,sum(late) late,
      case when closed then sum(remaining) else 0 end overdue,
      case when closed then 0 else sum(remaining) end pending,
      coalesce(jsonb_agg(jsonb_build_object('code',code,'root_id',root_id,'vrf', case when vrf_rows is not null then (vrf_rows->0) - 'response' - 'submitted' - 'status' - 'seq' end) order by code,root_id)
        filter(where not closed and remaining>0),'[]'::jsonb) pending_assets,
      jsonb_agg(vrf_rows order by code,root_id) filter(where vrf_rows is not null) vrf_systems
    from assets group by specialty,category,component,frequency,period_start,deadline,closed
  )
  select jsonb_build_object(
    'groups',coalesce(jsonb_agg(g order by deadline,specialty,category,component,frequency,period_start),'[]'::jsonb),
    'revision',case when p_from=p_to and p_to<(statement_timestamp() at time zone 'America/Lima')::date
      then (select h.revision from public.get_property_checklist_history(p_property,p_to,p_to) h) end,
    'as_of',least(statement_timestamp() at time zone 'America/Lima',(p_to+1)::timestamp-interval '1 microsecond')
  ) from grouped g;
$function$;

CREATE OR REPLACE FUNCTION public.get_property_checklist_report(p_property uuid, p_from date, p_to date, p_system uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text, p_day date DEFAULT NULL::date, p_page integer DEFAULT 1, p_code text DEFAULT NULL::text, p_frequency text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  report jsonb;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise insufficient_privilege;
  end if;
  if p_property is null or p_from is null or p_to is null
     or not isfinite(p_from) or not isfinite(p_to)
     or p_to < p_from or p_to > (now() at time zone 'America/Lima')::date
     or p_from < p_to - 365
     or p_page is null or p_page < 1 or length(p_code) > 80
     or p_status not in ('on_time','late','pending','overdue')
     or p_day not between p_from and p_to then
    raise invalid_parameter_value;
  end if;

  with slots as materialized (
    select property_id, property_name, system_id, specialty, category, component,
      root_id, asset_id, code, frequency, period_start, deadline, seq,
      response_id, submitted, submitted_day, status, vrf
    from public.property_checklist_entries(p_property,p_from,p_to)
  ), systems as (
    select distinct system_id as value, specialty as label from slots
  ), selected as not materialized (
    select * from slots
    where (p_system is null or system_id=p_system)
      and (p_frequency is null or frequency=p_frequency)
  ), totals as (
    select property_id, property_name, system_id, specialty,
      count(*) filter(where status='on_time') on_time,
      count(*) filter(where status='late') late,
      count(*) filter(where status='pending') pending,
      count(*) filter(where status='overdue') overdue
    from selected group by property_id, property_name, system_id, specialty
  ), daily as (
    select submitted_day as day, count(distinct root_id) assets, count(*) completed
    from selected where submitted_day between p_from and p_to group by submitted_day
  ), filtered as not materialized (
    -- Detail filters must not change the totals or the daily series.
    select * from selected
    where (p_status is null or status=p_status)
      and (p_day is null or submitted_day=p_day)
      and (p_code is null or strpos(upper(code),upper(p_code))>0)
  ), details as (
    select * from filtered
    order by case status when 'overdue' then 1 when 'pending' then 2 when 'late' then 3 else 4 end,
      deadline, specialty, code, asset_id, period_start, seq
    limit 20 offset (p_page::bigint-1)*20
  )
  select jsonb_build_object(
    'properties',(select jsonb_agg(jsonb_build_object('value',p.id,'label',p.name))
      from public.properties p where p.id=p_property and p.is_active),
    'systems',(select jsonb_agg(s order by s.label,s.value) from systems s),
    'groups',(select jsonb_agg(t order by t.overdue desc,t.pending desc,t.specialty,t.system_id) from totals t),
    'days',(select jsonb_agg(d order by d.day) from daily d),
    'count',(select count(*) from filtered),
    'items',(select jsonb_agg(i) from details i)
  ) into report;
  return report;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_checklist_portfolio(p_from date, p_to date, p_property uuid DEFAULT NULL::uuid, p_system uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text, p_day date DEFAULT NULL::date, p_page integer DEFAULT 1, p_code text DEFAULT NULL::text, p_frequency text DEFAULT NULL::text, p_detail jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise insufficient_privilege;
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_to < p_from or p_to - p_from > 30 or p_to > (now() at time zone 'America/Lima')::date
     or p_page is null or p_page < 1 or length(p_code) > 80
     or p_status not in ('on_time','late','pending','overdue')
     or p_day not between p_from and p_to
     or (p_detail is not null and (p_property is null or p_frequency is null
         or jsonb_typeof(p_detail) <> 'object' or not (p_detail ?& array['category','component','period_start']))) then
    raise invalid_parameter_value;
  end if;

  return (
    with sites as materialized (
      select id, name from public.properties where is_active and public.can_read_property(id)
    ), targets as materialized (
      select l.* from sites p
      cross join lateral public.property_checklist_entries(p.id,p_from,p_to) l
      where p_property is null or p.id=p_property
    ), slots as materialized (
      select * from targets
      where (p_system is null or system_id=p_system)
        and (p_frequency is null or frequency=p_frequency)
    ), filtered as materialized (
      select * from slots where (p_status is null or status=p_status)
        and (p_day is null or submitted_day=p_day)
        and (p_code is null or strpos(upper(code),upper(p_code))>0)
        and (p_detail is null or (
          system_id is not distinct from p_system
          and period_start = (p_detail->>'period_start')::date
          and category is not distinct from (p_detail->>'category')
          and component is not distinct from (p_detail->>'component')))
    ), details as (
      select * from filtered
      order by case status when 'pending' then 1 when 'overdue' then 2 when 'late' then 3 else 4 end,
        deadline,code,asset_id,period_start,seq
      limit 6 offset (p_page::bigint-1)*6
    ), types as (
      select property_id,property_name,system_id,specialty,category,component,frequency,period_start,
        case frequency
          when 'DIARIA' then period_start
          when 'INTERDIARIA' then period_start+1
          when 'SEMANAL' then period_start+6
          when 'QUINCENAL' then public.checklist_fortnight_end(period_start)
          else max(deadline)::date end period_end,
        bool_and(vrf is not null) is_vrf, count(distinct root_id) assets,
        count(*) filter(where status='on_time') on_time,
        count(*) filter(where status='late') late,
        count(*) filter(where status='pending') pending,
        count(*) filter(where status='overdue') overdue
      from filtered group by property_id,property_name,system_id,specialty,category,component,frequency,period_start
    ), totals as (
      select property_id,property_name,system_id,specialty,
        count(*) filter(where status='on_time') on_time,
        count(*) filter(where status='late') late,
        count(*) filter(where status='pending') pending,
        count(*) filter(where status='overdue') overdue
      from slots group by property_id,property_name,system_id,specialty
    ), daily as (
      select submitted_day as day,count(distinct root_id) assets,count(*) completed
      from slots where submitted_day between p_from and p_to group by submitted_day
    )
    select jsonb_build_object('count',(select count(*) from filtered)) ||
      case when p_detail is not null then
        jsonb_build_object('items',(select jsonb_agg(i) from details i))
      else jsonb_build_object(
        'properties',(select jsonb_agg(x order by x.label) from (select id as value,name label from sites) x),
        'systems',(select jsonb_agg(x order by x.label) from
          (select id as value,nombre label from public.sistemas s where s.activo and
            (s.id=p_system or exists (select from targets t where t.system_id=s.id))) x),
        'groups',(select jsonb_agg(t order by t.property_name,t.specialty) from totals t),
        'days',(select jsonb_agg(d order by d.day) from daily d),
        'types',(select jsonb_agg(t order by t.pending desc,t.overdue desc,t.property_name,
          t.specialty,t.category,t.component,t.frequency,t.property_id,t.system_id,t.period_start desc) from types t)
      ) end
  );
end;
$function$;
