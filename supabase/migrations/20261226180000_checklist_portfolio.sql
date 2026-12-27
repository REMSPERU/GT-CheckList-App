-- Portfolio queries reuse the caller's permissions and the per-property closing ledger.
create or replace function public.checklist_portfolio_history(p_from date,p_to date,p_site uuid default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
  if p_from is null or p_to is null or p_from>p_to or p_to-p_from>365
    or p_to>public.operation_work_day(statement_timestamp()) then raise invalid_parameter_value; end if;
  return (
    with sites as materialized (
      select id,name from public.properties
      where is_active and (p_site is null or id=p_site) and public.can_read_property(id)
    ), records as (
      select s.id,s.name,h.* from sites s
      cross join lateral public.get_property_checklist_history(s.id,p_from,p_to) h
    )
    select coalesce(jsonb_agg(to_jsonb(r) order by r.day desc,r.name,r.id),'[]'::jsonb) from records r
  );
end $$;

-- Aggregate under checklist_response RLS. Never send individual responses to draw the chart.
create or replace function public.checklist_response_activity(
  p_from date,p_to date,p_day date,p_building text,p_types uuid[],p_review text,p_search text
) returns jsonb language sql stable security invoker set search_path='' as $$
  with source as materialized (
    select submitted_at as ts, user_created, submitted_at at time zone 'America/Lima' as local_time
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
    'days',coalesce((select jsonb_agg(d order by d.day) from days d),'[]'::jsonb),
    'hours',coalesce((select jsonb_agg(h order by h.hour) from hours h),'[]'::jsonb)) from selected;
$$;

revoke all on function public.checklist_portfolio_history(date,date,uuid),
  public.checklist_response_activity(date,date,date,text,uuid[],text,text) from public,anon;
grant execute on function public.checklist_portfolio_history(date,date,uuid),
  public.checklist_response_activity(date,date,date,text,uuid[],text,text) to authenticated;
notify pgrst, 'reload schema';
