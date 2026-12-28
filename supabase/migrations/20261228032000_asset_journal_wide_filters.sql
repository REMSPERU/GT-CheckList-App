-- Guardar únicamente los campos que se filtran y ordenan. Los JSON de las
-- fichas se consultan al final, solo para los movimientos de la página.
alter table gema_internal.journal_codes
  add column asset uuid,
  add column history_version integer,
  add column happened timestamptz,
  add column actor uuid,
  add column kind text;

create or replace function gema_internal.refresh_journal_codes()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into gema_internal.journal_codes(id,previous,current_code,asset,history_version,happened,actor,kind)
 values(new.id,new.old_data->>'codigo',new.new_data->>'codigo',new.equipo_id,new.version,new.changed_at,new.changed_by,
 case when new.source_equipo_id is not null then 'Copia consolidada'
      when new.accion='INSERT' then 'Alta' when new.accion='SOFT_DELETE' then 'Baja'
      when new.accion='RESTORE' then 'Reactivación'
      when 'id_property'=any(new.changed_fields) then 'Traslado'
      when 'codigo'=any(new.changed_fields) then 'Cambio de código'
      when 'checklist_parent_id'=any(new.changed_fields) then 'Subcomponente'
      when 'checklist_excluded_question_ids'=any(new.changed_fields) then 'Excepciones'
      else 'Edición' end)
 on conflict(id) do update set previous=excluded.previous,current_code=excluded.current_code,
  asset=excluded.asset,history_version=excluded.history_version,happened=excluded.happened,
  actor=excluded.actor,kind=excluded.kind;
 return null;
end $$;
drop trigger journal_codes_refresh on public.equipos_historial;
create trigger journal_codes_refresh after insert or update on public.equipos_historial
 for each row execute function gema_internal.refresh_journal_codes();

update gema_internal.journal_codes c set asset=h.equipo_id,history_version=h.version,
 happened=h.changed_at,actor=h.changed_by,kind=case when h.source_equipo_id is not null then 'Copia consolidada'
      when h.accion='INSERT' then 'Alta' when h.accion='SOFT_DELETE' then 'Baja'
      when h.accion='RESTORE' then 'Reactivación'
      when 'id_property'=any(h.changed_fields) then 'Traslado'
      when 'codigo'=any(h.changed_fields) then 'Cambio de código'
      when 'checklist_parent_id'=any(h.changed_fields) then 'Subcomponente'
      when 'checklist_excluded_question_ids'=any(h.changed_fields) then 'Excepciones'
      else 'Edición' end
from public.equipos_historial h where h.id=c.id;
create index journal_code_assets on gema_internal.journal_codes(asset);
create index journal_code_users on gema_internal.journal_codes(actor) where actor is not null;
analyze gema_internal.journal_codes;

create or replace function public.gema_asset_journal(filters jsonb) returns json
language plpgsql stable security definer set search_path=pg_catalog,public
set jit=off set plan_cache_mode=force_custom_plan as $$
declare
 wide boolean := false;
 pattern text := '%'||nullif(filters->>'q','')||'%';
 asset_ids uuid[];
 actor_ids uuid[];
 version_ids bigint[];
 cutoff timestamptz := coalesce(nullif(filters->>'asOf','')::timestamptz,now());
 unfiltered boolean := coalesce(nullif(filters->>'asset',''),nullif(filters->>'kind',''),
    nullif(filters->>'from',''),nullif(filters->>'to',''),nullif(filters->>'q','')) is null;
 page_end bigint := greatest(0,(filters->>'offset')::int)::bigint
    + least(5000,greatest(1,(filters->>'size')::int));
