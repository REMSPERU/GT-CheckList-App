-- Inventario: cada operación es atómica. La bitácora no reemplaza equipos_historial.
create table gema_internal.asset_batches (
 id uuid primary key, actor uuid not null references public.users(id),
 kind text not null check(kind in ('Baja','Baja programada','Reactivación','Cancelación')),
 effective date not null, recorded timestamptz not null default clock_timestamp(),
 reason text not null, note text, cancel_work boolean not null,
 filename text, attachment bytea check(octet_length(attachment)<=5242880),
 planned_by uuid references gema_internal.asset_batches(id)
);
create table gema_internal.asset_events (
 seq bigint generated always as identity primary key,
 batch uuid not null references gema_internal.asset_batches(id),
 asset uuid not null references public.equipos(id),
 history_version integer, original_status text, replacement uuid references public.equipos(id),
 site uuid not null, parent uuid, effective_at timestamptz not null,
 unique(batch,asset), unique(batch,replacement), check(asset<>replacement)
);
create index on gema_internal.asset_events(asset,seq desc);
create index on gema_internal.asset_events(replacement) where replacement is not null;
create view gema_internal.last_movement as
 select distinct on (e.asset) e.*,b.kind,b.effective
 from gema_internal.asset_events e join gema_internal.asset_batches b on b.id=e.batch
 order by e.asset,e.seq desc;
revoke all on gema_internal.asset_events,gema_internal.asset_batches,gema_internal.last_movement from public,anon,authenticated;
alter table public.extraordinary_checklist_assignments
 add column cancelled_by_retirement uuid references gema_internal.asset_batches(id);
alter table public.mantenimientos
 add column cancelled_by_retirement uuid references gema_internal.asset_batches(id);

create function gema_internal.retired(status text) returns boolean immutable language sql set search_path='' as $$
 select upper(trim(coalesce(status,''))) in ('INACTIVO','DADO DE BAJA')
$$;

