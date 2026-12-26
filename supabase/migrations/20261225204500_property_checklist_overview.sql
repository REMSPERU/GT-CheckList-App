-- Live checklists and the midnight job must agree on schedule windows,
-- component membership and occurrence order. Only the job limits receipt time.
create function public.compliance_live_slots(
  p_property uuid, p_day date, p_received_before timestamptz
) returns table(
  property_id uuid, property_name text, system_id uuid, specialty text, category text,
  component text, root_id uuid, asset_id uuid, code text, frequency text, period_start date,
  deadline timestamp, seq integer, response_id uuid, submitted timestamp, submitted_day date,
  status text, closed boolean, schedule_id uuid, type_id uuid,
  tz text, workdays date[], window_start time, window_end time
)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  range_start timestamptz := p_day::timestamp at time zone 'America/Lima';
  cutoff timestamptz := least(statement_timestamp(),
    ((p_day+1)::timestamp at time zone 'America/Lima') - interval '1 microsecond');
begin
  return query
  with schedules as materialized (
    select s.id,p.name::text property_name,s.equipamento_id,s.frequency,s.start_date,s.end_date,s.work_days,
      s.occurrences_per_day,s.execution_range_days,s.window_start,s.window_end,
      coalesce(nullif(s.timezone,''),'America/Lima') tz,
      case s.frequency when 'DIARIA' then 1 when 'INTERDIARIA' then 2
        when 'SEMANAL' then 7 when 'QUINCENAL' then 15 end stride
    from public.checklist_schedules s
    join public.properties p on p.id=s.property_id and p.is_active
    where s.property_id=p_property and s.is_active
      and s.start_date<=p_day and (s.end_date is null or s.end_date>=p_day)
  ), active_assets as materialized (
    -- Evaluate access and catalog membership once for the selected property.
    select e.id,e.id_equipamento,e.checklist_parent_id,e.codigo::text code,e.created_at
    from public.equipos e
    where e.id_property=p_property and upper(coalesce(e.estatus,''))<>'INACTIVO'
      and e.id_equipamento is not null and (e.created_at is null or e.created_at<=cutoff)
  ), inventory as materialized (
    select i.asset_id,i.group_name from public.operability_inventory i where i.property_id=p_property
  ), targets as materialized (
    -- A split has two checklists but only one physical asset and one code.
    select s.id schedule_id,s.property_name,sys.id system_id,sys.nombre::text specialty,
      coalesce(i.group_name,t.nombre)::text category,
      case when root.id<>e.id then target.nombre::text end component,
      root.id root_id,root.code,e.id asset_id,e.id_equipamento type_id,e.created_at
    from schedules s
    join active_assets e on e.id_equipamento=s.equipamento_id
    join active_assets root on root.id=coalesce(e.checklist_parent_id,e.id)
    join public.equipamentos target on target.id=e.id_equipamento
    join public.equipamentos t on t.id=root.id_equipamento
    join public.sistemas sys on sys.id=t.id_sistema and sys.activo is not false
    left join inventory i on i.asset_id=root.id
    where not exists (select from active_assets child where child.checklist_parent_id=e.id)
  ), calendar as (
    -- Include both ends of any window overlapping the report (max 31 days).
    select s.id,d.day,s.start_date,s.stride,s.execution_range_days,
      case when s.frequency='MENSUAL' then
        (extract(year from d.day)::int-extract(year from s.start_date)::int)*12
        + extract(month from d.day)::int-extract(month from s.start_date)::int
      end month_offset
    from schedules s
    cross join lateral generate_series(-30,30) n
    cross join lateral (select p_day+n as day) d
    left join public.checklist_workday_exceptions ex on ex.exception_date=d.day
    left join public.checklist_workday_config cfg on cfg.id='00000000-0000-0000-0000-000000000001'
    where d.day>=s.start_date and (s.end_date is null or d.day<=s.end_date)
      and ex.is_working_day is not false
      and case when s.work_days is not null then extract(isodow from d.day)::int=any(s.work_days)
        else coalesce(ex.is_working_day,extract(isodow from d.day)::int=any(coalesce(cfg.work_days,array[1,2,3,4,5]))) end
  ), anchored as (
    select id,day,execution_range_days,
      case when stride is not null then day-mod(day-start_date,stride)
        when day>=(start_date+make_interval(months=>month_offset))::date
          then (start_date+make_interval(months=>month_offset))::date
        else (start_date+make_interval(months=>month_offset-1))::date
      end period_start
    from calendar
  ), windows as (
    select a.id,a.period_start,min(a.day) first_day,max(a.day) last_day,array_agg(a.day) workdays
    from anchored a where a.day<a.period_start+a.execution_range_days
    group by a.id,a.period_start
  ), periods as materialized (
    -- A holiday inside an open window does not erase the remaining tasks.
    -- A future window only appears after its first working day and opening time.
    select s.id,w.period_start,w.workdays,s.frequency,s.occurrences_per_day,
      s.tz,s.window_start,s.window_end,(w.last_day+s.window_end) at time zone s.tz due_at
    from windows w join schedules s on s.id=w.id
    where (w.first_day+s.window_start) at time zone s.tz<=cutoff
      and (w.last_day+s.window_end) at time zone s.tz>=range_start
  ), responses as materialized (
    -- Rank submitted responses once, not once per expected checklist.
    select p.id,r.equipo_id,p.period_start,r.id response_id,
      r.submitted_at at time zone 'America/Lima' submitted,
      row_number() over(partition by p.id,r.equipo_id,p.period_start order by r.submitted_at,r.id) seq,
      (r.submitted_at at time zone p.tz)::date=any(p.workdays)
        and (r.submitted_at at time zone p.tz)::time between p.window_start and p.window_end timely
    from public.checklist_response r
    join targets t on t.asset_id=r.equipo_id and t.type_id=r.equipamento_id
      and (r.checklist_schedule_id=t.schedule_id or r.checklist_schedule_id is null)
    join periods p on p.id=t.schedule_id and p.frequency=r.frequency and p.period_start=r.period_start
    where r.extraordinary_assignment_id is null and r.submitted_at<=cutoff
      and r.submitted_at>=r.period_start::timestamp at time zone 'America/Lima'
      and (p_received_before is null or r.created_at<p_received_before)
      and r.period_start between p_day-30 and p_day
  )
  select p_property,t.property_name,t.system_id,t.specialty,t.category,t.component,t.root_id,
    t.asset_id,t.code,p.frequency,p.period_start,p.due_at at time zone 'America/Lima',
    n.seq,r.response_id,r.submitted,r.submitted::date,
    case when r.response_id is null then case when p.due_at<cutoff then 'overdue' else 'pending' end
      when r.timely then 'on_time' else 'late' end,
    p.due_at<cutoff,p.id,t.type_id,p.tz,p.workdays,p.window_start,p.window_end
  from targets t join periods p on p.id=t.schedule_id
  cross join lateral generate_series(1,p.occurrences_per_day) n(seq)
  left join responses r on r.id=p.id and r.period_start=p.period_start
    and r.equipo_id=t.asset_id and r.seq=n.seq
  where t.created_at is null or t.created_at<=least(p.due_at,cutoff);
