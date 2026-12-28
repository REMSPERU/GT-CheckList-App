-- Operación puntual solo para la copia verificada. Ejecutar dentro de una transacción.
lock table public.equipos, public.equipos_historial in share row exclusive mode;
create temporary table pairs on commit drop as
with x as (select e.*,(select old_data->>'codigo' from equipos_historial h where h.equipo_id=e.id and old_data->>'codigo' not like 'ARCH-%' order by changed_at desc limit 1) orig from equipos e where e.codigo like 'ARCH-%')
select x.id as src, a.id as dest, x.orig
from x join public.equipos a on a.id_property=x.id_property and a.codigo=x.orig
where x.estatus='INACTIVO' and upper(a.estatus) not in ('INACTIVO','DADO DE BAJA')
and row(x.id_equipamento,x.ubicacion,x.detalle_ubicacion,x.equipment_detail::jsonb,x.config,x.checklist_parent_id,x.checklist_excluded_question_ids)
is not distinct from row(a.id_equipamento,a.ubicacion,a.detalle_ubicacion,a.equipment_detail::jsonb,a.config,a.checklist_parent_id,a.checklist_excluded_question_ids);
alter table pairs add primary key(src);
create temporary table original_inventory on commit drop as select id,md5(to_jsonb(e)::text) digest from public.equipos e where not exists(select from pairs where src=e.id);
create temporary table original_history on commit drop as select id,md5(to_jsonb(h)::text) digest from public.equipos_historial h;
do $$
declare ref text; linked boolean;
begin
 if (select count(*) from pairs)<>137 or (select count(distinct dest) from pairs)<>74
 or (select count(*) from public.equipos where codigo like 'ARCH-%')<>137
 or (select count(*) from public.equipos_historial join pairs on equipo_id=src)<>548 then
 raise exception 'La copia no coincide con la auditoría'; end if;
 foreach ref in array array['checklist_response.equipo_id','checklist_qr_reports.asset_id','checklist_room_visits.asset_id','checklist_schedules.equipo_id','checklist_schedule_overrides.equipo_id','extraordinary_checklist_assignments.asset_id','mantenimientos.id_equipo','provider_equipment_findings.asset_id','equipos_tablero.id_equipo','equipos.checklist_parent_id','checklist_weighted_assets.asset_id','compliance_slots.asset_id','operability_inventory.asset_id','operability_shares.asset_id'] loop
 execute format('select exists(select from public.%I t join pairs p on t.%I::text=p.src::text)',split_part(ref,'.',1),split_part(ref,'.',2)) into linked;
 if linked then raise exception 'Dependencias en %',ref; end if;
 end loop;
 if exists(select from public.checklist_rooms r join pairs p on r.asset_ids::text like '%'||p.src::text||'%') then raise exception 'Referencia en cuartos'; end if;
end $$;
-- Conservar las marcas de tiempo originales, sin crear falsas ediciones.
alter table public.equipos_historial disable trigger trg_touch_equipos_historial_updated_at;
with shifted as (
 select h.id,p.dest,row_number() over(partition by p.dest order by h.changed_at,h.id)
 + (select max(t.version) from public.equipos_historial t where t.equipo_id=p.dest) as v
 from public.equipos_historial h join pairs p on h.equipo_id=p.src
)
update public.equipos_historial h set source_equipo_id=h.equipo_id,source_version=h.version,equipo_id=s.dest,version=s.v from shifted s where h.id=s.id;
alter table public.equipos_historial enable trigger trg_touch_equipos_historial_updated_at;
delete from public.equipos e using pairs p where e.id=p.src;
do $$
begin
 if exists (select from original_inventory i full join public.equipos e using(id) where i.digest is distinct from md5(to_jsonb(e)::text))
 or exists (select from original_history i full join public.equipos_historial h using(id)
 where i.digest is distinct from md5((case when h.source_equipo_id is null then to_jsonb(h) else to_jsonb(h)||jsonb_build_object('equipo_id',h.source_equipo_id,'version',h.source_version,'source_equipo_id',null,'source_version',null) end)::text))
 or (select count(*) from public.equipos_historial h join pairs p on p.src=h.source_equipo_id and p.dest=h.equipo_id)<>548 then
 raise exception 'Verificación de integridad fallida'; end if;
end $$;
