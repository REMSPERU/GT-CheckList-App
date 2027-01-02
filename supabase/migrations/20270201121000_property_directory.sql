-- Directory details are shared by contact identity. Access is always user_properties.
create table public.property_contacts (
 id uuid primary key default gen_random_uuid(),
 details jsonb not null check (jsonb_typeof(details)='object'),
 property_ids uuid[] not null check(cardinality(property_ids)>0),
 revision int not null default 1,
 updated_at timestamptz not null default now(),
 updated_by uuid references public.users(id) on delete set null
);
create index property_contacts_members on public.property_contacts using gin(property_ids);
alter table public.property_contacts enable row level security;
revoke all on public.property_contacts from public, anon, authenticated;
grant select,insert,update,delete on public.property_contacts to service_role;

-- Import only once. Equal names alone are insufficient to merge people.
create function public.gema_import_property_contacts() returns void
language sql security invoker set search_path='' as $$
 with entries as (
  select property_id, p - 'shared' as detail,
    case when length(p->>'phone')=9 or length(p->>'email')>0 then null
         else property_id end as separate
  from public.property_information cross join lateral jsonb_array_elements(sheet->'people') as p
  where p->>'group' in ('Administración','Supervisión')
 )
 insert into public.property_contacts(details,property_ids)
 select detail,array_agg(distinct property_id order by property_id)
 from entries group by detail,separate;
 update public.property_information i set sheet=jsonb_set(sheet,'{people}',
   coalesce((select jsonb_agg(p) from jsonb_array_elements(i.sheet->'people') p where p->>'group'='Equipo GEMA' and p->>'role'='Auditor'),'[]'::jsonb))
 where jsonb_array_length(i.sheet->'people')>0;
$$;
revoke all on function public.gema_import_property_contacts() from public,anon,authenticated;
select public.gema_import_property_contacts();

-- Replacement and audit events commit together. Do not modify the account's role.
create function public.gema_change_property_member(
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
   and u.is_active and u.archived_at is null and (a.expires_at is null or a.expires_at>now())
   and a.assigned_at<=now() for update of a,u;
   if not found or previous=p_user then raise exception 'stale assignment'; end if;
 end if;
 if p_user is not null then
   select role into target_role from public.users where id=p_user and role::text=p_role
     and is_active and archived_at is null for update;
   if not found then raise exception 'invalid member'; end if;
   insert into public.user_properties(user_id,property_id,assigned_by,property_role,assignment_reason)
     values(p_user,p_property,p_actor,target_role,'Información general');
   insert into public.gema_account_history(actor_id,target_id,action) values(p_actor,p_user,'assign_property');
 end if;
 if previous is not null then
   delete from public.user_properties where id=p_assignment and property_id=p_property;
   insert into public.gema_account_history(actor_id,target_id,action) values(p_actor,previous,'remove_property');
 end if;
end $$;
revoke all on function public.gema_change_property_member(uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.gema_change_property_member(uuid,uuid,text,uuid,uuid) to service_role;
notify pgrst,'reload schema';
