-- Página compacta y recorrido masivo con cursor (solo copia local).
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
create temporary table actual_assets (
  seq bigint generated always as identity,
  id uuid primary key,
  code text,
  site uuid,
  kind uuid,
  floor text,
  detail text,
  brand text,
  model text
) on commit drop;
do $$
declare
  summary jsonb := public.gema_inventory_groups('{"packed":true}')::jsonb;
  scope jsonb;
  batch jsonb;
  last_item jsonb;
  total int;
  pages int:=0;
begin
  select jsonb_build_object('keys',jsonb_agg(jsonb_build_object('site',g->>0,'kind',g->>1)),
    'packed',true,'limit',5000),sum((g->>2)::int)
  into scope,total from jsonb_array_elements(summary->'groups'->'counts') g;

  if total is null then return; end if;
  loop
    batch:=public.gema_inventory_page(scope)::jsonb;
    exit when jsonb_array_length(batch)=0;
    insert into actual_assets(id,code,site,kind,floor,detail,brand,model)
    select coalesce(a->>1,a->>'id')::uuid,coalesce(a->>2,a->>'code'),
      coalesce((scope->'keys'->((a->>0)::int))->>'site',a->>'siteId')::uuid,
      ((scope->'keys'->((a->>0)::int))->>'kind')::uuid,
      coalesce(a->>3,a->>'floor'),coalesce(a->>4,a->>'detail'),
      coalesce(a->>5,a->>'brand'),coalesce(a->>6,a->>'model')
    from jsonb_array_elements(batch) with ordinality as b(a,i) order by i;
    pages:=pages+1;
    last_item:=batch->-1;
    scope:=scope||jsonb_build_object('after',jsonb_build_object(
      'id',coalesce(last_item->>1,last_item->>'id'),'code',coalesce(last_item->>2,last_item->>'code')));
  end loop;
  assert total=(select count(*) from actual_assets);
  assert pages=ceil(total/5000.0);
  assert not exists(
    with expected as (
      select row_number() over(order by code,id) seq, r.*
      from gema_internal.inventory_rows r where state<>'Bajas'
    )
    select from actual_assets a full join expected e using(seq)
    where (a.id,a.code,a.site,a.floor,a.detail,nullif(a.brand,''),nullif(a.model,''))
      is distinct from (e.id,e.code,e."siteId",e.floor,e.detail,nullif(e.brand,''),nullif(e.model,''))
  ),'Datos u orden distintos del inventario completo';
  assert not exists(select from actual_assets a join public.equipos e using(id)
    where a.kind is not null and a.kind is distinct from e.id_equipamento);
  raise notice 'Coinciden % activos en % lotes, sin repetidos ni saltos',total,pages;
end $$;
-- Un lote mixto conserva la relación padre-hijo y las bajas programadas.
do $$
declare
  parent uuid; child uuid; other_asset uuid; movement uuid;
  team uuid; category uuid; data jsonb; admitted jsonb;
begin
  select id_property,id_equipamento into strict team,category from public.equipos where codigo='LEU-FACO-008' limit 1;
  perform set_config('request.jwt.claim.sub',(select id::text from public.users where role='SUPERADMIN' and is_active limit 1),true);
  insert into public.equipos(id_property,id_equipamento,codigo,estatus)
    values(team,category,'QA-LOT-01','ACTIVO') returning id into parent;
  insert into public.equipos(id_property,id_equipamento,codigo,estatus,checklist_parent_id)
    values(team,category,'QA-LOT-02','ACTIVO',parent) returning id into child;
  insert into public.equipos(id_property,id_equipamento,codigo,estatus)
    values(team,category,'QA-LOT-03','ACTIVO') returning id into other_asset;
  movement:=public.gema_move_assets(jsonb_build_object('group',gen_random_uuid(),'action','Baja programada',
    'reason','Reemplazo','date',(now() at time zone 'America/Lima')::date+2,
    'items',jsonb_build_array(jsonb_build_object('id',other_asset))));
  admitted:=jsonb_build_object('keys',jsonb_build_array(jsonb_build_object('site',team,'kind',category)),
    'limit',10,'packed',true,'q','qa-lot-');
  data:=public.gema_inventory_page(admitted)::jsonb;
  assert jsonb_array_length(data)=3;
  assert (data->0->>1)::uuid=parent;
  assert (data->1->>'parentId')::uuid=parent;
  assert data->2->>'state'='Programadas';
  assert (data->2->'events'->0->>'group')::uuid=movement;
  assert public.gema_inventory_page(admitted||'{"lookup":"QA-LOT-02"}')::jsonb=jsonb_build_array(data->1);
  assert public.gema_inventory_page(admitted||'{"keys":[]}')::jsonb='[]'::jsonb;
  raise notice 'Lote mixto, padre, baja futura y filtros verificados';
end $$;
rollback;
