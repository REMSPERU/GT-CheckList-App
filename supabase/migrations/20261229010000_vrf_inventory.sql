-- VRV es una agrupación de inventario independiente del árbol de checklists.
create table gema_internal.vrf_systems (
 site uuid references public.properties(id), num integer check(num > 0),
 name text not null check(length(trim(name)) between 1 and 52),
 removed boolean not null default false, primary key(site,num)
);
create unique index vrf_names on gema_internal.vrf_systems(site,lower(trim(name))) where not removed;
create table gema_internal.vrf_links (
 asset uuid primary key references public.equipos(id), site uuid not null, num integer not null,
 foreign key(site,num) references gema_internal.vrf_systems(site,num)
);
create index vrf_members on gema_internal.vrf_links(site,num);
create table gema_internal.vrf_events (
 seq bigint generated always as identity primary key, site uuid not null, num integer not null,
 asset uuid, actor uuid not null, stamp timestamptz not null default clock_timestamp(),
 origin text, description text not null, foreign key(site,num) references gema_internal.vrf_systems(site,num)
);
create index vrf_log on gema_internal.vrf_events(site,seq desc);
create index vrf_asset_log on gema_internal.vrf_events(asset,seq desc) where asset is not null;
revoke all on gema_internal.vrf_systems,gema_internal.vrf_links,gema_internal.vrf_events from public,anon,authenticated;

-- La numeración identifica la unidad en el inmueble, nunca reemplaza su QR.
-- Conservarla al mover, desvincular, dar de baja o reactivar. No reciclar números.
create table gema_internal.vrf_numbers (
 site uuid references public.properties(id), kind text not null,
 asset uuid references public.equipos(id), ordinal integer not null check(ordinal>0),
 primary key(site,kind,asset), unique(site,kind,ordinal)
);
revoke all on gema_internal.vrf_numbers from public,anon,authenticated;
insert into gema_internal.vrf_numbers(site,kind,asset,ordinal)
 select l.site,e.equipment_detail->>'tipo',l.asset,
   row_number() over(partition by l.site,e.equipment_detail->>'tipo' order by e.codigo,e.id)
 from gema_internal.vrf_links l join public.equipos e on e.id=l.asset;
create function gema_internal.vrf_number_unit() returns trigger
language plpgsql security definer set search_path='' as $$
declare unit_kind text;
begin
 select e.equipment_detail->>'tipo' into unit_kind from public.equipos e
 join public.equipamentos t on t.id=e.id_equipamento and t.abreviatura='VRF'
 where e.id=new.asset and e.id_property=new.site and not gema_internal.retired(e.estatus)
 and nullif(trim(e.codigo),'') is not null and e.checklist_parent_id is null;
 if unit_kind is null or unit_kind not in ('condensador','evaporador_interior') then
   raise exception 'Revisa el tipo, el inmueble y el código de la unidad.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('vrf:'||new.site::text,0));
 insert into gema_internal.vrf_numbers(site,kind,asset,ordinal)
 select new.site,unit_kind,new.asset,coalesce(max(ordinal),0)+1 from gema_internal.vrf_numbers
 where site=new.site and kind=unit_kind on conflict(site,kind,asset) do nothing;
 return new;
end $$;
revoke all on function gema_internal.vrf_number_unit() from public,anon,authenticated;
create trigger vrf_number_unit after insert or update of asset,site on gema_internal.vrf_links
 for each row execute function gema_internal.vrf_number_unit();

-- Cierra la relación al ejecutar la baja, no al programarla. No reasigna al reactivar.
create or replace function gema_internal.vrf_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare l gema_internal.vrf_links; who uuid;
begin
 select * into l from gema_internal.vrf_links where asset=old.id for update;
 if not found then return new; end if;
 if gema_internal.retired(new.estatus) then
   select actor into who from gema_internal.asset_batches where id=nullif(current_setting('gema.movement',true),'')::uuid;
   insert into gema_internal.vrf_events(site,num,asset,actor,description)
   select l.site,l.num,l.asset,coalesce(who,auth.uid(),new.updated_by),'Baja de '||old.codigo||' · '||name
   from gema_internal.vrf_systems where site=l.site and num=l.num;
   delete from gema_internal.vrf_links where asset=old.id;
 elsif new.id_property is distinct from old.id_property or new.id_equipamento is distinct from old.id_equipamento
 or new.equipment_detail->>'tipo' is distinct from old.equipment_detail->>'tipo' then
   raise exception 'Desvincula el activo de su sistema VRV antes de cambiar el inmueble o el tipo.';
 end if;
 return new;
