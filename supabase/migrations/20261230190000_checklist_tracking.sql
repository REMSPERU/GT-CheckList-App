begin;

-- Una fila por obligación individual, independientemente del número de activos.
create table gema_internal.daily_tracking (
  property_id uuid not null references public.properties(id),
  work_day date not null,
  technician uuid not null references public.users(id),
  captured_at timestamptz not null default statement_timestamp(),
  reason text,
  sent_at timestamptz,
  primary key (property_id, work_day, technician),
  check ((reason is null) = (sent_at is null)),
  check (reason is null or (reason ~ '[^[:space:]]' and length(reason)<=2000))
);
create index daily_tracking_technician on gema_internal.daily_tracking(technician,work_day);
alter table gema_internal.daily_tracking enable row level security;
revoke all on gema_internal.daily_tracking from public,anon,authenticated;

create function gema_internal.capture_daily_team(site uuid,d date) returns void
language sql security definer set search_path='' as $$
  insert into gema_internal.daily_tracking(property_id,work_day,technician)
  select site,d,a.user_id
  from public.user_properties a join public.users u on u.id=a.user_id
  where a.property_id=site and u.role='TECNICO' and u.is_active
    -- Las asignaciones son timestamps UTC sin zona. El día laboral es el de Lima.
    and (coalesce(a.assigned_at,a.created_at) at time zone 'UTC') < ((d+1)::timestamp at time zone 'America/Lima')
    and (a.expires_at is null or (a.expires_at at time zone 'UTC') > (d::timestamp at time zone 'America/Lima'))
  on conflict do nothing;
$$;
create function gema_internal.freeze_daily_team() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.revision=1 and exists (
    select 1 from public.compliance_slots s where s.property_id=new.property_id
      and s.work_day=new.work_day and s.revision=1 and s.frequency='DIARIA'
  ) then
    perform gema_internal.capture_daily_team(new.property_id,new.work_day);
  end if;
  return new;
end $$;
create trigger freeze_daily_team after insert on public.compliance_closures
  for each row execute function gema_internal.freeze_daily_team();

-- Solo las asignaciones históricas que aún se pueden verificar.
select gema_internal.capture_daily_team(property_id,work_day)
from (select distinct property_id,work_day from public.compliance_slots
      where frequency='DIARIA' and revision=1) s;

create index if not exists checklist_daily_work_by_actor
  on public.checklist_response(user_created, submitted_at)
  where extraordinary_assignment_id is null;
create index if not exists checklist_daily_work_by_date
  on public.checklist_response(submitted_at)
  where extraordinary_assignment_id is null;

-- Una inspección VRV agrupada genera varias respuestas. Contar solo la principal.
create function gema_internal.daily_work(first_day date,last_day date,actor uuid default null)
returns table(id uuid,tech uuid,d date,n bigint,other bigint,first_time text,last_time text)
language sql stable set search_path='' as $$
   select e.id_property id, r.user_created tech, (r.submitted_at at time zone 'America/Lima')::date d,
    count(*) filter(where r.frequency='DIARIA') n,
    count(*) filter(where r.frequency<>'DIARIA') other,
    to_char(min(r.submitted_at at time zone 'America/Lima') filter(where r.frequency='DIARIA'),'HH24:MI') first_time,
    to_char(max(r.submitted_at at time zone 'America/Lima') filter(where r.frequency='DIARIA'),'HH24:MI') last_time
   from public.checklist_response r join public.equipos e on e.id=r.equipo_id
   where r.submitted_at >= first_day::timestamp at time zone 'America/Lima'
     and r.submitted_at < (last_day+1)::timestamp at time zone 'America/Lima'
     and r.extraordinary_assignment_id is null
     and (actor is null or r.user_created=actor)
     and (r.respuestas_json->'vrf' is null
          or exists (select 1 from gema_internal.vrf_runs v where v.lead_response=r.id))
   group by 1,2,3;
$$;

revoke all on function gema_internal.capture_daily_team(uuid,date),
  gema_internal.freeze_daily_team(),gema_internal.daily_work(date,date,uuid)
  from public,anon,authenticated;

-- La identidad siempre proviene de la sesión. No se admite suplantar al técnico.
create function gema_internal.require_tracking_user(expected text) returns uuid
language plpgsql stable security definer set search_path='' as $$
begin
  if public.get_user_role()::text is distinct from expected or not coalesce(
    public.gema_web_session_is_active(auth.uid(),auth.jwt()->>'session_id'),false)
  then raise insufficient_privilege; end if;
  return auth.uid();
end $$;
revoke all on function gema_internal.require_tracking_user(text) from public,anon,authenticated;

create function public.my_daily_justifications() returns table(
  property_id uuid,property_name text,work_day date
) language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=gema_internal.require_tracking_user('TECNICO');
begin
  return query
  select t.property_id,p.name::text,t.work_day
  from gema_internal.daily_tracking t join public.properties p on p.id=t.property_id
  where t.technician=actor and t.reason is null and p.is_active
    and t.work_day < (statement_timestamp() at time zone 'America/Lima')::date
    and public.can_read_property(t.property_id)
    and not exists (select 1 from gema_internal.daily_work(t.work_day,t.work_day,actor) w
      where w.id=t.property_id and w.n>0)
  order by t.work_day,p.name;
end $$;

create function public.submit_daily_justification(p_property uuid,p_day date,p_reason text)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare actor uuid:=gema_internal.require_tracking_user('TECNICO');
  prior gema_internal.daily_tracking%rowtype;
  message text:=btrim(p_reason);
begin
  if message is null or message !~ '[^[:space:]]' or length(message)>2000
     or p_day is null or p_day >= (statement_timestamp() at time zone 'America/Lima')::date
    then raise invalid_parameter_value; end if;
  select * into prior from gema_internal.daily_tracking
    where property_id=p_property and work_day=p_day and technician=actor for update;
  if not found or not coalesce(public.can_read_property(p_property),false)
    or not exists (select from public.properties where id=p_property and is_active)
    then raise insufficient_privilege; end if;
  if prior.reason=message then return prior.sent_at; end if;
  if prior.reason is not null then raise exception 'La justificación ya fue registrada.'; end if;
  if exists (select 1 from gema_internal.daily_work(p_day,p_day,actor) w where w.id=p_property and w.n>0)
    then raise exception 'Ya hay diarios registrados.'; end if;
  update gema_internal.daily_tracking set reason=message,sent_at=statement_timestamp()
    where property_id=p_property and work_day=p_day and technician=actor;
  return statement_timestamp();
end $$;

drop function if exists public.preview_checklist_day(date);
revoke all on function public.my_daily_justifications(),
  public.submit_daily_justification(uuid,date,text) from public,anon;
grant execute on function public.my_daily_justifications(),
  public.submit_daily_justification(uuid,date,text) to authenticated;
notify pgrst,'reload schema';
commit;