begin
 -- Los fragmentos de menos de tres caracteres carecen de trigramas útiles.
 if length(filters->>'q')>=3 then
   -- Un patrón que puede cruzar campos requiere comparar el nombre completo.
   if filters->>'q' ~ '[ %_]' or strpos(filters->>'q',chr(92))>0 then
     asset_ids:=array(
       select e.id from public.equipos e left join public.properties p on p.id=e.id_property
       left join public.equipamentos t on t.id=e.id_equipamento
       where concat_ws(' ',e.codigo,p.name,t.nombre) ilike pattern limit 4097
     );
   else
     asset_ids:=array(
       select id from public.equipos where codigo ilike pattern
       union all
       select e.id from public.properties p join public.equipos e on e.id_property=p.id where p.name ilike pattern
       union all
       select e.id from public.equipamentos t join public.equipos e on e.id_equipamento=t.id where t.nombre ilike pattern limit 4097
     );
   end if;
   actor_ids:=array(select u.id from public.users u where concat_ws(' ',u.first_name,u.last_name) ilike pattern);
   version_ids:=array(select v.id from gema_internal.journal_codes v
     where v.current_code ilike pattern or v.previous ilike pattern limit 4097);
   -- Las búsquedas amplias usan un conjunto en lugar de miles de accesos individuales.
   wide:=cardinality(asset_ids)+cardinality(version_ids)>4096;
 elsif pattern is not null then
   wide:=true;
 end if;
 if wide then
   asset_ids:=null;
   actor_ids:=null;
   version_ids:=null;
 end if;
 return (
 with matching_assets as materialized (
    select e.id from public.equipos e left join public.properties p on p.id=e.id_property
    left join public.equipamentos t on t.id=e.id_equipamento
    where wide and concat_ws(' ',e.codigo,p.name,t.nombre) ilike pattern
 ), matching_versions as materialized (
    select id from gema_internal.journal_codes where wide and (current_code ilike pattern or previous ilike pattern)
 ), other_events as not materialized (
    select * from gema_internal.asset_feed where version_id is null
 ), matches as materialized (
 select j.key,j.asset,j.happened,j.actor,j.kind,j.version_id
 from (
   select 'h'||c.id as key,c.asset,c.happened,c.actor,c.kind,c.id as version_id
   from gema_internal.journal_codes c
   where not exists(select from gema_internal.asset_events m where m.asset=c.asset and m.history_version=c.history_version)
   union all
   select key,asset,happened,actor,kind,version_id from other_events
 ) j
 where not unfiltered and (nullif(filters->>'asset','') is null or j.asset=(nullif(filters->>'asset',''))::uuid)
 and (nullif(filters->>'kind','') is null or j.kind=filters->>'kind')
 and j.happened>=coalesce(nullif(filters->>'from','')::date::timestamp at time zone 'America/Lima','-infinity')
 and j.happened<coalesce((nullif(filters->>'to','')::date+1)::timestamp at time zone 'America/Lima','infinity')
 and j.happened<=coalesce(nullif(filters->>'asOf','')::timestamptz,now())
 and (pattern is null or j.actor=any(actor_ids)
   or (not wide and (j.asset=any(asset_ids) or j.version_id=any(version_ids)))
   or (wide and (j.asset in (select id from matching_assets)
     or j.version_id in (select id from matching_versions)
     or j.actor in (select id from public.users where concat_ws(' ',first_name,last_name) ilike pattern))))
), candidates as (
 select * from matches
 union all
 (select j.key,j.asset,j.happened,j.actor,j.kind,j.version_id
  from gema_internal.asset_versions j
  where unfiltered and j.happened <= cutoff
  order by j.happened desc,j.key desc limit page_end)
 union all
 (select j.key,j.asset,j.happened,j.actor,j.kind,j.version_id
  from other_events j where unfiltered and j.happened <= cutoff
  order by j.happened desc,j.key desc limit page_end)
), page as (
 select * from candidates order by happened desc,key desc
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
 left join other_events f on f.key=j.key
 left join public.equipos e on e.id=j.asset left join public.users u on u.id=j.actor
 left join public.properties p on p.id=coalesce((h.new_data->>'id_property')::uuid,e.id_property)
 left join public.properties op on op.id=(h.old_data->>'id_property')::uuid
 left join public.equipamentos t on t.id=coalesce((h.new_data->>'id_equipamento')::uuid,e.id_equipamento)
 left join public.equipamentos ot on ot.id=(h.old_data->>'id_equipamento')::uuid
 order by j.happened desc,j.key desc
)
select json_build_object('total',case when unfiltered then
   (select count(*) from public.equipos_historial h where h.changed_at <= cutoff)
   - (select count(*) from public.equipos_historial h where h.changed_at <= cutoff
      and (h.equipo_id,h.version) in (select m.asset,m.history_version from gema_internal.asset_events m where m.history_version is not null))
   + (select count(*) from other_events where happened <= cutoff)
 else (select count(*) from matches) end,'asOf',coalesce(nullif(filters->>'asOf','')::timestamptz,now()),'rows',coalesce((select json_agg(r) from enriched r),'[]'::json))
);
end $$;
revoke all on function public.gema_asset_journal(jsonb) from public,anon,authenticated;
grant execute on function public.gema_asset_journal(jsonb) to service_role;
