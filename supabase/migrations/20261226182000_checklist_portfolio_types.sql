-- Group the entire period before paging. An expanded group requests just one
-- property's slots, keeping the same calendar, cutoffs and response filters.
create or replace function public.get_checklist_portfolio(
  p_from date, p_to date, p_property uuid default null, p_system uuid default null,
  p_status text default null, p_day date default null, p_page integer default 1,
  p_code text default null, p_frequency text default null, p_detail jsonb default null
) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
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
      cross join lateral public.property_checklist_slots(p.id,p_from,p_to) l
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
        count(distinct root_id) assets,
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
$$;

revoke all on function public.get_checklist_portfolio(date,date,uuid,uuid,text,date,integer,text,text,jsonb)
  from public,anon;
grant execute on function public.get_checklist_portfolio(date,date,uuid,uuid,text,date,integer,text,text,jsonb)
  to authenticated;
notify pgrst, 'reload schema';
