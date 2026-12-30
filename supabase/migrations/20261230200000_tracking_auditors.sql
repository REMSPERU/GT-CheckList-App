begin;
create or replace view gema_internal.tracking_auditors as
 select distinct a.property_id site,u.id auditor,
   coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.email) name
 from public.user_properties a join public.users u on u.id=a.user_id
 join public.properties p on p.id=a.property_id
 where u.is_active and u.role='AUDITOR' and p.is_active
   and (a.assigned_at at time zone 'UTC')<=statement_timestamp() and public.can_read_property(a.property_id,u.id);
revoke all on gema_internal.tracking_auditors from public,anon,authenticated;

create or replace function public.checklist_tracking(p_date date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date := (statement_timestamp() at time zone 'America/Lima')::date;
begin
 if public.get_user_role()='AUDITOR' then
   perform gema_internal.require_tracking_user('AUDITOR');
 else
   perform gema_internal.require_tracking_user('SUPERADMIN');
 end if;
 if p_date is null or p_date not between date '2000-01-01' and today then raise invalid_parameter_value; end if;
 return (
 with sites as materialized (
   select p.id,p.name from public.properties p where p.is_active and public.can_read_property(p.id)
     and (public.get_user_role()='SUPERADMIN' or exists (
       select 1 from gema_internal.tracking_auditors a where a.site=p.id and a.auditor=auth.uid()))

 ), calendar as (
    select distinct c.work_day as d from public.compliance_slots c join sites s on c.property_id=s.id where c.work_day<today and c.frequency='DIARIA'
 ), scope as (
    select distinct c.property_id id,c.work_day d from public.compliance_slots c
    where c.work_day between date_trunc('week',p_date::timestamp)::date and least(p_date,today-1) and c.frequency='DIARIA'

 ), detail as materialized (
    select s.id,s.name,b.d,l.specialty,l.category,l.frequency,l.submitted,l.status,l.deadline
    from scope b join sites s on b.id=s.id
    cross join lateral (
      -- Misma revisión por ocurrencia que Cumplimiento, sin abrir acceso a su RPC administrativa.
      select distinct on (c.asset_id,c.frequency,c.period_start,c.seq)
        c.specialty,c.category,c.frequency,c.submitted,c.status,c.deadline,c.submitted::date submitted_day
      from public.compliance_slots c
      where b.d<today and c.property_id=s.id and c.work_day=b.d
      order by c.asset_id,c.frequency,c.period_start,c.seq,c.revision desc
    ) l
    where l.frequency='DIARIA' or l.submitted_day=b.d
    union all
    select s.id,s.name,today,l.specialty,l.category,l.frequency,l.submitted,l.status,l.deadline
    from (select distinct property_id from public.checklist_schedules where is_active and p_date=today) live
    join sites s on s.id=live.property_id
    cross join lateral public.compliance_live_slots(s.id,today,null) l
    where p_date=today and (l.frequency='DIARIA' or l.submitted_day=today)

 ), expected as (
   select distinct id,d from detail where frequency='DIARIA'
 ), work as materialized (
   select w.* from gema_internal.daily_work(date_trunc('week',p_date::timestamp)::date,p_date) w
   join expected x on x.id=w.id and x.d=w.d
 ), people as (
   select x.id,x.d,t.technician tech from expected x join gema_internal.daily_tracking t
     on t.property_id=x.id and t.work_day=x.d
   union
   select x.id,x.d,a.user_id from expected x join public.user_properties a on a.property_id=x.id
   join public.users u on u.id=a.user_id and u.role='TECNICO' and u.is_active
   where x.d=today and (coalesce(a.assigned_at,a.created_at) at time zone 'UTC')<=statement_timestamp()
     and (a.expires_at is null or (a.expires_at at time zone 'UTC')>(x.d::timestamp at time zone 'America/Lima'))
   union
   select w.id,w.d,w.tech from work w join public.users u on u.id=w.tech where w.n>0 and u.role='TECNICO'
 ), activity as (
   select p.id,p.d,p.tech,coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.email) person,
     coalesce(w.n,0) n,coalesce(w.other,0) other,w.first_time,w.last_time,
     case when t.reason is not null then jsonb_build_object('message',t.reason,
       'sent',t.sent_at) end reason
   from people p join public.users u on u.id=p.tech
   left join work w on w.id=p.id and w.d=p.d and w.tech=p.tech
   left join gema_internal.daily_tracking t on t.property_id=p.id and t.work_day=p.d and t.technician=p.tech
 ), grouped as (
    select id,name,d,specialty,category,frequency,
    count(*) total,count(submitted) done,count(*) filter(where status='overdue') overdue,
    to_char(max(submitted),'HH24:MI') last_time,
    to_char(min(deadline) filter(where status='pending'),'HH24:MI') deadline
    from detail group by 1,2,3,4,5,6
 )
 select jsonb_build_object('auditors',case when public.get_user_role()='SUPERADMIN' then
   coalesce((select jsonb_agg(x order by x.name) from (
     select a.auditor id,a.name,array_agg(distinct a.site) sites
     from gema_internal.tracking_auditors a join sites s on s.id=a.site group by 1,2
   ) x),'[]'::jsonb) else '[]'::jsonb end,'days',coalesce((select jsonb_agg(d order by d desc) from calendar),'[]'),
 'team',coalesce((select jsonb_agg(a order by d desc,person) from activity a),'[]'),
 'items',coalesce((select jsonb_agg(g order by d desc,name,category) from grouped g),'[]'))
 );
