-- Ejecutar contra la copia local ya migrada. Ningún dato de negocio se modifica.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  f regprocedure;
  fixture uuid; movement uuid;
  n bigint;
  diff bigint;
  sample uuid[];
  page_1 jsonb;
  page_2 jsonb;
  cutoff timestamptz := now();
begin
  foreach f in array array[
    'public.gema_inventory_groups(jsonb)'::regprocedure,
    'public.gema_inventory_page(jsonb)'::regprocedure,
    'public.gema_asset_catalog()'::regprocedure,
    'public.gema_asset_preflight(uuid[])'::regprocedure,
    'public.gema_web_session_profile(uuid,text)'::regprocedure,
    'public.gema_asset_journal(jsonb)'::regprocedure
  ] loop
    assert not has_function_privilege('anon',f,'execute');
    assert not has_function_privilege('authenticated',f,'execute');
    assert has_function_privilege('service_role',f,'execute');
  end loop;
  assert public.gema_web_session_profile(gen_random_uuid(),'invalid') is null;

  page_1:=public.gema_inventory_groups('{}')::jsonb;
  with g as (
    select x->>'siteId' site,x->>'cat' cat,x->>'type' typ,sum((x->>'count')::bigint) n
      from jsonb_array_elements(page_1->'groups') x group by 1,2,3
  ), expected as (
    select "siteId"::text site,cat,type typ,count(*) n from gema_internal.inventory_rows
      where state<>'Bajas' group by 1,2,3
  )
  select count(*) into diff from g full join expected using(site,cat,typ) where g.n is distinct from expected.n;
  assert diff=0,'Los grupos no coinciden';
  assert (select array_agg((x->>'id')::uuid order by (x->>'id')::uuid) from jsonb_array_elements(page_1->'records') x)
    is not distinct from (select array_agg(id order by id) from gema_internal.inventory_rows where state='Bajas' or events is not null);
  raise notice 'Grupos y bajas coinciden con el inventario completo';

  select jsonb_build_object('keys',jsonb_agg(jsonb_build_object('site',g->>'siteId','kind',g->>'kind')),'limit',8)
    into page_2 from jsonb_array_elements(page_1->'groups') g;
  if page_2->'keys'<>'null'::jsonb then
    with actual as (
      select (x->>'id')::uuid id from json_array_elements(public.gema_inventory_page(page_2)) x
      union all
      select (x->>'id')::uuid from json_array_elements(public.gema_inventory_page(page_2||'{"offset":8}'::jsonb)) x
    ), expected as (
      select id from gema_internal.inventory_rows where state<>'Bajas' order by code,id limit 16
    )
    select count(*) into diff from ( (select * from actual except all select * from expected)
      union all (select * from expected except all select * from actual) ) mismatches;
    assert diff=0,'Cambió el orden de las páginas o se perdieron activos';
  end if;
  assert (select coalesce(sum((g->>'count')::int),0) from json_array_elements(public.gema_inventory_groups('{"q":"leu-faco-"}')->'groups') g)=
    (select count(*) from gema_internal.inventory_rows where state<>'Bajas' and lower(code) like '%leu-faco-%');
  raise notice 'Paginación y búsqueda verificadas';

  assert not has_table_privilege('authenticated','gema_internal.inventory_index','select');
  assert not has_table_privilege('anon','gema_internal.inventory_index','select');
  assert not exists(
    select 1 from gema_internal.inventory_projection p full join gema_internal.inventory_index i using(id)
    where to_jsonb(p) is distinct from to_jsonb(i)
  ),'El índice de búsqueda no coincide con los activos';
  with packed as (
    select (a->>0)::uuid id, g->>'siteId' site_id, g->>'site' site,
      g->>'cat' category, g->>'type' asset_type, a->>1 code,
      a->>2 floor, a->>3 detail, a->>4 brand, a->>5 model,
      coalesce(a->>6,'Vigentes') state, nullif(a->7,'null'::jsonb) events,
      a->>8 parent_id,a->>9 parent
    from jsonb_array_elements(public.gema_asset_catalog()::jsonb) g
    cross join lateral jsonb_array_elements(g->'items') a
  ), full_rows as (
    select (r->>'id')::uuid id, r->>'siteId' site_id, r->>'site' site,
      r->>'cat' category, r->>'type' asset_type,r->>'code' code,
      r->>'floor' floor,r->>'detail' detail,r->>'brand' brand,r->>'model' model,
      r->>'state' state,nullif(r->'events','null'::jsonb) events,
      r->>'parentId' parent_id,r->>'parent' parent
    from jsonb_array_elements(public.gema_asset_inventory(
      '00000000-0000-0000-0000-000000000000','ffffffff-ffff-ffff-ffff-ffffffffffff')::jsonb) r
  )
  select count(*), count(*) filter(where p is distinct from r)
    into n,diff from packed p full join full_rows r using(id);
  assert n=(select count(*) from public.equipos e join public.properties p on p.id=e.id_property where p.is_active);
  assert diff=0, 'El catálogo compacto difiere del inventario';
  raise notice 'Catálogo y permisos verificados en % activos',n;
  select array_agg(distinct "parentId") into sample from gema_internal.inventory_rows where "parentId" is not null;
  if sample is not null then
    assert (select jsonb_agg(a order by a->>'id') from jsonb_array_elements(public.gema_asset_preflight(sample)::jsonb) a)
      =(select jsonb_agg(to_jsonb(r) order by id::text) from gema_internal.inventory_rows r
        where id=any(sample) or "parentId"=any(sample));
  end if;
  page_1:=public.gema_asset_journal(jsonb_build_object('size',12,'asOf',cutoff));
  page_2:=public.gema_asset_journal(jsonb_build_object('size',12,'asOf',cutoff,'offset',12));
  assert (page_1->>'total')::bigint=(select count(*) from gema_internal.asset_feed where happened<=cutoff);
  assert page_1->>'total'=page_2->>'total';
  assert (select array_agg(row->>'key' order by i) from jsonb_array_elements((page_1->'rows')||(page_2->'rows')) with ordinality as t(row,i))
      is not distinct from (select array_agg(key order by happened desc,key desc) from
        (select happened,key from gema_internal.asset_feed where happened<=cutoff order by happened desc,key desc limit 24) feed);
  raise notice 'Historial verificado en % movimientos',page_1->>'total';
  insert into public.equipos(id_property,id_equipamento,codigo,estatus,ubicacion)
    select id_property,id_equipamento,'QA-INVENTORY-001','ACTIVO','-S3'
    from public.equipos where codigo='LEU-FACO-008' limit 1 returning id into strict fixture;
  assert exists(select 1 from gema_internal.inventory_filter('sotano 3','{}') where id=fixture);
  update public.equipos set ubicacion='P10',codigo='QA-INVENTORY-002' where id=fixture;
  assert exists(select 1 from gema_internal.inventory_filter('piso 10','{}') where id=fixture);
  assert not exists(select 1 from gema_internal.inventory_filter('qa-inventory-001','{}') where id=fixture);
  perform set_config('request.jwt.claim.sub',(select id::text from users where role='SUPERADMIN' and is_active limit 1),true);
  movement:=public.gema_move_assets(jsonb_build_object('group',gen_random_uuid(),'action','Baja','reason','Reemplazo',
    'date',(now() at time zone 'America/Lima')::date,'items',jsonb_build_array(jsonb_build_object('id',fixture))));
  assert not exists(select 1 from gema_internal.inventory_filter('qa-inventory-002','{}') where id=fixture);
  perform public.gema_move_assets(jsonb_build_object('group',gen_random_uuid(),'action','Reactivación','reason','Retorno al servicio',
    'date',(now() at time zone 'America/Lima')::date,'items',jsonb_build_array(jsonb_build_object('id',fixture,'previous',movement))));
  assert exists(select 1 from gema_internal.inventory_filter('qa-inventory-002','{}') where id=fixture);
  raise notice 'Índice verificado en alta, cambio de código y ubicación, baja y reactivación';
end $$;
rollback;
