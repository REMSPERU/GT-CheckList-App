-- Solo en la copia local con al menos una sesión de superadministrador.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;

do $$
declare
  actor uuid;
  sid uuid;
  asset_id uuid;
  params jsonb;
  page jsonb;
  result jsonb;
begin
  select u.id, s.id into strict actor, sid from public.users u
    join auth.sessions s on s.user_id=u.id
    where u.is_active and u.role='SUPERADMIN'
    and public.gema_web_session_is_active(u.id,s.id::text) limit 1;
  select id into strict asset_id from public.equipos where codigo='LEU-FACO-008' limit 1;
  assert not has_function_privilege('anon','public.gema_web_asset_activity(uuid,jsonb)','execute');
  assert has_function_privilege('authenticated','public.gema_web_asset_activity(uuid,jsonb)','execute');
  assert not has_function_privilege('authenticated','public.gema_asset_journal(jsonb)','execute');
  assert not has_function_privilege('authenticated','public.gema_asset_link(uuid)','execute');

  perform set_config('request.jwt.claims',json_build_object('sub',actor,'session_id',sid,'role','authenticated')::text,true);
  params:=jsonb_build_object('asset',asset_id,'size',12,'offset',0);
  result:=public.gema_web_asset_activity(asset_id,params);
  assert result->'journal'=public.gema_asset_journal(params)::jsonb;
  assert result->'link' is not distinct from coalesce(public.gema_asset_link(asset_id)::jsonb,'null'::jsonb);
  assert public.gema_web_asset_activity(asset_id,null)::jsonb->'journal'='null'::jsonb;
  foreach page in array array[
    '{"size":12}'::jsonb,
    '{"q":"LEU-FACO","size":12,"offset":12}'::jsonb,
    params||'{"size":3}'::jsonb,
    params||'{"kind":"Checklist"}'::jsonb,
    params||'{"from":"2026-12-01","to":"2026-12-21"}'::jsonb
  ] loop
    assert public.gema_web_asset_activity(null,page)::jsonb->'journal'=public.gema_asset_journal(page)::jsonb;
  end loop;
  begin
    perform public.gema_web_asset_activity(null,'{"size":5000}');
    raise exception 'Se permitió exportación masiva';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.gema_web_asset_activity(gen_random_uuid(),params);
    raise exception 'Se permitió un historial de otro activo';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.users set role='TECNICO' where id=actor;
    perform public.gema_web_asset_activity(asset_id,params);
    raise exception 'Se permitió acceso de técnico';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.users set is_active=false where id=actor;
    perform public.gema_web_asset_activity(asset_id,params);
    raise exception 'Se permitió acceso inactivo';
  exception when insufficient_privilege then null;
  end;
  begin
    update auth.users set banned_until=now()+interval '1 hour' where id=actor;
    perform public.gema_web_asset_activity(asset_id,params);
    raise exception 'Se permitió acceso bloqueado';
  exception when insufficient_privilege then null;
  end;
  begin
    perform set_config('request.jwt.claims',json_build_object('sub',actor,'session_id',gen_random_uuid())::text,true);
    perform public.gema_web_asset_activity(asset_id,params);
    raise exception 'Se permitió acceso sin sesión';
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK ficha, historial, búsqueda, filtros, paginación, sesión, cuenta y permisos';
end $$;
rollback;
