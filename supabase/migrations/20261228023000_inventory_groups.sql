create or replace function gema_internal.inventory_text(v text)
returns text immutable language sql set search_path='' as $$
  select translate(lower(coalesce(v,'')),'áéíóúüñ','aeiouun')
$$;

create or replace view gema_internal.inventory_search as
select e.id, e.id_property, e.id_equipamento, e.codigo, e.estatus,
  coalesce(nullif(trim(e.ubicacion),''),nullif(trim(e.equipment_detail->>'piso'),'')) as floor,
  coalesce(nullif(trim(e.detalle_ubicacion),''),nullif(trim(e.equipment_detail->>'ubicacion'),'')) as detail,
  nullif(trim(e.equipment_detail->>'marca'),'') as brand,
  nullif(trim(e.equipment_detail->>'modelo'),'') as model
from public.equipos e;
revoke all on gema_internal.inventory_search from public,anon,authenticated;

-- Índice de texto solo para los campos de la ficha. Los nombres de tipo e inmueble
-- se consultan en sus catálogos para reflejar cambios de nombre sin replicarlos.
create or replace function gema_internal.inventory_words(
  code text, floor text, detail text, brand text, model text
) returns text immutable language sql set search_path='' as $$
  select gema_internal.inventory_text(coalesce(nullif(code,''),'Sin código') || chr(31) ||
    concat_ws(' · ',case
      when floor ~* '^(P[0-9]+|[1-9][0-9]*)$' then 'Piso '||regexp_replace(floor,'^[Pp]','')
      when floor ~* '^-S[0-9]+$' then 'Sótano '||substr(floor,3)
      else floor end,detail) || ' ' || coalesce(brand,'') || ' ' || coalesce(model,''))
$$;
-- Ficha mínima de búsqueda. La aplicación móvil no necesita leerla ni sincronizarla.
create table if not exists gema_internal.inventory_index (
  id uuid primary key references public.equipos(id) on delete cascade on update cascade,
  site uuid not null,
  kind uuid,
  code text not null,
  terms text not null,
  no_brand boolean not null,
  no_model boolean not null,
  no_location boolean not null,
  retired boolean not null
);
revoke all on gema_internal.inventory_index from public,anon,authenticated;
alter table gema_internal.inventory_index enable row level security;

create or replace view gema_internal.inventory_projection as
select id,id_property site,id_equipamento kind,coalesce(nullif(codigo,''),'Sin código') code,
  gema_internal.inventory_words(codigo,floor,detail,brand,model) terms,
  brand is null no_brand,model is null no_model,floor is null and detail is null no_location,
  gema_internal.retired(estatus) retired
from gema_internal.inventory_search where id_property is not null;
revoke all on gema_internal.inventory_projection from public,anon,authenticated;

-- Mantener en la misma transacción incluso al importar o cambiar la baja de un activo.
create or replace function gema_internal.refresh_inventory_index()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.id_property is null then
    delete from gema_internal.inventory_index where id=new.id;
  else
    insert into gema_internal.inventory_index select * from gema_internal.inventory_projection where id=new.id
    on conflict(id) do update set
      site=excluded.site,kind=excluded.kind,code=excluded.code,terms=excluded.terms,
      no_brand=excluded.no_brand,no_model=excluded.no_model,no_location=excluded.no_location,
      retired=excluded.retired;
  end if;
  return null;
end $$;
revoke all on function gema_internal.refresh_inventory_index() from public,anon,authenticated;
drop trigger if exists inventory_search_refresh on public.equipos;
create trigger inventory_search_refresh after insert or update of
  codigo, id_property, id_equipamento, estatus, ubicacion, detalle_ubicacion, equipment_detail
  on public.equipos for each row execute function gema_internal.refresh_inventory_index();
insert into gema_internal.inventory_index select * from gema_internal.inventory_projection on conflict(id) do nothing;
create index if not exists inventory_keys on gema_internal.inventory_index(site,kind) where not retired;
create index if not exists inventory_code_page on gema_internal.inventory_index(code,id) where not retired;
create index if not exists inventory_inactive on gema_internal.inventory_index(id) where retired;
analyze gema_internal.inventory_index;

