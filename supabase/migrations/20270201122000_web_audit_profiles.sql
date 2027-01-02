begin;
-- Secondary responsibilities never overwrite a legacy or mobile assignment.
create table public.web_audit_assignments (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.users(id) on delete cascade,
 property_id uuid not null references public.properties(id) on delete cascade,
 assigned_by uuid not null references public.users(id),
 assigned_at timestamptz not null default now(),
 unique(user_id,property_id)
);
alter table public.web_audit_assignments enable row level security;
revoke all on public.web_audit_assignments from public,anon,authenticated;
grant select,insert,delete on public.web_audit_assignments to service_role;

create table gema_internal.web_profiles (
 session_id uuid primary key,
 account uuid not null,
 audit_mode boolean not null
);
create table gema_internal.web_preferences (
 account uuid primary key references public.users(id) on delete cascade,
 audit_mode boolean not null
);
create table gema_internal.profile_events (
 account uuid not null, session_id uuid not null, active_role public.roleenum not null,
 changed_at timestamptz not null default clock_timestamp()
);
revoke all on gema_internal.web_profiles,gema_internal.web_preferences,gema_internal.profile_events from public,anon,authenticated,service_role;

create function gema_internal.audit_mode(account_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from gema_internal.web_profiles
 where account=account_id and session_id=nullif(auth.jwt()->>'session_id','')::uuid and audit_mode)
$$;

create or replace function public.get_user_role() returns public.roleenum
language sql stable security definer set search_path='' as $$
 select case when role in ('SUPERADMIN','SUPERVISOR') and gema_internal.audit_mode(id)
 then 'AUDITOR'::public.roleenum else role end from public.users where id=auth.uid() and is_active
$$;

create or replace function public.has_audit_property_assignment(p_property_id uuid,p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path='' as $$
 select case when gema_internal.audit_mode(p_user_id) and exists(
 select from public.users where id=p_user_id and role in ('SUPERADMIN','SUPERVISOR') and is_active)
 then exists(select from public.web_audit_assignments a join public.properties p on p.id=a.property_id
 where a.user_id=p_user_id and a.property_id=p_property_id and p.is_active)
 else exists(select from public.user_properties a where a.user_id=p_user_id and a.property_id=p_property_id
 and a.assigned_at<=timezone('UTC',now()) and (a.expires_at is null or a.expires_at>timezone('UTC',now())) and (a.property_role is null or
 a.property_role in ('AUDITOR','TECNICO','SUPERVISOR','SUPERADMIN'))) end
$$;
create or replace function public.can_read_property(p_property_id uuid,p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select case
 when u.role='PROVEEDOR' then exists(select from public.company_property c join public.properties p on p.id=c.id_property
 where c.id_company=u.id_company and p.id=p_property_id and p.is_active)
 when u.role in ('AUDITOR','TECNICO') or gema_internal.audit_mode(u.id)
 then public.has_audit_property_assignment(p_property_id,u.id)
 else true end from public.users u where u.id=p_user_id and u.is_active),false)
$$;
create or replace function public.is_supervisor_or_admin() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(public.get_user_role() in ('SUPERVISOR','SUPERADMIN'),false)
$$;
create or replace function public.is_supervisor_or_admin_user() returns boolean language sql stable security definer set search_path='' as $$
 select public.is_supervisor_or_admin()
$$;
create or replace function public.is_auditor_user(p_user_id uuid default auth.uid()) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.users where id=p_user_id and (role='AUDITOR' or (id=auth.uid() and public.get_user_role()='AUDITOR')))
$$;

create or replace view gema_internal.tracking_auditors as
 select distinct a.property_id site,u.id auditor,coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.email) name
 from public.user_properties a join public.users u on u.id=a.user_id join public.properties p on p.id=a.property_id
 where u.is_active and u.role='AUDITOR' and p.is_active and (a.assigned_at at time zone 'UTC')<=statement_timestamp() and public.can_read_property(a.property_id,u.id)
 union
 select a.property_id,u.id,coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.email)
 from public.web_audit_assignments a join public.users u on u.id=a.user_id join public.properties p on p.id=a.property_id
 where u.is_active and u.role in ('SUPERADMIN','SUPERVISOR') and p.is_active;

