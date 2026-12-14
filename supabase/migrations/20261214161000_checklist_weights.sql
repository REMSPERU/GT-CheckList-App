-- One percentage budget per property, split between equipment categories.
-- Historical answers are immutable. The latest applicable answers are the basis
-- for the current indicator. Standby and unassessed equipment have no score.
create table public.checklist_weights (
 property_id uuid primary key references public.properties(id),
 weights jsonb not null,
 version integer not null default 1
);
alter table public.checklist_weights enable row level security;
revoke all on public.checklist_weights from public,anon,authenticated;
grant select on public.checklist_weights to authenticated;
create policy read_property_weights on public.checklist_weights for select to authenticated
 using(exists(select from public.properties p where p.id=property_id));

create view public.checklist_category_scores with (security_invoker=true) as
with assets as (
 select e.id_property property_id,coalesce(pt.id,t.id) type_id,coalesce(pt.nombre,t.nombre) category,
   s.nombre system_name,s.id system_id,coalesce(e.checklist_parent_id,e.id) root_id,
   r.summary
 from public.equipos e join public.properties p on p.id=e.id_property
 join public.equipamentos t on t.id=e.id_equipamento
 left join public.equipos parent on parent.id=e.checklist_parent_id and parent.id_property=e.id_property
 left join public.equipamentos pt on pt.id=parent.id_equipamento
 join public.sistemas s on s.id=coalesce(pt.id_sistema,t.id_sistema)
 left join lateral (
   select cr.respuestas_json::jsonb->'resumen' summary from public.checklist_response cr
   where cr.equipo_id=e.id and cr.equipamento_id=e.id_equipamento
   order by cr.submitted_at desc nulls last,cr.id desc limit 1
 ) r on true
 where e.estatus is distinct from 'INACTIVO' and parent.estatus is distinct from 'INACTIVO'
 and not exists(select from public.equipos child where child.checklist_parent_id=e.id and child.estatus is distinct from 'INACTIVO')
), scores as (
 select *,case
   when summary->>'estado_operatividad'='stand_by' then null
   when summary->>'estado_operatividad'='inoperativo' then 0
   when jsonb_typeof(summary->'ponderado_total')='number' and jsonb_typeof(summary->'puntaje_obtenido')='number'
    then 100*(summary->>'puntaje_obtenido')::numeric / nullif((summary->>'ponderado_total')::numeric,0)
 end score from assets
), roots as (
 select property_id,type_id,category,system_id,system_name,root_id,avg(score) filter(where score between 0 and 100.000001) score
 from scores group by property_id,type_id,category,system_id,system_name,root_id
)
select property_id,type_id,category,system_id,system_name,count(*)::int assets,count(score)::int assessed,
 round(avg(score),6) score
from roots group by property_id,type_id,category,system_id,system_name;
grant select on public.checklist_category_scores to authenticated;

create function public.set_checklist_weights(p_property uuid,p_weights jsonb,p_version integer)
returns integer language plpgsql security definer set search_path='' as $$
declare updated integer;
begin
 if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
 if p_weights is null or jsonb_typeof(p_weights)<>'object' then raise invalid_parameter_value; end if;
 if p_weights<>'{}'::jsonb then
   if exists(select from jsonb_each(p_weights) v where jsonb_typeof(v.value)<>'number'
      or (v.value::text)::numeric not between 0 and 100 or round((v.value::text)::numeric,2)<>(v.value::text)::numeric
      or not exists(select from public.equipos e join public.equipamentos t on t.id=e.id_equipamento
          where e.id_property=p_property and e.checklist_parent_id is null and e.estatus is distinct from 'INACTIVO'
            and e.id_equipamento::text=v.key and t.id_sistema is not null))
   or (select sum(value::numeric) from jsonb_each_text(p_weights))<>100 then
    raise exception 'Los pesos deben sumar 100 y corresponder al inventario del inmueble.';
   end if;
 end if;
 if p_version=0 then
  insert into public.checklist_weights(property_id,weights) values(p_property,p_weights) on conflict do nothing returning version into updated;
 else
  update public.checklist_weights set weights=p_weights,version=version+1 where property_id=p_property and version=p_version returning version into updated;
 end if;
 if updated is null then raise exception 'La configuración cambió. Recarga la página.'; end if;
 return updated;
end $$;
revoke all on function public.set_checklist_weights(uuid,jsonb,integer) from public,anon;
grant execute on function public.set_checklist_weights(uuid,jsonb,integer) to authenticated;

-- Preserve the exact calculation and asset counts of every property awaiting weights.
alter function public.get_gema_property_hvac_operability() rename to get_gema_default_hvac_operability;
create function public.get_gema_property_hvac_operability()
returns table(property_id uuid,percent numeric,assessed_assets integer,hvac_assets integer)
language sql stable security invoker set search_path='' as $$
 with configured as materialized (
  select w.property_id,w.weights from public.checklist_weights w where w.weights<>'{}'::jsonb
 ), effective as (
  select c.*, (w.weights->>c.type_id::text)::numeric weight
  from configured w join public.checklist_category_scores c on c.property_id=w.property_id
 )
 select d.* from public.get_gema_default_hvac_operability() d
 where not exists(select from configured w where w.property_id=d.property_id)
 union all
 select e.property_id, round(sum(score*weight)/nullif(sum(weight) filter(where score is not null),0),1),
   sum(assessed)::int,sum(assets)::int
 from effective e where e.weight>0 group by e.property_id
$$;
revoke all on function public.get_gema_property_hvac_operability() from public,anon;
grant execute on function public.get_gema_property_hvac_operability() to authenticated;
