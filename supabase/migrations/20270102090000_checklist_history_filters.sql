-- Keep the original RPC signatures for existing callers. Apply the type filter
-- after picking the last occurrence, so a fortnight never counts twice.
CREATE OR REPLACE FUNCTION public.property_checklist_slots_scoped(p_property uuid, p_from date, p_to date, p_asset_type uuid)
 RETURNS TABLE(property_id uuid, property_name text, system_id uuid, specialty text, category text, component text, root_id uuid, asset_id uuid, code text, frequency text, period_start date, deadline timestamp without time zone, seq integer, response_id uuid, submitted timestamp without time zone, submitted_day date, status text, closed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  today date := (statement_timestamp() at time zone 'America/Lima')::date;
begin
  perform public.compliance_require_admin(p_property);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_to < p_from or p_to > today or p_from < p_to - 365 then
    raise invalid_parameter_value;
  end if;

  -- The same occurrence may span several daily closures. Take its last
  -- version in the range, including today's live state only when requested.
  return query
  with versions as (
    select s.property_id,s.property_name,s.system_id,s.specialty,s.category,s.component,
      s.root_id,s.asset_id,s.code,s.frequency,s.period_start,s.deadline,s.seq,s.response_id,
      s.submitted,s.status,s.closed,s.type_id,s.work_day,s.revision
    from public.compliance_slots s
    where s.property_id=p_property and s.work_day between p_from and p_to
    union all
    select l.property_id,l.property_name,l.system_id,l.specialty,l.category,l.component,
      l.root_id,l.asset_id,l.code,l.frequency,l.period_start,l.deadline,l.seq,l.response_id,
      l.submitted,l.status,l.closed,l.type_id,today,1
    from public.compliance_live_slots(p_property,today,null) l
    where p_to=today
  )
  select picked.property_id,picked.property_name,picked.system_id,picked.specialty,picked.category,picked.component,
    picked.root_id,picked.asset_id,picked.code,picked.frequency,picked.period_start,picked.deadline,picked.seq,
    picked.response_id,picked.submitted,picked.submitted_day,picked.status,picked.closed
  from (select distinct on (v.asset_id,v.frequency,v.period_start,v.seq)
    v.property_id,v.property_name,v.system_id,v.specialty,v.category,v.component,
    v.root_id,v.asset_id,v.code,v.frequency,v.period_start,v.deadline,v.seq,
    v.response_id,v.submitted,v.submitted::date as submitted_day,v.status,v.closed,v.type_id
  from versions v
  order by v.asset_id,v.frequency,v.period_start,v.seq,v.work_day desc,v.revision desc) picked
  where p_asset_type is null or picked.type_id=p_asset_type;
end;
$function$;
revoke all on function public.property_checklist_slots_scoped(uuid,date,date,uuid) from public,anon;
grant execute on function public.property_checklist_slots_scoped(uuid,date,date,uuid) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.property_checklist_slots(p_property uuid, p_from date, p_to date)
 RETURNS TABLE(property_id uuid, property_name text, system_id uuid, specialty text, category text, component text, root_id uuid, asset_id uuid, code text, frequency text, period_start date, deadline timestamp without time zone, seq integer, response_id uuid, submitted timestamp without time zone, submitted_day date, status text, closed boolean)
 LANGUAGE sql STABLE SET search_path TO ''
AS $$ select * from public.property_checklist_slots_scoped(p_property,p_from,p_to,null::uuid) $$;

CREATE OR REPLACE FUNCTION public.property_checklist_entries_scoped(p_property uuid, p_from date, p_to date, p_asset_type uuid)
 RETURNS TABLE(property_id uuid, property_name text, system_id uuid, specialty text, category text, component text, root_id uuid, asset_id uuid, code text, frequency text, period_start date, deadline timestamp without time zone, seq integer, response_id uuid, submitted timestamp without time zone, submitted_day date, status text, closed boolean, vrf jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  from public.property_checklist_slots_scoped(p_property,p_from,p_to,p_asset_type) c
  left join systems v on v.checklist_id=c.root_id
  left join gema_internal.vrf_runs r on r.system_id=v.checklist_id and r.lead_response=c.response_id;
$function$;
revoke all on function public.property_checklist_entries_scoped(uuid,date,date,uuid) from public,anon;
grant execute on function public.property_checklist_entries_scoped(uuid,date,date,uuid) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.property_checklist_entries(p_property uuid, p_from date, p_to date)
 RETURNS TABLE(property_id uuid, property_name text, system_id uuid, specialty text, category text, component text, root_id uuid, asset_id uuid, code text, frequency text, period_start date, deadline timestamp without time zone, seq integer, response_id uuid, submitted timestamp without time zone, submitted_day date, status text, closed boolean, vrf jsonb)
 LANGUAGE sql STABLE SET search_path TO ''
AS $$ select * from public.property_checklist_entries_scoped(p_property,p_from,p_to,null::uuid) $$;

CREATE OR REPLACE FUNCTION public.get_property_checklist_overview_scoped(p_property uuid, p_from date, p_to date, p_asset_type uuid, p_specialty uuid)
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
    from public.property_checklist_entries_scoped(p_property,p_from,p_to,p_asset_type)
    where p_specialty is null or system_id=p_specialty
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
revoke all on function public.get_property_checklist_overview_scoped(uuid,date,date,uuid,uuid) from public,anon;
grant execute on function public.get_property_checklist_overview_scoped(uuid,date,date,uuid,uuid) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.get_property_checklist_overview(p_property uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql STABLE SET search_path TO ''
AS $$ select * from public.get_property_checklist_overview_scoped(p_property,p_from,p_to,null::uuid,null::uuid) $$;

CREATE OR REPLACE FUNCTION public.get_property_checklist_report_scoped(p_property uuid, p_from date, p_to date, p_asset_type uuid, p_system uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text, p_day date DEFAULT NULL::date, p_page integer DEFAULT 1, p_code text DEFAULT NULL::text, p_frequency text DEFAULT NULL::text)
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
    from public.property_checklist_entries_scoped(p_property,p_from,p_to,p_asset_type)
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
revoke all on function public.get_property_checklist_report_scoped(uuid,date,date,uuid,uuid,text,date,integer,text,text) from public,anon;
grant execute on function public.get_property_checklist_report_scoped(uuid,date,date,uuid,uuid,text,date,integer,text,text) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.get_property_checklist_report(p_property uuid, p_from date, p_to date, p_system uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text, p_day date DEFAULT NULL::date, p_page integer DEFAULT 1, p_code text DEFAULT NULL::text, p_frequency text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql STABLE SET search_path TO ''
AS $$ select * from public.get_property_checklist_report_scoped(p_property,p_from,p_to,null::uuid,p_system,p_status,p_day,p_page,p_code,p_frequency) $$;


-- Revision 1 holds the full snapshot. Later revisions only contain changed
-- slots. Accumulate their deltas within the requested scope.
create or replace function public.get_property_checklist_history_scoped(
 p_property uuid,p_from date,p_to date,p_specialty uuid,p_asset_type uuid
) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform public.compliance_require_admin(p_property);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_to<p_from or p_to>public.operation_work_day(statement_timestamp())
     or p_from<p_to-365 then raise invalid_parameter_value; end if;

  return (
    with history as materialized (
      select * from public.get_property_checklist_history(p_property,p_from,p_to)
    ), catalog as (
      select distinct on (s.system_id,s.type_id) s.system_id,s.specialty,s.type_id,
        coalesce(nullif(trim(e.nombre),''),s.category) as name
      from public.compliance_slots s left join public.equipamentos e on e.id=s.type_id
      where s.property_id=p_property and (s.work_day between p_from and p_to
        or s.type_id=p_asset_type)
      order by s.system_id,s.type_id,(s.work_day between p_from and p_to) desc,s.work_day desc
    ), scoped as (
      select s.work_day,s.revision,s.status,s.submitted::date=s.work_day as active,
        lag(s.status) over slot as prev,
        lag(s.submitted::date=s.work_day) over slot as prev_active
      from public.compliance_slots s
      where (p_specialty is not null or p_asset_type is not null)
        and s.property_id=p_property and s.work_day between p_from and p_to
        and (p_specialty is null or s.system_id=p_specialty)
        and (p_asset_type is null or s.type_id=p_asset_type)
      window slot as (partition by s.work_day,s.asset_id,s.frequency,s.period_start,s.seq order by s.revision)
    ), changes as (
      select work_day,revision,
        count(*) filter(where status='on_time') - count(*) filter(where prev='on_time') as on_time,
        count(*) filter(where status='late') - count(*) filter(where prev='late') as late,
        count(*) filter(where status='pending') - count(*) filter(where prev='pending') as pending,
        count(*) filter(where status='overdue') - count(*) filter(where prev='overdue') as overdue,
        count(*) filter(where active) - count(*) filter(where prev_active) as activity
      from scoped group by work_day,revision
    ), scores as (
      select work_day,revision,sum(on_time) over w on_time,sum(late) over w late,
        sum(pending) over w pending,sum(overdue) over w overdue,sum(activity) over w>0 has_activity
      from changes window w as (partition by work_day order by revision)
    ), audit as (
      select s.work_day,jsonb_agg(to_jsonb(s) order by s.revision desc) as versions,
        count(distinct (c.correction->>'technician',c.correction->>'batch',
          case when c.correction->>'technician' is null then s.revision end))
          filter(where s.revision>1) as batches
      from scores s join public.compliance_closures c on c.property_id=p_property
        and c.work_day=s.work_day and c.revision=s.revision
      group by s.work_day
    )
    select jsonb_build_object(
      'catalog',coalesce((select jsonb_agg(k order by k.name) from catalog k),'[]'),
      'days',coalesce((select jsonb_agg(case when a.work_day is null then to_jsonb(h)
        else to_jsonb(h) || (a.versions->0) || jsonb_build_object('recalculations',a.batches,
          'versions',case when a.batches>0 then a.versions end) end order by h.day desc)
        from history h left join audit a on a.work_day=h.day
        where a.work_day is not null or (p_specialty is null and p_asset_type is null)),'[]')
    )
  );
end $$;
revoke all on function public.get_property_checklist_history_scoped(uuid,date,date,uuid,uuid) from public,anon;
grant execute on function public.get_property_checklist_history_scoped(uuid,date,date,uuid,uuid) to authenticated,service_role;
notify pgrst,'reload schema';