-- Nombres resueltos en vivo. El filtro también acepta fragmentos breves y caracteres literales.
create or replace function gema_internal.inventory_filter(q text,missing text[])
returns setof gema_internal.inventory_index stable language sql as $$
  select i.* from gema_internal.inventory_index i where not i.retired
    and (q='' or strpos(i.terms,q)>0
      or i.site in (select p.id from public.properties p where strpos(gema_internal.inventory_text(p.name),q)>0)
      or i.kind in (select t.id from public.equipamentos t where strpos(gema_internal.inventory_text(coalesce(t.nombre,'Sin tipo')),q)>0)
      or (i.kind is null and strpos('sin tipo',q)>0))
    and (cardinality(missing)=0 or
      ('Sin marca'=any(missing) and i.no_brand) or
      ('Sin modelo'=any(missing) and i.no_model) or
      ('Sin ubicación'=any(missing) and i.no_location))
$$;
revoke all on function gema_internal.inventory_filter(text,text[]) from public,anon,authenticated;

-- La búsqueda dentro del selector se cruza con el filtro de origen.
create or replace function gema_internal.inventory_pick(q text,missing text[],lookup text)
returns setof gema_internal.inventory_index stable language sql as $$
  select i.* from gema_internal.inventory_filter(q,missing) i
  where lookup='' or strpos(i.terms,lookup)>0
    or (lookup ~ '[,; ]' and lower(i.code)=any(regexp_split_to_array(lookup,'[,;[:space:]]+')))
    or i.site in (select p.id from public.properties p where strpos(gema_internal.inventory_text(p.name),lookup)>0)
    or i.kind in (select t.id from public.equipamentos t where strpos(gema_internal.inventory_text(coalesce(t.nombre,'Sin tipo')),lookup)>0)
    or (i.kind is null and strpos('sin tipo',lookup)>0)
$$;
revoke all on function gema_internal.inventory_pick(text,text[],text) from public,anon,authenticated;

create or replace function gema_internal.inventory_matches(
  q text, missing text[], code text, typ text, site text, floor text, detail text, brand text, model text
) returns boolean immutable language sql set search_path='' as $$
  select (coalesce(cardinality(missing),0)=0 or
    ('Sin marca'=any(missing) and brand is null) or
    ('Sin modelo'=any(missing) and model is null) or
    ('Sin ubicación'=any(missing) and floor is null and detail is null))
  and (q='' or strpos(gema_internal.inventory_words(code,floor,detail,brand,model),q)>0
    or strpos(gema_internal.inventory_text(coalesce(typ,'Sin tipo')),q)>0
    or strpos(gema_internal.inventory_text(site),q)>0)
$$;

create or replace function public.gema_inventory_groups(filters jsonb)
returns json language plpgsql stable security definer set search_path='' set plan_cache_mode=force_custom_plan as $$
declare
  q text := gema_internal.inventory_text(trim(coalesce(filters->>'q','')));
  lookup text := gema_internal.inventory_text(trim(coalesce(filters->>'lookup','')));
  missing text[] := array(select jsonb_array_elements_text(filters->'missing'));
  grouped json;
  movements json;
begin
  with g as materialized (
    select a.site as "siteId",a.kind,p.name site,coalesce(s.nombre,'Sin categoría') cat,
      coalesce(t.nombre,'Sin tipo') type,a.amount as count
    from (select i.site,i.kind,count(*) amount from gema_internal.inventory_pick(q,missing,lookup) i group by 1,2) a
    join public.properties p on p.id=a.site and p.is_active
    left join public.equipamentos t on t.id=a.kind
    left join public.sistemas s on s.id=t.id_sistema
  )
  select case when filters->>'packed'='true' then
    json_build_object(
      'sites',(select json_object_agg(a."siteId",a.site) from (select distinct "siteId",site from g) a),
      'types',(select json_object_agg(coalesce(a.kind::text,''),json_build_array(a.cat,a.type))
               from (select distinct kind,cat,type from g) a),
      'counts',coalesce(json_agg(json_build_array(g."siteId",g.kind,g.count)),'[]')
    )
    else coalesce(json_agg(g),'[]') end into grouped from g;

  if lookup<>'' then
    return json_build_object('groups',grouped,'records','[]'::json);
  end if;
  select coalesce(json_agg(r),'[]') into movements from gema_internal.inventory_rows r
  where r.id=any(array(
    select id from gema_internal.inventory_index where retired
    union select asset from gema_internal.asset_events
    union select equipo_id from public.equipos_historial
      where source_equipo_id is null and accion in ('RESTORE','SOFT_DELETE')
  )) and (r.state='Bajas' or r.events is not null)
  and gema_internal.inventory_matches(q,missing,r.code,r.type,r.site,r.floor,r.detail,nullif(r.brand,''),nullif(r.model,''));
  return json_build_object('groups',grouped,'records',movements);
