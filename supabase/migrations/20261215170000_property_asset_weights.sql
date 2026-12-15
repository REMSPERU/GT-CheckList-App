-- Each configured property has one versioned budget. Stored keys are physical
-- asset IDs, so renaming a code cannot transfer its weight to a new asset.
alter table public.checklist_weights
  add column families jsonb,
  add column factors jsonb,
  add constraint checklist_weight_mode check (
    (families is null and factors is null) or
    (families is not null and factors is not null and weights='{}'::jsonb)
  );

create function public.set_checklist_asset_weights(
  p_property uuid, p_families jsonb, p_factors jsonb, p_version integer
) returns integer language plpgsql security definer set search_path='' as $$
declare updated integer;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise insufficient_privilege;
  end if;
  if jsonb_typeof(p_families) is distinct from 'object'
    or jsonb_typeof(p_factors) is distinct from 'object'
    or not exists(select from public.properties where id=p_property and is_active)
    or exists(select from jsonb_each(p_families) f where
      length(trim(f.key)) not between 1 and 100 or jsonb_typeof(f.value)<>'number'
      or f.value::numeric not between 0 and 100 or round(f.value::numeric,2)<>f.value::numeric)
    or (select sum(value::numeric) from jsonb_each(p_families)) is distinct from 100
  then raise invalid_parameter_value; end if;

  if exists (
    select from jsonb_each(p_factors) a
    left join public.equipos e on e.id=(a.key)::uuid and e.id_property=p_property
      and e.checklist_parent_id is null and e.id_equipamento is not null
      and upper(coalesce(e.estatus,''))<>'INACTIVO'
    where e.id is null or e.id::text<>a.key
      or jsonb_typeof(a.value->'family') is distinct from 'string'
      or not (p_families ? (a.value->>'family'))
      or jsonb_typeof(a.value->'factor') is distinct from 'number'
      or (a.value->>'factor')::numeric not between 0 and 1000000
      or (a.value - 'family' - 'factor') <> '{}'::jsonb
  ) or not exists (
    select from jsonb_each(p_factors) a where (a.value->>'factor')::numeric>0
      and (p_families->>(a.value->>'family'))::numeric>0
  ) then raise invalid_parameter_value; end if;

  if p_version=0 then
    insert into public.checklist_weights(property_id,weights,families,factors)
    values(p_property,'{}',p_families,p_factors)
    on conflict do nothing returning version into updated;
  else
    update public.checklist_weights
    set families=p_families,factors=p_factors,version=version+1
    where property_id=p_property and version=p_version and weights='{}'::jsonb
    returning version into updated;
  end if;
  if updated is null then raise serialization_failure; end if;
  return updated;
end;
$$;

revoke all on function public.set_checklist_asset_weights(uuid,jsonb,jsonb,integer) from public,anon;
grant execute on function public.set_checklist_asset_weights(uuid,jsonb,jsonb,integer) to authenticated;

create view public.checklist_weighted_assets with (security_invoker=true) as
with targets as (
  select w.property_id, e.id asset_id, a.value->>'family' family,
    (w.families->>(a.value->>'family'))::numeric base,
    (a.value->>'factor')::numeric factor, c.id child_id, r.summary
  from public.checklist_weights w
  cross join lateral jsonb_each(w.factors) a
  join public.equipos e on e.id=a.key::uuid and e.id_property=w.property_id
    and e.checklist_parent_id is null and e.id_equipamento is not null
    and upper(coalesce(e.estatus,''))<>'INACTIVO'
  left join public.equipos c on c.checklist_parent_id=e.id and c.id_property=w.property_id
    and c.id_equipamento is not null and upper(coalesce(c.estatus,''))<>'INACTIVO'
  left join lateral (
    select cr.respuestas_json::jsonb->'resumen' summary from public.checklist_response cr
    where cr.equipo_id=coalesce(c.id,e.id)
      and cr.equipamento_id=coalesce(c.id_equipamento,e.id_equipamento)
    order by cr.submitted_at desc nulls last,cr.id desc limit 1
  ) r on true
  where w.families is not null and (a.value->>'factor')::numeric>0
), leaves as (
  select *,case
    when summary->>'estado_operatividad'='inoperativo' then 0
    when summary->>'estado_operatividad'='stand_by' then null
    when jsonb_typeof(summary->'ponderado_total')='number'
      and jsonb_typeof(summary->'puntaje_obtenido')='number'
      and (summary->>'puntaje_obtenido')::numeric between 0 and (summary->>'ponderado_total')::numeric
    then 100*(summary->>'puntaje_obtenido')::numeric/nullif((summary->>'ponderado_total')::numeric,0)
  end points from targets
), roots as (
  -- One physical share per root. Do not infer availability from an incomplete split.
  select property_id,asset_id,family,base,factor,
    case when bool_or(summary->>'estado_operatividad'='inoperativo') then 0
      when count(points)=count(*) then avg(points) end score
  from leaves group by property_id,asset_id,family,base,factor
), allocated as (
  select *,base*factor/sum(factor) over(partition by property_id,family) portion from roots
)
select property_id,asset_id,score,
  100*portion/nullif(sum(portion) over(partition by property_id),0) weight
from allocated;
revoke all on public.checklist_weighted_assets from public,anon;
grant select on public.checklist_weighted_assets to authenticated;

create or replace function public.get_gema_property_hvac_operability()
returns table(property_id uuid,percent numeric,assessed_assets integer,hvac_assets integer)
language sql stable security invoker set search_path='' as $$
 with configured as materialized (
  select w.property_id,w.weights,w.families is not null by_asset from public.checklist_weights w
  where w.weights<>'{}'::jsonb or w.families is not null
 ), effective as (
  select c.*, (w.weights->>c.type_id::text)::numeric weight
  from configured w join public.checklist_category_scores c on c.property_id=w.property_id
  where not w.by_asset
 )
 select d.* from public.get_gema_default_hvac_operability() d
 where not exists(select from configured w where w.property_id=d.property_id)
 union all
 select e.property_id, round(sum(score*weight)/nullif(sum(weight) filter(where score is not null),0),1),
   sum(assessed)::int,sum(assets)::int
 from effective e where e.weight>0 group by e.property_id
 union all
 select w.property_id, round(sum(a.score*a.weight)/nullif(sum(a.weight) filter(where a.score is not null),0),2),
    count(a.score)::int,count(a.asset_id)::int
 from configured w left join public.checklist_weighted_assets a on w.property_id=a.property_id and a.weight>0
 where w.by_asset group by w.property_id
$$;
