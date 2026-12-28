-- Mantener el flujo transaccional de movimientos y los permisos de los demás roles.
alter policy gema_equipos_create on public.equipos with check (
  public.get_user_role() in ('SUPERVISOR','SUPERADMIN') or (
    public.get_user_role()='AUDITOR'
    and public.can_read_property(id_property)
    and exists(select from public.properties p where p.id=id_property and p.is_active)
    and estatus='ACTIVO' and config is false and checklist_parent_id is null
    and cardinality(checklist_excluded_question_ids)=0
    and created_by=auth.uid() and (updated_by is null or updated_by=auth.uid())
  )
);

-- Solo el movimiento auditado puede cambiar el estado. Nunca se permite trasladar.
create or replace function public.guard_gema_asset_lifecycle()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.get_user_role()='AUDITOR' and (
    new.id_property is distinct from old.id_property or new.id is distinct from old.id
    or (new.estatus is distinct from old.estatus and not (
      current_user='postgres' and coalesce(current_setting('gema.movement',true),'')<>''
      and new.estatus is not distinct from 'INACTIVO'
    ))
  ) then
    raise exception 'Usa la baja de activos. No se permiten traslados.' using errcode='42501';
  end if;
  return new;
end;
$$;

create or replace function gema_internal.move_assets(cmd jsonb, responsible uuid, plan uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 auditor boolean;
 op text:=cmd->>'action'; motive text:=btrim(cmd->>'reason'); notes text:=nullif(btrim(cmd->>'note'),'');
 stop_work boolean:=coalesce((cmd->>'cancelMaintenance')::boolean,false);
 today date:=(clock_timestamp() at time zone 'America/Lima')::date;
 day date:=(cmd->>'date')::date;
 ref uuid:=(cmd->>'group')::uuid;
 affected uuid[]; item jsonb; eq public.equipos; prev gema_internal.last_movement;
 successor uuid; r jsonb; stamp timestamptz; retiring boolean:=op in ('Baja','Baja programada');
begin
 perform pg_advisory_xact_lock(hashtextextended('gema.asset.movements',0));
 select role='AUDITOR' into auditor from public.users
 where id=responsible and is_active and role in ('SUPERADMIN','AUDITOR') for share;
 if not found or (auditor and (
     responsible is distinct from auth.uid() or op is distinct from 'Baja'
     or plan is not null or stop_work
     or exists(select from jsonb_array_elements(cmd->'items') x
               where x->'replacement' is not null and x->'replacement'<>'null'::jsonb)
 )) then
   raise exception 'Movimiento no autorizado.' using errcode='42501';
 end if;
 if (cmd->>'file' is null)<>(cmd->>'filename' is null) or
   (cmd->>'filename' is not null and (length(cmd->>'filename')>255 or cmd->>'filename' !~* '[.](pdf|jpe?g|png|webp)$')) then
   raise exception 'Evidencia no válida.';
 end if;
 if op is null or op not in ('Baja','Baja programada','Reactivación','Cancelación')
   or day is null or (plan is null and case when op='Baja programada' then day<=today else day<>today end)
   or (plan is not null and (op<>'Baja' or day>today)) then
   raise exception 'Revisa la acción y la fecha efectiva.';
 end if;
 if (retiring and motive not in ('Fin de vida útil','Reemplazo','Daño irreparable','Retiro definitivo','Registro duplicado','Otro'))
   or (op='Reactivación' and motive not in ('Retorno al servicio','Corrección de registro','Otro'))
   or (op='Cancelación' and motive not in ('Cambio de fecha','Se mantiene en uso','Otro'))
   or coalesce(motive,'')='' or length(motive)>120 or length(notes)>4000 or
    ((motive='Otro' or stop_work) and notes is null) or (stop_work and not retiring) then
   raise exception 'Revisa el motivo y la justificación.';
 end if;
 select array_agg((x->>'id')::uuid) into affected from jsonb_array_elements(cmd->'items') x;
 if coalesce(cardinality(affected),0)=0 or cardinality(affected)<>(select count(distinct v) from unnest(affected) v) then
   raise exception 'Selecciona activos sin repetir.';
 end if;
 perform 1 from public.equipos where id=any(affected) order by id for update;
 -- Revalidar cada inmueble después de bloquear los activos, incluidos subcomponentes.
 if auditor then
   perform 1 from public.user_properties up
     where up.user_id=responsible and up.property_id in
       (select e.id_property from public.equipos e where e.id=any(affected))
     order by up.property_id for share;
   if exists(select from unnest(affected) a(id)
     left join public.equipos e on e.id=a.id
     left join public.properties p on p.id=e.id_property and p.is_active
     where p.id is null or not public.has_audit_property_assignment(p.id,responsible))
   then raise exception 'Revisa los inmuebles asignados.' using errcode='42501'; end if;
 end if;
 stamp:=case when plan is null then clock_timestamp() else day::timestamp at time zone 'America/Lima' end;
 insert into gema_internal.asset_batches(id,actor,kind,effective,reason,note,cancel_work,filename,attachment,planned_by)
 values(ref,responsible,op,day,motive,notes,stop_work,cmd->>'filename',decode(cmd->>'file','base64'),plan);
 -- Una baja conjunta no puede dejar hijos vigentes ni incorporar hijos no revisados.
 if exists(select from public.equipos c
   left join gema_internal.last_movement cm on cm.asset=c.id
   left join gema_internal.last_movement pm on pm.asset=c.checklist_parent_id
   where c.checklist_parent_id=any(affected) and not c.id=any(affected)
   and ((retiring and not gema_internal.retired(c.estatus))
        or (not retiring and cm.batch=pm.batch))) then
   raise exception 'Cambió la selección de subcomponentes. Revisa el grupo completo.';
 end if;
 for item in select value from jsonb_array_elements(cmd->'items') loop
   select e.* into eq from public.equipos e join public.properties p on p.id=e.id_property and p.is_active
     where e.id=(item->>'id')::uuid;
   if not found then raise exception 'El activo o el inmueble ya no está disponible.';end if;
   select * into prev from gema_internal.last_movement where asset=eq.id;
   if prev.batch is distinct from (item->>'previous')::uuid or
     (plan is null and item ? 'version' and eq.updated_at is distinct from (item->>'version')::timestamptz)
     or (op='Reactivación')<>gema_internal.retired(eq.estatus)
     or (op='Cancelación' or plan is not null)<>coalesce(prev.kind='Baja programada',false)
     or (plan is not null and (prev.batch<>plan or eq.id_property<>prev.site or eq.checklist_parent_id is distinct from prev.parent))
     then raise exception 'El estado de % cambió. Actualiza el inventario.',eq.codigo;end if;
   if op='Reactivación' and gema_internal.inventory_key(eq.codigo) is null then
     raise exception 'Asigna un código al activo antes de reactivarlo.';
   end if;
   if op='Reactivación' and exists(select from gema_internal.inventory_codes where code=gema_internal.inventory_key(eq.codigo) and uses>1) then
     raise exception 'Código ocupado: %',eq.codigo;
   end if;
   if eq.checklist_parent_id is not null and not eq.checklist_parent_id=any(affected) and exists(
     select from public.equipos p left join gema_internal.last_movement pm on pm.asset=p.id
     where p.id=eq.checklist_parent_id and (gema_internal.retired(p.estatus) or
        (pm.kind='Baja programada' and (pm.batch=prev.batch or op='Reactivación' or op='Baja programada')))) then
     raise exception 'Incluye el activo principal de %.',eq.codigo;
   end if;
   if retiring and exists(select from gema_internal.last_movement where replacement=eq.id and kind='Baja programada') then
     raise exception '% es el reemplazo de una baja programada.',eq.codigo;
   end if;
   successor:=null;
   r:=item->'replacement';
   if r is not null and r<>'null'::jsonb then
     if not retiring or motive in ('Otro','Registro duplicado') then raise exception 'Reemplazo no permitido.';end if;
     if r->>'id' like 'new:%' then
       insert into public.equipos(id_property,id_equipamento,codigo,ubicacion,detalle_ubicacion,estatus,created_by,updated_by,checklist_parent_id)
       values(eq.id_property,eq.id_equipamento,upper(btrim(r->>'code')),r->>'floor',r->>'detail','ACTIVO',responsible,responsible,
        case when not eq.checklist_parent_id=any(affected) then eq.checklist_parent_id end)
       returning id into successor;
     else
       select e.id into successor from public.equipos e left join gema_internal.last_movement m on m.asset=e.id
       where e.id=(r->>'id')::uuid and not e.id=any(affected) and e.id_property=eq.id_property
       and e.id is distinct from eq.checklist_parent_id and (e.checklist_parent_id is null or e.checklist_parent_id=eq.checklist_parent_id)
       and not gema_internal.retired(e.estatus) and m.kind is distinct from 'Baja programada' for update of e;
     end if;
     if successor is null or exists(select from gema_internal.last_movement where replacement=successor and kind in ('Baja','Baja programada') and batch is distinct from plan)
       then raise exception 'El reemplazo de % no está disponible.',eq.codigo;end if;
   end if;
   insert into gema_internal.asset_events(batch,asset,original_status,replacement,site,parent,effective_at)
     values(ref,eq.id,case when op='Reactivación' then case when prev.kind='Baja' then prev.original_status else 'ACTIVO' end else eq.estatus end,
            successor,eq.id_property,eq.checklist_parent_id,stamp);
 end loop;
 if op in ('Baja','Reactivación') then
   perform set_config('gema.movement',ref::text,true);
   update public.equipos e set estatus=case when op='Baja' then 'INACTIVO' else m.original_status end,updated_by=responsible
     from gema_internal.asset_events m where m.batch=ref and m.asset=e.id;
   update gema_internal.asset_events m set history_version=(select max(h.version) from public.equipos_historial h where h.equipo_id=m.asset) where batch=ref;
   perform set_config('gema.movement','',true);
 end if;
 if op='Baja' then
   update public.extraordinary_checklist_assignments x set cancelled_by_retirement=ref
    where x.asset_id=any(affected) and x.cancelled_by_retirement is null and x.end_date>=day
     and not exists(select from public.checklist_response where extraordinary_assignment_id=x.id);
   if stop_work then
     update public.mantenimientos set estatus='CANCELADO',cancelled_by_retirement=ref,updated_at=now()
      where id_equipo=any(affected) and estatus not in ('FINALIZADO','CANCELADO','ANULADO');
   end if;
 end if;
 return ref;
end $$;