end $$;

-- Alcance exacto de pares inmueble/tipo. Orden estable aun con códigos repetidos.
create or replace function public.gema_inventory_page(filters jsonb)
returns json language plpgsql stable security definer set search_path='' set plan_cache_mode=force_custom_plan as $$
declare
  q text := gema_internal.inventory_text(trim(coalesce(filters->>'q','')));
  lookup text := gema_internal.inventory_text(trim(coalesce(filters->>'lookup','')));
  missing text[] := array(select jsonb_array_elements_text(filters->'missing'));
  page_size int := least(1000,greatest(1,(filters->>'limit')::int));
  page_start int := greatest(0,(filters->>'offset')::int);
  allowed text[];
  after_code text := filters->'after'->>'code';
  after_id uuid := (filters->'after'->>'id')::uuid;
  special uuid[];
  ids uuid[];
  result json;
begin
  if jsonb_array_length(filters->'keys')<=64 then
    -- Para pocas combinaciones partir del índice por inmueble y tipo.
    select array(
      select i.id
      from (select distinct site,kind from jsonb_to_recordset(filters->'keys') k(site uuid,kind uuid)) k
      join public.properties p on p.id=k.site and p.is_active
      cross join lateral (
        select f.code,f.id from gema_internal.inventory_pick(q,missing,lookup) f
        where f.site=k.site and f.kind=k.kind
          and (after_id is null or (f.code,f.id)>(after_code,after_id))
        union all
        select f.code,f.id from gema_internal.inventory_pick(q,missing,lookup) f
        where k.kind is null and f.site=k.site and f.kind is null
          and (after_id is null or (f.code,f.id)>(after_code,after_id))
        offset 0
      ) i
      order by i.code,i.id
      limit page_size offset page_start
    ) into ids;
  else
    -- En el selector global recorrer el índice en orden y detenerse al completar la página.
    select array_agg(k.site::text||coalesce(k.kind::text,''))
    into allowed from jsonb_to_recordset(filters->'keys') k(site uuid,kind uuid)
    join public.properties p on p.id=k.site and p.is_active;

    select array(
      select i.id from gema_internal.inventory_pick(q,missing,lookup) i
      where (i.site::text||coalesce(i.kind::text,'')) = any(allowed)
        and (after_id is null or (i.code,i.id)>(after_code,after_id))
      order by i.code,i.id
      limit page_size offset page_start
    ) into ids;
  end if;
  if filters->>'packed'='true' then
    -- Solo las fichas con relaciones o movimientos necesitan el histórico.
    -- Para el resto basta la clave del grupo y los campos visibles.
    select array(
      select asset from gema_internal.asset_events where asset=any(ids)
      union select equipo_id from public.equipos_historial
        where source_equipo_id is null and accion in ('RESTORE','SOFT_DELETE') and equipo_id=any(ids)
      union select id from public.equipos where checklist_parent_id is not null and id=any(ids)
    ) into special;

    with positions as materialized (
      select (k->>'site')::uuid site,(k->>'kind')::uuid kind,min(ord)-1 as pos
      from jsonb_array_elements(filters->'keys') with ordinality as keys(k,ord)
      group by 1,2
    ), details as materialized (
      select r.id, row_to_json(r) as item from gema_internal.inventory_rows r where r.id=any(special)
    )
    select coalesce(json_agg(coalesce(d.item,
      json_build_array(k.pos,e.id,coalesce(nullif(e.codigo,''),'Sin código'),
        e.floor,e.detail,e.brand,e.model))
      order by coalesce(nullif(e.codigo,''),'Sin código'),e.id),'[]') into result
    from gema_internal.inventory_search e
    join positions k on k.site=e.id_property
      and coalesce(k.kind,k.site)=coalesce(e.id_equipamento,e.id_property)
      and (k.kind is null)=(e.id_equipamento is null)
    left join details d on d.id=e.id
    where e.id=any(ids);
    return result;
  end if;
  select coalesce(json_agg(r order by r.code,r.id),'[]') into result
  from gema_internal.inventory_rows r where r.id=any(ids);
  return result;
end $$;
revoke all on function public.gema_inventory_groups(jsonb), public.gema_inventory_page(jsonb) from public,anon,authenticated;
grant execute on function public.gema_inventory_groups(jsonb), public.gema_inventory_page(jsonb) to service_role;
notify pgrst,'reload schema';
