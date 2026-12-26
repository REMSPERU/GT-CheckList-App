-- The base schedule keeps its identity (including on responses). A change or
-- restoration adds one version; earlier submissions resolve against their own date.
create table public.checklist_schedule_overrides (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.checklist_schedules(id) on delete cascade,
  equipo_id uuid not null references public.equipos(id) on delete cascade,
  frequency text check (frequency in ('DIARIA','INTERDIARIA','SEMANAL','QUINCENAL','MENSUAL')),
  window_start time,
  window_end time,
  work_days smallint[],
  effective_from date not null,
  frequency_anchor date,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid references public.users(id) on delete set null,
  check ((window_start is null) = (window_end is null) and window_start < window_end),
  check (work_days is null or (array_ndims(work_days)=1 and cardinality(work_days) between 1 and 7
    and work_days <@ array[1,2,3,4,5,6,7]::smallint[])),
  check ((frequency is null) = (frequency_anchor is null) and frequency_anchor <= effective_from)
);
create unique index checklist_schedule_overrides_version
  on public.checklist_schedule_overrides(schedule_id,equipo_id,effective_from desc,updated_at desc);
create index checklist_schedule_overrides_asset on public.checklist_schedule_overrides(equipo_id);
create index checklist_schedule_overrides_author on public.checklist_schedule_overrides(updated_by);

-- Inherit schedule visibility via RLS. Never accept a caller-supplied author,
-- effective date or revision timestamp, even from an administrator.
alter table public.checklist_schedule_overrides enable row level security;
revoke all on public.checklist_schedule_overrides from public,anon,authenticated;
grant select on public.checklist_schedule_overrides to authenticated;
create policy read_schedule_overrides on public.checklist_schedule_overrides
  for select to authenticated using (
    schedule_id in (select s.id from public.checklist_schedules s)
  );

create view public.current_checklist_schedule_overrides with (security_invoker=true) as
select v.* from (
  select distinct on (o.schedule_id,o.equipo_id) o.*
  from public.checklist_schedule_overrides o
  where o.effective_from <= (statement_timestamp() at time zone 'America/Lima')::date
  order by o.schedule_id,o.equipo_id,o.effective_from desc,o.updated_at desc
) v
where v.frequency is not null or v.work_days is not null or v.window_start is not null;
revoke all on public.current_checklist_schedule_overrides from public,anon,authenticated;
grant select on public.current_checklist_schedule_overrides to authenticated;

create trigger compliance_before_change before insert or update or delete
  on public.checklist_schedule_overrides for each statement execute function public.compliance_before_change();
create trigger operation_before_change before insert or update or delete
  on public.checklist_schedule_overrides for each statement execute function public.operation_before_change();
create trigger gema_sync_revision after insert or update or delete or truncate
  on public.checklist_schedule_overrides for each statement execute function public.invalidate_gema_sync_revision('catalog');

create function public.save_checklist_schedule_override(
  p_schedule_id uuid, p_equipo_id uuid, p_frequency text default null,
  p_window_start time default null, p_window_end time default null,
  p_work_days smallint[] default null,
  p_expected_id uuid default '00000000-0000-0000-0000-000000000000'
) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  previous public.checklist_schedule_overrides%rowtype;
  saved uuid;
  changed timestamptz;
  today date;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise insufficient_privilege;
  end if;
  -- Serialize edits and regular checklist submissions for this asset only.
  perform pg_advisory_xact_lock(hashtextextended(p_equipo_id::text,0));
  perform 1
  from public.checklist_schedules s
  join public.equipos e on e.id_property=s.property_id and e.id_equipamento=s.equipamento_id
  where s.id=p_schedule_id and e.id=p_equipo_id and public.can_read_property(s.property_id)
    and upper(coalesce(e.estatus,''))<>'INACTIVO'
    and not exists (select from public.equipos child where child.checklist_parent_id=e.id
      and child.id_property=e.id_property and child.id_equipamento is not null
      and upper(coalesce(child.estatus,''))<>'INACTIVO')
  for share of s,e;
  if not found then
    raise exception 'El activo no corresponde a la programación.' using errcode='22023';
  end if;

  if p_work_days is not null then
    if array_ndims(p_work_days) is distinct from 1 or array_position(p_work_days,null) is not null then
      raise exception 'Selecciona días válidos.' using errcode='22023';
    end if;
    p_work_days:=array(select distinct d from unnest(p_work_days) d order by d);
  end if;

  select * into previous from public.checklist_schedule_overrides o
  where o.schedule_id=p_schedule_id and o.equipo_id=p_equipo_id
  order by o.effective_from desc,o.updated_at desc limit 1;
  -- Omitted = last writer wins. Explicit null = no current exception.
  if p_expected_id is distinct from '00000000-0000-0000-0000-000000000000'::uuid
     and p_expected_id is distinct from previous.id
     and not (p_expected_id is null and previous.frequency is null
       and previous.window_start is null and previous.work_days is null) then
    raise exception 'La programación cambió. Actualiza la página.' using errcode='40001';
  end if;
  if (previous.frequency,previous.window_start,previous.window_end,previous.work_days)
    is not distinct from (p_frequency,p_window_start,p_window_end,p_work_days) then
    return previous.id;
  end if;

  changed:=clock_timestamp();
  today:=(changed at time zone 'America/Lima')::date;
  insert into public.checklist_schedule_overrides(
    schedule_id,equipo_id,frequency,window_start,window_end,work_days,
    effective_from,frequency_anchor,updated_by,updated_at
  ) values (
    p_schedule_id,p_equipo_id,p_frequency,p_window_start,p_window_end,p_work_days,
    today,case when p_frequency=previous.frequency then previous.frequency_anchor
      when p_frequency is not null then today end,auth.uid(),changed
  ) returning id into saved;
  return saved;
