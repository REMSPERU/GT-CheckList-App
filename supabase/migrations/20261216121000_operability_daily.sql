-- A response keeps the time captured on the phone. The server assigns the
-- receipt time, even if a client supplied created_at. Retries use DO NOTHING.
create function public.operation_stamp_receipt() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' then
    new.created_at:=clock_timestamp();
  else
    new.created_at:=old.created_at;
    new.submitted_at:=old.submitted_at;
  end if;
  return new;
end $$;
create trigger operation_stamp_receipt before insert or update on public.checklist_response
  for each row execute function public.operation_stamp_receipt();

-- Immutable revisions. The frozen leaf map contains no answers, photos, GPS or user data.
create table public.operation_closures(
  property_id uuid not null references public.properties(id),
  work_day date not null,
  revision integer not null check(revision>0),
  recorded_at timestamptz not null default clock_timestamp(),
  config_version integer not null,
  plan jsonb,
  leaves jsonb not null,
  result jsonb not null,
  correction jsonb,
  primary key(property_id,work_day,revision)
);
create table public.operation_queue(
  response_id uuid primary key,
  received_at timestamptz not null
);
create table public.operation_calendar(work_day date primary key);

-- A timestamp at exactly 00:00 belongs to the new day, in any session timezone.
create function public.operation_work_day(at_instant timestamptz) returns date
language sql immutable strict set search_path='' as $$
  select (at_instant at time zone 'America/Lima')::date-1
$$;
-- Do not fabricate a historical result from a configuration installed at midday.
insert into public.operation_calendar values (public.operation_work_day(statement_timestamp()));
alter table public.operation_closures enable row level security;
alter table public.operation_queue enable row level security;
alter table public.operation_calendar enable row level security;
revoke all on public.operation_closures,public.operation_queue,public.operation_calendar
  from public,anon,authenticated;

create function public.operation_enqueue() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  -- Queue even an on-time insert. Its transaction may commit after the cut.
  insert into public.operation_queue values(new.id,new.created_at) on conflict do nothing;
  return null;
end $$;
create trigger operation_enqueue after insert on public.checklist_response
  for each row when (new.extraordinary_assignment_id is null)
  execute function public.operation_enqueue();

-- The execution window may be shorter than the evaluation period.
create function public.operation_period(d date,anchor date,freq text) returns date
language sql immutable strict set search_path='' as $$
  with args as (
    select case freq when 'DIARIA' then 1 when 'INTERDIARIA' then 2
      when 'SEMANAL' then 7 when 'QUINCENAL' then 15 end stride,
      (extract(year from d)::int-extract(year from anchor)::int)*12
      +extract(month from d)::int-extract(month from anchor)::int months
  )
  select case when d<anchor then null
    when stride is not null then d-mod(d-anchor,stride)
    when freq='MENSUAL' then (anchor+make_interval(months=>months-
      case when d<(anchor+make_interval(months=>months))::date then 1 else 0 end))::date
    end from args
$$;

create function public.operation_reading(r public.checklist_response) returns jsonb
language sql stable strict set search_path='' as $$
  with q as (select r.respuestas_json->'resumen' v),
  data as (select v->>'estado_operatividad' status,
    case when jsonb_typeof(v->'ponderado_total')='number' then (v->>'ponderado_total')::numeric end total,
    case when jsonb_typeof(v->'puntaje_obtenido')='number' then (v->>'puntaje_obtenido')::numeric end earned from q)
  select jsonb_build_object('id',r.id,'submitted',r.submitted_at,'received',r.created_at,
    'status',status,'score',case when status='inoperativo' then 0 when status='stand_by' then 100
      when total>0 and earned between 0 and total then 100*earned/total end)
  from data
$$;

create function public.operation_result(leaves jsonb) returns jsonb
language sql immutable set search_path='' as $$
  with components as (
    select v->>'root' id,v->>'code' code,v->>'family' family,v->>'system' system_name,
      v->>'group' group_name,(v->>'weight')::numeric weight,v->'reading'->>'status' status,
      (v->'reading'->>'score')::numeric points
    from jsonb_each(leaves) a(k,v)
  ), units as (
    select id,code,family,system_name,group_name,weight,
      case when bool_or(status='inoperativo') then 0
        when count(points)=count(*) then avg(points) end score,
      case when bool_or(status='inoperativo') then 'down'
        when count(points)<count(*) then 'missing'
        when bool_or(status='stand_by') then 'reserve' else 'running' end state
    from components group by id,code,family,system_name,group_name,weight
  ), totals as (
    select sum(score*weight) points,coalesce(sum(weight) filter(where score is not null),0) covered,
      count(score) filter(where weight>0) assessed,count(*) filter(where weight>0) assets
    from units
  )
  select jsonb_build_object(
    'percent',round(points/nullif(covered,0),2),
    'coverage',case when assets>0 then round(covered,2) end,
    'assessed',assessed,'assets',assets,
    'units',coalesce((select jsonb_agg(to_jsonb(u) order by code,id) from units u),'[]'::jsonb))
  from totals
