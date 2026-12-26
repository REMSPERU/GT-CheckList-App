-- Keep submitted checklists and historical versions readable after removal.
alter table public.checklist_rooms
  add column archived_at timestamptz,
  add column archived_by uuid references public.users(id),
  add constraint archived_room_inactive check (archived_at is null or not active);
drop index public.room_name_per_property;
create unique index room_name_per_property on public.checklist_rooms(property_id,lower(btrim(name))) where archived_at is null;
alter policy manage_rooms on public.checklist_rooms
 using (public.get_user_role()='SUPERADMIN' and archived_at is null);

alter table public.checklist_property_templates
  add column archived_at timestamptz,
  add column archived_by uuid references public.users(id);
alter policy checklist_property_templates_publish on public.checklist_property_templates
 with check (public.get_user_role()='SUPERADMIN' and created_by=auth.uid()
 and archived_at is null and archived_by is null and exists (
 select from public.equipos e where e.id_property=checklist_property_templates.property_id
 and e.id_equipamento=checklist_property_templates.equipamento_id));

create or replace view public.current_checklist_property_templates with (security_invoker=true) as
select id,property_id,equipamento_id,version,questions,created_at from (
 select distinct on(property_id,equipamento_id) *
 from public.checklist_property_templates
 order by property_id,equipamento_id,version desc
) latest where archived_at is null;

create function public.guard_checklist_configuration() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
   perform pg_advisory_xact_lock(hashtextextended('template:'||new.property_id::text||new.equipamento_id::text,0));
 elsif old.archived_at is not null then
   raise exception 'El cuarto ya fue eliminado.';
 end if;
 return new;
end $$;
create trigger guard_room_archive before update on public.checklist_rooms
 for each row execute function public.guard_checklist_configuration();
create trigger guard_template_archive before insert on public.checklist_property_templates
 for each row execute function public.guard_checklist_configuration();

create function public.archive_checklist_configuration(p_property uuid,p_kind text,p_target uuid,p_version integer)
returns text language plpgsql security definer set search_path='' as $$
declare
 latest public.checklist_property_templates;
 has_general boolean;
begin
 if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
 if p_kind='room' then
   perform pg_advisory_xact_lock(hashtextextended('rooms:'||p_property::text,0));
   update public.checklist_rooms set active=false,archived_at=now(),archived_by=auth.uid(),version=version+1
    where id=p_target and property_id=p_property and version=p_version and archived_at is null;
   if not found then raise exception 'El cuarto cambió. Actualiza la página.'; end if;
   return 'Cuarto eliminado';
 elsif p_kind='template' then
   perform pg_advisory_xact_lock(hashtextextended('template:'||p_property::text||p_target::text,0));
   select * into latest from public.checklist_property_templates where property_id=p_property
     and equipamento_id=p_target order by version desc limit 1 for update;
   if not found or latest.version is distinct from p_version or latest.archived_at is not null then
     raise exception 'La plantilla cambió. Actualiza la página.';
   end if;
   perform 1 from public.equipos where id_property=p_property and id_equipamento=p_target order by id for update;
   select exists(select from public.preguntas_equipamento where equipamento_id=p_target and activa) into has_general;
   if not has_general and exists(select from public.checklist_schedules where property_id=p_property and equipamento_id=p_target and is_active) then
     raise exception 'Desactiva la programación antes de eliminar la única plantilla.';
   end if;
   if has_general and exists(select from public.equipos e where e.id_property=p_property and e.id_equipamento=p_target
     and coalesce(e.estatus,'')<>'INACTIVO' and not exists(select from public.preguntas_equipamento q
       where q.equipamento_id=p_target and q.activa and not(q.id=any(e.checklist_excluded_question_ids)))) then
       raise exception 'Revisa las excepciones. Un activo quedaría sin preguntas aplicables.';
   end if;
   update public.checklist_property_templates set archived_at=now(),archived_by=auth.uid() where id=latest.id;
   return case when has_general then 'Plantilla eliminada. Se aplica la general.' else 'Plantilla eliminada' end;
 end if;
 raise invalid_parameter_value;
end $$;
revoke all on function public.archive_checklist_configuration(uuid,text,uuid,integer) from public,anon;
grant execute on function public.archive_checklist_configuration(uuid,text,uuid,integer) to authenticated;
notify pgrst,'reload schema';
