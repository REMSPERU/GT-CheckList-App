-- Ejecutar solo en la copia local con el inventario de Leuro.
\set ON_ERROR_STOP on
begin;
set local lock_timeout='5s';
set local plpgsql.check_asserts=on;
-- Solo para ejecutar dentro de una transacción con ROLLBACK.
do $$
declare
 a uuid; child uuid; sub uuid; repl uuid; admin uuid; tech uuid; g uuid; act jsonb; dt date:=(now() at time zone 'America/Lima')::date;
 before_baja timestamptz; during_baja timestamptz; problem text;
begin
 select id into strict admin from users where role='SUPERADMIN' and is_active limit 1;
 select id into strict tech from users where role='TECNICO' and is_active limit 1;
 insert into equipos(id_property,id_equipamento,codigo,estatus) select id_property,id_equipamento,'QA-CICLO-01','OPERATIVO' from equipos where codigo='LEU-FACO-008' returning id into a;
 insert into equipos(id_property,id_equipamento,codigo,estatus,checklist_parent_id) select id_property,id_equipamento,'QA-CICLO-02','ACTIVO',a from equipos where id=a returning id into child;
 insert into equipos(id_property,id_equipamento,codigo,estatus,checklist_parent_id) select id_property,id_equipamento,'QA-CICLO-03','ACTIVO',a from equipos where id=a returning id into sub;
 act:=jsonb_build_object('group',gen_random_uuid(),'action','Baja','date',dt,'reason','Reemplazo','items',jsonb_build_array(jsonb_build_object('id',sub)));
 perform set_config('request.jwt.claim.sub',tech::text,true);
 begin perform gema_move_assets(act);raise exception 'Permitió técnico';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 begin update equipos set estatus='INACTIVO' where id=a;raise exception 'Permitió directo';exception when insufficient_privilege then null;end;
 begin perform gema_move_assets(act||jsonb_build_object('date',dt-1));raise exception 'Permitió retroactiva';exception when others then if sqlerrm not like 'Revisa la acción%' then raise;end if;end;
 perform gema_move_assets(act);
 act:=act||jsonb_build_object('group',gen_random_uuid(),'items',jsonb_build_array(jsonb_build_object('id',a)));
 begin perform gema_move_assets(act);raise exception 'Omitió hijo';exception when others then if sqlerrm not like 'Cambió la selección%' then raise;end if;end;
 insert into extraordinary_checklist_assignments(asset_id,technician_id,reason,start_date,end_date,created_by) values (a,tech,'Revisión de prueba',dt,dt+1,admin);
 insert into mantenimientos(id_equipo,estatus,id_user) values(a,'NO_INICIADO',tech);
 before_baja:=clock_timestamp();
 act:=act||jsonb_build_object('cancelMaintenance',true,'note','Prueba', 'filename','qa.pdf','file','YWJj','items',jsonb_build_array(jsonb_build_object('id',a,'replacement',jsonb_build_object('id','new:01','code','QA-CICLO-04')),jsonb_build_object('id',child)));
 g:=gema_move_assets(act);
 during_baja:=clock_timestamp();
 select replacement into strict repl from gema_internal.asset_events where batch=g and asset=a;
 assert (select codigo='QA-CICLO-04' from equipos where id=repl);
 assert gema_asset_evidence(g)='YWJj';
 assert (select estatus='INACTIVO' from equipos where id=child);
 assert (select cancelled_by_retirement=g from extraordinary_checklist_assignments where asset_id=a);
 assert (select estatus='CANCELADO' from mantenimientos where id_equipo=a);
 assert gema_asset_available(a,before_baja) and not gema_asset_available(a,during_baja);
 act:=jsonb_build_object('group',gen_random_uuid(),'action','Reactivación','reason','Retorno al servicio','date',dt,
 'items',jsonb_build_array(jsonb_build_object('id',a,'previous',g),jsonb_build_object('id',child,'previous',g)));
 g:=gema_move_assets(act);
 assert (select estatus='OPERATIVO' from equipos where id=a);
 assert (select estatus='INACTIVO' from equipos where id=sub);
 assert gema_asset_available(a,clock_timestamp()) and not gema_asset_available(a,during_baja);
 act:=jsonb_build_object('group',gen_random_uuid(),'action','Baja programada','reason','Reemplazo','date',dt+2,'items',jsonb_build_array(jsonb_build_object('id',child,'previous',g,'replacement',jsonb_build_object('id',repl))));
 g:=gema_move_assets(act);
 assert (select estatus='ACTIVO' from equipos where id=child);
 g:=gema_move_assets(jsonb_build_object('group',gen_random_uuid(),'action','Cancelación','reason','Cambio de fecha','date',dt,'items',jsonb_build_array(jsonb_build_object('id',child,'previous',g))));
 g:=gema_move_assets(jsonb_set(act||jsonb_build_object('group',gen_random_uuid()),'{items,0,previous}',to_jsonb(g)));
 update gema_internal.asset_batches set effective=dt where id=g;
 perform gema_internal.apply_retirements();
 select message into problem from gema_internal.retirement_errors where batch=g;
 if problem is not null then raise exception '%',problem;end if;
 assert (select estatus='INACTIVO' from equipos where id=child);
 assert (select replacement=repl from gema_internal.last_movement where asset=child);
 assert gema_internal.apply_retirements()=0;
 raise notice 'OK permisos, fecha, selección, baja, reemplazo, adjunto, trabajos, reactivación, períodos y programación';
