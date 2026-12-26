begin;

create or replace function public.manage_extraordinary_inspection(
  p_id uuid, p_property uuid, p_asset uuid, p_technician uuid, p_reason text,
  p_start date, p_end date, p_delete boolean default false
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  previous public.extraordinary_checklist_assignments%rowtype;
  today date := (now() at time zone 'America/Lima')::date;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise exception 'Se requiere un superadministrador' using errcode = '42501';
  end if;
  if p_id is not null then
    select a.* into previous from public.extraordinary_checklist_assignments a
      join public.equipos e on e.id = a.asset_id
      where a.id = p_id and e.id_property = p_property for update of a;
    if not found or exists (select from public.checklist_response where extraordinary_assignment_id = p_id) then
      raise exception 'La inspección ya no está disponible para cambios.';
    end if;
    if p_delete then
      delete from public.extraordinary_checklist_assignments where id = p_id;
      return p_id;
    end if;
  elsif p_delete then
    raise exception 'Selecciona una inspección.';
  end if;
  if not exists (select from public.equipos e
      join public.properties p on p.id=e.id_property and p.is_active
      join public.users u on u.id=p_technician and u.is_active and u.role='TECNICO'
      where e.id=p_asset and e.estatus is distinct from 'INACTIVO'
        and e.id_equipamento is not null and e.id_property=p_property
        and public.can_read_property(e.id_property,u.id)) then
    raise exception 'Revisa el activo y el técnico del inmueble.';
  end if;
  if p_id is null then
    return public.assign_extraordinary_checklist(p_asset,p_technician,p_reason,p_start,p_end);
  end if;
  if p_end < today or (p_start < today and p_start <> previous.start_date) then
    raise exception 'Revisa las fechas de la inspección.';
  end if;
  update public.extraordinary_checklist_assignments
    set asset_id=p_asset, technician_id=p_technician, reason=btrim(p_reason),
        start_date=p_start, end_date=p_end where id=p_id;
  return p_id;
end;
$$;
revoke all on function public.manage_extraordinary_inspection(uuid,uuid,uuid,uuid,text,date,date,boolean) from public,anon;
grant execute on function public.manage_extraordinary_inspection(uuid,uuid,uuid,uuid,text,date,date,boolean) to authenticated;

-- Revalidate the assignment under lock if a response races an edit.
create or replace function public.lock_extraordinary_inspection()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.extraordinary_checklist_assignments a
    where a.id=new.extraordinary_assignment_id and a.asset_id=new.equipo_id
      and a.technician_id=new.user_created and a.start_date=new.period_start
      and a.end_date=new.period_end for share;
  if not found then raise exception 'La asignación cambió. Actualiza las inspecciones.'; end if;
  return new;
end;
$$;
revoke all on function public.lock_extraordinary_inspection() from public,anon,authenticated;
create trigger trg_lock_extraordinary_inspection before insert on public.checklist_response
for each row when (new.extraordinary_assignment_id is not null)
execute function public.lock_extraordinary_inspection();
notify pgrst, 'reload schema';
commit;