-- Only the web server calls this after verifying the JWT. Never set a global role.
create function public.gema_web_profile(p_user uuid,p_session text,p_choose text default null)
returns json language plpgsql security definer set search_path='' as $$
declare base public.roleenum; enabled boolean; auditing boolean; sid uuid;
begin
 if not public.gema_web_session_is_active(p_user,p_session) then return null; end if;
 sid:=p_session::uuid;
 select role into base from public.users where id=p_user and is_active and archived_at is null;
 if base is null then return null; end if;
 enabled:=base in ('SUPERADMIN','SUPERVISOR') and exists(
 select from public.web_audit_assignments a join public.properties p on p.id=a.property_id where a.user_id=p_user and p.is_active);
 if base in ('SUPERADMIN','SUPERVISOR') then
   select audit_mode into auditing from gema_internal.web_profiles where session_id=sid and account=p_user;
   if p_choose is not null then
     if p_choose<>base::text and (p_choose<>'AUDITOR' or not enabled) then raise insufficient_privilege; end if;
     auditing:=p_choose='AUDITOR';
     insert into gema_internal.web_preferences values(p_user,auditing) on conflict(account) do update set audit_mode=excluded.audit_mode;
   elsif auditing is null and enabled then
     auditing:=coalesce((select audit_mode from gema_internal.web_preferences where account=p_user),false);
   end if;
   if auditing is not null and (p_choose is not null or not exists(select from gema_internal.web_profiles where session_id=sid)) then
   insert into gema_internal.web_profiles values(sid,p_user,auditing) on conflict(session_id) do update set audit_mode=excluded.audit_mode;
   insert into gema_internal.profile_events values(p_user,sid,case when auditing then 'AUDITOR'::public.roleenum else base end);
   end if;
 elsif p_choose is not null then raise insufficient_privilege;
 end if;
 return json_build_object('profile',(select json_build_object('id',id,'email',email,'username',username,'first_name',first_name,'last_name',last_name,'is_active',is_active,
 'role',case when auditing then 'AUDITOR'::public.roleenum else role end,'primary_role',role,'can_audit',enabled) from public.users where id=p_user));
end $$;
revoke all on function public.gema_web_profile(uuid,text,text) from public,anon,authenticated;
grant execute on function public.gema_web_profile(uuid,text,text) to service_role;

-- Remove direct primary-role checks from admin-only policies and operations.
do $$
declare pol record; src text;
begin
 for pol in select tablename,policyname,with_check from pg_policies where schemaname='public'
 and policyname in ('checklist_location_superadmin_read','progress_history_superadmin','progress_projects_superadmin','progress_stages_superadmin','progress_viewers_superadmin')
 loop
 execute format('alter policy %I on public.%I using ((select public.get_user_role())=''SUPERADMIN'')%s',pol.policyname,pol.tablename,
 case when pol.with_check is null then '' else ' with check ((select public.get_user_role())=''SUPERADMIN'')' end);
 end loop;
 select pg_get_functiondef('public.gema_web_asset_activity(uuid,jsonb)'::regprocedure) into src;
 if position('u.role=''SUPERADMIN''' in src)=0 then raise exception 'asset activity guard changed'; end if;
 execute replace(src,'u.role=''SUPERADMIN''','public.get_user_role()=''SUPERADMIN''');
 -- Keep the service-only legacy export. The scoped entry point derives actor and scope from the JWT.
 select pg_get_functiondef('public.gema_auditor_inventory_export(uuid,text,jsonb)'::regprocedure) into src;
 if position('where id=p_actor and role in' in src)=0 then raise exception 'export guard changed'; end if;
 execute replace(replace(src,'public.gema_auditor_inventory_export(','public.gema_profile_export('),
 'where id=p_actor and role in','where id=p_actor and id=auth.uid() and public.gema_web_session_is_active(id,auth.jwt()->>''session_id'') and public.get_user_role() in');