create function gema_internal.move_assets(cmd jsonb, responsible uuid, plan uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 op text:=cmd->>'action'; motive text:=btrim(cmd->>'reason'); notes text:=nullif(btrim(cmd->>'note'),'');
 stop_work boolean:=coalesce((cmd->>'cancelMaintenance')::boolean,false);
 today date:=(clock_timestamp() at time zone 'America/Lima')::date;
 day date:=(cmd->>'date')::date;
 ref uuid:=(cmd->>'group')::uuid;
 affected uuid[]; item jsonb; eq public.equipos; prev gema_internal.last_movement;
 successor uuid; r jsonb; stamp timestamptz; retiring boolean:=op in ('Baja','Baja programada');
begin
 perform pg_advisory_xact_lock(hashtextextended('gema.asset.movements',0));
 if not exists(select from public.users where id=responsible and is_active and role='SUPERADMIN' for share) then
   raise exception 'Solo un superadministrador activo puede gestionar bajas.' using errcode='42501';
 end if;
 if (cmd->>'file' is null)<>(cmd->>'filename' is null) or
   (cmd->>'filename' is not null and (length(cmd->>'filename')>255 or cmd->>'filename' !~* '[.](pdf|jpe?g|png|webp)$')) then
   raise exception 'Evidencia no válida.';
 end if;
 if op is null or op not in ('Baja','Baja programada','Reactivación','Cancelación')
   or day is null or (plan is null and case when op='Baja programada' then day<=today else day<>today end)
   or (plan is not null and (op<>'Baja' or day>today)) then
   raise exception 'Revisa la acción y la fecha efectiva.';
 end if;
 if (retiring and motive not in ('Fin de vida útil','Reemplazo','Daño irreparable','Retiro definitivo','Registro duplicado','Otro'))
   or (op='Reactivación' and motive not in ('Retorno al servicio','Corrección de registro','Otro'))
   or (op='Cancelación' and motive not in ('Cambio de fecha','Se mantiene en uso','Otro'))
   or coalesce(motive,'')='' or length(motive)>120 or length(notes)>4000 or
    ((motive='Otro' or stop_work) and notes is null) or (stop_work and not retiring) then
   raise exception 'Revisa el motivo y la justificación.';
 end if;
 select array_agg((x->>'id')::uuid) into affected from jsonb_array_elements(cmd->'items') x;
 if coalesce(cardinality(affected),0)=0 or cardinality(affected)<>(select count(distinct v) from unnest(affected) v) then
   raise exception 'Selecciona activos sin repetir.';
 end if;
 perform 1 from public.equipos where id=any(affected) order by id for update;
 stamp:=case when plan is null then clock_timestamp() else day::timestamp at time zone 'America/Lima' end;
 insert into gema_internal.asset_batches(id,actor,kind,effective,reason,note,cancel_work,filename,attachment,planned_by)
 values(ref,responsible,op,day,motive,notes,stop_work,cmd->>'filename',decode(cmd->>'file','base64'),plan);
 -- Una baja conjunta no puede dejar hijos vigentes ni incorporar hijos no revisados.
 if exists(select from public.equipos c
   left join gema_internal.last_movement cm on cm.asset=c.id
   left join gema_internal.last_movement pm on pm.asset=c.checklist_parent_id
   where c.checklist_parent_id=any(affected) and not c.id=any(affected)
   and ((retiring and not gema_internal.retired(c.estatus))
        or (not retiring and cm.batch=pm.batch))) then
   raise exception 'Cambió la selección de subcomponentes. Revisa el grupo completo.';
 end if;
 for item in select value from jsonb_array_elements(cmd->'items') loop
   select e.* into eq from public.equipos e join public.properties p on p.id=e.id_property and p.is_active
     where e.id=(item->>'id')::uuid;
   if not found then raise exception 'El activo o el inmueble ya no está disponible.';end if;
   select * into prev from gema_internal.last_movement where asset=eq.id;
   if prev.batch is distinct from (item->>'previous')::uuid or
     (plan is null and item ? 'version' and eq.updated_at is distinct from (item->>'version')::timestamptz)
     or (op='Reactivación')<>gema_internal.retired(eq.estatus)
     or (op='Cancelación' or plan is not null)<>coalesce(prev.kind='Baja programada',false)
     or (plan is not null and (prev.batch<>plan or eq.id_property<>prev.site or eq.checklist_parent_id is distinct from prev.parent))
     then raise exception 'El estado de % cambió. Actualiza el inventario.',eq.codigo;end if;
   if op='Reactivación' and gema_internal.inventory_key(eq.codigo) is null then
     raise exception 'Asigna un código al activo antes de reactivarlo.';
   end if;
   if op='Reactivación' and exists(select from gema_internal.inventory_codes where code=gema_internal.inventory_key(eq.codigo) and uses>1) then
     raise exception 'Código ocupado: %',eq.codigo;
   end if;
   if eq.checklist_parent_id is not null and not eq.checklist_parent_id=any(affected) and exists(
     select from public.equipos p left join gema_internal.last_movement pm on pm.asset=p.id
     where p.id=eq.checklist_parent_id and (gema_internal.retired(p.estatus) or
        (pm.kind='Baja programada' and (pm.batch=prev.batch or op='Reactivación' or op='Baja programada')))) then
     raise exception 'Incluye el activo principal de %.',eq.codigo;
   end if;
   if retiring and exists(select from gema_internal.last_movement where replacement=eq.id and kind='Baja programada') then
     raise exception '% es el reemplazo de una baja programada.',eq.codigo;
   end if;
   successor:=null;
   r:=item->'replacement';
   if r is not null and r<>'null'::jsonb then
     if not retiring or motive in ('Otro','Registro duplicado') then raise exception 'Reemplazo no permitido.';end if;
     if r->>'id' like 'new:%' then
       insert into public.equipos(id_property,id_equipamento,codigo,ubicacion,detalle_ubicacion,estatus,created_by,updated_by,checklist_parent_id)
       values(eq.id_property,eq.id_equipamento,upper(btrim(r->>'code')),r->>'floor',r->>'detail','ACTIVO',responsible,responsible,
        case when not eq.checklist_parent_id=any(affected) then eq.checklist_parent_id end)
       returning id into successor;
     else
       select e.id into successor from public.equipos e left join gema_internal.last_movement m on m.asset=e.id
       where e.id=(r->>'id')::uuid and not e.id=any(affected) and e.id_property=eq.id_property
       and e.id is distinct from eq.checklist_parent_id and (e.checklist_parent_id is null or e.checklist_parent_id=eq.checklist_parent_id)
       and not gema_internal.retired(e.estatus) and m.kind is distinct from 'Baja programada' for update of e;
     end if;
     if successor is null or exists(select from gema_internal.last_movement where replacement=successor and kind in ('Baja','Baja programada') and batch is distinct from plan)
       then raise exception 'El reemplazo de % no está disponible.',eq.codigo;end if;
   end if;
   insert into gema_internal.asset_events(batch,asset,original_status,replacement,site,parent,effective_at)
     values(ref,eq.id,case when op='Reactivación' then case when prev.kind='Baja' then prev.original_status else 'ACTIVO' end else eq.estatus end,
            successor,eq.id_property,eq.checklist_parent_id,stamp);
 end loop;
 if op in ('Baja','Reactivación') then
   perform set_config('gema.movement',ref::text,true);
   update public.equipos e set estatus=case when op='Baja' then 'INACTIVO' else m.original_status end,updated_by=responsible
     from gema_internal.asset_events m where m.batch=ref and m.asset=e.id;
   update gema_internal.asset_events m set history_version=(select max(h.version) from public.equipos_historial h where h.equipo_id=m.asset) where batch=ref;
   perform set_config('gema.movement','',true);
 end if;
 if op='Baja' then
   update public.extraordinary_checklist_assignments x set cancelled_by_retirement=ref
    where x.asset_id=any(affected) and x.cancelled_by_retirement is null and x.end_date>=day
     and not exists(select from public.checklist_response where extraordinary_assignment_id=x.id);
   if stop_work then
     update public.mantenimientos set estatus='CANCELADO',cancelled_by_retirement=ref,updated_at=now()
      where id_equipo=any(affected) and estatus not in ('FINALIZADO','CANCELADO','ANULADO');
   end if;
 end if;
 return ref;
end $$;
revoke all on function gema_internal.move_assets(jsonb,uuid,uuid) from public,anon,authenticated;

create function public.gema_move_assets(cmd jsonb) returns uuid
 language sql security definer set search_path='' as $$ select gema_internal.move_assets(cmd,auth.uid()) $$;
revoke all on function public.gema_move_assets(jsonb) from public,anon;
grant execute on function public.gema_move_assets(jsonb) to authenticated;

-- Las programaciones canceladas salen de la cola. Ante un fallo se conserva
-- la programación pendiente y el motivo del último intento.
create table gema_internal.retirement_errors(batch uuid primary key references gema_internal.asset_batches(id), message text not null);
revoke all on gema_internal.retirement_errors from public,anon,authenticated;
create function gema_internal.apply_retirements() returns integer language plpgsql security definer set search_path='' as $$
declare job record; done integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('gema.asset.movements',0)) then return 0;end if;
 for job in
    select b.id,b.actor,jsonb_build_object('group',gen_random_uuid(),'action','Baja','date',b.effective,
      'cancelMaintenance',b.cancel_work,'reason',b.reason,'note',b.note,'items',
      jsonb_agg(jsonb_build_object('id',m.asset,'previous',m.batch,'replacement',
        case when m.replacement is not null then jsonb_build_object('id',m.replacement) end))) cmd
    from gema_internal.last_movement m join gema_internal.asset_batches b on b.id=m.batch
    where m.kind='Baja programada' and m.effective<=(now() at time zone 'America/Lima')::date group by b.id
 loop
   begin
     perform gema_internal.move_assets(job.cmd,job.actor,job.id);
     delete from gema_internal.retirement_errors where batch=job.id;
     done:=done+1;
   exception when others then
     insert into gema_internal.retirement_errors values(job.id,sqlerrm) on conflict(batch) do update set message=excluded.message;
   end;
 end loop;
 return done;
