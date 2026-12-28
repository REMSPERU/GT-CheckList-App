-- Solo el servidor llama a esta función tras validar el token con Auth.
create or replace function public.gema_web_session_profile(p_user uuid,p_session text)
returns json language sql stable security definer set search_path='' as $$
 select case when public.gema_web_session_is_active(p_user,p_session)
 then json_build_object('profile',(
   select row_to_json(profile) from (
     select id,email,username,first_name,last_name,role,is_active
     from public.users where id=p_user
   ) profile
 )) end
$$;
revoke all on function public.gema_web_session_profile(uuid,text) from public,anon,authenticated;
grant execute on function public.gema_web_session_profile(uuid,text) to service_role;
notify pgrst,'reload schema';