end;
$$;
revoke all on function public.compliance_live_slots(uuid,date,timestamptz)
  from public,anon,authenticated;

create or replace function public.property_checklist_slots(
  p_property uuid, p_from date, p_to date
) returns table(
  property_id uuid, property_name text, system_id uuid, specialty text, category text,
  component text, root_id uuid, asset_id uuid, code text, frequency text, period_start date,
  deadline timestamp, seq integer, response_id uuid, submitted timestamp, submitted_day date,
  status text, closed boolean
)
language plpgsql stable security definer set search_path = ''
as $$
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
      s.submitted,s.status,s.closed,s.work_day,s.revision
    from public.compliance_slots s
    where s.property_id=p_property and s.work_day between p_from and p_to
    union all
    select l.property_id,l.property_name,l.system_id,l.specialty,l.category,l.component,
      l.root_id,l.asset_id,l.code,l.frequency,l.period_start,l.deadline,l.seq,l.response_id,
      l.submitted,l.status,l.closed,today,1
    from public.compliance_live_slots(p_property,today,null) l
    where p_to=today
  )
  select distinct on (v.asset_id,v.frequency,v.period_start,v.seq)
    v.property_id,v.property_name,v.system_id,v.specialty,v.category,v.component,
    v.root_id,v.asset_id,v.code,v.frequency,v.period_start,v.deadline,v.seq,
    v.response_id,v.submitted,v.submitted::date,v.status,v.closed
  from versions v
  order by v.asset_id,v.frequency,v.period_start,v.seq,v.work_day desc,v.revision desc;
end;
$$;

revoke all on function public.property_checklist_slots(uuid,date,date) from public,anon;
grant execute on function public.property_checklist_slots(uuid,date,date) to authenticated;
