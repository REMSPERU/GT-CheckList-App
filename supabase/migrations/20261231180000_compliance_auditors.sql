begin;

-- Use the same current assignments as Seguimiento, including for historical periods.
create function public.checklist_portfolio_auditors()
returns table (id uuid, name text, sites uuid[])
language plpgsql stable security definer set search_path='' as $$
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
  return query
    select a.auditor, a.name, array_agg(distinct a.site order by a.site)
    from gema_internal.tracking_auditors a
    where public.can_read_property(a.site)
    group by a.auditor, a.name order by a.name, a.auditor;
end $$;

create function public.checklist_portfolio_technicians()
returns table (id uuid, name text, sites uuid[])
language plpgsql stable security definer set search_path='' as $$
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
  return query
    select u.id,coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.email::text),
      array_agg(distinct a.property_id order by a.property_id)
    from public.user_properties a join public.users u on u.id=a.user_id
    join public.properties p on p.id=a.property_id
    where u.role='TECNICO' and u.is_active and p.is_active
      and (coalesce(a.assigned_at,a.created_at) at time zone 'UTC')<=statement_timestamp()
      and public.can_read_property(a.property_id,u.id) and public.can_read_property(a.property_id)
    group by u.id order by 2,u.id;
end $$;

drop function public.get_checklist_portfolio(date,date,uuid,uuid,text,date,integer,text,text,jsonb);
drop function public.checklist_portfolio_history(date,date,uuid);

CREATE OR REPLACE FUNCTION public.get_checklist_portfolio(p_from date, p_to date, p_property uuid DEFAULT NULL::uuid, p_system uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text, p_day date DEFAULT NULL::date, p_page integer DEFAULT 1, p_code text DEFAULT NULL::text, p_frequency text DEFAULT NULL::text, p_detail jsonb DEFAULT NULL::jsonb, p_auditors uuid[] DEFAULT NULL,p_technicians uuid[] DEFAULT NULL)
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
        and (coalesce(cardinality(p_auditors),0)=0 or id in (
          select unnest(a.sites) from public.checklist_portfolio_auditors() a
          where a.id=any(p_auditors)
        ))
        and (coalesce(cardinality(p_technicians),0)=0 or id in (
          select unnest(t.sites) from public.checklist_portfolio_technicians() t
          where t.id=any(p_technicians)
        ))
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
        'contributions',case when cardinality(p_technicians)>0 then (
          select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'completed',coalesce(c.completed,0)) order by t.name,t.id)
          from public.checklist_portfolio_technicians() t left join (
            select r.user_created,count(*) completed from slots s
            join public.checklist_response r on r.id=s.response_id
            where r.user_created=any(p_technicians) and s.status in ('late','on_time')
            group by r.user_created
          ) c on c.user_created=t.id where t.id=any(p_technicians)
        ) end,
        'groups',(select jsonb_agg(t order by t.property_name,t.specialty) from totals t),
        'days',(select jsonb_agg(d order by d.day) from daily d),
        'types',(select jsonb_agg(t order by t.pending desc,t.overdue desc,t.property_name,
          t.specialty,t.category,t.component,t.frequency,t.property_id,t.system_id,t.period_start desc) from types t)
      ) end
  );
end;
$function$;

create or replace function public.checklist_portfolio_history(p_from date,p_to date,p_site uuid default null,p_auditors uuid[] default null,p_technicians uuid[] default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
  if p_from is null or p_to is null or p_from>p_to or p_to-p_from>365
    or p_to>public.operation_work_day(statement_timestamp()) then raise invalid_parameter_value; end if;
  return (
    with sites as materialized (
      select id,name from public.properties
      where is_active and (p_site is null or id=p_site) and public.can_read_property(id)
        and (coalesce(cardinality(p_auditors),0)=0 or id in (
          select unnest(a.sites) from public.checklist_portfolio_auditors() a
          where a.id=any(p_auditors)
        ))
        and (coalesce(cardinality(p_technicians),0)=0 or id in (
          select unnest(t.sites) from public.checklist_portfolio_technicians() t
          where t.id=any(p_technicians)
        ))
    ), records as (
      select s.id,s.name,h.* from sites s
      cross join lateral public.get_property_checklist_history(s.id,p_from,p_to) h
    )
    select coalesce(jsonb_agg(to_jsonb(r) order by r.day desc,r.name,r.id),'[]'::jsonb) from records r
  );
end $$;

revoke all on function public.checklist_portfolio_auditors(),public.checklist_portfolio_technicians(),
  public.get_checklist_portfolio(date,date,uuid,uuid,text,date,integer,text,text,jsonb,uuid[],uuid[]),
  public.checklist_portfolio_history(date,date,uuid,uuid[],uuid[]) from public,anon;
grant execute on function public.checklist_portfolio_auditors(),public.checklist_portfolio_technicians(),
  public.get_checklist_portfolio(date,date,uuid,uuid,text,date,integer,text,text,jsonb,uuid[],uuid[]),
  public.checklist_portfolio_history(date,date,uuid,uuid[],uuid[]) to authenticated,service_role;
commit;
