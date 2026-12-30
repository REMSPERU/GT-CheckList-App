-- El motor común consulta por activo. La excepción VRV pertenece al sistema,
-- incluso cuando temporalmente se queda sin condensador o sin evaporadores.
create table gema_internal.vrf_hours (
 system_id uuid primary key references gema_internal.vrf_systems(checklist_id),
 revision uuid not null references public.checklist_schedule_overrides(id) on delete cascade,
 applied_to uuid references public.equipos(id) on delete set null
);
revoke all on gema_internal.vrf_hours from public,anon,authenticated;

insert into gema_internal.vrf_hours
select g.checklist_id,o.id,g.lead_id
from gema_internal.vrf_groups g
join public.current_checklist_schedule_overrides o on o.equipo_id=g.lead_id
join public.checklist_schedules s on s.id=o.schedule_id and s.property_id=g.site
join public.equipamentos t on t.id=s.equipamento_id and t.abreviatura='VRF';

-- También cubre guardar o restablecer desde el editor común de programaciones.
create function gema_internal.vrf_track_hours() returns trigger
language plpgsql security definer set search_path='' as $$
declare p uuid; target uuid;
begin
 select s.property_id into p from public.checklist_schedules s
 join public.equipamentos t on t.id=s.equipamento_id and t.abreviatura='VRF'
 where s.id=new.schedule_id;
 if not found then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('vrf:'||p::text,0));
 select g.checklist_id into target from gema_internal.vrf_groups g
 where g.site=p and g.lead_id=new.equipo_id;
 if new.frequency is null and new.window_start is null and new.work_days is null then
   -- Si ya salió del sistema solo se está cerrando la revisión de la unidad.
   delete from gema_internal.vrf_hours where system_id=target;
 elsif target is null then
   raise exception 'Selecciona un sistema VRV completo para cambiar el horario.' using errcode='22023';
 else
   insert into gema_internal.vrf_hours values(target,new.id,new.equipo_id)
   on conflict(system_id) do update set revision=excluded.revision,applied_to=excluded.applied_to;
 end if;
 return new;
end $$;
revoke all on function gema_internal.vrf_track_hours() from public,anon,authenticated;
create trigger vrf_track_hours after insert on public.checklist_schedule_overrides
 for each row execute function gema_internal.vrf_track_hours();

create function gema_internal.vrf_apply_hours() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 h gema_internal.vrf_hours;
 r public.checklist_schedule_overrides;
 next_lead uuid;
 today date:=(clock_timestamp() at time zone 'America/Lima')::date;
begin
 select a.* into h from gema_internal.vrf_systems s
 join gema_internal.vrf_hours a on a.system_id=s.checklist_id
 where s.site=coalesce(new.site,old.site) and s.num=coalesce(new.num,old.num)
 for update of a;
 if not found then return null; end if;
 select g.lead_id into next_lead from gema_internal.vrf_groups g where g.checklist_id=h.system_id;
 if next_lead is not distinct from h.applied_to then return null; end if;
 select * into strict r from public.checklist_schedule_overrides where id=h.revision;

 -- Solo nuevas versiones. Los cierres y las respuestas anteriores no se editan.
 if h.applied_to is not null then
   update gema_internal.vrf_hours set applied_to=null where system_id=h.system_id;
   insert into public.checklist_schedule_overrides(schedule_id,equipo_id,effective_from,updated_by)
   values(r.schedule_id,h.applied_to,today,auth.uid());
 end if;
 if next_lead is not null then
   insert into public.checklist_schedule_overrides(schedule_id,equipo_id,frequency,
     window_start,window_end,work_days,effective_from,frequency_anchor,updated_by)
   values(r.schedule_id,next_lead,r.frequency,r.window_start,r.window_end,
     r.work_days,today,r.frequency_anchor,auth.uid());
 end if;
 return null;
end $$;
revoke all on function gema_internal.vrf_apply_hours() from public,anon,authenticated;
-- El inventario mueve una unidad mediante desvinculación e inserción.
create trigger vrf_apply_hours after insert or delete on gema_internal.vrf_links
 for each row execute function gema_internal.vrf_apply_hours();
create trigger vrf_apply_hours after update of principal,removed on gema_internal.vrf_systems
 for each row execute function gema_internal.vrf_apply_hours();

-- Las vistas de programación y cierre ya reemplazaron las lecturas provisionales.
drop function if exists public.gema_vrf_targets(uuid);
drop function if exists public.gema_vrf_report(uuid,date);
notify pgrst,'reload schema';
