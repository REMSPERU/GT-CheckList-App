-- National holidays are the fallback. Explicit general dates and then property
-- dates take precedence. Display-only operation_day_overrides stay independent.
alter table public.checklist_workday_exceptions
  add column kind text not null default 'custom' check (kind in ('national','holiday','custom'));

create table public.checklist_property_days (
  property_id uuid not null references public.properties(id) on delete cascade,
  exception_date date not null,
  is_working_day boolean not null,
  kind text not null check (kind in ('holiday','custom')),
  description varchar(255),
  updated_at timestamptz not null default now(),
  primary key(property_id,exception_date),
  check (kind <> 'holiday' or not is_working_day)
);
create index checklist_property_days_date on public.checklist_property_days(exception_date,property_id);
alter table public.checklist_property_days enable row level security;
revoke all on public.checklist_property_days from public,anon,authenticated;
grant select on public.checklist_property_days to authenticated;
create policy read_calendar_days on public.checklist_property_days for select to authenticated
  using(public.can_read_property(property_id));
create trigger compliance_before_change before insert or update or delete on public.checklist_property_days
  for each statement execute function public.compliance_before_change();

-- National scope only. DL 713 art. 6, including laws 31381, 31530, 31788 and 31822.
-- https://www.gob.pe/feriados/historicos
create function public.peru_calendar(y int)
returns table(d date, name text) language plpgsql immutable strict set search_path='' as $$
declare
  a int:=y%19; b int:=y/100; c int:=y%100;
  h int:=(19*a+b-b/4-(b-(b+8)/25+1)/3+15)%30;
  l int:=(32+2*(b%4)+2*(c/4)-h-c%4)%7;
  n int:=h+l-7*((a+11*h+22*l)/451)+114;
  easter date:=make_date(y,n/31,n%31+1);
begin
  if y<2024 then return; end if;
  return query values
    (make_date(y,1,1),'Año Nuevo'), (easter-3,'Jueves Santo'),(easter-2,'Viernes Santo'),
    (make_date(y,5,1),'Día del Trabajo'),(make_date(y,6,7),'Batalla de Arica y Día de la Bandera'),
    (make_date(y,6,29),'San Pedro y San Pablo'),(make_date(y,7,23),'Día de la Fuerza Aérea del Perú'),
    (make_date(y,7,28),'Fiestas Patrias'),(make_date(y,7,29),'Fiestas Patrias'),
    (make_date(y,8,6),'Batalla de Junín'),(make_date(y,8,30),'Santa Rosa de Lima'),
    (make_date(y,10,8),'Combate de Angamos'),(make_date(y,11,1),'Todos los Santos'),
    (make_date(y,12,8),'Inmaculada Concepción'),(make_date(y,12,9),'Batalla de Ayacucho'),
    (make_date(y,12,25),'Navidad');
end $$;

create function public.ensure_peru_calendar() returns void
language sql set search_path='' as $$
  insert into public.checklist_workday_exceptions(exception_date,description,is_working_day,kind)
  select h.d,h.name,false,'national'
  from generate_series(2026,extract(year from now() at time zone 'America/Lima')::int+5) y
  cross join lateral public.peru_calendar(y) h
  on conflict(exception_date) do nothing
$$;
revoke all on function public.ensure_peru_calendar() from public,anon,authenticated;
select public.ensure_peru_calendar();
-- Preserve all existing descriptions and manual working days.
update public.checklist_workday_exceptions e set kind='national'
from public.peru_calendar(2026) h where h.d=e.exception_date and not e.is_working_day
  and e.kind='custom' and (lower(translate(e.description,'ÁÉÍÓÚáéíóú','AEIOUaeiou'))=
  lower(translate(h.name,'ÁÉÍÓÚáéíóú','AEIOUaeiou')) or
  (h.d in ('2026-07-28','2026-07-29') and e.description='DIA DE LA INDEPENDENCIA')
  or (h.d='2026-11-01' and e.description='DIA DE TODOS LOS SANTOS'));
do $$ begin
  if exists(select from pg_extension where extname='pg_cron') then
    perform cron.schedule('gema-peru-holidays','15 8 2 1 *','select public.ensure_peru_calendar()');
  end if;
end $$;

