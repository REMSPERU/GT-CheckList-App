-- Solo la selección masiva compacta admite 5.000 filas. Conservar el límite del contrato original.
create or replace function public.gema_inventory_page(filters jsonb)
returns json language plpgsql stable security definer set search_path='' set plan_cache_mode=force_custom_plan as $$
declare
  q text := gema_internal.inventory_text(trim(coalesce(filters->>'q','')));
  lookup text := gema_internal.inventory_text(trim(coalesce(filters->>'lookup','')));
  missing text[] := array(select jsonb_array_elements_text(filters->'missing'));
  page_size int := least(case when filters->>'packed'='true' then 5000 else 1000 end,greatest(1,(filters->>'limit')::int));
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
revoke all on function public.gema_inventory_page(jsonb) from public,anon,authenticated;
grant execute on function public.gema_inventory_page(jsonb) to service_role;
notify pgrst,'reload schema';
