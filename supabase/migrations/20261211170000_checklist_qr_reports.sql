create table public.checklist_qr_reports (
  id uuid primary key,
  asset_id uuid not null references public.equipos(id),
  reported_by uuid not null default auth.uid() references public.users(id),
  reported_at timestamptz not null default now(),
  resolved boolean not null default false
);
create index checklist_qr_reports_pending on public.checklist_qr_reports (reported_at desc) where not resolved;
alter table public.checklist_qr_reports enable row level security;
revoke all on public.checklist_qr_reports from anon, authenticated, public;
grant select, insert(id,asset_id,reported_by,reported_at), update(resolved) on public.checklist_qr_reports to authenticated;
create policy report_equipment_qr on public.checklist_qr_reports for insert to authenticated
with check (reported_by = (select auth.uid()) and public.get_user_role() = 'TECNICO'
  and exists (select 1 from public.equipos e where e.id=asset_id and public.can_read_property(e.id_property)));
create policy read_equipment_qr_reports on public.checklist_qr_reports for select to authenticated
using (reported_by = (select auth.uid()) or (public.get_user_role() in ('SUPERADMIN','SUPERVISOR','AUDITOR')
  and exists (select 1 from public.equipos e where e.id=asset_id and public.can_read_property(e.id_property))));
create policy resolve_equipment_qr_reports on public.checklist_qr_reports for update to authenticated
using (public.get_user_role() in ('SUPERADMIN','SUPERVISOR') and
  exists (select 1 from public.equipos e where e.id=asset_id and public.can_read_property(e.id_property)))
with check (resolved);
