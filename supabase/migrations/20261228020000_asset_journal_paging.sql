-- La primera página del historial solo necesita las últimas versiones de cada fuente.
create index if not exists equipment_history_feed_order
 on public.equipos_historial (changed_at desc, ('h' || id) desc);

-- Separar las versiones permite combinar el índice y LIMIT antes del UNION ALL.
create or replace view gema_internal.asset_versions as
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
;
revoke all on gema_internal.asset_versions from public,anon,authenticated;

create or replace function public.gema_asset_journal(filters jsonb) returns json
language plpgsql stable security definer set search_path=pg_catalog,public
set plan_cache_mode=force_custom_plan as $$
declare
 cutoff timestamptz := coalesce(nullif(filters->>'asOf','')::timestamptz,now());
 unfiltered boolean := coalesce(nullif(filters->>'asset',''),nullif(filters->>'kind',''),
    nullif(filters->>'from',''),nullif(filters->>'to',''),nullif(filters->>'q','')) is null;
 page_end bigint := greatest(0,(filters->>'offset')::int)::bigint
    + least(5000,greatest(1,(filters->>'size')::int));
begin
 return (
 with other_events as not materialized (
    select * from gema_internal.asset_feed where version_id is null
 ), matches as materialized (
 select j.key,j.asset,j.happened,j.actor,j.kind,j.version_id
 from gema_internal.asset_feed j
 where not unfiltered and (nullif(filters->>'asset','') is null or j.asset=(nullif(filters->>'asset',''))::uuid)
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
