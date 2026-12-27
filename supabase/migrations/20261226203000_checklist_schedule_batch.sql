-- Misma unidad de programación que en el editor del inmueble: tipo y propiedad.
create or replace function public.checklist_schedule_targets(p_types uuid[] default null)
returns table (property_id uuid, property_name text, equipamento_id uuid, type_name text,
  assets integer, template text, rule jsonb)
language sql stable security invoker set search_path = '' as $$
  with active as materialized (
    select e.id, e.id_property, e.id_equipamento, e.checklist_parent_id
    from public.equipos e
    where upper(coalesce(e.estatus, '')) <> 'INACTIVO'
      and (select public.get_user_role()::text) = 'SUPERADMIN'
  ), counts as (
    select e.id_property, e.id_equipamento, count(*)::integer as total
    from active e
    where e.id_equipamento is not null
      and (p_types is null or e.id_equipamento = any(p_types))
      and not exists (select from active c where c.checklist_parent_id=e.id and c.id_equipamento is not null)
      and (e.checklist_parent_id is null or exists (
        select from active parent where parent.id=e.checklist_parent_id and parent.id_property=e.id_property))
    group by e.id_property, e.id_equipamento
  ), schedules as (
    select s.* from public.checklist_schedules s
    where p_types is null or s.equipamento_id = any(p_types)
  )
  select p.id, p.name::text, t.id, t.nombre::text, coalesce(c.total,0),
    case when exists (select 1 from public.current_checklist_property_templates x
        where x.property_id=p.id and x.equipamento_id=t.id and jsonb_array_length(x.questions)>0)
      then 'property'
      when exists (select 1 from public.preguntas_equipamento q where q.equipamento_id=t.id and q.activa)
      then 'general' else 'missing' end,
    case when s.id is not null then jsonb_build_object(
      'id',s.id,'updated_at',s.updated_at,'frequency',s.frequency,'occurrences_per_day',s.occurrences_per_day,
      'work_days',s.work_days,'window_start',s.window_start,'window_end',s.window_end,
      'start_date',s.start_date,'end_date',s.end_date,'is_active',s.is_active
    ) end
  from counts c full join schedules s
    on c.id_property=s.property_id and c.id_equipamento=s.equipamento_id
  join public.properties p on p.id=coalesce(c.id_property,s.property_id) and p.is_active
  join public.equipamentos t on t.id=coalesce(c.id_equipamento,s.equipamento_id)
  where (select public.get_user_role()::text)='SUPERADMIN'
$$;

create or replace function public.checklist_schedule_inventory()
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(t),'[]'::jsonb) from public.checklist_schedule_targets() t
$$;

-- Actualiza en el mismo ID para mantener el historial de excepciones individuales.
create or replace function public.apply_checklist_schedule_batch(p_rows jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare
  actor uuid := auth.uid();
  expected integer;
  matched integer;
  edited integer;
  created integer;
  types uuid[];
begin
  if actor is null or public.get_user_role()::text is distinct from 'SUPERADMIN' then
    raise insufficient_privilege;
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)=0 then
    raise invalid_parameter_value;
  end if;
  expected := jsonb_array_length(p_rows);
  select count(distinct (x.property_id,x.equipamento_id)),array_agg(distinct x.equipamento_id)
    into matched,types from jsonb_to_recordset(p_rows) x(property_id uuid,equipamento_id uuid);
  if expected<>matched then raise invalid_parameter_value; end if;

  -- Tomar los bloqueos en el mismo orden incluso si se seleccionó en otro orden.
  perform 1 from public.checklist_schedules s
    join jsonb_to_recordset(p_rows) x(id uuid) on x.id=s.id
    order by s.id for update of s;
  select count(*) into matched from jsonb_to_recordset(p_rows) x(
    property_id uuid,equipamento_id uuid,assets integer,template text,id uuid,updated_at timestamptz,
    is_active boolean, start_date date,end_date date,window_start time,window_end time)
    join public.checklist_schedule_targets(types) t using (property_id,equipamento_id)
    where t.assets=x.assets and t.template=x.template
      and (t.assets>0 or (x.id is not null and not x.is_active))
      and (t.template<>'missing' or (x.id is not null and not x.is_active))
      and (t.rule->>'id')::uuid is not distinct from x.id
      and (t.rule->>'updated_at')::timestamptz is not distinct from x.updated_at
      and isfinite(x.start_date) and (x.end_date is null or isfinite(x.end_date))
      and x.window_start < x.window_end;
  if expected<>matched then raise exception 'schedule_batch_changed' using errcode='40001'; end if;

  update public.checklist_schedules s set
    frequency=x.frequency,occurrences_per_day=x.occurrences_per_day,
    execution_range_days=case when s.frequency=x.frequency then s.execution_range_days else
      case x.frequency when 'DIARIA' then 1 when 'INTERDIARIA' then 2 when 'SEMANAL' then 7
        when 'QUINCENAL' then 15 when 'MENSUAL' then 31 end end,
    window_start=x.window_start, window_end=x.window_end, work_days=x.work_days,
    start_date=x.start_date,end_date=x.end_date,is_active=x.is_active,updated_by=actor
  from jsonb_populate_recordset(null::public.checklist_schedules,p_rows) x
  where s.id=x.id and s.property_id=x.property_id and s.equipamento_id=x.equipamento_id and s.updated_at=x.updated_at;
  get diagnostics edited = row_count;

  insert into public.checklist_schedules(property_id,equipamento_id,frequency,occurrences_per_day,
    execution_range_days,window_start,window_end,work_days,start_date,end_date,is_active,timezone,created_by,updated_by)
  select x.property_id,x.equipamento_id,x.frequency,x.occurrences_per_day,
    case x.frequency when 'DIARIA' then 1 when 'INTERDIARIA' then 2 when 'SEMANAL' then 7
      when 'QUINCENAL' then 15 when 'MENSUAL' then 31 end,
    x.window_start,x.window_end,x.work_days,x.start_date,x.end_date,x.is_active,'America/Lima',actor,actor
  from jsonb_populate_recordset(null::public.checklist_schedules,p_rows) x
  where x.id is null order by x.property_id,x.equipamento_id;
  get diagnostics created = row_count;
  if created+edited<>expected then raise exception 'schedule_batch_changed' using errcode='40001'; end if;
  return created+edited;
end $$;

revoke all on function public.checklist_schedule_targets(uuid[]),public.checklist_schedule_inventory(),
  public.apply_checklist_schedule_batch(jsonb) from public,anon;
grant execute on function public.checklist_schedule_targets(uuid[]),public.checklist_schedule_inventory(),
  public.apply_checklist_schedule_batch(jsonb) to authenticated;
notify pgrst, 'reload schema';