end $$;
revoke all on function public.save_checklist_schedule_override(uuid,uuid,text,time,time,smallint[],uuid)
  from public,anon;
grant execute on function public.save_checklist_schedule_override(uuid,uuid,text,time,time,smallint[],uuid)
  to authenticated;

-- After a restoration all override fields are null. Keep that row in the
-- lookup, otherwise a previous version would reappear. Never expose this
-- internal helper through the authenticated API.
create function public.checklist_overrides_on(
  d date, submitted_before timestamptz default 'infinity', only_schedule uuid default null,
  only_asset uuid default null
) returns setof public.checklist_schedule_overrides
language sql stable security invoker set search_path='' as $$
  select distinct on (o.schedule_id,o.equipo_id) o.*
  from public.checklist_schedule_overrides o
  where o.effective_from<=d and o.updated_at<=submitted_before
    and (only_schedule is null or o.schedule_id=only_schedule)
    and (only_asset is null or o.equipo_id=only_asset)
  order by o.schedule_id,o.equipo_id,o.effective_from desc,o.updated_at desc
$$;
revoke all on function public.checklist_overrides_on(date,timestamptz,uuid,uuid)
  from public,anon,authenticated;

create function public.checklist_override_span(freq text) returns integer
language sql immutable strict set search_path='' as $$
  select case freq when 'DIARIA' then 1 when 'INTERDIARIA' then 2 when 'SEMANAL' then 7
    when 'QUINCENAL' then 15 when 'MENSUAL' then 31 end
$$;
revoke all on function public.checklist_override_span(text) from public,anon,authenticated;

-- Both public overloads and the technician insert trigger pass through here.
-- submitted_at is the local registration instant, not the upload time.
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
  if d<base.start_date then
    reason:='La programación aún no inicia.';
  elsif d>base.end_date then
    reason:='La programación ya venció.';
  elsif working is false or not (case when days is null then public.is_checklist_working_day(d)
    else extract(isodow from d)::integer=any(days) end) then
    reason:='Día no laborable para este checklist.';
  elsif local_ts::time not between window_start and window_end then
    reason:='El checklist está fuera del horario permitido.';
  else
    period_start:=public.operation_period(d,greatest(base.start_date,change.frequency_anchor),frequency);
    if period_start is null or d>=period_start+span then
      reason:='El checklist no corresponde a este día.';
      period_start:=null;
    else
      period_end:=least(period_start+span-1,base.end_date);
      -- A longer new cycle must not consume an occurrence in the preceding
      -- one. This is also the identity used by the two closure jobs.
      select count(*)::int into current_count
      from public.checklist_response r
      where r.extraordinary_assignment_id is null
        and r.period_start=validate_checklist_schedule.period_start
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

create or replace function public.validate_checklist_schedule(
  p_equipo_id uuid, p_submitted_at timestamptz default now()
) returns table (
  has_schedule boolean,allowed boolean,reason text,schedule_id uuid,frequency text,
  occurrences_per_day integer,window_start time,window_end time,current_count integer,
  period_start date,period_end date
)
language sql security invoker set search_path='' as $$
  select v.* from public.equipos e
  cross join lateral public.validate_checklist_schedule(
    e.id_property,e.id_equipamento,p_submitted_at,e.id
  ) v where e.id=p_equipo_id
