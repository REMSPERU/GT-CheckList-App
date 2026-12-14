-- The checklist stays readable to its normal audience. Only the superadmin
-- can read the location captured during that visit.
lock table public.checklist_response in share row exclusive mode;

create table public.checklist_response_locations (
  client_submission_id uuid primary key
    references public.checklist_response (client_submission_id)
    on update cascade on delete cascade deferrable initially deferred,
  location jsonb
);

alter table public.checklist_response_locations enable row level security;
revoke all on public.checklist_response_locations from public, anon, authenticated;
grant select on public.checklist_response_locations to authenticated;
create policy checklist_location_superadmin_read
on public.checklist_response_locations for select to authenticated
using (exists (
  select 1 from public.users u
  where u.id = (select auth.uid()) and u.is_active and u.role = 'SUPERADMIN'
));

-- A row even for submissions without GPS makes the original observation
-- immutable across retries using ON CONFLICT (client_submission_id) DO NOTHING.
insert into public.checklist_response_locations (client_submission_id, location)
select client_submission_id, nullif(respuestas_json #> '{verification,location}', 'null'::jsonb)
from public.checklist_response;

update public.checklist_response
set respuestas_json = respuestas_json #- '{verification,location}'
where (respuestas_json -> 'verification') ? 'location';

create function public.separate_checklist_location()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  evidence jsonb := nullif(new.respuestas_json #> '{verification,location}', 'null'::jsonb);
begin
  if tg_op = 'INSERT' then
    insert into public.checklist_response_locations (client_submission_id, location)
    values (new.client_submission_id, evidence)
    on conflict (client_submission_id) do nothing;
  elsif (new.respuestas_json -> 'verification') ? 'location' then
    update public.checklist_response_locations
    set location = evidence
    where client_submission_id = old.client_submission_id;
  end if;
  new.respuestas_json := new.respuestas_json #- '{verification,location}';
  return new;
end;
$$;
revoke all on function public.separate_checklist_location() from public, anon, authenticated;
create trigger separate_checklist_location
before insert or update of respuestas_json on public.checklist_response
for each row execute function public.separate_checklist_location();
