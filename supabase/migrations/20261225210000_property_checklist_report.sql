-- The property report shares its execution windows and ranked responses with
-- the overview. The shorter, cross-property report remains independent.
create function public.get_property_checklist_report(
  p_property uuid, p_from date, p_to date, p_system uuid default null,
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
      response_id, submitted, submitted_day, status
    from public.property_checklist_slots(p_property,p_from,p_to)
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
$$;

revoke all on function public.get_property_checklist_report(uuid,date,date,uuid,text,date,integer,text,text)
  from public,anon;
grant execute on function public.get_property_checklist_report(uuid,date,date,uuid,text,date,integer,text,text)
  to authenticated;
notify pgrst, 'reload schema';