$$;
revoke all on function public.validate_checklist_schedule(uuid,timestamptz),
  public.validate_checklist_schedule(uuid,uuid,timestamptz,uuid) from public,anon;
grant execute on function public.validate_checklist_schedule(uuid,timestamptz),
  public.validate_checklist_schedule(uuid,uuid,timestamptz,uuid) to authenticated;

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
      coalesce(public.checklist_override_span(o.frequency),s.execution_range_days) execution_range_days,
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
    left join public.checklist_workday_exceptions ex on ex.exception_date=d.day
    left join public.checklist_workday_config cfg on cfg.id='00000000-0000-0000-0000-000000000001'
    where d.day>=s.start_date and (s.end_date is null or d.day<=s.end_date)
      and ex.is_working_day is not false
      and case when s.work_days is not null then extract(isodow from d.day)::int=any(s.work_days)
        else coalesce(ex.is_working_day,extract(isodow from d.day)::int=any(coalesce(cfg.work_days,array[1,2,3,4,5]))) end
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
    join periods p on p.id=t.rule_id and p.frequency=r.frequency and p.period_start=r.period_start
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
    p.due_at<cutoff,t.schedule_id,t.type_id,p.tz,p.workdays,p.window_start,p.window_end
  from targets t join periods p on p.id=t.rule_id
  cross join lateral generate_series(1,p.occurrences_per_day) n(seq)
  left join responses r on r.id=p.id and r.period_start=p.period_start
    and r.equipo_id=t.asset_id and r.seq=n.seq
  where t.created_at is null or t.created_at<=least(p.due_at,cutoff);
end;
$$;

create or replace function public.compliance_close(d date) returns void
language plpgsql security definer set search_path='' as $$
declare
  cutoff timestamptz := (d+1)::timestamp at time zone 'America/Lima';
begin
  if d is null or not isfinite(d) or cutoff>statement_timestamp() then
    raise invalid_parameter_value;
  end if;
  insert into public.compliance_calendar values(d) on conflict do nothing;
  if not found then return; end if;

  with scheduled as materialized (
    select s.property_id,coalesce(
      bool_or(extract(isodow from d)::int=any(coalesce(o.work_days::integer[],s.work_days,cfg.work_days))),true
    ) working_day
    from public.checklist_schedules s
    join public.equipos e on e.id_property=s.property_id and e.id_equipamento=s.equipamento_id
      and upper(coalesce(e.estatus,''))<>'INACTIVO'
      and not exists (select from public.equipos child where child.checklist_parent_id=e.id
        and child.id_property=e.id_property and child.id_equipamento is not null
        and upper(coalesce(child.estatus,''))<>'INACTIVO')
    left join public.checklist_overrides_on(d) o on o.schedule_id=s.id and o.equipo_id=e.id
    left join public.checklist_workday_config cfg on cfg.id='00000000-0000-0000-0000-000000000001'
    where s.is_active and s.property_id is not null and s.start_date<=d
      and (s.end_date is null or s.end_date>=d)
    group by s.property_id
  ), frozen as (
    insert into public.compliance_slots(
      property_id,work_day,revision,property_name,system_id,specialty,category,component,
      root_id,asset_id,code,frequency,period_start,deadline,seq,response_id,submitted,
      status,closed,schedule_id,type_id,tz,workdays,window_start,window_end
    )
    select l.property_id,d,1,l.property_name,l.system_id,l.specialty,l.category,l.component,
      l.root_id,l.asset_id,l.code,l.frequency,l.period_start,l.deadline,l.seq,l.response_id,
      l.submitted,l.status,l.closed,l.schedule_id,l.type_id,l.tz,l.workdays,l.window_start,l.window_end
    from scheduled s
    cross join lateral public.compliance_live_slots(s.property_id,d,cutoff) l
    returning property_id,status,submitted
  )
  insert into public.compliance_closures(
    property_id,work_day,revision,on_time,late,pending,overdue,working_day,has_activity
  )
  select f.property_id,d,1,
    count(*) filter(where f.status='on_time'),count(*) filter(where f.status='late'),
    count(*) filter(where f.status='pending'),count(*) filter(where f.status='overdue'),
    s.working_day,count(*) filter(where f.submitted::date=d)>0
  from frozen f join scheduled s using(property_id)
  group by f.property_id,s.working_day;
end $$;

