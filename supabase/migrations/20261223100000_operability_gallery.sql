create or replace function public.get_gema_property_indicators(p_property uuid default null)
returns table(property_id uuid, percent numeric, assessed_assets integer, hvac_assets integer,
              coverage numeric, basis text, snapshot jsonb)
language sql stable security definer set search_path='' as $$
  with current_result as (
    -- One backwards lookup in the primary key per visible property. Avoid
    -- sorting the entire history (including frozen leaf maps) every minute.
    select latest.* from public.properties p
    cross join lateral (
      select c.property_id,c.work_day,c.revision,c.result,c.config_version,c.recorded_at,c.plan,c.correction
      from public.operation_closures c where c.property_id=p.id
        and c.work_day<=public.operation_work_day(statement_timestamp())
      order by c.work_day desc,c.revision desc limit 1
    ) latest
    where p.is_active and (p_property is null or p.id=p_property)
      and (select public.get_user_role()) in ('SUPERADMIN','SUPERVISOR','AUDITOR','TECNICO')
      and public.can_read_property(p.id)
  )
  select c.property_id,(c.result->>'percent')::numeric,(c.result->>'assessed')::int,
    (c.result->>'assets')::int,(c.result->>'coverage')::numeric,'weight'::text,
    jsonb_build_object('day',c.work_day,'revision',c.revision,'version',c.config_version,
      'pending',c.work_day<public.operation_work_day(statement_timestamp()),
      'at',c.recorded_at,'hvac',null,'units','[]'::jsonb)
    -- The gallery needs the count, never the inventory in the list response.
    || case when (select public.get_user_role())='SUPERADMIN'
       then jsonb_build_object('down_assets', (
         select count(*) from jsonb_array_elements(c.result->'units') u
         where u->>'state'='down'
       ))
       else '{}'::jsonb end
    || case when p_property is not null and (select public.get_user_role())='SUPERADMIN'
       then jsonb_build_object('hvac',c.plan,'units',c.result->'units','correction',c.correction)
       else '{}'::jsonb end
  from current_result c
$$;