end $$;
revoke all on function gema_internal.apply_retirements() from public,anon,authenticated;
select cron.schedule('gema-retirements','* * * * *','select gema_internal.apply_retirements()');

create function gema_internal.enforce_movement() returns trigger language plpgsql set search_path='' as $$
begin
 if (tg_op='INSERT' and upper(trim(coalesce(new.estatus,''))) in ('INACTIVO','DADO DE BAJA')) or
    (tg_op='UPDATE' and (upper(trim(coalesce(old.estatus,''))) in ('INACTIVO','DADO DE BAJA'))<>(upper(trim(coalesce(new.estatus,''))) in ('INACTIVO','DADO DE BAJA'))) then
   if current_user<>'postgres' or nullif(current_setting('gema.movement',true),'') is null then
     raise exception 'Usa el flujo de bajas y reactivaciones.' using errcode='42501';
   end if;
 end if;
 return new;
end $$;
create trigger enforce_movement before insert or update of estatus on public.equipos for each row execute function gema_internal.enforce_movement();

create function public.gema_asset_available(asset_id uuid,registered timestamptz) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(
  (select b.kind='Reactivación' from gema_internal.asset_events m join gema_internal.asset_batches b on b.id=m.batch
    where m.asset=asset_id and b.kind in ('Baja','Reactivación') and m.effective_at<=registered order by m.seq desc limit 1),
  (select b.kind='Baja' from gema_internal.asset_events m join gema_internal.asset_batches b on b.id=m.batch
    where m.asset=asset_id and b.kind in ('Baja','Reactivación') order by m.seq limit 1),
  (select not gema_internal.retired(e.estatus) from public.equipos e where e.id=asset_id),false)
