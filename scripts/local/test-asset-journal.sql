-- Pruebas de integración para la copia local de Leuro.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
do $$
declare fixture uuid; admin uuid; g uuid; request jsonb; a jsonb; b jsonb; check_id uuid;
begin
 select id into strict admin from public.users where role='SUPERADMIN' and is_active limit 1;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 insert into public.equipos(id_property,id_equipamento,codigo,estatus)
 select id_property,id_equipamento,'QA-JOURNAL-01','ACTIVO' from public.equipos where codigo='LEU-FACO-008' returning id into strict fixture;
 update public.equipos set codigo='QA-JOURNAL-02' where id=fixture;
 insert into public.mantenimientos(id_user,id_equipo,estatus) values(admin,fixture,'NO_INICIADO');
 request:=jsonb_build_object('group',gen_random_uuid(),'action','Baja','reason','Retiro definitivo','date',(now() at time zone 'America/Lima')::date,
   'items',jsonb_build_array(jsonb_build_object('id',fixture,'replacement',jsonb_build_object('id','new:1','code','QA-JOURNAL-03'))),'cancelMaintenance',true,'note','Prueba local');
 g:=public.gema_move_assets(request);
 assert (select count(*)=1 from gema_internal.asset_feed where asset=fixture and kind='Baja');
 assert exists(select from gema_internal.asset_feed where asset=fixture and kind='Mantenimiento' and detail like 'Cancelación%');
 assert exists(select from gema_internal.asset_feed where kind='Reemplazo' and detail like '%QA-JOURNAL-02');
 perform public.gema_move_assets(jsonb_build_object('group',gen_random_uuid(),'action','Reactivación','reason','Retorno al servicio','date',(now() at time zone 'America/Lima')::date,'items',jsonb_build_array(jsonb_build_object('id',fixture,'previous',g))));
 request:=jsonb_build_object('asset',fixture,'asOf',clock_timestamp(),'size',3);
 a:=public.gema_asset_journal(request);
 b:=public.gema_asset_journal(request||'{"offset":3}'::jsonb);
 assert (a->>'total')::int=6, a::text;
 assert jsonb_array_length(b->'rows')=3;
 assert not exists(select from jsonb_array_elements(a->'rows') r join jsonb_array_elements(b->'rows') s on r->>'key'=s->>'key');
 a:=public.gema_asset_journal(request||'{"q":"QA-JOURNAL-01","kind":"Cambio de código"}'::jsonb);
 assert a#>>'{rows,0,extra,before,codigo}'='QA-JOURNAL-01';
 assert a#>>'{rows,0,extra,after,codigo}'='QA-JOURNAL-02';
 assert not exists (
   select from gema_internal.asset_versions v left join gema_internal.journal_codes c on c.id=v.version_id
   where (v.asset,v.actor,v.happened,v.kind) is distinct from (c.asset,c.actor,c.happened,c.kind)
 );
 -- Un fragmento corto cruza los filtros por fecha, acción y activo.
 b:=public.gema_asset_journal(request||'{"q":"QA","kind":"Cambio de código"}'::jsonb);
 assert a=b;
 assert not has_table_privilege('authenticated','gema_internal.journal_codes','select');
 assert not has_table_privilege('anon','gema_internal.journal_codes','select');
 assert not exists (
   select from public.equipos_historial h full join gema_internal.journal_codes c using(id)
   where h.id is null or c.id is null
      or (h.old_data->>'codigo',h.new_data->>'codigo') is distinct from (c.previous,c.current_code)
 );
 assert not has_function_privilege('authenticated','public.gema_asset_journal(jsonb)','execute');
 assert not has_function_privilege('anon','public.gema_asset_journal(jsonb)','execute');
 raise notice 'OK historial, cambios de código, evidencia de cancelación, baja única, reemplazo, paginación y privilegios';
end $$;
rollback;