create or replace function public.operation_close(d date) returns void
language plpgsql security definer set search_path='' as $$
declare cutoff timestamptz := (d+1)::timestamp at time zone 'America/Lima';
begin
  if cutoff>statement_timestamp() or d is null then raise invalid_parameter_value; end if;
  insert into public.operation_calendar values(d) on conflict do nothing;
  if not found then return; end if;

  insert into public.operation_closures(property_id,work_day,revision,config_version,plan,leaves,result)
  with targets as (
    select a.*,coalesce(c.id,a.asset_id) leaf,coalesce(c.id_equipamento,a.type_id) leaf_type,
      coalesce(c.codigo,a.codigo) leaf_code
    from public.operability_shares a
    join public.equipos root on root.id=a.asset_id
    left join public.equipos c on c.checklist_parent_id=a.asset_id and c.id_property=a.property_id
      and c.id_equipamento is not null and upper(coalesce(c.estatus,''))<>'INACTIVO'
      and (c.created_at is null or c.created_at<cutoff)
    where root.created_at is null or root.created_at<cutoff
  ), scheduled as (
    select t.*,s.id schedule,coalesce(o.frequency,s.frequency) frequency,
      public.operation_period(d,greatest(s.start_date,o.frequency_anchor),coalesce(o.frequency,s.frequency)) period
    from targets t left join public.checklist_schedules s on s.property_id=t.property_id
      and s.equipamento_id=t.leaf_type and s.is_active
      and s.start_date<=d and (s.end_date is null or s.end_date>=d)
    left join public.checklist_overrides_on(d) o on o.schedule_id=s.id and o.equipo_id=t.leaf
  ), frozen as (
    select a.property_id,jsonb_object_agg(a.leaf::text,jsonb_build_object(
      'root',a.asset_id,'code',a.codigo,'leafCode',a.leaf_code,'type',a.leaf_type,
      'family',a.family,'system',a.system_name,'group',a.group_name,'weight',a.weight,
      'schedule',a.schedule,'frequency',a.frequency,'period',a.period,'reading',r.reading)) leaves
    from scheduled a left join lateral (
      select public.operation_reading(cr) reading from public.checklist_response cr
      where cr.equipo_id=a.leaf and cr.equipamento_id=a.leaf_type and cr.period_start=a.period
        and cr.frequency=a.frequency and cr.extraordinary_assignment_id is null
        and (cr.checklist_schedule_id is null or cr.checklist_schedule_id=a.schedule)
        and cr.submitted_at>=a.period::timestamp at time zone 'America/Lima'
        and cr.submitted_at<cutoff and cr.created_at<cutoff
      order by cr.submitted_at desc,cr.id desc limit 1
    ) r on true group by a.property_id
  )
  select p.id,d,1,coalesce(w.version,0),h.plan,coalesce(f.leaves,'{}'::jsonb),
    public.operation_result(coalesce(f.leaves,'{}'::jsonb))
  from public.properties p left join frozen f on f.property_id=p.id
  left join public.checklist_weights w on w.property_id=p.id
  left join public.checklist_hvac_requirements h on h.property_id=p.id where p.is_active;
end $$;

create or replace function public.get_operation_timeline(p_property uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', c.work_day, 'revision', c.revision, 'computed', c.recorded_at,
    'percent', c.result->'percent', 'coverage', c.result->'coverage',
    'assessed', c.result->'assessed', 'assets', c.result->'assets',
    'reconstructed', c.result @> '{"reconstructed":true}'::jsonb,
    'working_day', coalesce(
      o.is_working_day, x.is_working_day, day_state.working_day,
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
  left join public.checklist_workday_exceptions x on x.exception_date=c.work_day
  left join public.checklist_workday_config cfg on true
  where c.property_id = p_property and c.work_day between p_from and p_to
    and c.work_day <= public.operation_work_day(statement_timestamp())
    and (select public.get_user_role()) = 'SUPERADMIN'
    and (select public.can_read_property(p_property))
    and exists (select 1 from public.properties p where p.id = p_property and p.is_active)
$$;

create or replace function public.get_checklist_compliance(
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

  -- Reuse frozen daily slots for the global report too. Applying today's
  -- overrides to a past report would rewrite the meaning of closed days.
  with targets as materialized (
    select l.*
    from public.properties p
    cross join lateral public.property_checklist_slots(p.id,p_from,p_to) l
    where p.is_active and (p_property is null or p.id=p_property)
      and public.can_read_property(p.id)
  ), slots as materialized (
    select t.* from targets t
    where (p_system is null or t.system_id=p_system)
      and (p_frequency is null or t.frequency=p_frequency)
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
        (s.id=p_system or exists (select from targets t where t.system_id=s.id))) x),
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

notify pgrst, 'reload schema';
