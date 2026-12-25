-- One-time, additive recovery of December 2026 up to calendar activation.
-- Never replay the live closing job, edit submissions or replace a revision.
do $history$
declare
  anchor_day date;
begin
  perform pg_advisory_xact_lock(122016,1);
  select min(work_day) into anchor_day from public.operation_calendar;
  if anchor_day is null or anchor_day>public.operation_work_day(statement_timestamp()) then
    return;
  end if;

  anchor_day:=least(anchor_day,date '2026-12-31');

  insert into public.operation_closures(property_id,work_day,revision,config_version,plan,leaves,result)
  with source as materialized (
    select r.id,r.equipo_id,r.equipamento_id,r.checklist_schedule_id,r.submitted_at,r.created_at,
      r.period_start,r.period_end,r.frequency,(r.submitted_at at time zone 'America/Lima')::date submitted_day,
      (v.new_data->>'id_property')::uuid property_id,
      public.operation_reading(r) reading
    from public.checklist_response r
    join lateral (
      select h.new_data from public.equipos_historial h
      where h.equipo_id=r.equipo_id and h.changed_at<
        ((r.submitted_at at time zone 'America/Lima')::date+1)::timestamp at time zone 'America/Lima'
      order by h.changed_at desc,h.version desc limit 1
    ) v on true
    join public.properties p on p.id=(v.new_data->>'id_property')::uuid and p.is_active
    where r.extraordinary_assignment_id is null and r.period_start<=anchor_day
      and r.submitted_at>=date '2026-12-01'::timestamp at time zone 'America/Lima'
      and r.submitted_at<(anchor_day+1)::timestamp at time zone 'America/Lima'
      and r.created_at<=statement_timestamp()
      and r.submitted_at>=r.period_start::timestamp at time zone 'America/Lima'
  ), valid as materialized (
    -- Use the saved period, not a schedule subsequently edited or removed.
    -- Cap malformed end dates at the next period and never backdate a reading.
    select distinct on (r.property_id,r.period_start+n,r.equipo_id)
      r.*,r.period_start+n work_day
    from source r
    cross join lateral generate_series(0,least(30,anchor_day-r.period_start,
      coalesce(r.period_end,r.submitted_day)-r.period_start)) n
    where r.period_start+n>=r.submitted_day
      and public.operation_period(r.period_start+n,r.period_start,r.frequency)=r.period_start
      and not exists (select from public.operation_closures c where c.property_id=r.property_id
        and c.work_day=r.period_start+n)
    order by r.property_id,r.period_start+n,r.equipo_id,r.submitted_at desc,r.created_at desc,r.id desc
  ), days as materialized (
    select distinct property_id,work_day from valid where reading->>'score' is not null
  ), versions as (
    -- Evaluate status, ownership, type and code at the end of each Lima day.
    -- Include transfers and removals in the window before filtering by site.
    select h.equipo_id asset_id,e.checklist_parent_id,h.new_data,
      (h.changed_at at time zone 'America/Lima')::date from_day,
      lead((h.changed_at at time zone 'America/Lima')::date) over
        (partition by h.equipo_id order by h.changed_at,h.version) until_day
    from public.equipos_historial h join public.equipos e on e.id=h.equipo_id
    where h.equipo_id in (select x.equipo_id from public.equipos_historial x
      where x.new_data->>'id_property' in (select property_id::text from days))
  ), units as materialized (
    select d.property_id,d.work_day,v.asset_id,v.checklist_parent_id,
      (v.new_data->>'id_equipamento')::uuid type_id,v.new_data->>'codigo' codigo
    from versions v join days d on d.property_id::text=v.new_data->>'id_property'
      and d.work_day>=v.from_day and (v.until_day is null or d.work_day<v.until_day)
    where upper(coalesce(v.new_data->>'estatus',''))<>'INACTIVO'
      and v.new_data->>'id_equipamento' is not null
  ), types as materialized (
    -- Systems and GT family assignments were not versioned before launch.
    select property_id,type_id,(array_agg(distinct system_id))[1] system_id,
      case when min(family)=max(family) then min(family) end family
    from public.operability_inventory where property_id in (select property_id from days)
    group by property_id,type_id having count(distinct system_id)=1
  ), assignments as materialized (
    select w.property_id,f.key asset,f.value->>'family' family
    from public.checklist_weights w cross join lateral jsonb_each(w.factors) f
    where w.property_id in (select property_id from days)
  ), catalog as (
    select u.*,s.id system_id,s.nombre system_name,t.nombre type_name,w.levels,
      coalesce(f.family,m.family) family
    from units u join public.equipamentos t on t.id=u.type_id
    left join types m using(property_id,type_id)
    join public.sistemas s on s.id=coalesce(t.id_sistema,m.system_id) and s.activo
    left join public.checklist_weights w using(property_id)
    left join assignments f on f.property_id=u.property_id and f.asset=u.asset_id::text
    where u.checklist_parent_id is null
  ), inventory as materialized (
    -- Same sibling normalization as operability_shares, per historical day.
    select property_id,work_day,asset_id,type_id,codigo,system_id,system_name,family,
      coalesce(family,type_name) group_name,k.group_id,
      (levels->>system_id::text)::numeric sys_base,(levels->>k.group_id)::numeric group_base
    from catalog c cross join lateral (
      select system_id::text||':'||coalesce('gt:'||family,type_id::text) group_id
    ) k
  ), groups as (
    select property_id,work_day,system_id,sys_base,group_id,group_base,count(*) units
    from inventory group by property_id,work_day,system_id,sys_base,group_id,group_base
  ), group_shares as (
    select *,case when sum(group_base) over siblings>0
      then coalesce(group_base,0)/sum(group_base) over siblings
      when group_base is null then 1.0/nullif(count(*) filter(where group_base is null) over siblings,0)
      else 0 end portion
    from groups window siblings as (partition by property_id,work_day,system_id)
  ), systems as (
    select distinct property_id,work_day,system_id,sys_base from group_shares where portion>0
  ), system_shares as (
    select *,case when sum(sys_base) over siblings>0
      then coalesce(sys_base,0)/sum(sys_base) over siblings
      when sys_base is null then 1.0/nullif(count(*) filter(where sys_base is null) over siblings,0)
      else 0 end portion
    from systems window siblings as (partition by property_id,work_day)
  ), shares as materialized (
    select i.*,100*coalesce(s.portion,0)*g.portion/g.units weight
    from inventory i join group_shares g using(property_id,work_day,system_id,group_id)
    left join system_shares s using(property_id,work_day,system_id)
  ), children as materialized (
    select * from units where checklist_parent_id is not null
  ), targets as (
    select a.*,coalesce(c.asset_id,a.asset_id) leaf,coalesce(c.type_id,a.type_id) leaf_type,
      coalesce(c.codigo,a.codigo) leaf_code
    from shares a left join children c on c.checklist_parent_id=a.asset_id
      and c.property_id=a.property_id and c.work_day=a.work_day
  ), frozen as (
    select a.property_id,a.work_day,jsonb_object_agg(a.leaf::text,jsonb_build_object(
      'root',a.asset_id,'code',a.codigo,'leafCode',a.leaf_code,'type',a.leaf_type,
      'family',a.family,'system',a.system_name,'group',a.group_name,'weight',a.weight,
      'schedule',r.checklist_schedule_id,'frequency',r.frequency,
      'period',r.period_start,'reading',r.reading)) leaves
    from targets a left join valid r on r.property_id=a.property_id and r.work_day=a.work_day
      and r.equipo_id=a.leaf and r.equipamento_id=a.leaf_type
    group by a.property_id,a.work_day
  ), scored as materialized (
    select property_id,work_day,leaves,public.operation_result(leaves) result from frozen
  )
  select f.property_id,f.work_day,1,coalesce(w.version,0),h.plan,f.leaves,
    f.result||'{"reconstructed":true,"source":"history_v1"}'::jsonb
  from scored f left join public.checklist_weights w on w.property_id=f.property_id
  left join public.checklist_hvac_requirements h on h.property_id=f.property_id
  where f.result->>'percent' is not null
  on conflict do nothing;
end $history$;
