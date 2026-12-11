-- Opaque invalidations only. Business records are fetched under their own RLS.
create table public.gema_sync_revisions (
  domain text primary key,
  revision uuid not null default gen_random_uuid()
);
alter table public.gema_sync_revisions enable row level security;
revoke all on public.gema_sync_revisions from public, anon, authenticated;
grant select on public.gema_sync_revisions to authenticated;
create policy read_sync_revisions on public.gema_sync_revisions
for select to authenticated using (true);
insert into public.gema_sync_revisions(domain)
values ('catalog'), ('inventory'), ('maintenance'), ('checklist');

create function public.invalidate_gema_sync_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.gema_sync_revisions set revision = gen_random_uuid() where domain = TG_ARGV[0];
  return null;
end $$;
revoke all on function public.invalidate_gema_sync_revision() from public, anon, authenticated;

do $$
declare entry record; source text;
begin
  for entry in select * from (values
    ('inventory', array['equipos']),
    ('maintenance', array['mantenimientos','sesion_mantenimiento','user_sesion_mantenimiento','sesion_mantenimiento_fotos','audit_sessions','maintenance_response','session_notes']),
    ('checklist', array['checklist_response','provider_equipment_findings','extraordinary_checklist_assignments']),
    ('catalog', array['users','user_properties','properties','instrumentos','sistemas','equipamentos','preguntas_equipamento','audit_questions','audit_question_sections','equipamentos_property','marca','equipamento_marca','checklist_workday_config','checklist_workday_exceptions','checklist_schedules','checklist_property_templates'])
  ) as groups(domain,tables)
  loop
    foreach source in array entry.tables loop
      execute format('create trigger gema_sync_revision after insert or update or delete or truncate on public.%I for each statement execute function public.invalidate_gema_sync_revision(%L)',source,entry.domain);
    end loop;
  end loop;
end $$;
alter publication supabase_realtime add table public.gema_sync_revisions;
