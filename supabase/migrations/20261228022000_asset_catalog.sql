-- Fuente única para el contrato anterior y el catálogo compacto.
create or replace view gema_internal.inventory_rows as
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
 from checklist_response r where r.extraordinary_assignment_id=x.id) group by 1) x on x.asset_id=e.id where p.is_active;
revoke all on gema_internal.inventory_rows from public,anon,authenticated;

create or replace function public.gema_asset_inventory(first_id uuid,last_id uuid)
returns json language sql stable security definer set search_path='' as $$
 select coalesce(json_agg(r),'[]'::json)
 from gema_internal.inventory_rows r where r.id between first_id and last_id
$$;

-- Agrupar conserva los nombres una sola vez. Los datos de movimiento se consultan aparte.
create or replace function public.gema_asset_catalog()
returns json language sql stable security definer set search_path='' as $$
 select coalesce(json_agg(g),'[]'::json) from (
   select r."siteId",r.site,r.cat,r.type,
     json_agg(case when r.state='Vigentes' and r.events is null and r."parentId" is null
       then json_build_array(r.id,r.code,r.floor,r.detail,r.brand,r.model)
       else json_build_array(r.id,r.code,r.floor,r.detail,r.brand,r.model,
         r.state,r.events,r."parentId",r.parent) end) as items
   from gema_internal.inventory_rows r
   group by r."siteId",r.site,r.cat,r.type
 ) g
$$;

-- Leer versiones y dependencias actuales antes de confirmar una baja o reactivación.
create or replace function public.gema_asset_preflight(ids uuid[])
returns json language sql stable security definer set search_path='' as $$
 select coalesce(json_agg(r),'[]'::json)
 from gema_internal.inventory_rows r where r.id=any(ids) or r."parentId"=any(ids)
$$;
revoke all on function public.gema_asset_catalog(),public.gema_asset_preflight(uuid[]) from public,anon,authenticated;
grant execute on function public.gema_asset_catalog(),public.gema_asset_preflight(uuid[]) to service_role;
notify pgrst,'reload schema';
