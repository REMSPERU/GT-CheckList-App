-- Requiere psql y una copia local del inventario. Los cambios se revierten.
\set ON_ERROR_STOP on
begin;
-- Ejecutar solo en una copia local con inventario y auditores de prueba.
do $$
declare
  actor uuid;
  site uuid;
  own_id uuid;
  other_id uuid;
  other_site uuid;
  pick jsonb;
  entry jsonb;
  item record;
begin
  if has_function_privilege('authenticated','public.gema_auditor_inventory_export(uuid,text,jsonb)','execute')
    or has_function_privilege('anon','public.gema_auditor_inventory_export(uuid,text,jsonb)','execute')
    or not has_function_privilege('service_role','public.gema_auditor_inventory_export(uuid,text,jsonb)','execute')
  then raise exception 'Permisos de ejecución incorrectos'; end if;
  select u.id,p.id,i.id into strict actor,site,own_id
    from public.users u join public.user_properties a on a.user_id=u.id
    join public.properties p on p.id=a.property_id
    join gema_internal.inventory_index i on i.site=p.id
    where u.role='AUDITOR' and u.is_active and p.is_active and not i.retired
      and public.has_audit_property_assignment(p.id,u.id) limit 1;
  select i.id,i.site into strict other_id,other_site
    from gema_internal.inventory_index i join public.properties p on p.id=i.site
    where p.is_active and not i.retired and not public.has_audit_property_assignment(p.id,actor) limit 1;
  pick := jsonb_build_object('ids',array[own_id]);
  entry := public.gema_auditor_inventory_export(actor,'Vigentes',pick)::jsonb->0;
  if (entry->>'siteId')::uuid is distinct from site or (entry->>'id')::uuid is distinct from own_id
    or entry ?| array['changes','parent','actor','evidence','replacement'] then
    raise exception 'Datos inesperados';
  end if;
  for item in select * from (values
    ('Vigentes',jsonb_build_object('ids',array[other_id])),
    ('Vigentes',jsonb_build_object('ids',array[own_id,other_id])),
    ('Vigentes',jsonb_build_object('ids',array[own_id,own_id])),
    ('Vigentes',jsonb_build_object('groups',jsonb_build_array(
        jsonb_build_object('site',site),jsonb_build_object('site',other_site)))),
    ('Historial',pick),('Bajas',pick)
  ) as requests(title,selection)
  loop
    begin
      perform public.gema_auditor_inventory_export(actor,item.title,item.selection);
      raise exception 'Se aceptó una selección inválida';
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    update public.users set is_active=false where id=actor;
    perform public.gema_auditor_inventory_export(actor,'Vigentes',pick);
    raise exception 'Cuenta inactiva';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.properties set is_active=false where id=site;
    perform public.gema_auditor_inventory_export(actor,'Vigentes',pick);
    raise exception 'Edificio inactivo';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.user_properties set expires_at=now()-interval '1 second' where user_id=actor and property_id=site;
    perform public.gema_auditor_inventory_export(actor,'Vigentes',pick);
    raise exception 'Asignación vencida';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.user_properties where user_id=actor;
    perform public.gema_auditor_inventory_export(actor,'Vigentes',pick);
    raise exception 'Sin asignaciones';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