-- null scope is global. An empty group must never change the shared calendar.
create function public.save_checklist_day(p_day date, p_sites uuid[], p_kind text, p_description text,
  p_previous jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  target uuid;
  prior timestamptz;
  holiday text;
  reason text:=nullif(btrim(p_description),'');
  working boolean:=p_kind='working';
  tag text:=case when p_kind='holiday' then 'holiday' else 'custom' end;
begin
  if (select public.get_user_role())::text is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
  if p_day is null or p_day not between date '2000-01-01' and date '9999-12-31'
    or p_kind is null or p_kind not in ('working','off','holiday','inherit')
    or length(reason)>255 or p_kind='holiday' and reason is null
    or jsonb_typeof(p_previous) is distinct from 'object'
    then raise invalid_parameter_value; end if;
  perform pg_advisory_xact_lock(49721,p_day-date '2000-01-01');
  if p_sites is null then
    select updated_at into prior from public.checklist_workday_exceptions where exception_date=p_day for update;
    if not (p_previous ? 'general') or prior is distinct from (p_previous->>'general')::timestamptz then
      raise serialization_failure;
    end if;
    if p_kind='inherit' then
      select h.name into holiday from public.peru_calendar(extract(year from p_day)::int) h where h.d=p_day;
      if holiday is null then
        delete from public.checklist_workday_exceptions where exception_date=p_day;
      else
        update public.checklist_workday_exceptions set kind='national',description=holiday,is_working_day=false
          where exception_date=p_day;
      end if;
    else
      insert into public.checklist_workday_exceptions(exception_date,description,is_working_day,kind)
        values(p_day,reason,working,tag) on conflict(exception_date) do update
        set description=excluded.description,is_working_day=excluded.is_working_day,kind=excluded.kind;
    end if;
    return;
  end if;
  if cardinality(p_sites)=0 or cardinality(p_sites)<>(select count(*) from public.properties p
    where p.id=any(p_sites) and p.is_active and public.can_read_property(p.id)) then
    raise invalid_parameter_value;
  end if;
  foreach target in array p_sites loop
    select updated_at into prior from public.checklist_property_days
      where property_id=target and exception_date=p_day for update;
    if not(p_previous ? target::text) or prior is distinct from (p_previous->>target::text)::timestamptz then
      raise serialization_failure;
    end if;
  end loop;
  if p_kind='inherit' then
    delete from public.checklist_property_days where exception_date=p_day and property_id=any(p_sites);
  else
    insert into public.checklist_property_days(property_id,exception_date,description,is_working_day,kind)
    select id,p_day,reason,working,tag from unnest(p_sites) id
    on conflict(property_id,exception_date) do update set description=excluded.description,
      is_working_day=excluded.is_working_day,kind=excluded.kind,updated_at=clock_timestamp();
  end if;
end $$;
revoke all on function public.save_checklist_day(date,uuid[],text,text,jsonb) from public,anon;
grant execute on function public.save_checklist_day(date,uuid[],text,text,jsonb) to authenticated;

create or replace function public.validate_checklist_schedule(
  p_property_id uuid, p_equipamento_id uuid, p_submitted_at timestamptz default now(),
  p_equipo_id uuid default null
) returns table (
  has_schedule boolean,allowed boolean,reason text,schedule_id uuid,frequency text,
  occurrences_per_day integer,window_start time,window_end time,current_count integer,
  period_start date,period_end date
)
language plpgsql security definer set search_path='' as $$
declare
  base public.checklist_schedules%rowtype;
  change public.checklist_schedule_overrides%rowtype;
  local_ts timestamp;
  d date;
  working boolean;
  local_day boolean;
  days integer[];
  span integer;
begin
  if p_submitted_at is null or not isfinite(p_submitted_at) then
    raise invalid_parameter_value;
  end if;
  if (current_setting('role',true)='authenticated' or auth.uid() is not null) and (
    coalesce(public.get_user_role()::text,'') not in ('TECNICO','AUDITOR','SUPERVISOR','SUPERADMIN')
    or not public.can_read_property(p_property_id)
  ) then raise insufficient_privilege; end if;
  if p_equipo_id is not null and not exists (
    select from public.equipos e where e.id=p_equipo_id and e.id_property=p_property_id
      and e.id_equipamento=p_equipamento_id
  ) then raise invalid_parameter_value; end if;

  select s.* into base from public.checklist_schedules s
  where s.property_id=p_property_id and s.equipamento_id=p_equipamento_id and s.is_active;
  has_schedule:=found;
  current_count:=0;
  if not has_schedule then
    allowed:=true;
    return next;
    return;
  end if;

  local_ts:=p_submitted_at at time zone coalesce(nullif(base.timezone,''),'America/Lima');
  d:=local_ts::date;
  if p_equipo_id is not null then
    select * into change from public.checklist_overrides_on(
      (p_submitted_at at time zone 'America/Lima')::date,p_submitted_at,base.id,p_equipo_id);
  end if;
  schedule_id:=base.id;
  frequency:=coalesce(change.frequency,base.frequency);
  occurrences_per_day:=base.occurrences_per_day;
  window_start:=coalesce(change.window_start,base.window_start);
  window_end:=coalesce(change.window_end,base.window_end);
  days:=coalesce(change.work_days::integer[],base.work_days);
  span:=coalesce(public.checklist_override_span(change.frequency),base.execution_range_days);

  select ex.is_working_day into working from public.checklist_workday_exceptions ex
  where ex.exception_date=d;
  select e.is_working_day into local_day from public.checklist_property_days e
  where e.exception_date=d and e.property_id=p_property_id;
  if d<base.start_date then
    reason:='La programación aún no inicia.';
  elsif d>base.end_date then
    reason:='La programación ya venció.';
  elsif not coalesce(local_day, working is not false and (case when days is null then public.is_checklist_working_day(d)
    else extract(isodow from d)::integer=any(days) end)) then
    reason:='Día no laborable para este checklist.';
  elsif local_ts::time not between window_start and window_end then
    reason:='El checklist está fuera del horario permitido.';
  else
    period_start:=public.operation_period(d,greatest(base.start_date,change.frequency_anchor),frequency);
    if period_start is null or (frequency<>'QUINCENAL' and d>=period_start+span) then
      reason:='El checklist no corresponde a este día.';
      period_start:=null;
    else
      period_end:=least(case when frequency='QUINCENAL'
        then public.checklist_fortnight_end(d) else period_start+span-1 end,base.end_date);
      -- A longer new cycle must not consume an occurrence in the preceding
      -- one. This is also the identity used by the two closure jobs.
      select count(*)::int into current_count
      from public.checklist_response r
      where r.extraordinary_assignment_id is null
        -- Existing responses may carry the former rolling key. Never use upload time.
        and case when r.frequency='QUINCENAL' then
          (r.submitted_at at time zone coalesce(nullif(base.timezone,''),'America/Lima'))::date
            between greatest(validate_checklist_schedule.period_start,base.start_date,change.frequency_anchor)
                and validate_checklist_schedule.period_end
          else r.period_start=validate_checklist_schedule.period_start end
        and r.frequency=validate_checklist_schedule.frequency
        and r.equipamento_id=base.equipamento_id
        and (r.checklist_schedule_id=base.id or r.checklist_schedule_id is null)
        and (r.equipo_id=p_equipo_id or (p_equipo_id is null and exists (
          select from public.equipos e where e.id=r.equipo_id and e.id_property=p_property_id
        )));
      if current_count>=occurrences_per_day then
        reason:='El activo alcanzó el límite de checklists del periodo.';
      end if;
    end if;
  end if;
  allowed:=reason is null;
  return next;
end $$;

create or replace function public.compliance_live_slots(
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
  -- The global report also traverses properties with no active schedule.
  if not exists (
    select from public.checklist_schedules s where s.property_id=p_property and s.is_active
      and s.start_date<=p_day and (s.end_date is null or s.end_date>=p_day)
  ) then return; end if;
  return query
  with active_assets as materialized (
    -- Evaluate access and catalog membership once for the selected property.
    select e.id,e.id_equipamento,e.checklist_parent_id,e.codigo::text code,e.created_at
    from public.equipos e
    where e.id_property=p_property and upper(coalesce(e.estatus,''))<>'INACTIVO'
      and e.id_equipamento is not null and (e.created_at is null or e.created_at<=cutoff)
  ), inventory as materialized (
    select i.asset_id,i.group_name from public.operability_inventory i where i.property_id=p_property
  ), targets as materialized (
    -- A split has two checklists but only one physical asset and one code.
    select s.id schedule_id,b.name::text property_name,sys.id system_id,sys.nombre::text specialty,
      coalesce(o.id,s.id) rule_id,coalesce(o.frequency,s.frequency) frequency,
      greatest(s.start_date,o.frequency_anchor) start_date,s.end_date,
      coalesce(o.work_days::integer[],s.work_days) work_days,
      -- Sixteen is the maximum expansion radius. The calendar key partitions
      -- the days into their actual lengths, including February and the 31st.
      case when coalesce(o.frequency,s.frequency)='QUINCENAL' then 16
        else coalesce(public.checklist_override_span(o.frequency),s.execution_range_days) end execution_range_days,
      s.occurrences_per_day,coalesce(o.window_start,s.window_start) window_start,
      coalesce(o.window_end,s.window_end) window_end,
      coalesce(nullif(s.timezone,''),'America/Lima') tz,
      coalesce(i.group_name,t.nombre)::text category,
      case when root.id<>e.id then target.nombre::text end component,
      root.id root_id,root.code,e.id asset_id,e.id_equipamento type_id,e.created_at
    from public.checklist_schedules s
    join public.properties b on b.id=s.property_id and b.is_active
    join active_assets e on e.id_equipamento=s.equipamento_id
    left join public.checklist_overrides_on(p_day) o on o.schedule_id=s.id and o.equipo_id=e.id
    join active_assets root on root.id=coalesce(e.checklist_parent_id,e.id)
    join public.equipamentos target on target.id=e.id_equipamento
    join public.equipamentos t on t.id=root.id_equipamento
    join public.sistemas sys on sys.id=t.id_sistema and sys.activo is not false
    left join inventory i on i.asset_id=root.id
    where s.property_id=p_property and s.is_active
      and s.start_date<=p_day and (s.end_date is null or s.end_date>=p_day)
      and not exists (select from active_assets child where child.checklist_parent_id=e.id)
  ), schedules as materialized (
    -- Expand the calendar once per distinct rule, not for every unmodified asset.
    select distinct on (t.rule_id) t.rule_id id,t.frequency,t.start_date,t.end_date,t.work_days,
      t.execution_range_days,t.occurrences_per_day,t.window_start,t.window_end,t.tz
    from targets t
  ), calendar as materialized (
    -- Include both ends of any window overlapping the report (max 31 days).
    select s.id,d.day,public.operation_period(d.day,s.start_date,s.frequency) period_start,
      s.execution_range_days
    from schedules s
    cross join lateral generate_series(1-s.execution_range_days,s.execution_range_days-1) n
    cross join lateral (select p_day+n as day) d
    left join public.checklist_property_days pd on pd.exception_date=d.day and pd.property_id=p_property
    left join public.checklist_workday_exceptions ex on ex.exception_date=d.day
    left join public.checklist_workday_config cfg on cfg.id='00000000-0000-0000-0000-000000000001'
    where d.day>=s.start_date and (s.end_date is null or d.day<=s.end_date)
      and coalesce(pd.is_working_day, ex.is_working_day is not false
      and case when s.work_days is not null then extract(isodow from d.day)::int=any(s.work_days)
        else coalesce(ex.is_working_day,extract(isodow from d.day)::int=any(coalesce(cfg.work_days,array[1,2,3,4,5]))) end)
  ), windows as (
    select a.id,a.period_start,min(a.day) first_day,max(a.day) last_day,array_agg(a.day order by a.day) workdays
    from calendar a where a.day<a.period_start+a.execution_range_days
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
    join periods p on p.id=t.rule_id and p.frequency=r.frequency and case
      when p.frequency='QUINCENAL' then (r.submitted_at at time zone p.tz)::date
        between greatest(p.period_start,t.start_date) and least(public.checklist_fortnight_end(p.period_start),t.end_date)
      else p.period_start=r.period_start end
    where r.extraordinary_assignment_id is null and r.submitted_at<=cutoff
      and r.submitted_at>=p.period_start::timestamp at time zone p.tz
      and (p_received_before is null or r.created_at<p_received_before)
      and (r.frequency='QUINCENAL' or r.period_start between p_day-30 and p_day)
  )
  select p_property,t.property_name,t.system_id,t.specialty,t.category,t.component,t.root_id,
    t.asset_id,t.code,p.frequency,p.period_start,p.due_at at time zone 'America/Lima',
    n.seq,r.response_id,r.submitted,r.submitted::date,
    case when r.response_id is null then case when p.due_at<cutoff then 'overdue' else 'pending' end
      when r.timely then 'on_time' else 'late' end,
    p.due_at<cutoff,t.schedule_id,t.type_id,p.tz,p.workdays,p.window_start,p.window_end
  from targets t join periods p on p.id=t.rule_id
  cross join lateral generate_series(1,p.occurrences_per_day) n(seq)
  left join responses r on r.id=p.id and r.period_start=p.period_start
    and r.equipo_id=t.asset_id and r.seq=n.seq
  where t.created_at is null or t.created_at<=least(p.due_at,cutoff);
end;
$$;

create or replace function public.get_property_checklist_history(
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
    coalesce(o.is_working_day, pd.is_working_day, x.is_working_day,c.working_day),
    c.has_activity,c.revision,
    case when c.revision=1 then 0 else (
      select count(distinct (a.correction->>'technician',a.correction->>'batch',
        case when a.correction->>'technician' is null then a.revision end))::int
      from public.compliance_closures a
      where a.property_id=p_property and a.work_day=c.work_day and a.revision>1
    ) end
  from latest c
  left join public.operation_day_overrides o on o.property_id=p_property and o.work_day=c.work_day
  left join public.checklist_property_days pd on pd.property_id=p_property and pd.exception_date=c.work_day
  left join public.checklist_workday_exceptions x on x.exception_date=c.work_day
  order by c.work_day desc;
end $$;

-- Compact date index for the calendar, including days outside the chart range.
create or replace function public.get_operation_timeline(p_property uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', c.work_day, 'revision', c.revision, 'computed', c.recorded_at,
    'percent', c.result->'percent', 'coverage', c.result->'coverage',
    'assessed', c.result->'assessed', 'assets', c.result->'assets',
    'reconstructed', c.result @> '{"reconstructed":true}'::jsonb,
    'working_day', coalesce(
      o.is_working_day, pd.is_working_day, x.is_working_day, day_state.working_day,
      (select bool_or(extract(isodow from c.work_day)::int = any(coalesce(s.work_days, cfg.work_days)))
       from public.checklist_schedules s
       where s.property_id=c.property_id and s.is_active and s.start_date<=c.work_day
         and (s.end_date is null or s.end_date>=c.work_day)),
      extract(isodow from c.work_day)::int = any(cfg.work_days), true
    ),
    -- Use the local registration day, including late uploads and component readings.
    'has_activity', exists (
      select 1 from jsonb_each(c.leaves) l(k,v)
      where l.v->'reading'->>'score' is not null
        and ((l.v->'reading'->>'submitted')::timestamptz at time zone 'America/Lima')::date = c.work_day
    ),
    'technician_id', cr.user_created,
    'sync_batch_id', nullif(cr.respuestas_json->>'sync_batch_id',''),
    'technician', coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.username),
    'asset_id', cr.equipo_id, 'location', cr.equipo_ubicacion,
    'observed', cr.total_observed,
    'correction', c.correction
  ) order by c.work_day desc, c.revision desc), '[]'::jsonb)
  from public.operation_closures c
    left join public.checklist_response cr on cr.id = (c.correction->>'response')::uuid
    left join public.users u on u.id = cr.user_created
  -- New closures can use the frozen calendar from Cumplimiento. Earlier
  -- results and days with no obligations retain the existing fallback.
  left join public.compliance_closures day_state
    on day_state.property_id=c.property_id and day_state.work_day=c.work_day and day_state.revision=1
    and exists (select from public.checklist_schedule_overrides ov
      join public.checklist_schedules s on s.id=ov.schedule_id
      where s.property_id=c.property_id and ov.effective_from<=c.work_day)
  left join public.operation_day_overrides o on o.property_id=c.property_id and o.work_day=c.work_day
  left join public.checklist_property_days pd on pd.property_id=p_property and pd.exception_date=c.work_day
  left join public.checklist_workday_exceptions x on x.exception_date=c.work_day
  left join public.checklist_workday_config cfg on true
  where c.property_id = p_property and c.work_day between p_from and p_to
    and c.work_day <= public.operation_work_day(statement_timestamp())
    and (select public.get_user_role()) = 'SUPERADMIN'
    and (select public.can_read_property(p_property))
    and exists (select 1 from public.properties p where p.id = p_property and p.is_active)
$$;


notify pgrst,'reload schema';