$$;

-- One transaction freezes membership, periods, weights and the last result of
-- each eligible leaf. All future corrections reuse this set, never today's inventory.
create function public.operation_close(d date) returns void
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
    select t.*,s.id schedule,s.frequency,public.operation_period(d,s.start_date,s.frequency) period
    from targets t left join public.checklist_schedules s on s.property_id=t.property_id
      and s.equipamento_id=t.leaf_type and s.is_active
      and s.start_date<=d and (s.end_date is null or s.end_date>=d)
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

-- Only a newer observation in the same period can replace the frozen reading.
-- Work in receipt order and keep every intermediate revision.
create function public.operation_reconcile(r public.checklist_response) returns void
language plpgsql security definer set search_path='' as $$
declare
  prior public.operation_closures%rowtype;
  k text:=r.equipo_id::text;
  leaf jsonb;
  updated jsonb;
  reading jsonb:=public.operation_reading(r);
begin
  for prior in
    select most_recent.* from (
      select distinct on (c.property_id,c.work_day) c.*
      from public.operation_closures c
      where c.work_day >= (r.submitted_at at time zone 'America/Lima')::date
        and c.work_day < r.period_start+31
      order by c.property_id,c.work_day,c.revision desc
    ) most_recent where most_recent.leaves ? k
  loop
    leaf:=prior.leaves->k;
    if (leaf->>'period')::date is distinct from r.period_start
       or leaf->>'frequency' is distinct from r.frequency
       or (leaf->>'type')::uuid is distinct from r.equipamento_id
       or (r.checklist_schedule_id is not null and (leaf->>'schedule')::uuid is distinct from r.checklist_schedule_id)
       or r.submitted_at < r.period_start::timestamp at time zone 'America/Lima'
       or ((leaf->'reading'->>'submitted')::timestamptz,(leaf->'reading'->>'id')::uuid)
          >= (r.submitted_at,r.id)
    then continue; end if;
    updated:=jsonb_set(prior.leaves,array[k,'reading'],reading);
    insert into public.operation_closures(property_id,work_day,revision,config_version,plan,leaves,result,correction)
    values(prior.property_id,prior.work_day,prior.revision+1,prior.config_version,prior.plan,updated,
      public.operation_result(updated),jsonb_build_object(
        'reason','late_sync','code',leaf->>'leafCode','response',r.id,
        'submitted',r.submitted_at,'received',r.created_at,'previous',prior.result->'percent'));
  end loop;
end $$;
create index operation_closures_date on public.operation_closures(work_day,property_id,revision desc);
create index operation_queue_receipt on public.operation_queue(received_at,response_id);

-- If the scheduler was paused, fill each day in sequence. The calendar key
-- serializes a competing admin write and cron without duplicating a closure.
create function public.operation_finish_due() returns void
language plpgsql security definer set search_path='' as $$
declare
  last_due date:=public.operation_work_day(statement_timestamp());
  next_day date;
begin
  select coalesce(max(work_day)+1,last_due) into next_day from public.operation_calendar;
  while next_day<=last_due loop
    perform public.operation_close(next_day);
    next_day:=next_day+1;
  end loop;
end $$;

-- A configuration change immediately after midnight must not retroactively
-- change yesterday's inventory, schedule, weights or demand while cron starts.
create function public.operation_before_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.operation_finish_due();
  return null;
