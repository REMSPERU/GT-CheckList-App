-- Only the known inventory of Leuro. An unmatched installation stays untouched.
do $$
declare
 building uuid;
 grp record;
 members uuid[];
 system_ref uuid;
begin
 select id into building from public.properties where upper(btrim(name))='CENTRO EMPRESARIAL LEURO' and is_active;
 if building is null then return; end if;
 if (select count(*) from public.properties where upper(btrim(name))='CENTRO EMPRESARIAL LEURO' and is_active)<>1 then
  raise exception 'Hay más de un Leuro activo.';
 end if;
 for grp in select * from (values
  ('Ascensores 001–005',1,5,'LEU-ASC-','15-2',true),
  ('Ascensores 006–010',6,10,'LEU-ASC-','15-2',true),
  ('Ascensor 011',11,11,'LEU-ASC-','15-2',true),
  ('Ascensor 012',12,12,'LEU-ASC-','15-2',true),
  ('Chillers 001–004',1,4,'LEU-CHAG-','01-2',false)
 ) x(label,lo,hi,prefix,source,enabled) loop
   select array_agg(e.id order by e.codigo),t.id_sistema into strict members,system_ref
   from generate_series(grp.lo,grp.hi) n
   join public.equipos e on e.codigo=grp.prefix||lpad(n::text,3,'0') and e.id_property=building
   join public.equipamentos t on t.id=e.id_equipamento
   where e.estatus is distinct from 'INACTIVO' and e.checklist_parent_id is null
   group by t.id_sistema having count(*)=grp.hi-grp.lo+1 and count(distinct e.codigo)=count(*);
   if not exists(select from public.checklist_room_templates where system_id=system_ref and source_key=grp.source and edition='2026-12-10')
   then raise exception 'Revisar sistema de %',grp.label; end if;
   insert into public.checklist_rooms(property_id,name,system_id,asset_ids,source_key,edition,frequency,active)
   values (building,'Cuarto de máquinas · '||grp.label,system_ref,members,grp.source,'2026-12-10','DIARIA',grp.enabled);
 end loop;
 -- Retire the old single task. Preserve the asset and all historical references.
 update public.checklist_schedules cs set is_active=false where property_id=building and is_active
   and exists(select from public.equipos e where e.id_property=building and e.codigo='LEU-CMA-ASC-001'
     and e.id_equipamento=cs.equipamento_id)
   and not exists(select from public.equipos e where e.id_property=building and e.id_equipamento=cs.equipamento_id
     and e.estatus is distinct from 'INACTIVO' and e.codigo is distinct from 'LEU-CMA-ASC-001');
 update public.equipos set estatus='INACTIVO' where id_property=building and codigo='LEU-CMA-ASC-001'
   and id_equipamento in (select id from public.equipamentos where nombre ilike 'Cuarto de m%quinas de ascensores');
end $$;