$$;
revoke all on function public.gema_asset_available(uuid,timestamptz) from public,anon;
grant execute on function public.gema_asset_available(uuid,timestamptz) to authenticated,service_role;

create function gema_internal.check_active_asset() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.equipos where id=new.equipo_id for share;
 if exists(select from public.extraordinary_checklist_assignments a join gema_internal.asset_events m on m.batch=a.cancelled_by_retirement and m.asset=a.asset_id where a.id=new.extraordinary_assignment_id and m.effective_at<=new.submitted_at) then raise exception 'La inspección fue cancelada.';end if;
 if new.equipo_id is not null and not public.gema_asset_available(new.equipo_id,coalesce(new.submitted_at,clock_timestamp())) then
    raise exception 'El activo estaba dado de baja al registrar el checklist.';
 end if;
 return new;
end $$;
create trigger check_active_asset before insert or update of equipo_id,submitted_at on public.checklist_response
 for each row execute function gema_internal.check_active_asset();

-- Mantener el resto de las validaciones de programación y permisos vigentes.
do $$
declare fn regprocedure; def text; predicate text:='e.estatus is distinct from ''INACTIVO''';
begin
 foreach fn in array array['public.guard_technician_checklist_schedule()'::regprocedure,'public.guard_extraordinary_checklist()'::regprocedure] loop
   def:=pg_get_functiondef(fn);
   if strpos(def,predicate)=0 then raise exception 'Revisar condición de estado en %',fn;end if;
   execute replace(def,predicate,'public.gema_asset_available(e.id,new.submitted_at)');
 end loop;
 execute replace(pg_get_functiondef('public.list_open_extraordinary_checklists()'::regprocedure),'where a.technician_id','where a.cancelled_by_retirement is null and a.technician_id');
end $$;

create function gema_internal.guard_cancelled_inspection() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.cancelled_by_retirement is not null then raise exception 'Inspección cancelada por baja.';end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
create trigger guard_cancelled before update or delete on public.extraordinary_checklist_assignments
for each row execute function gema_internal.guard_cancelled_inspection();

