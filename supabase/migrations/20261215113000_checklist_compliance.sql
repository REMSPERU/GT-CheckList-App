-- One row per scheduled checklist occurrence, not per submission or calendar day.
-- Compute under the caller's RLS. Only return counts and one page of equipment.
create index checklist_response_compliance_idx
  on public.checklist_response (equipo_id, period_start, submitted_at, id)
  where extraordinary_assignment_id is null;

create function public.get_checklist_compliance(
  p_from date, p_to date, p_property uuid default null, p_system uuid default null,
  p_status text default null, p_day date default null, p_page integer default 1,
  p_code text default null, p_frequency text default null
) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  report jsonb;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise insufficient_privilege;
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_to < p_from or p_to - p_from > 30 or p_to > (now() at time zone 'America/Lima')::date
     or p_page is null or p_page < 1 or length(p_code) > 80
     or p_status not in ('on_time','late','pending','overdue')
     or p_day not between p_from and p_to then
    raise invalid_parameter_value;
  end if;

  with targets as materialized (
    -- Only leaf assets have checklists. A component inherits its physical asset's specialty.
    select p.id property_id, p.name property_name, sys.id system_id, sys.nombre specialty,
      root.id root_id, root.codigo code, e.id asset_id, e.created_at,
      t.nombre category, case when root.id <> e.id then target.nombre end component,
      e.id_equipamento type_id, cs.id schedule_id
    from public.checklist_schedules cs
    join public.properties p on p.id=cs.property_id and p.is_active
    join public.equipos e on e.id_property=p.id and e.id_equipamento=cs.equipamento_id
    join public.equipos root on root.id=coalesce(e.checklist_parent_id,e.id) and root.id_property=p.id
    join public.equipamentos target on target.id=e.id_equipamento
    join public.equipamentos t on t.id=root.id_equipamento
    join public.sistemas sys on sys.id=t.id_sistema and sys.activo is not false
    where cs.is_active and cs.start_date <= p_to and (cs.end_date is null or cs.end_date >= p_from)
      and upper(coalesce(e.estatus,'')) <> 'INACTIVO' and upper(coalesce(root.estatus,'')) <> 'INACTIVO'
      and not exists (
        select from public.equipos child where child.checklist_parent_id=e.id
          and child.id_property=p.id and child.id_equipamento is not null
          and upper(coalesce(child.estatus,'')) <> 'INACTIVO'
      )
  ), selected as materialized (
    select * from targets where (p_property is null or property_id=p_property)
      and (p_system is null or system_id=p_system)
  ), schedules as (
    select cs.*, coalesce(nullif(cs.timezone,''),'America/Lima') tz,
      case cs.frequency when 'DIARIA' then 1 when 'INTERDIARIA' then 2
        when 'SEMANAL' then 7 when 'QUINCENAL' then 15 end stride
    from public.checklist_schedules cs
    where cs.id in (select schedule_id from selected)
      and (p_frequency is null or cs.frequency=p_frequency)
  ), calendar as (
    -- Include both edges of a 31-day execution range even for a one-day report.
    select s.id, d.day, s.start_date, s.stride, s.execution_range_days,
      -- The legacy monthly helper is restricted to service_role. Date + full
      -- months clamps the original anchor to the last day of a shorter month.
      case when s.frequency='MENSUAL' then
        (extract(year from d.day)::int-extract(year from s.start_date)::int)*12
        + extract(month from d.day)::int-extract(month from s.start_date)::int
      end month_offset
    from schedules s
    cross join lateral generate_series(-30, p_to-p_from+30) n
    cross join lateral (select p_from+n as day) d
    left join public.checklist_workday_exceptions ex on ex.exception_date=d.day
    left join public.checklist_workday_config cfg on cfg.id='00000000-0000-0000-0000-000000000001'
    where d.day>=s.start_date and (s.end_date is null or d.day<=s.end_date)
      and ex.is_working_day is not false
      and case when s.work_days is not null then extract(isodow from d.day)::int=any(s.work_days)
        else coalesce(ex.is_working_day,extract(isodow from d.day)::int=any(coalesce(cfg.work_days,array[1,2,3,4,5]))) end
  ), anchored as (
    -- Monthly anchors clamp to month end. The newest anchor wins if two windows overlap.
    select id, day, execution_range_days,
      case when stride is not null then day-mod(day-start_date,stride)
        when day>=(start_date+make_interval(months=>month_offset))::date
          then (start_date+make_interval(months=>month_offset))::date
        else (start_date+make_interval(months=>month_offset-1))::date
      end period_start
    from calendar
  ), windows as materialized (
    select id, period_start, max(day) last_day, array_agg(day) workdays
    from anchored
    where day < period_start+execution_range_days
    group by id,period_start
    having bool_or(day between p_from and p_to)
  ), periods as (
    select a.*, w.period_start, w.workdays, s.frequency, s.occurrences_per_day,
      s.tz, s.window_start, s.window_end, (w.last_day+s.window_end) deadline,
      least(now() at time zone s.tz, (p_to+1)::timestamp-interval '1 microsecond') cutoff
    from selected a join schedules s on s.id=a.schedule_id join windows w on w.id=s.id
    where a.created_at is null or (a.created_at at time zone s.tz) <= least(
      w.last_day+s.window_end, now() at time zone s.tz, (p_to+1)::timestamp-interval '1 microsecond'
    )
  ), slots as materialized (
    select p.property_id, p.property_name, p.system_id, p.specialty, p.category, p.component,
      p.root_id, p.asset_id, p.code, p.frequency, p.period_start, p.deadline, seq,
      r.id response_id, r.submitted, r.submitted::date submitted_day,
      case when r.id is null then case when p.cutoff>p.deadline then 'overdue' else 'pending' end
        when r.submitted::date=any(p.workdays) and r.submitted::time between p.window_start and p.window_end
          then 'on_time' else 'late' end status
    from periods p
    cross join lateral generate_series(1,p.occurrences_per_day) seq
    left join lateral (
      select cr.id, cr.submitted_at at time zone p.tz submitted,
        row_number() over(order by cr.submitted_at, cr.id) as position
      from public.checklist_response cr
      where cr.equipo_id=p.asset_id and cr.equipamento_id=p.type_id
        and cr.frequency=p.frequency and cr.period_start=p.period_start
        and cr.extraordinary_assignment_id is null
        and (cr.checklist_schedule_id=p.schedule_id or cr.checklist_schedule_id is null)
        and cr.submitted_at <= (p.cutoff at time zone p.tz)
      order by cr.submitted_at, cr.id limit p.occurrences_per_day
    ) r on r.position=seq
  ), totals as (
    select property_id,property_name,system_id,specialty,
      count(*) filter(where status='on_time') on_time,
      count(*) filter(where status='late') late,
      count(*) filter(where status='pending') pending,
      count(*) filter(where status='overdue') overdue
    from slots group by property_id,property_name,system_id,specialty
  ), daily as (
    select submitted_day as day, count(distinct root_id) assets, count(*) completed
    from slots where submitted_day between p_from and p_to group by submitted_day
  ), filtered as (
    select * from slots where (p_status is null or status=p_status)
      and (p_day is null or submitted_day=p_day)
      and (p_code is null or strpos(upper(code),upper(p_code))>0)
  ), details as (
    select * from filtered
    order by case status when 'overdue' then 1 when 'pending' then 2 when 'late' then 3 else 4 end,
      deadline,property_name,specialty,code,asset_id,period_start,seq
    limit 20 offset (p_page::bigint-1)*20
  )
  select jsonb_build_object(
    'properties',(select jsonb_agg(x order by x.label) from
      (select id as value, name label from public.properties where is_active) x),
    'systems',(select jsonb_agg(x order by x.label) from
      (select id as value,nombre label from public.sistemas s where s.activo and
        (s.id=p_system or exists (select from targets t where t.system_id=s.id
          and (p_property is null or t.property_id=p_property)))) x),
    'groups',(select jsonb_agg(t order by t.overdue desc,t.pending desc,t.property_name,t.specialty) from totals t),
    'days',(select jsonb_agg(d order by d.day) from daily d),
    'count',(select count(*) from filtered),
    'items',(select jsonb_agg(i) from details i)
  ) into report;
  return report;
end;
$$;

revoke all on function public.get_checklist_compliance(date,date,uuid,uuid,text,date,integer,text,text)
  from public,anon;
grant execute on function public.get_checklist_compliance(date,date,uuid,uuid,text,date,integer,text,text)
  to authenticated;