end $$;
create trigger vrf_guard after update of estatus,id_property,id_equipamento,equipment_detail on public.equipos
 for each row execute function gema_internal.vrf_guard();

create or replace function gema_internal.vrf_state(p uuid) returns jsonb language sql stable set search_path='' as $$
 with u as (
 select e.id,numbering.ordinal,e.codigo code,coalesce(codes.uses>1,false) as duplicate,e.ubicacion place,e.detalle_ubicacion detail,extract(epoch from e.updated_at) version,
 e.equipment_detail->>'marca' brand,e.equipment_detail->>'modelo' model,
 e.equipment_detail->>'voltaje' voltage,e.equipment_detail->>'refrigerante' gas,
 e.equipment_detail->>'tipo' kind,coalesce(l.num::text,'') sys,
 case when l.num is null and not s.removed then s.num::text end suggestion
 from public.equipos e join public.equipamentos t on e.id_equipamento=t.id and t.abreviatura='VRF'
 left join gema_internal.vrf_links l on l.asset=e.id
 left join gema_internal.inventory_codes codes on codes.code=gema_internal.inventory_key(e.codigo)
 left join gema_internal.vrf_numbers numbering on numbering.asset=e.id and numbering.site=p and numbering.kind=e.equipment_detail->>'tipo'
 left join lateral (
   select v.num from gema_internal.asset_events m join gema_internal.asset_batches b on b.id=m.batch
   join public.equipos prior on prior.id=m.asset and prior.equipment_detail->>'tipo'=e.equipment_detail->>'tipo'
   join gema_internal.vrf_events v on v.asset=m.asset and v.site=p and v.description like 'Baja de %'
   where m.replacement=e.id and b.kind='Baja'
   and not exists(select from gema_internal.asset_events later where later.asset=m.asset and later.seq>m.seq)
   and not exists(select from gema_internal.vrf_events newer where newer.asset=e.id and newer.seq>v.seq)
   order by v.seq desc limit 1
 ) h on true left join gema_internal.vrf_systems s on s.site=p and s.num=h.num
 where e.id_property=p and not gema_internal.retired(e.estatus)
 )
 select jsonb_build_object(
 'units',coalesce((select jsonb_agg(u order by code,id) from u),'[]'),
 'systems',coalesce((select jsonb_agg(jsonb_build_object('id',num::text,'name',name) order by num) from gema_internal.vrf_systems where site=p and not removed),'[]'),
 'next',coalesce((select max(num)+1 from gema_internal.vrf_systems where site=p),1),
 -- Incluye bajas y unidades sin asignar. Los sistemas tienen su propia secuencia.
 'serials',(select jsonb_build_object(
   'COND',coalesce(max((substring(upper(trim(e.codigo)) from '-VRV-COND-([0-9]{3,9})$'))::int),0)+1,
   'EVA',coalesce(max((substring(upper(trim(e.codigo)) from '-VRV-EVA-([0-9]{3,9})$'))::int),0)+1)
   from public.equipos e where e.id_property=p),
 'rev',coalesce((select max(seq) from gema_internal.vrf_events where site=p),0))
$$;

