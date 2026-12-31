-- Preserve the current inventory, locking, authorization and revision checks.
do $migration$
declare
  definition text := pg_get_functiondef('public.gema_vrf(uuid,jsonb)'::regprocedure);
  slot text := $part$'voltaje',tech->'voltaje'$part$;
  guard text := $part$if jsonb_typeof(tech)<>'object'$part$;
begin
  if strpos(definition,slot)=0 or strpos(definition,guard)=0 then
    raise exception 'Revisar la versión de gema_vrf antes de aplicar la migración';
  end if;
  if strpos(definition,$part$'caudal_aire',tech->'caudal_aire'$part$)>0 then return; end if;
  definition := replace(definition,guard,$part$
       if (tech ? 'cantidad_compresor' and (item->>'out'<>'true'
           or jsonb_typeof(tech->'cantidad_compresor')<>'number'
           or (tech->>'cantidad_compresor') !~ '^[1-9][0-9]*$'))
          or (tech ? 'caudal_aire' and (item->>'out'<>'false' or jsonb_typeof(tech->'caudal_aire')<>'number'
            or (tech->>'caudal_aire')::numeric<0))
          or (tech ? 'formato_interior' and (item->>'out'<>'false' or jsonb_typeof(tech->'formato_interior')<>'string'
            or tech->>'formato_interior' not in ('Cassette','Ducto','Pared','Piso techo','Otro')))
       then raise exception 'Revisa los datos técnicos según el tipo de unidad.'; end if;
       $part$ || guard);
  execute replace(definition,slot,$part$'cantidad_compresor',tech->'cantidad_compresor',
          'formato_interior',tech->'formato_interior','caudal_aire',tech->'caudal_aire',
          $part$ || slot);
end $migration$;
