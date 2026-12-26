-- Only the server writes these rows. Capture the schedule, the labels and the
-- outcome, never the answers, media or location. All day boundaries are in Lima.
create table public.compliance_calendar (
  work_day date primary key
);

create table public.compliance_queue (
  response_id uuid primary key,
  received_at timestamptz not null
);
create index compliance_queue_receipt on public.compliance_queue(received_at,response_id);

create table public.compliance_closures (
  property_id uuid not null references public.properties(id),
  work_day date not null references public.compliance_calendar(work_day),
  revision integer not null check (revision > 0),
  recorded_at timestamptz not null default clock_timestamp(),
  on_time integer not null check (on_time >= 0),
  late integer not null check (late >= 0),
  pending integer not null check (pending >= 0),
  overdue integer not null check (overdue >= 0),
  working_day boolean not null,
  has_activity boolean not null,
  correction jsonb,
  primary key (property_id,work_day,revision),
  check ((revision = 1) = (correction is null))
);

-- A correction appends only the affected occurrences. A multi-day window
-- appears once per day, but counts only once in a report covering those days.
create table public.compliance_slots (
  property_id uuid not null,
  work_day date not null,
  revision integer not null,
  property_name text not null,
  system_id uuid not null,
  specialty text not null,
  category text not null,
  component text,
  root_id uuid not null,
  asset_id uuid not null,
  code text,
  frequency text not null,
  period_start date not null,
  deadline timestamp not null,
  seq integer not null,
  response_id uuid,
  submitted timestamp,
  status text not null check (status in ('pending','overdue','on_time','late')),
  closed boolean not null,
  schedule_id uuid not null,
  type_id uuid not null,
  tz text not null,
  workdays date[] not null,
  window_start time not null,
  window_end time not null,
  primary key (property_id,work_day,asset_id,period_start,seq,revision),
  foreign key (property_id,work_day,revision)
    references public.compliance_closures(property_id,work_day,revision)
    deferrable initially deferred,
  check ((response_id is null) = (submitted is null)),
  check ((response_id is null) = (status in ('pending','overdue')))
);
create index compliance_slots_period on public.compliance_slots(asset_id,period_start,work_day)
  where revision=1 and seq=1;

alter table public.compliance_calendar enable row level security;
alter table public.compliance_queue enable row level security;
alter table public.compliance_closures enable row level security;
alter table public.compliance_slots enable row level security;
revoke all on public.compliance_calendar,public.compliance_queue,
  public.compliance_closures,public.compliance_slots from public,anon,authenticated;

create function public.compliance_require_admin(p_property uuid) returns void
language plpgsql stable security invoker set search_path='' as $$
begin
  if public.get_user_role() is distinct from 'SUPERADMIN'
    or not coalesce(public.can_read_property(p_property),false) then
    raise insufficient_privilege;
  end if;
  if p_property is null then raise invalid_parameter_value; end if;
end $$;
revoke all on function public.compliance_require_admin(uuid) from public,anon,authenticated;