create or replace function public.gema_vrf(p uuid default null,cmd jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 who uuid:=auth.uid(); r text:=public.get_user_role()::text; prefix text; typ uuid;
 snap jsonb; item jsonb; n integer; uid uuid; nm text; oldname text; assetcode text;
 prev integer; sysname text; counter integer; loc text; removing boolean;
 tech jsonb; zone text;
begin
 if coalesce(r,'') not in ('SUPERADMIN','SUPERVISOR','AUDITOR')
    or not public.gema_web_session_is_active(who,auth.jwt()->>'session_id')
    or not exists(select from auth.users where id=who and deleted_at is null and (banned_until is null or banned_until<=now())) then raise exception 'Acceso restringido.' using errcode='42501'; end if;
 if p is null and cmd is null then
   return coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'code',pr.code) order by name) from public.properties pr
   where is_active and public.can_read_property(id,who)),'[]');
 end if;
 select upper(trim(pr.code)) into prefix from public.properties pr where id=p and is_active and public.can_read_property(p,who);
 if not found then raise exception 'Inmueble no disponible.'; end if;
 if cmd is not null then
   perform 1 from public.properties where id=p and is_active for share;
   if not found then raise exception 'Inmueble no disponible.'; end if;
   if r not in ('SUPERADMIN','SUPERVISOR') then raise exception 'Sin permisos para modificar sistemas.'; end if;
   perform pg_advisory_xact_lock(hashtextextended('vrf:'||p::text,0));
   select id into strict typ from public.equipamentos where abreviatura='VRF';
   perform 1 from public.equipos where id_property=p and id_equipamento=typ order by id for update;
   snap:=gema_internal.vrf_state(p);
   if cmd->>'version' is distinct from md5(snap::text) then raise exception 'El inventario cambió. Actualiza antes de guardar.'; end if;
   if jsonb_array_length(cmd->'units') > 500 or jsonb_array_length(cmd->'systems') > 100 then raise exception 'Divide la operación en grupos más pequeños.'; end if;
   counter:=(snap->>'next')::int;
   for item in select value from jsonb_array_elements(cmd->'systems') loop
     n:=(item->>'id')::int; nm:=trim(item->>'name'); removing:=coalesce((item->>'removed')::boolean,false);
     select name into oldname from gema_internal.vrf_systems where site=p and num=n and not removed;
     if removing then
       if r<>'SUPERADMIN' or oldname is null then raise exception 'Solo un superadministrador puede eliminar sistemas vigentes.'; end if;
       insert into gema_internal.vrf_events(site,num,asset,actor,description)
        select p,n,l.asset,who,'Desvinculación de '||e.codigo||' · '||oldname from gema_internal.vrf_links l join public.equipos e on e.id=l.asset where l.site=p and l.num=n;
       delete from gema_internal.vrf_links where site=p and num=n;
       update gema_internal.vrf_systems set removed=true where site=p and num=n;
     elsif oldname is null then
       if n<>counter then raise exception 'Número de sistema inválido.'; end if;
       insert into gema_internal.vrf_systems values(p,n,nm,false);
       counter:=counter+1;
     else
       update gema_internal.vrf_systems set name=nm where site=p and num=n;
     end if;
     insert into gema_internal.vrf_events(site,num,actor,description) values(p,n,who,
       case when removing then 'Sistema eliminado · '||oldname when oldname is null then 'Nuevo sistema · '||nm else oldname||' → '||nm end);
   end loop;
   if exists(select from jsonb_array_elements(cmd->'units') x group by x->>'id' having count(*)>1) then raise exception 'Hay activos repetidos.'; end if;
   for item in select value from jsonb_array_elements(cmd->'units') loop
     n:=nullif(item->>'sys','')::int;
     select name into sysname from gema_internal.vrf_systems where site=p and num=n and not removed;
     if n is not null and sysname is null then raise exception 'Sistema no disponible.'; end if;
     if item->>'id' like 'local%' then
       assetcode:=item->>'code'; loc:=trim(item->>'place');
       if n is null or coalesce(loc,'')='' or length(loc)>100 or coalesce(prefix,'')='' or assetcode is null
        or left(assetcode,length(prefix)+1)<>prefix||'-'
        or substring(assetcode from length(prefix)+2) !~ (case when item->>'out'='true'
          then '^VRV-COND-[0-9]{3,9}$' else '^VRV-EVA-[0-9]{3,9}$' end)
        or substring(assetcode from '-([0-9]{3,9})$')::int < (snap->'serials'->>(case when item->>'out'='true' then 'COND' else 'EVA' end))::int
        or length(assetcode)>50 or jsonb_typeof(item->'out') is distinct from 'boolean'
        then raise exception 'Revisa el código, tipo y ubicación del nuevo activo.'; end if;
       tech:=coalesce(item->'technical','{}'::jsonb);
       zone:=nullif(trim(item->>'zone'),'');
       if jsonb_typeof(tech)<>'object' or length(zone)>200 or length(trim(tech->>'serie'))>100
          or (tech ? 'anio_operacion' and (jsonb_typeof(tech->'anio_operacion')<>'number'
              or (tech->>'anio_operacion')!~'^[0-9]{4}$'
              or (tech->>'anio_operacion')::integer not between 1900 and extract(year from now() at time zone 'America/Lima')))
          or (tech ? 'voltaje' and (jsonb_typeof(tech->'voltaje')<>'number' or (tech->>'voltaje')::numeric<0))
          or (tech ? 'capacidad' and (jsonb_typeof(tech->'capacidad')<>'number' or (tech->>'capacidad')::numeric<0
              or coalesce(tech->>'unidad_enfriamiento','') not in ('BTU/h','TR','kW')))
          or (tech ? 'unidad_enfriamiento' and not (tech ? 'capacidad'))
       then raise exception 'Revisa la ficha técnica, la serie y la ubicación del activo.'; end if;
       insert into public.equipos(id_property,id_equipamento,codigo,ubicacion,detalle_ubicacion,estatus,config,created_by,updated_by,equipment_detail)
       values(p,typ,assetcode,loc,zone,'ACTIVO',false,who,who,jsonb_strip_nulls(jsonb_build_object(
          'tipo',case when item->>'out'='true' then 'condensador' else 'evaporador_interior' end,
          'marca',nullif(trim(coalesce(tech->>'marca',item->>'brand')),''),
          'modelo',nullif(trim(coalesce(tech->>'modelo',item->>'model')),''),
          'serie',nullif(trim(tech->>'serie'),''),'anio_operacion',tech->'anio_operacion',
          'voltaje',tech->'voltaje','capacidad',tech->'capacidad','unidad_enfriamiento',tech->>'unidad_enfriamiento',
          'refrigerante',nullif(trim(tech->>'refrigerante'),''),'ubicacion',loc,'unidad',1)))
       returning id into uid;
     else
       uid:=(item->>'id')::uuid;
       select codigo into assetcode from public.equipos where id=uid and id_property=p and id_equipamento=typ
        and not gema_internal.retired(estatus) and equipment_detail->>'tipo' in ('evaporador_interior','condensador');
       if not found or assetcode is null then raise exception 'Activo incompatible, de baja o de otro inmueble.'; end if;
     end if;
     select num into prev from gema_internal.vrf_links where asset=uid;
     if prev is not distinct from n then continue; end if;
     if prev is not null then
       insert into gema_internal.vrf_events(site,num,asset,actor,description)
       select p,prev,uid,who,'Desvinculación de '||assetcode||' · '||name from gema_internal.vrf_systems where site=p and num=prev;
       delete from gema_internal.vrf_links where asset=uid;
     end if;
     if n is not null then
       insert into gema_internal.vrf_links values(uid,p,n);
       insert into gema_internal.vrf_events(site,num,asset,actor,description) values(p,n,uid,who,'Asignación de '||assetcode||' · '||sysname);
     end if;
   end loop;
 end if;
 snap:=gema_internal.vrf_state(p);
 return snap||(select jsonb_build_object('floor',pr.floor,'basement',pr.basement) from public.properties pr where pr.id=p)
 ||jsonb_build_object('version',md5(snap::text),'prefix',prefix,'log',coalesce((
 select jsonb_agg(to_char(v.stamp at time zone 'America/Lima','DD/MM/YYYY HH24:MI')||' · '||coalesce(v.origin,concat_ws(' ',u.first_name,u.last_name))||' · '||v.description order by v.seq desc)
 from gema_internal.vrf_events v left join public.users u on u.id=v.actor where v.site=p),'[]'));
exception when unique_violation then raise exception 'Ya existe un sistema o un código con ese nombre. Revisa la selección.';
end $$;
revoke all on function public.gema_vrf(uuid,jsonb),gema_internal.vrf_state(uuid),gema_internal.vrf_guard() from public,anon,authenticated;
grant execute on function public.gema_vrf(uuid,jsonb) to authenticated;
