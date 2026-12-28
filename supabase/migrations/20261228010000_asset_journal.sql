-- Inventario y actividad técnica. No se reescriben las versiones existentes.
create or replace function public.log_equipo_historial() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  fields text[] := array['id_property','id_equipamento','codigo','ubicacion','detalle_ubicacion','estatus',
    'config','equipment_detail','checklist_parent_id','checklist_excluded_question_ids'];
  previous jsonb; current_data jsonb; affected text[]; kind text;
begin
  select jsonb_object_agg(k,to_jsonb(new)->k) into current_data from unnest(fields) k;
  if tg_op='INSERT' then
    kind:='INSERT'; affected:=fields;
  else
    select jsonb_object_agg(k,to_jsonb(old)->k) into previous from unnest(fields) k;
    select array_agg(k) into affected from unnest(fields) k where current_data->k is distinct from previous->k;
    if affected is null then return new; end if;
    kind:=case when not gema_internal.retired(old.estatus) and gema_internal.retired(new.estatus) then 'SOFT_DELETE'
               when gema_internal.retired(old.estatus) and not gema_internal.retired(new.estatus) then 'RESTORE'
               else 'UPDATE' end;
  end if;
  insert into public.equipos_historial(equipo_id,version,accion,changed_at,changed_by,old_data,new_data,changed_fields)
  values(new.id, (select coalesce(max(version),0)+1 from public.equipos_historial where equipo_id=new.id),
         kind,clock_timestamp(),coalesce(auth.uid(),new.updated_by,case when tg_op='INSERT' then new.created_by end),
         jsonb_strip_nulls(previous),jsonb_strip_nulls(current_data),affected);
  return new;
end $$;

-- Captura de cambios de registros relacionados, incluso si luego se eliminan.
create table gema_internal.related_activity(
 id bigint generated always as identity primary key,
 asset uuid not null, happened timestamptz not null, actor uuid,
 kind text not null, detail text, entity text not null, ref text, before_values jsonb, after_values jsonb
);
create index related_asset_time on gema_internal.related_activity(asset,happened desc);
revoke all on gema_internal.related_activity from public,anon,authenticated;

-- El estado de reserva no tiene preguntas. Identificarlo en vez de mostrar 0 de 0.
create function gema_internal.checklist_activity_label(r jsonb) returns text
 language sql immutable set search_path='' as $$
 select concat_ws(' · ',r->>'frequency',
   case r#>>'{respuestas_json,resumen,estado_operatividad}'
   when 'stand_by' then 'Stand by' when 'inoperativo' then 'Inoperativo'
   else case when (r->>'total_questions')::int>0 then concat(r->>'total_ok',' de ',r->>'total_questions') end end,
   case when (r->>'total_observed')::int>0 then concat('Observaciones ',r->>'total_observed') end)
$$;
create function gema_internal.log_related_asset() returns trigger language plpgsql security definer set search_path='' as $$
declare
 a uuid; before_row jsonb:=to_jsonb(old); after_row jsonb:=to_jsonb(new);
 r jsonb:=coalesce(after_row,before_row); actor uuid:=auth.uid(); description text; changed text[];
