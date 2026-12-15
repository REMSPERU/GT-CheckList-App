-- The plant topology is provisioned privately per property. Physical TR and
-- demand are independent of later edits to relative scoring factors.
create table public.checklist_hvac_requirements (
  property_id uuid primary key references public.checklist_weights(property_id) on delete cascade,
  plan jsonb not null
);
alter table public.checklist_hvac_requirements enable row level security;
revoke all on public.checklist_hvac_requirements from public,anon,authenticated;
grant select on public.checklist_hvac_requirements to authenticated;
create policy hvac_admin_read on public.checklist_hvac_requirements for select to authenticated
  using ((select public.get_user_role())='SUPERADMIN' and
    exists(select from public.properties p where p.id=property_id));

create or replace view public.checklist_category_scores with (security_invoker=true) as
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
   when summary->>'estado_operatividad'='stand_by' then
     case when summary->'stand_by_verificado'='true'::jsonb then 100 end
   when summary->>'estado_operatividad'='inoperativo' then 0
   when jsonb_typeof(summary->'ponderado_total')='number' and jsonb_typeof(summary->'puntaje_obtenido')='number'
    then 100*(summary->>'puntaje_obtenido')::numeric / nullif((summary->>'ponderado_total')::numeric,0)
 end score from assets
), roots as (
 select property_id,type_id,category,system_id,system_name,root_id,
   case when bool_or(summary->>'estado_operatividad'='inoperativo') then 0
        when count(*) filter(where score between 0 and 100.000001)=count(*) then avg(score) end score
 from scores group by property_id,type_id,category,system_id,system_name,root_id
)
select property_id,type_id,category,system_id,system_name,count(*)::int assets,count(score)::int assessed,
 round(avg(score),6) score
from roots group by property_id,type_id,category,system_id,system_name;

-- The unweighted fallback also counts a physical asset only once.
create or replace function public.get_gema_default_hvac_operability()
returns table(property_id uuid,percent numeric,assessed_assets integer,hvac_assets integer)
language sql stable security invoker set search_path='' as $$
  select c.property_id,round(sum(c.score*c.assessed)/nullif(sum(c.assessed),0),1),
         sum(c.assessed)::int,sum(c.assets)::int
  from public.checklist_category_scores c
  where upper(translate(btrim(c.system_name),'áéíóúÁÉÍÓÚ','aeiouAEIOU'))
    in ('CLIMATIZACION','CLIMATIZACION Y HVAC','HVAC')
  group by c.property_id
$$;

-- A reserve is usable only when the inspection explicitly verified it.
-- Keep the old public columns and RPC for clients deployed before this migration.
create or replace view public.checklist_weighted_assets with (security_invoker=true) as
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
    when summary->>'estado_operatividad'='stand_by' then
      case when summary->'stand_by_verificado'='true'::jsonb then 100 end
    when jsonb_typeof(summary->'ponderado_total')='number'
      and jsonb_typeof(summary->'puntaje_obtenido')='number'
      and (summary->>'puntaje_obtenido')::numeric between 0 and (summary->>'ponderado_total')::numeric
    then 100*(summary->>'puntaje_obtenido')::numeric/nullif((summary->>'ponderado_total')::numeric,0)
  end points from targets
), roots as (
  -- One physical share per root. Do not infer availability from an incomplete split.
  select property_id,asset_id,family,base,factor,
    case when bool_or(summary->>'estado_operatividad'='inoperativo') then 0
      when count(points)=count(*) then avg(points) end score,
    case
      when bool_or(summary->>'estado_operatividad'='inoperativo') then 'down'
      when bool_or(summary->>'estado_operatividad'='stand_by'
          and summary->'stand_by_verificado' is distinct from 'true'::jsonb) then 'unverified'
      when count(*) filter(where summary->>'estado_operatividad' in ('operativo','stand_by'))<count(*) then 'missing'
      when bool_or(summary->>'estado_operatividad'='stand_by') then 'reserve'
      else 'running' end availability
  from leaves group by property_id,asset_id,family,base,factor
), allocated as (
  select *,base*factor/sum(factor) over(partition by property_id,family) portion from roots
)
select property_id,asset_id,score,
  100*portion/nullif(sum(portion) over(partition by property_id),0) weight,availability,family,factor
from allocated;

create function public.get_gema_property_indicators(p_property uuid default null)
returns table(property_id uuid, percent numeric, assessed_assets integer, hvac_assets integer,
              coverage numeric, basis text, snapshot jsonb)