end $$;
do $triggers$
declare source text;
begin
  foreach source in array array['checklist_weights','checklist_hvac_requirements',
    'checklist_schedules','equipos','equipamentos','sistemas','properties']
  loop
    execute format('create trigger operation_before_change before insert or update or delete
      on public.%I for each statement execute function public.operation_before_change()',source);
  end loop;
end $triggers$;

create function public.run_operation_close() returns void
language plpgsql security definer set search_path='' as $$
declare
  d date:=public.operation_work_day(statement_timestamp())+1;
  r public.checklist_response%rowtype;
begin
  if not pg_try_advisory_xact_lock(122016,1) then return; end if;
  perform public.operation_finish_due();
  -- Delete only entries visible to this transaction. A concurrent submission
  -- cannot disappear between reading a closure and replaying the queue.
  for r in
    with batch as (
      select response_id from public.operation_queue order by received_at,response_id limit 500
    ), pending as (
      delete from public.operation_queue q using batch b where b.response_id=q.response_id returning q.*
    )
    select cr.* from pending q join public.checklist_response cr on cr.id=q.response_id
    where cr.submitted_at < d::timestamp at time zone 'America/Lima'
    order by q.received_at,q.response_id
  loop
    perform public.operation_reconcile(r);
  end loop;
end $$;

revoke all on function public.operation_stamp_receipt(),public.operation_enqueue(),
  public.operation_period(date,date,text),public.operation_reading(public.checklist_response),
  public.operation_result(jsonb),public.operation_close(date),public.operation_reconcile(public.checklist_response),
  public.operation_finish_due(),public.operation_before_change(),
  public.run_operation_close() from public,anon,authenticated;

-- Only aggregate results are public to users with access to the property.
-- The plant and the audit trail remain restricted to the administration.
create or replace function public.get_gema_property_indicators(p_property uuid default null)
returns table(property_id uuid, percent numeric, assessed_assets integer, hvac_assets integer,
              coverage numeric, basis text, snapshot jsonb)
language sql stable security definer set search_path='' as $$
  with current_result as (
    -- One backwards lookup in the primary key per visible property. Avoid
    -- sorting the entire history (including frozen leaf maps) every minute.
    select latest.* from public.properties p
    cross join lateral (
      select c.property_id,c.work_day,c.revision,c.result,c.config_version,c.recorded_at,c.plan,c.correction
      from public.operation_closures c where c.property_id=p.id
        and c.work_day<=public.operation_work_day(statement_timestamp())
      order by c.work_day desc,c.revision desc limit 1
    ) latest
    where p.is_active and (p_property is null or p.id=p_property)
      and (select public.get_user_role()) in ('SUPERADMIN','SUPERVISOR','AUDITOR','TECNICO')
      and public.can_read_property(p.id)
  )
  select c.property_id,(c.result->>'percent')::numeric,(c.result->>'assessed')::int,
    (c.result->>'assets')::int,(c.result->>'coverage')::numeric,'weight'::text,
    jsonb_build_object('day',c.work_day,'revision',c.revision,'version',c.config_version,
      'pending',c.work_day<public.operation_work_day(statement_timestamp()),
      'at',c.recorded_at,'hvac',null,'units','[]'::jsonb)
    || case when p_property is not null and (select public.get_user_role())='SUPERADMIN'
       then jsonb_build_object('hvac',c.plan,'units',c.result->'units','correction',c.correction)
       else '{}'::jsonb end
  from current_result c
$$;

create or replace function public.get_gema_property_hvac_operability()
returns table(property_id uuid,percent numeric,assessed_assets integer,hvac_assets integer)
language sql stable security invoker set search_path='' as $$
  select property_id,percent,assessed_assets,hvac_assets from public.get_gema_property_indicators()
$$;

create function public.get_operation_history(p_property uuid,p_before date default null)
returns table(day date,revision integer,computed timestamptz,percent numeric,coverage numeric,
  config_version integer,correction jsonb)
language sql stable security definer set search_path='' as $$
  with days as (
    select distinct work_day from public.operation_closures where property_id=p_property
      and (p_before is null or work_day<p_before)
      and (select public.get_user_role())='SUPERADMIN' and public.can_read_property(p_property)
    order by work_day desc limit 14
  )
  select c.work_day,c.revision,c.recorded_at,(c.result->>'percent')::numeric,
    (c.result->>'coverage')::numeric,c.config_version,c.correction
  from days join public.operation_closures c using(work_day) where c.property_id=p_property
  order by c.work_day desc,c.revision desc
$$;
revoke all on function public.get_operation_history(uuid,date) from public,anon;
grant execute on function public.get_operation_history(uuid,date) to authenticated;
-- Retire live scoring endpoints. Old configurations remain intact for audit.
revoke select on public.checklist_weighted_assets,public.checklist_category_scores from authenticated,anon,public;
revoke execute on function public.get_gema_default_hvac_operability() from authenticated,anon,public;
