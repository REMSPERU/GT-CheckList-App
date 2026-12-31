-- Extend the versioned VRV write while retaining its authorization and locks.
create or replace function gema_internal.vrf_edit_detail(original jsonb, patch jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  k text; v jsonb; updated jsonb:=original;
begin
  if jsonb_typeof(patch) is distinct from 'object' then raise exception 'Ficha inválida.'; end if;
  for k,v in select * from jsonb_each(patch) loop
    if k not in ('marca','modelo','serie','anio_operacion','ano_operacion','voltaje','capacidad','capacidad_enfriamiento',
      'unidad_enfriamiento','refrigerante','tipo_refrigerante','cantidad_compresor','caudal_aire','formato_interior')
      or (k='cantidad_compresor' and original->>'tipo'<>'condensador')
      or (k in ('caudal_aire','formato_interior') and original->>'tipo'<>'evaporador_interior')
    then raise exception 'Campo incompatible con la unidad VRV/VRF.'; end if;
    if v='null'::jsonb then updated:=updated-k; continue; end if;
    if k in ('anio_operacion','ano_operacion','voltaje','capacidad','capacidad_enfriamiento','cantidad_compresor','caudal_aire') then
      if jsonb_typeof(v)<>'number' or v::numeric<0
        or (k='cantidad_compresor' and v::text !~ '^[1-9][0-9]*$')
        or (k in ('anio_operacion','ano_operacion') and (v::text !~ '^[0-9]{4}$' or v::numeric not between 1900 and extract(year from now() at time zone 'America/Lima')))
      then raise exception 'Valor numérico inválido en la ficha VRV/VRF.'; end if;
    elsif jsonb_typeof(v)<>'string' or length(trim(patch->>k)) not between 1 and 200
      or (k='serie' and length(patch->>k)>100)
      or (k='formato_interior' and patch->>k not in ('Cassette','Ducto','Pared','Piso techo','Otro'))
    then raise exception 'Revisa los datos de la unidad.'; end if;
    updated:=jsonb_set(updated,array[k],v);
  end loop;
  if patch ?| array['capacidad','capacidad_enfriamiento','unidad_enfriamiento'] then
    if coalesce(updated->>'capacidad',updated->>'capacidad_enfriamiento') is null then
      if updated->>'unidad_enfriamiento' is not null then raise exception 'Falta la capacidad.'; end if;
    elsif coalesce(updated->>'unidad_enfriamiento','') not in ('BTU/h','TR','kW') then
      raise exception 'Indica la unidad de capacidad.';
    end if;
  end if;
  return updated;
end $$;
revoke all on function gema_internal.vrf_edit_detail(jsonb,jsonb) from public,anon,authenticated;

do $migration$
declare
  snapshot text:=pg_get_functiondef('gema_internal.vrf_state(uuid)'::regprocedure);
  writer text:=pg_get_functiondef('public.gema_vrf(uuid,jsonb)'::regprocedure);
  read_slot text:=$slot$e.equipment_detail->>'tipo' kind$slot$;
  write_slot text:='select num into prev from gema_internal.vrf_links where asset=uid;';
begin
  if strpos(snapshot,read_slot)=0 or strpos(writer,write_slot)=0 then
    raise exception 'Revisar la versión de las funciones VRV/VRF.';
  end if;
  if strpos(snapshot,'e.equipment_detail technical,')=0 then
    execute replace(snapshot,read_slot,'e.equipment_detail technical,'||read_slot);
  end if;
  if strpos(writer,'Revisa marca, modelo, refrigerante y serie.')=0 then
    if strpos(writer,'zone:=nullif(trim(item->>''zone''),'''');')=0 then
      raise exception 'Revisar validación de nuevos activos VRV/VRF.';
    end if;
    writer:=replace(writer,$part$zone:=nullif(trim(item->>'zone'),'');$part$,$part$zone:=nullif(trim(item->>'zone'),'');
       if exists (
         select from (values(coalesce(tech->'marca',item->'brand')), (coalesce(tech->'modelo',item->'model')),
           (tech->'refrigerante'),(tech->'serie')) as fields(val)
         where jsonb_typeof(val) not in ('string','null') or length(trim(val#>>'{}'))>200
       ) then raise exception 'Revisa marca, modelo, refrigerante y serie.'; end if;
$part$);
  end if;
  if strpos(writer,'gema_internal.vrf_edit_detail')=0 then
    writer:=replace(writer,write_slot,write_slot||$edit$
     if item ? 'changes' then
       if item->>'id' like 'local%' or n is null or prev is distinct from n then
         raise exception 'Edita la ficha de una unidad ya asignada al sistema.';
       end if;
       select gema_internal.vrf_edit_detail(equipment_detail,item->'changes') into tech
         from public.equipos where id=uid;
       update public.equipos set equipment_detail=tech,updated_by=who
         where id=uid and equipment_detail is distinct from tech;
       if found then
         insert into gema_internal.vrf_events(site,num,asset,actor,description)
           values(p,n,uid,who,'Edición de ficha · '||assetcode);
       end if;
     end if;
$edit$);
  end if;
  execute writer;
end $migration$;
