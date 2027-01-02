-- Keep existing grants and SELECT scope. A permissive policy cannot bypass
-- these checks. Use the same assignment test for both versions of the row.
create policy gema_inmueble_create on public.properties
  as restrictive for insert to authenticated
  with check ((select public.get_user_role()) in ('SUPERADMIN', 'SUPERVISOR'));

create policy gema_inmueble_edit on public.properties
  as restrictive for update to authenticated
  using (
    (select public.get_user_role()) in ('SUPERADMIN', 'SUPERVISOR')
    or (
      (select public.get_user_role()) = 'AUDITOR'
      and public.has_audit_property_assignment(id, (select auth.uid()))
    )
  );