begin
 a:=(r->>tg_argv[0])::uuid;
 if tg_table_name='maintenance_response' then
   select id_equipo into a from public.mantenimientos where id=(r->>'id_mantenimiento')::uuid;
 end if;
 if a is null and tg_op='UPDATE' then a:=(before_row->>tg_argv[0])::uuid;end if;
 if a is null then return null;end if;
 if tg_op='UPDATE' and before_row->>tg_argv[0] is not null and before_row->>tg_argv[0] is distinct from after_row->>tg_argv[0] and tg_table_name<>'maintenance_response' then
   insert into gema_internal.related_activity(asset,happened,actor,kind,detail,entity,ref)
    values((before_row->>tg_argv[0])::uuid,clock_timestamp(),actor,tg_argv[1],'Desvinculación',tg_table_name,r->>'id');
   if after_row->>tg_argv[0] is null then return null;end if;
 end if;
 if tg_op='INSERT' then
   actor:=coalesce(actor,(r->>'user_created')::uuid,(r->>'reported_by')::uuid,(r->>'author_id')::uuid,(r->>'created_by')::uuid);
   description:=case when tg_table_name='checklist_response' then gema_internal.checklist_activity_label(r)
      else coalesce(r->>'room_name',r->>'reason',r->>'note',r->>'tipo_mantenimiento') end;
 end if;
 if tg_op='UPDATE' then
   select array_agg(k) into changed from jsonb_object_keys(r) k
   where k not in ('updated_at','updated_by') and before_row->k is distinct from after_row->k;
   if changed is null then return null;end if;
 else
   changed:=array['frequency','reason','start_date','end_date','estatus','tipo_mantenimiento','codigo','effective_from','descripcion','resolved'];
 end if;
 if r->>'cancelled_by_retirement' is not null and before_row->>'cancelled_by_retirement' is null then
   select b.actor,'Cancelación por baja · '||b.reason into actor,description from gema_internal.asset_batches b
    where b.id=(r->>'cancelled_by_retirement')::uuid;
 end if;
 insert into gema_internal.related_activity(asset,happened,actor,kind,detail,entity,ref,before_values,after_values)
 values(a,coalesce(case when tg_op='INSERT' then (r->>'submitted_at')::timestamptz end,clock_timestamp()),actor,tg_argv[1],coalesce(description,
     case tg_op when 'DELETE' then 'Eliminación' when 'INSERT' then 'Registro' else 'Actualización' end),
   tg_table_name,coalesce(r->>'id',r->>'client_submission_id'),
   (select jsonb_object_agg(k,before_row->k) from unnest(changed) k where before_row ? k and jsonb_typeof(before_row->k) not in ('object','array')),
   (select jsonb_object_agg(k,after_row->k) from unnest(changed) k where after_row ? k and jsonb_typeof(after_row->k) not in ('object','array')));
 return null;
end $$;
revoke all on function gema_internal.log_related_asset() from public,anon,authenticated;
do $$
declare spec record;
begin
 for spec in select * from (values
  ('checklist_response','equipo_id','Checklist','insert or update or delete'),
  ('checklist_room_visits','asset_id','Cuarto técnico','insert or update or delete'),
  ('checklist_qr_reports','asset_id','Reporte QR','insert or update or delete'),
  ('mantenimientos','id_equipo','Mantenimiento','insert or update or delete'),
  ('maintenance_response','id_mantenimiento','Intervención','insert or update or delete'),
  ('extraordinary_checklist_assignments','asset_id','Inspección extraordinaria','insert or update or delete'),
  ('checklist_schedule_overrides','equipo_id','Programación','insert or update or delete'),
  ('equipos_tablero','id_equipo','Tablero','insert or update or delete'),
  ('provider_equipment_findings','asset_id','Hallazgo','insert or update or delete')
 ) s(tbl,col,kind,ops)
 loop
 execute format('create trigger journal_related after %s on public.%I for each row execute function gema_internal.log_related_asset(%L,%L)',spec.ops,spec.tbl,spec.col,spec.kind);
 end loop;
end $$;

-- Las fuentes editables conservan la fecha y el autor disponibles al migrar.
insert into gema_internal.related_activity(asset,happened,actor,kind,detail,entity,ref)
select asset_id,created_at,created_by,'Inspección extraordinaria',reason,'extraordinary_checklist_assignments',id::text from public.extraordinary_checklist_assignments
union all select equipo_id,updated_at,updated_by,'Programación',frequency,'checklist_schedule_overrides',id::text from public.checklist_schedule_overrides
union all select id_equipo,created_at,null::uuid,'Tablero',descripcion,'equipos_tablero',id::text from public.equipos_tablero where id_equipo is not null and created_at is not null;