end $$;
do $$
declare
 admin uuid; site uuid:='6b9a771f-1280-4f05-9d1f-91edf33fddd5'; asset uuid; child uuid; ref uuid; cmd jsonb;
 before_count bigint; during_baja timestamptz; prev timestamptz; old_closures jsonb;
 dt date:=(now() at time zone 'America/Lima')::date;
begin
 select id into strict admin from users where role='SUPERADMIN' and is_active limit 1;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 insert into equipos(id_property,id_equipamento,codigo,estatus) select site,id_equipamento,'QA-CUMPL-01','ACTIVO' from equipos where codigo='LEU-FACO-008' returning id into asset;
 insert into equipos(id_property,id_equipamento,codigo,estatus) select site,id_equipamento,'QA-CUMPL-02','ACTIVO' from equipos where codigo='LEU-FACO-008' returning id into child;
 update equipos set created_at='2026-12-01' where id=asset;
 select count(*) into before_count from public.compliance_live_slots(site,'2026-12-23',now()) where asset_id=asset;
 assert exists(select from public.operability_inventory i where i.asset_id=asset);
 assert before_count=1,'No se encontró programación';
 select jsonb_build_array((select count(*) from operation_closures),(select count(*) from compliance_closures)) into old_closures;
 cmd:=jsonb_build_object('group',gen_random_uuid(),'action','Baja','reason','Reemplazo','date',dt,'items',
 jsonb_build_array(jsonb_build_object('id',asset,'replacement',jsonb_build_object('id','new:1','code','QA-REPL-1')),jsonb_build_object('id',child,'replacement',jsonb_build_object('id','new:2','code','QA-CUMPL-02'))));
 begin perform gema_move_assets(cmd);raise exception 'No bloqueó duplicado';exception when unique_violation then null;end;
 assert not exists(select from equipos where codigo='QA-REPL-1');
 assert not exists(select from gema_internal.asset_events m where m.asset=child);
 cmd:=cmd||jsonb_build_object('items',jsonb_build_array(jsonb_build_object('id',asset,'replacement',jsonb_build_object('id',asset))));
 begin perform gema_move_assets(cmd);raise exception 'Permitió autorreemplazo';exception when others then if sqlerrm not like 'El reemplazo%' then raise;end if;end;
 cmd:=cmd||jsonb_build_object('items',jsonb_build_array(jsonb_build_object('id',asset)));
 prev:=clock_timestamp();
 ref:=gema_move_assets(cmd);
 during_baja:=clock_timestamp();
 assert not exists(select from public.operability_inventory i where i.asset_id=asset);
 assert not exists(select from public.compliance_live_slots(site,'2026-12-23',now()) where asset_id=asset);
 begin perform gema_move_assets(cmd||jsonb_build_object('group',gen_random_uuid()));raise exception 'Permitió baja doble';exception when others then if sqlerrm not like 'El estado%' then raise;end if;end;
 perform gema_move_assets(cmd||jsonb_build_object('group',gen_random_uuid(),'action','Reactivación','reason','Retorno al servicio','items',jsonb_build_array(jsonb_build_object('id',asset,'previous',ref))));
 assert exists(select from public.operability_inventory i where i.asset_id=asset);
 assert exists(select from public.compliance_live_slots(site,'2026-12-23',now()) where asset_id=asset);
 assert old_closures=jsonb_build_array((select count(*) from operation_closures),(select count(*) from compliance_closures));
 assert gema_asset_available(asset,prev);
 begin insert into checklist_response(equipo_id,submitted_at) values(asset,during_baja);raise exception 'Permitió respuesta';exception when others then if sqlerrm not like 'El activo estaba%' then raise;end if;end;
 raise notice 'OK reversión completa, duplicado, doble baja, autorreemplazo, cumplimiento, cierres y hora de registro';
end $$;
rollback;
