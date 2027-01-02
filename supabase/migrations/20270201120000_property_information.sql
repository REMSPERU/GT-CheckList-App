-- Extended property sheet. Directory entries never grant application access.
create table public.property_information (
  property_id uuid primary key references public.properties(id) on delete cascade,
  revision integer not null default 1 check (revision > 0),
  sheet jsonb not null check (jsonb_typeof(sheet) = 'object'),
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.property_information enable row level security;
revoke all on public.property_information from public, anon, authenticated;
grant select, insert, update on public.property_information to service_role;
notify pgrst, 'reload schema';