language sql stable security invoker set search_path='' as $$
  with configured as materialized (
    select w.property_id,w.weights,w.families is not null by_asset,w.version,
      h.plan
    from public.checklist_weights w
    left join public.checklist_hvac_requirements h on h.property_id=w.property_id
    where (w.weights<>'{}'::jsonb or w.families is not null)
      and (p_property is null or w.property_id=p_property)
  ), categories as (
    select c.*,(w.weights->>c.type_id::text)::numeric weight
    from configured w join public.checklist_category_scores c using(property_id) where not w.by_asset
  )
  select d.*,round(100.0*d.assessed_assets/nullif(d.hvac_assets,0),2),'assets',null::jsonb
  from public.get_gema_default_hvac_operability() d
  where (p_property is null or d.property_id=p_property)
    and not exists(select from configured w where w.property_id=d.property_id)
  union all
  -- Only the assessed fraction of a category can contribute to either metric.
  select c.property_id,round(sum(score*weight*assessed/nullif(assets,0))/
    nullif(sum(weight*assessed/nullif(assets,0)),0),1),
    sum(assessed)::int,sum(assets)::int,round(sum(weight*assessed/nullif(assets,0)),2),'category',null::jsonb
  from categories c where c.weight>0 group by c.property_id
  union all
  select w.property_id,round(sum(a.score*a.weight)/nullif(sum(a.weight) filter(where a.score is not null),0),2),
    (count(a.score) filter(where a.weight>0))::int,(count(a.asset_id) filter(where a.weight>0))::int,
    case when max(a.weight)>0 then round(coalesce(sum(a.weight) filter(where a.score is not null),0),2) end,'weight',
    -- Keep the list lean until a complete GT result is possible. The property
    -- detail also needs unresolved states and the editable requirements.
    case when w.plan is not null and (p_property is not null or
        (w.plan->'confirmed'='true'::jsonb and bool_and(a.availability in ('running','reserve','down'))))
      then jsonb_build_object('version',w.version,'hvac',w.plan,'units',
        coalesce(jsonb_agg(jsonb_build_object('id',a.asset_id,'code',e.codigo,
          'family',a.family,'state',a.availability,'weight',a.weight,'score',a.score)
          order by e.codigo,a.asset_id) filter(where a.asset_id is not null),'[]'::jsonb))
    end
  from configured w left join public.checklist_weighted_assets a on w.property_id=a.property_id
  left join public.equipos e on p_property is not null and e.id=a.asset_id
  where w.by_asset group by w.property_id,w.version,w.plan
$$;
revoke all on function public.get_gema_property_indicators(uuid) from public,anon;
grant execute on function public.get_gema_property_indicators(uuid) to authenticated;

create function public.set_hvac_requirements(p_property uuid,p_version integer,p_hvac jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  w public.checklist_weights%rowtype;
  item record;
  expected text[];
  allowed text[];
  required text[]:=array['Centrífugo · chiller','Centrífugo · condensación','Centrífugo · primario',
    'Centrífugo · torre','Tornillo · chiller','Tornillo · condensación','Tornillo · primario',
    'Tornillo · torre','Data · condensación','Data · primario','Data · torre','Secundario · impulsión'];
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
  select * into w from public.checklist_weights where property_id=p_property for update;
  if not found or w.version is distinct from p_version then raise serialization_failure; end if;
  if not exists(select from public.properties where id=p_property and is_active)
     or w.factors is null or jsonb_typeof(p_hvac) is distinct from 'object'
     or jsonb_typeof(p_hvac->'confirmed') is distinct from 'boolean'
     or jsonb_typeof(p_hvac->'demand') is distinct from 'object'
     or jsonb_typeof(p_hvac->'plant') is distinct from 'object'
     or (p_hvac-'confirmed'-'demand'-'plant')<>'{}'::jsonb
     or not ((p_hvac->'demand') ?& required)
     or exists(select from jsonb_each(p_hvac->'demand') d where d.key<>all(required)
        or jsonb_typeof(d.value)<>'number' or d.value::numeric<=0 or d.value::numeric>1000000
        or (d.key not like '% · chiller' and d.value::numeric<>trunc(d.value::numeric)))
  then raise invalid_parameter_value; end if;

  for item in
    select a.key,a.value->>'family' family,p_hvac->'plant'->a.key entry
    from jsonb_each(w.factors) a join public.equipos e on e.id=a.key::uuid and e.id_property=p_property
    where e.checklist_parent_id is null and e.id_equipamento is not null
      and upper(coalesce(e.estatus,''))<>'INACTIVO' and (a.value->>'factor')::numeric>0
      and a.value->>'family' in ('Chillers','Bombas HVAC','Torres')
  loop
    expected:=array_append(expected,item.key);
    allowed:=case item.family
      when 'Chillers' then array[required[1],required[5]]
      when 'Torres' then array[required[4],required[8],required[11]]
      else array[required[2],required[3],required[6],required[7],required[9],required[10],required[12]] end;
    if jsonb_typeof(item.entry) is distinct from 'object'
       or (item.entry-'stage'-'capacity')<>'{}'::jsonb
       or (item.entry->>'stage'=any(allowed)) is not true
       or jsonb_typeof(item.entry->'capacity') is distinct from 'number'
       or (item.entry->>'capacity')::numeric<=0 or (item.entry->>'capacity')::numeric>1000000
       or (item.family<>'Chillers' and (item.entry->>'capacity')::numeric<>1)
    then raise invalid_parameter_value; end if;
  end loop;
  if expected is null or exists(select from jsonb_object_keys(p_hvac->'plant') k where k<>all(expected))
    or exists(select from unnest(required) stage where not exists(
      select from jsonb_each(p_hvac->'plant') a where a.value->>'stage'=stage
    ))
  then raise invalid_parameter_value; end if;
  update public.checklist_hvac_requirements set plan=p_hvac where property_id=p_property;
  if not found then raise invalid_parameter_value; end if;
  update public.checklist_weights set version=version+1 where property_id=p_property;
  return p_version+1;
end;
$$;
revoke all on function public.set_hvac_requirements(uuid,integer,jsonb) from public,anon;
grant execute on function public.set_hvac_requirements(uuid,integer,jsonb) to authenticated;