create index if not exists equipment_history_retirements on public.equipos_historial(equipo_id,changed_at desc) where accion in ('RESTORE','SOFT_DELETE') and source_equipo_id is null;
-- Solo el servidor con sesión de superadministrador consulta el inventario completo.
create or replace function public.gema_asset_inventory(first_id uuid,last_id uuid) returns json language sql stable security definer set search_path=pg_catalog,public as $$
select coalesce(json_agg(q),'[]'::json) from (
select e.id,e.updated_at as version,e.id_property as "siteId",
 coalesce(nullif(e.codigo,''),'Sin código') as code,p.name as site,
 coalesce(s.nombre,'Sin categoría') as cat,coalesce(t.nombre,'Sin tipo') as type,
 trim(e.equipment_detail::jsonb->>'marca') as brand,trim(e.equipment_detail::jsonb->>'modelo') as model,
 coalesce(nullif(trim(e.ubicacion),''),nullif(trim(e.equipment_detail::jsonb->>'piso'),'')) as floor,
 coalesce(nullif(trim(e.detalle_ubicacion),''),nullif(trim(e.equipment_detail::jsonb->>'ubicacion'),'')) as detail,
 case when l.kind='Baja programada' then 'Programadas' when gema_internal.retired(e.estatus) then 'Bajas' else 'Vigentes' end as state,
 a.codigo as parent,a.id as "parentId",
 coalesce(m.cnt,0) as pending,coalesce(x.cnt,0) as extra,
 case when l.ev is null then h.ev::jsonb else l.ev||coalesce(h.ev::jsonb,'[]') end as events
 from equipos e

 left join (
 select m.asset,(array_agg(b.kind order by m.seq desc))[1] kind,
 jsonb_agg(jsonb_strip_nulls(jsonb_build_object('action',b.kind,'date',b.effective,'actor',concat_ws(' ',u.first_name,u.last_name),
 'timestamp',to_char(b.recorded at time zone 'America/Lima','DD/MM/YYYY HH24:MI'),'reason',b.reason,'note',b.note,
 'group',b.id,'evidence',b.filename,'cancelMaintenance',b.cancel_work,'issue',err.message,
 'replacement',case when r.id is not null then jsonb_build_object('id',r.id,
 'code',r.codigo,'from',m.asset) end)) order by m.seq desc) ev

 from gema_internal.asset_events m join gema_internal.asset_batches b on b.id=m.batch
 join public.users u on u.id=b.actor
 left join public.equipos r on r.id=m.replacement

 left join gema_internal.retirement_errors err on err.batch=m.batch group by m.asset
 ) l on l.asset=e.id
  join properties p on p.id=e.id_property
 left join equipamentos t on t.id=e.id_equipamento
 left join sistemas s on s.id=t.id_sistema
 left join equipos a on a.id=e.checklist_parent_id
 left join (select equipo_id,json_agg(json_build_object('action',case accion when 'RESTORE' then 'Reactivación' else 'Baja' end,'actor',who,'date',stamp) order by changed_at desc) filter(where source_equipo_id is null and accion in ('RESTORE','SOFT_DELETE')) ev
 from (select h.*,nullif(trim(concat_ws(' ',u.first_name,u.last_name)),'') who,to_char(changed_at at time zone 'America/Lima','YYYY-MM-DD HH24:MI') stamp
 from equipos_historial h
 left join users u on u.id=h.changed_by where h.accion in ('RESTORE','SOFT_DELETE') and h.source_equipo_id is null and not exists(select
 from gema_internal.asset_events m where m.asset=h.equipo_id and h.version=m.history_version)) h group by 1)h on h.equipo_id=e.id
 left join (select id_equipo,count(*) cnt
 from mantenimientos where estatus not in ('FINALIZADO','CANCELADO','ANULADO') group by 1) m on m.id_equipo=e.id
 left join (select asset_id,count(*) cnt
 from extraordinary_checklist_assignments x where cancelled_by_retirement is null and end_date>=(now() at time zone 'America/Lima')::date and not exists(select
 from checklist_response r where r.extraordinary_assignment_id=x.id) group by 1) x on x.asset_id=e.id where p.is_active and e.id between first_id and last_id
) q
$$;
create function public.gema_asset_evidence(ref uuid) returns text language sql stable security definer set search_path='' as $$
 select encode(attachment,'base64') from gema_internal.asset_batches where id=ref
$$;
revoke all on function public.gema_asset_inventory(uuid,uuid), public.gema_asset_evidence(uuid) from public,anon,authenticated;
grant execute on function public.gema_asset_inventory(uuid,uuid), public.gema_asset_evidence(uuid) to service_role;
create function public.gema_asset_link(ref uuid) returns json language sql stable security definer set search_path='' as $$
 select json_build_object('action',m.kind,'replacement',r.id,'code',r.codigo,'date',m.effective)
 from gema_internal.last_movement m left join public.equipos r on r.id=m.replacement where m.asset=ref
$$;
revoke all on function public.gema_asset_link(uuid) from public,anon,authenticated;
grant execute on function public.gema_asset_link(uuid) to service_role;
notify pgrst, 'reload schema';

-- El estado administrativo antiguo debe quedar fuera de los próximos cierres.
do $$
declare fn regprocedure; def text; patched text;
begin
 for fn in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace
 and proname in ('compliance_live_slots','compliance_close','operation_close','checklist_schedule_targets','save_checklist_schedule_override')
 loop
   def:=pg_get_functiondef(fn);
   patched:=regexp_replace(def,$rx$(upper\(coalesce\([[:alnum:]_]+\.estatus, *''\)\)) *<> *'INACTIVO'$rx$,
     $out$\1 not in ('INACTIVO','DADO DE BAJA')$out$,'gi');
   if def<>patched then execute patched;end if;
 end loop;
end $$;
do $$
declare def text:=pg_get_viewdef('public.operability_inventory'::regclass);
begin
 if strpos(def,$old$upper(COALESCE(e.estatus, ''::text)) <> 'INACTIVO'::text$old$)=0 then
   raise exception 'Revisar la vista operability_inventory antes de migrar.';
 end if;
 execute 'create or replace view public.operability_inventory with (security_invoker=true) as '||
   replace(def,$old$upper(COALESCE(e.estatus, ''::text)) <> 'INACTIVO'::text$old$,
               $new$upper(COALESCE(e.estatus, ''::text)) not in ('INACTIVO','DADO DE BAJA')$new$);
end $$;
