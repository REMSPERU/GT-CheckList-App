-- Read only the latest saved revision for each day. Calendar exceptions
-- affect graph visibility only, matching the Operatividad timeline.
drop function if exists public.get_property_checklist_history(uuid,date,date);
create function public.get_property_checklist_history(
  p_property uuid,p_from date,p_to date
) returns table (
  day date,on_time bigint,late bigint,pending bigint,overdue bigint,
  working_day boolean,has_activity boolean,revision integer,recalculations integer
)
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.compliance_require_admin(p_property);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_to<p_from or p_to>public.operation_work_day(statement_timestamp())
     or p_from<p_to-365 then
    raise invalid_parameter_value;
  end if;

  return query
  with latest as (
    select distinct on (a.work_day) a.* from public.compliance_closures a
    where a.property_id=p_property and a.work_day between p_from and p_to
    order by a.work_day desc,a.revision desc
  )
  select c.work_day,c.on_time::bigint,c.late::bigint,c.pending::bigint,c.overdue::bigint,
    coalesce(o.is_working_day,x.is_working_day,c.working_day),
    c.has_activity,c.revision,
    case when c.revision=1 then 0 else (
      select count(distinct (a.correction->>'technician',a.correction->>'batch',
        case when a.correction->>'technician' is null then a.revision end))::int
      from public.compliance_closures a
      where a.property_id=p_property and a.work_day=c.work_day and a.revision>1
    ) end
  from latest c
  left join public.operation_day_overrides o on o.property_id=p_property and o.work_day=c.work_day
  left join public.checklist_workday_exceptions x on x.exception_date=c.work_day
  order by c.work_day desc;
end $$;

-- Compact date index for the calendar, including days outside the chart range.
create function public.get_property_checklist_closure_dates(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform public.compliance_require_admin(p_property);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('day',c.work_day) order by c.work_day desc),'[]'::jsonb)
    from public.compliance_closures c where c.property_id=p_property and c.revision=1
      and c.work_day<=public.operation_work_day(statement_timestamp())
  );
end $$;

create function public.get_property_checklist_revisions(p_property uuid,p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform public.compliance_require_admin(p_property);
  if p_day is null or not isfinite(p_day) or p_day>public.operation_work_day(statement_timestamp()) then
    raise invalid_parameter_value;
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'revision',c.revision,'computed',c.recorded_at,'on_time',c.on_time,'late',c.late,
      'pending',c.pending,'overdue',c.overdue,'correction',c.correction,
      'technician',coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.username),
      'location',cr.equipo_ubicacion,'observed',cr.total_observed
    ) order by c.revision desc),'[]'::jsonb)
    from public.compliance_closures c
    left join public.checklist_response cr on cr.id=(c.correction->>'response')::uuid
    left join public.users u on u.id=(c.correction->>'technician')::uuid
    where c.property_id=p_property and c.work_day=p_day
  );
end $$;

revoke all on function public.get_property_checklist_history(uuid,date,date),
  public.get_property_checklist_revisions(uuid,date),public.get_property_checklist_closure_dates(uuid)
  from public,anon;
grant execute on function public.get_property_checklist_history(uuid,date,date),
  public.get_property_checklist_revisions(uuid,date),public.get_property_checklist_closure_dates(uuid)
  to authenticated;

create or replace function public.get_property_checklist_overview(
  p_property uuid, p_from date, p_to date
) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with assets as (
    select specialty,category,component,frequency,period_start,deadline,closed,root_id,code,
      count(*) filter(where status='on_time') on_time,
      count(*) filter(where status='late') late,
      count(*) filter(where status in ('overdue','pending')) remaining
    from public.property_checklist_slots(p_property,p_from,p_to)
    group by specialty,category,component,frequency,period_start,deadline,closed,root_id,code
  ), grouped as (
    select specialty,category,component,frequency,period_start,deadline,closed,
      sum(on_time) on_time,sum(late) late,
      case when closed then sum(remaining) else 0 end overdue,
      case when closed then 0 else sum(remaining) end pending,
      coalesce(jsonb_agg(jsonb_build_object('code',code,'root_id',root_id) order by code,root_id)
        filter(where not closed and remaining>0),'[]'::jsonb) pending_assets
    from assets group by specialty,category,component,frequency,period_start,deadline,closed
  )
  select jsonb_build_object(
    'groups',coalesce(jsonb_agg(g order by deadline,specialty,category,component,frequency,period_start),'[]'::jsonb),
    'revision',case when p_from=p_to and p_to<(statement_timestamp() at time zone 'America/Lima')::date
      then (select h.revision from public.get_property_checklist_history(p_property,p_to,p_to) h) end,
    'as_of',least(statement_timestamp() at time zone 'America/Lima',(p_to+1)::timestamp-interval '1 microsecond')
  ) from grouped g;
$$;

revoke all on function public.get_property_checklist_overview(uuid,date,date) from public,anon;
grant execute on function public.get_property_checklist_overview(uuid,date,date) to authenticated;