-- Congelar la actividad de origen antes de abrir el registro incremental.
insert into gema_internal.related_activity(asset,happened,actor,kind,detail,entity,ref)
select asset,happened,actor,kind,detail,kind,key from (
select 'c'||id,equipo_id,submitted_at,user_created,'Checklist',
 concat_ws(' · ',frequency,total_ok||' de '||total_questions,'Observaciones '||total_observed),null,null from public.checklist_response
union all select 'v'||client_submission_id,asset_id,submitted_at,author_id,'Cuarto técnico',room_name,null,null from public.checklist_room_visits
union all select 'q'||id,asset_id,reported_at,reported_by,'Reporte QR','Reporte de etiqueta',null,null from public.checklist_qr_reports
union all select 'm'||id,id_equipo,created_at,null,'Mantenimiento',concat_ws(' · ',codigo,tipo_mantenimiento),null,null from public.mantenimientos
union all select 'i'||r.id,m.id_equipo,coalesce(r.date_created,r.created_at),r.user_created,'Intervención',m.codigo,null,null
 from public.maintenance_response r join public.mantenimientos m on m.id=r.id_mantenimiento
union all select 'f'||id,asset_id,created_at,reported_by,'Hallazgo',note,null,null from public.provider_equipment_findings
) q(key,asset,happened,actor,kind,detail,unused,metadata) where asset is not null and happened is not null;

update gema_internal.related_activity a set detail=gema_internal.checklist_activity_label(to_jsonb(r))
 from public.checklist_response r where a.ref='c'||r.id and a.kind='Checklist';
create trigger journal_related after insert or update or delete on public.checklist_schedules for each row
 execute function gema_internal.log_related_asset('equipo_id','Programación');

create view gema_internal.asset_feed as
select 'h'||h.id as key,h.equipo_id asset,h.changed_at happened,h.changed_by actor,
 case when h.source_equipo_id is not null then 'Copia consolidada'
      when h.accion='INSERT' then 'Alta' when h.accion='SOFT_DELETE' then 'Baja'
      when h.accion='RESTORE' then 'Reactivación'
      when 'id_property'=any(h.changed_fields) then 'Traslado'
      when 'codigo'=any(h.changed_fields) then 'Cambio de código'
      when 'checklist_parent_id'=any(h.changed_fields) then 'Subcomponente'
      when 'checklist_excluded_question_ids'=any(h.changed_fields) then 'Excepciones'
      else 'Edición' end kind,
 case when h.source_equipo_id is not null then case h.accion when 'INSERT' then 'Alta' when 'SOFT_DELETE' then 'Retiro de copia' else 'Edición' end end detail,
 h.id version_id,null::jsonb extra
from public.equipos_historial h
where not exists(select from gema_internal.asset_events m where m.asset=h.equipo_id and m.history_version=h.version)
union all
select 'b'||m.seq,m.asset,b.recorded,b.actor,b.kind,b.reason,null,
 jsonb_strip_nulls(jsonb_build_object('effective',b.effective,'notes',b.note,'replacement',r.codigo,'file',b.filename,'batch',b.id))
from gema_internal.asset_events m join gema_internal.asset_batches b on b.id=m.batch
left join public.equipos r on r.id=m.replacement
union all
select 'r'||m.seq,m.replacement,b.recorded,b.actor,'Reemplazo',
 (case when b.kind='Baja programada' then 'Previsto para ' else 'Reemplaza a ' end)||e.codigo,null,null
 from gema_internal.asset_events m join gema_internal.asset_batches b on b.id=m.batch
 join public.equipos e on e.id=m.asset where m.replacement is not null
union all
select 'x'||m.seq,prior.replacement,b.recorded,b.actor,'Reemplazo',
  (case when b.kind='Cancelación' then 'Programación cancelada · ' else 'Reactivación · ' end)||e.codigo,null,null
