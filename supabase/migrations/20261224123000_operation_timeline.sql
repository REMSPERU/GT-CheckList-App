-- Display exceptions only. Never change the schedule, scores or immutable revisions.
create table public.operation_day_overrides (
  property_id uuid not null references public.properties(id) on delete cascade,
  work_day date not null,
  is_working_day boolean not null,
  primary key (property_id, work_day)
);
alter table public.operation_day_overrides enable row level security;
revoke all on public.operation_day_overrides from public,anon,authenticated;
grant select,insert,update,delete on public.operation_day_overrides to authenticated;
create policy manage_operation_days on public.operation_day_overrides
  for all to authenticated
  using ((select public.get_user_role()) = 'SUPERADMIN' and public.can_read_property(property_id))
  with check ((select public.get_user_role()) = 'SUPERADMIN' and public.can_read_property(property_id));

-- Only summary fields are needed for the chart. Keep earlier revisions for the audit trail.
create or replace function public.get_operation_timeline(p_property uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', c.work_day, 'revision', c.revision, 'computed', c.recorded_at,
    'percent', c.result->'percent', 'coverage', c.result->'coverage',
    'assessed', c.result->'assessed', 'assets', c.result->'assets',
    'working_day', coalesce(
      o.is_working_day, x.is_working_day,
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
  left join public.operation_day_overrides o on o.property_id=c.property_id and o.work_day=c.work_day
  left join public.checklist_workday_exceptions x on x.exception_date=c.work_day
  left join public.checklist_workday_config cfg on true
  where c.property_id = p_property and c.work_day between p_from and p_to
    and c.work_day <= public.operation_work_day(statement_timestamp())
    and (select public.get_user_role()) = 'SUPERADMIN'
    and (select public.can_read_property(p_property))
    and exists (select 1 from public.properties p where p.id = p_property and p.is_active)
$$;
revoke all on function public.get_operation_timeline(uuid,date,date) from public,anon;
grant execute on function public.get_operation_timeline(uuid,date,date) to authenticated;
notify pgrst, 'reload schema';