end $$;
revoke all on function public.gema_profile_export(uuid,text,jsonb) from public,anon;
grant execute on function public.gema_profile_export(uuid,text,jsonb) to authenticated;
create or replace function public.gema_change_property_member(
 p_actor uuid,p_property uuid,p_role text,p_assignment uuid,p_user uuid
) returns void language plpgsql security invoker set search_path='' as $$
declare previous uuid; target_role public.roleenum;
begin
 if not exists(select from public.users where id=p_actor and role='SUPERADMIN' and is_active and archived_at is null)
 or p_role not in ('AUDITOR','TECNICO') or p_role is null or (p_assignment is null and p_user is null)
 then raise exception 'invalid request'; end if;
 perform 1 from public.properties where id=p_property and (is_active or p_user is null) for update;
 if not found then raise exception 'inactive property'; end if;
 if p_assignment is not null then
   select a.user_id into previous from public.user_properties a join public.users u on u.id=a.user_id
   where a.id=p_assignment and a.property_id=p_property and u.role::text=p_role
   and u.is_active and u.archived_at is null and (a.expires_at is null or a.expires_at>timezone('UTC',now()))
   and a.assigned_at<=timezone('UTC',now()) for update of a,u;
   if not found and p_role='AUDITOR' then
     select user_id into previous from public.web_audit_assignments where id=p_assignment and property_id=p_property for update;
   end if;
   if previous is null or previous=p_user then raise exception 'stale assignment'; end if;
 end if;
 if p_user is not null then
   select role into target_role from public.users where id=p_user and (role::text=p_role or (p_role='AUDITOR' and role in ('SUPERADMIN','SUPERVISOR')))
     and is_active and archived_at is null for update;
   if not found then raise exception 'invalid member'; end if;
   if target_role::text<>p_role then
     insert into public.web_audit_assignments(user_id,property_id,assigned_by) values(p_user,p_property,p_actor);
   else
     -- An expired row still occupies the unique user/site key. Never replace a live or scheduled assignment.
     insert into public.user_properties as a(user_id,property_id,assigned_by,property_role,assignment_reason,assigned_at)
     values(p_user,p_property,p_actor,target_role,'Información general',timezone('UTC',now()))
     on conflict (user_id,property_id) do update
       set assigned_at=excluded.assigned_at,assigned_by=excluded.assigned_by,
           assignment_reason=excluded.assignment_reason,property_role=excluded.property_role,
           expires_at=null,updated_at=timezone('UTC',now())
       where a.expires_at<=timezone('UTC',now());
     if not found then raise exception 'assignment already exists'; end if;
   end if;
   insert into public.gema_account_history(actor_id,target_id,action) values(p_actor,p_user,'assign_property');
 end if;
 if previous is not null then
   delete from public.web_audit_assignments where id=p_assignment and property_id=p_property;
   delete from public.user_properties where id=p_assignment and property_id=p_property;
   insert into public.gema_account_history(actor_id,target_id,action) values(p_actor,previous,'remove_property');
 end if;
end $$;
revoke all on function public.gema_change_property_member(uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.gema_change_property_member(uuid,uuid,text,uuid,uuid) to service_role;
-- Resolve scope once per query, never once per equipment row.
alter policy gema_equipos_read on public.equipos using (
 case when (select public.get_user_role()) in ('SUPERADMIN','SUPERVISOR') then (select public.can_read_property(null))
 when (select public.get_user_role()) in ('AUDITOR','TECNICO','PROVEEDOR')
 then id_property in (select p.id from public.properties p where public.can_read_property(p.id))
 else false end
);
notify pgrst,'reload schema';

commit;
