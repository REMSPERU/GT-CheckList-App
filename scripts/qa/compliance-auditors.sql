-- Local only. Compare the portfolio against an assigned property and the unfiltered report.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
set local statement_timeout='90s';
do $$
declare actor uuid; sid uuid;
begin
  select u.id,s.id into strict actor,sid from public.users u join auth.sessions s on s.user_id=u.id
  where u.is_active and u.role='SUPERADMIN' and public.gema_web_session_is_active(u.id,s.id::text) limit 1;
  perform set_config('request.jwt.claims',json_build_object('sub',actor,'session_id',sid,'role','authenticated')::text,true);
  assert not has_function_privilege('anon','public.checklist_portfolio_auditors()','execute');
end $$;
set local role authenticated;
do $test$
declare
  lo date:='2026-12-16'; hi date:='2026-12-22';
  site uuid; ids uuid[]; a jsonb; b jsonb; x jsonb; detail jsonb; expected integer;
begin
  select sites[1],array_agg(id) into strict site,ids
  from public.checklist_portfolio_auditors() where cardinality(sites)=1
  group by sites[1] order by count(*) desc limit 1;
  a:=public.get_checklist_portfolio(lo,hi,p_property=>site);
  b:=public.get_checklist_portfolio(lo,hi,p_auditors=>ids);
  assert (a-'properties')=(b-'properties') and jsonb_array_length(b->'properties')=1;
  assert b=public.get_checklist_portfolio(lo,hi,p_auditors=>ids[1:1]);
  assert public.checklist_portfolio_history(lo,hi,site)=public.checklist_portfolio_history(lo,hi,p_auditors=>ids);
  assert (public.get_checklist_portfolio(lo,hi,p_property=>gen_random_uuid(),p_auditors=>ids)->>'count')='0';
  assert (public.get_checklist_portfolio(lo,hi,p_auditors=>array[gen_random_uuid()])->>'count')='0';
  assert public.get_checklist_portfolio(lo,hi)=public.get_checklist_portfolio(lo,hi,p_auditors=>'{}');
  x:=b->'types'->0;
  if x is not null then
    detail:=public.get_checklist_portfolio(lo,hi,site,(x->>'system_id')::uuid,
      p_frequency=>x->>'frequency',p_detail=>x,p_auditors=>ids);
    assert (detail->>'count')::integer > 0;
    assert not exists (select from jsonb_array_elements(detail->'items') r where (r->>'property_id')::uuid<>site);
  end if;
  select array_agg(distinct id),count(distinct s) into ids,expected
    from public.checklist_portfolio_auditors(),unnest(sites) s;
  assert jsonb_array_length(public.get_checklist_portfolio(lo,hi,p_auditors=>ids)->'properties')=expected;
  assert not has_function_privilege('anon','public.checklist_portfolio_technicians()','execute');
  select t.sites[1],array_agg(t.id) into strict site,ids
  from public.checklist_portfolio_technicians() t where cardinality(t.sites)=1
  group by t.sites[1] order by count(*) desc limit 1;
  a:=public.get_checklist_portfolio(lo,hi,p_property=>site);
  b:=public.get_checklist_portfolio(lo,hi,p_technicians=>ids);
  assert (a-'properties'-'contributions')=(b-'properties'-'contributions');
  assert jsonb_array_length(b->'contributions')=cardinality(ids);
  assert public.checklist_portfolio_history(lo,hi,site)=public.checklist_portfolio_history(lo,hi,p_technicians=>ids);
  assert (public.get_checklist_portfolio(lo,hi,p_auditors=>array[gen_random_uuid()],p_technicians=>ids)->>'count')='0';
  assert (public.get_checklist_portfolio(lo,hi,p_technicians=>array[gen_random_uuid()])->>'count')='0';
  assert not exists (
    select from jsonb_array_elements(b->'contributions') u where (u->>'completed')::integer<>(
      select count(*) from public.property_checklist_entries(site,lo,hi) e
      join public.checklist_response r on r.id=e.response_id
      where r.user_created=(u->>'id')::uuid and e.status in ('on_time','late')
    )
  );
  raise notice 'OK: % unique sites, single site totals, history, detail, empty filters and missing assignments',expected;
end $test$;
rollback;
