-- Keep the original GT family membership and percentages. Individual factors
-- are archived, never used as capacity or as weights in the new score.
alter table public.checklist_weights add column levels jsonb;
revoke execute on function public.set_checklist_asset_weights(uuid,jsonb,jsonb,integer)
  from public,anon,authenticated;
revoke execute on function public.set_checklist_weights(uuid,jsonb,integer)
  from public,anon,authenticated;

create view public.operability_inventory with (security_invoker=true) as
with legacy_system as (
  -- Some imported GT types have no system in the catalog. Only inherit the
  -- system if every classified member of this property's plan agrees.
  select w.property_id,(array_agg(distinct s.id))[1] system_id
  from public.checklist_weights w
  cross join lateral jsonb_object_keys(w.factors) member(asset)
  join public.equipos e on e.id::text=member.asset and e.id_property=w.property_id
  join public.equipamentos t on t.id=e.id_equipamento
  join public.sistemas s on s.id=t.id_sistema and s.activo
  where e.checklist_parent_id is null and upper(coalesce(e.estatus,''))<>'INACTIVO'
  group by w.property_id having count(distinct s.id)=1
), catalog as (
  select e.id_property property_id,e.id asset_id,e.codigo,e.id_equipamento type_id,
    s.id system_id,s.nombre system_name,t.nombre type_name,
    w.factors->e.id::text->>'family' assigned
  from public.equipos e
  join public.properties p on p.id=e.id_property and p.is_active
  join public.equipamentos t on t.id=e.id_equipamento
  left join public.checklist_weights w on w.property_id=e.id_property
  left join legacy_system legacy on legacy.property_id=e.id_property
  join public.sistemas s on s.id=coalesce(t.id_sistema,
    case when w.factors->e.id::text->>'family' is not null then legacy.system_id end)
    and s.activo
  where e.checklist_parent_id is null and upper(coalesce(e.estatus,''))<>'INACTIVO'
), mapped as (
  -- A new unit inherits a GT family only for an unambiguous type.
  select *,coalesce(assigned,case when min(assigned) over by_type=max(assigned) over by_type
    then min(assigned) over by_type end) family
  from catalog window by_type as (partition by property_id,type_id)
)
select *,system_id::text||':'||coalesce('gt:'||family,type_id::text) group_id,
  coalesce(family,type_name) group_name
from mapped;
revoke all on public.operability_inventory from public,anon,authenticated;
grant select on public.operability_inventory to authenticated;

-- One key per system and group. Missing and explicit zero are different.
update public.checklist_weights w set levels=coalesce((
  select jsonb_object_agg(i.group_id,coalesce(w.families->i.family,w.weights->i.type_id::text))
  from public.operability_inventory i
  where i.property_id=w.property_id
    and coalesce(w.families->i.family,w.weights->i.type_id::text) is not null
),'{}'::jsonb);
alter table public.checklist_weights alter column levels set default '{}'::jsonb,
  alter column levels set not null;

create function public.get_operation_settings(p_property uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
  return (
    select jsonb_build_object('version',coalesce(w.version,0),'levels',coalesce(w.levels,'{}'::jsonb),
      'hvac',h.plan,'assets',coalesce((
        select jsonb_agg(jsonb_build_object('id',i.asset_id,'code',i.codigo,'systemId',i.system_id,
          'system',i.system_name,'groupId',i.group_id,'group',i.group_name,'family',i.family)
          order by i.system_name,i.group_name,i.codigo,i.asset_id)
        from public.operability_inventory i where i.property_id=p.id
      ),'[]'::jsonb))
    from public.properties p left join public.checklist_weights w on w.property_id=p.id
    left join public.checklist_hvac_requirements h on h.property_id=p.id
    where p.id=p_property and p.is_active
  );
end $$;

create function public.set_operation_weights(p_property uuid,p_version integer,p_levels jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare updated integer;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
  if jsonb_typeof(p_levels) is distinct from 'object'
     or not exists(select from public.properties where id=p_property and is_active)
     or exists (
       select from jsonb_each(p_levels) v
       where jsonb_typeof(v.value)<>'number' or v.value::numeric not between 0 and 100
         or round(v.value::numeric,2)<>v.value::numeric
         or not exists(select from public.operability_inventory i where i.property_id=p_property
           and v.key in (i.system_id::text,i.group_id))
     ) then raise invalid_parameter_value; end if;
  if p_version=0 then
    insert into public.checklist_weights(property_id,weights,levels)
    values(p_property,'{}',p_levels) on conflict do nothing returning version into updated;
  else
    update public.checklist_weights set levels=p_levels,version=version+1
    where property_id=p_property and version=p_version returning version into updated;
  end if;
  if updated is null then raise serialization_failure; end if;
  return updated;
end $$;
revoke all on function public.get_operation_settings(uuid),public.set_operation_weights(uuid,integer,jsonb)
  from public,anon,authenticated;
grant execute on function public.get_operation_settings(uuid),public.set_operation_weights(uuid,integer,jsonb)
  to authenticated;

-- Normalise within siblings. A branch with only explicit zeroes is excluded.
create view public.operability_shares with (security_invoker=true) as
with inventory as materialized (
  select i.*,(w.levels->>i.system_id::text)::numeric sys_base,
    (w.levels->>i.group_id)::numeric group_base
  from public.operability_inventory i left join public.checklist_weights w using(property_id)
), groups as (
  select property_id,system_id,sys_base,group_id,group_base,count(*) units
  from inventory group by property_id,system_id,sys_base,group_id,group_base
), group_shares as (
  select *,case when sum(group_base) over siblings>0
    then coalesce(group_base,0)/sum(group_base) over siblings
    when group_base is null then 1.0/nullif(count(*) filter(where group_base is null) over siblings,0)
    else 0 end portion
  from groups window siblings as (partition by property_id,system_id)
), systems as (
  select distinct property_id,system_id,sys_base from group_shares where portion>0
), system_shares as (
  select *,case when sum(sys_base) over siblings>0
    then coalesce(sys_base,0)/sum(sys_base) over siblings
    when sys_base is null then 1.0/nullif(count(*) filter(where sys_base is null) over siblings,0)
    else 0 end portion
  from systems window siblings as (partition by property_id)
)
select i.*,100*coalesce(s.portion,0)*g.portion/g.units weight
from inventory i join group_shares g using(property_id,system_id,group_id)
left join system_shares s using(property_id,system_id);
revoke all on public.operability_shares from public,anon,authenticated;

-- Service capacity is independent of the score. Include new units in plan validation.
create or replace function public.set_hvac_requirements(p_property uuid,p_version integer,p_hvac jsonb)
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
    select i.asset_id::text as key,i.family,p_hvac->'plant'->i.asset_id::text entry
    from public.operability_inventory i
    where i.property_id=p_property and i.family in ('Chillers','Bombas HVAC','Torres')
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