from gema_internal.asset_events m join gema_internal.asset_batches b on b.id=m.batch
join public.equipos e on e.id=m.asset
join lateral (select replacement from gema_internal.asset_events p where p.asset=m.asset and p.seq<m.seq order by p.seq desc limit 1) prior on prior.replacement is not null
where b.kind in ('Cancelación','Reactivación')
union all select 'a'||id,asset,happened,actor,kind,detail,null,jsonb_build_object('before',before_values,'after',after_values)
 from gema_internal.related_activity
;
revoke all on gema_internal.asset_feed from public,anon,authenticated;

create function public.gema_asset_journal(filters jsonb) returns json
language sql stable security definer set search_path=pg_catalog,public as $$
with matches as materialized (
 select j.key,j.asset,j.happened,j.actor,j.kind,j.version_id
 from gema_internal.asset_feed j
 where (nullif(filters->>'asset','') is null or j.asset=(nullif(filters->>'asset',''))::uuid)
 and (nullif(filters->>'kind','') is null or j.kind=filters->>'kind')
 and j.happened>=coalesce(nullif(filters->>'from','')::date::timestamp at time zone 'America/Lima','-infinity')
 and j.happened<coalesce((nullif(filters->>'to','')::date+1)::timestamp at time zone 'America/Lima','infinity')
 and j.happened<=coalesce(nullif(filters->>'asOf','')::timestamptz,now())
 and (nullif(filters->>'q','') is null or j.asset in (
  select e.id from public.equipos e left join public.properties p on p.id=e.id_property
  left join public.equipamentos t on t.id=e.id_equipamento
  where concat_ws(' ',e.codigo,p.name,t.nombre) ilike '%'||(filters->>'q')||'%'
 ) or j.actor in(select u.id from public.users u where concat_ws(' ',u.first_name,u.last_name) ilike '%'||(filters->>'q')||'%')
 or j.version_id in(select v.id from public.equipos_historial v where v.new_data->>'codigo' ilike '%'||(filters->>'q')||'%' or v.old_data->>'codigo' ilike '%'||(filters->>'q')||'%'))
), page as (
 select * from matches order by happened desc,key desc
 limit least(5000,greatest(1,(filters->>'size')::int)) offset greatest(0,(filters->>'offset')::int)
), enriched as (
 select j.key,j.asset,to_char(j.happened at time zone 'America/Lima','YYYY-MM-DD HH24:MI:SS') stamp,
 j.kind,coalesce(h.new_data->>'codigo',e.codigo,'Sin código') code,
 coalesce(p.name,'Sin inmueble') site,t.nombre as type,
 coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.email) actor,
 f.detail,h.changed_fields fields,
 case when j.version_id is not null then
   jsonb_build_object('before',h.old_data||jsonb_strip_nulls(jsonb_build_object('id_property',op.name,'id_equipamento',ot.nombre)),
     'after',h.new_data||jsonb_strip_nulls(jsonb_build_object('id_property',p.name,'id_equipamento',t.nombre)))
 else f.extra end extra
 from page j left join public.equipos_historial h on h.id=j.version_id
 left join (select * from gema_internal.asset_feed where version_id is null) f on f.key=j.key
 left join public.equipos e on e.id=j.asset left join public.users u on u.id=j.actor
 left join public.properties p on p.id=coalesce((h.new_data->>'id_property')::uuid,e.id_property)
 left join public.properties op on op.id=(h.old_data->>'id_property')::uuid
 left join public.equipamentos t on t.id=coalesce((h.new_data->>'id_equipamento')::uuid,e.id_equipamento)
 left join public.equipamentos ot on ot.id=(h.old_data->>'id_equipamento')::uuid
 order by j.happened desc,j.key desc
)
select json_build_object('total',(select count(*) from matches),'asOf',coalesce(nullif(filters->>'asOf','')::timestamptz,now()),'rows',coalesce((select json_agg(r) from enriched r),'[]'::json))
$$;
revoke all on function public.gema_asset_journal(jsonb) from public,anon,authenticated;
grant execute on function public.gema_asset_journal(jsonb) to service_role;
notify pgrst,'reload schema';