end $$;

revoke all on function public.checklist_tracking(date) from public,anon;
grant execute on function public.checklist_tracking(date) to authenticated;

create table gema_internal.tracking_notices (
 id uuid primary key default gen_random_uuid(),
 auditor uuid not null references public.users(id) on delete cascade,
 property_id uuid not null,work_day date not null,technician uuid not null,
 justified boolean not null,
 created_at timestamptz not null default statement_timestamp(),
 read_at timestamptz,
 foreign key(property_id,work_day,technician)
   references gema_internal.daily_tracking(property_id,work_day,technician) on delete cascade,
 unique(property_id,work_day,technician,auditor,justified)
);
create index tracking_inbox on gema_internal.tracking_notices(auditor,created_at desc) where read_at is null;
alter table gema_internal.tracking_notices enable row level security;
revoke all on gema_internal.tracking_notices from public,anon,authenticated;

create function gema_internal.notify_tracking() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into gema_internal.tracking_notices(auditor,property_id,work_day,technician,justified)
    select a.auditor,new.property_id,new.work_day,new.technician,new.reason is not null
    from gema_internal.tracking_auditors a where a.site=new.property_id
      and not exists (select from gema_internal.daily_work(new.work_day,new.work_day,new.technician) w
        where w.id=new.property_id and w.n>0)
    on conflict do nothing;
  return new;
end $$;
revoke all on function gema_internal.notify_tracking() from public,anon,authenticated;
create trigger notify_tracking after insert or update of reason on gema_internal.daily_tracking
 for each row execute function gema_internal.notify_tracking();

-- Al activar los avisos, empezar por el último cierre de cada inmueble.
insert into gema_internal.tracking_notices(auditor,property_id,work_day,technician,justified)
 select a.auditor,t.property_id,t.work_day,t.technician,t.reason is not null
 from gema_internal.daily_tracking t join gema_internal.tracking_auditors a on a.site=t.property_id
 where t.work_day=(select max(c.work_day) from public.compliance_closures c where c.property_id=t.property_id)
 and not exists(select from gema_internal.daily_work(t.work_day,t.work_day,t.technician) w
   where w.id=t.property_id and w.n>0);

-- Revisar acceso en cada lectura, aunque el aviso se generara antes de una reasignación.
create function public.tracking_inbox(p_read uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=gema_internal.require_tracking_user('AUDITOR');
begin
 if p_read is not null then
   update gema_internal.tracking_notices n set read_at=coalesce(n.read_at,statement_timestamp())
    where n.auditor=actor and n.id=p_read and exists (
      select from gema_internal.tracking_auditors a where a.auditor=actor and a.site=n.property_id);
   if not found then raise insufficient_privilege; end if;
 end if;
 return (
   with inbox as materialized (
    select n.id,n.work_day,n.property_id,n.technician,n.justified,p.name building,
      coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.email) person,n.created_at
    from gema_internal.tracking_notices n
    join gema_internal.tracking_auditors a on a.site=n.property_id and a.auditor=n.auditor
    join public.properties p on p.id=n.property_id join public.users u on u.id=n.technician
    join gema_internal.daily_tracking t using(property_id,work_day,technician)
    where n.auditor=actor and n.read_at is null and n.justified=(t.reason is not null)
      and not exists (select from gema_internal.daily_work(n.work_day,n.work_day,n.technician) w
        where w.id=n.property_id and w.n>0)
   )
   select jsonb_build_object('count',(select count(*) from inbox),'items',
     coalesce((select jsonb_agg(i order by created_at desc,building,person,id)
       from (select * from inbox order by created_at desc,building,person,id limit 20) i),'[]'::jsonb))
 );
end $$;
revoke all on function public.tracking_inbox(uuid) from public,anon;
grant execute on function public.tracking_inbox(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
