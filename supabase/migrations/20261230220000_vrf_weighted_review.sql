-- Solo las nuevas revisiones llevan la marca 60/40. No reescribir cierres ni respuestas.
do $patch$
declare src text;
begin
 src:=pg_get_functiondef('gema_internal.gema_vrf_checklist(uuid,integer,jsonb)'::regprocedure);
 if src not like '%''distribution'',''60/40''%' then
  src:=replace(src,'for item in select value from jsonb_array_elements(members) loop',$new$if (select count(*) from jsonb_array_elements(members) m where (m->>'out')::boolean)<>1
     or jsonb_array_length(members)<2 then raise exception 'Revisa la composición del sistema.'; end if;
  for item in select value from jsonb_array_elements(members) loop
   if down and item->>'id'<>g.lead_id::text then continue; end if;$new$);
  src:=replace(src,'score:=score+case when down','score:=score+(case when item->>''id''=g.lead_id::text then 0.60 else 0.40/(jsonb_array_length(members)-1) end)*case when down');
  src:=replace(src,'round(score/jsonb_array_length(members),2)','round(score,2)');
  src:=replace(src,'''principal_down'',down,','''principal_down'',down,''distribution'',''60/40'',');
  src:=replace(src,'''bad'',bad,','''bad'',bad,''omitted'',case when down then jsonb_array_length(members)-1 else 0 end,');
  if src not like '%then continue; end if;%' or src not like '%0.40/(jsonb_array_length%'
     or src not like '%round(score,2)%' or src not like '%''omitted''%' or src not like '%''distribution'',''60/40''%'
     then raise exception 'Versión inesperada del checklist VRV'; end if;
  execute src;
 end if;

 src:=pg_get_functiondef('public.operation_reading(public.checklist_response)'::regprocedure);
 if src not like '%vrf_lead%' then
  src:=replace(src,'select jsonb_build_object(''id'',r.id,',$new$select case when r.respuestas_json#>>'{vrf,distribution}'='60/40'
    and r.respuestas_json#>>'{vrf,principal}'=r.equipo_id::text
    then '{"vrf_lead":true}'::jsonb else '{}'::jsonb end || jsonb_build_object('id',r.id,$new$);
  if src not like '%vrf_lead%' then raise exception 'Lectura incompatible'; end if;
  execute src;
 end if;

 -- El sistema conserva su peso conjunto. La falla del condensador absorbe
 -- ese peso sin inventar lecturas para las unidades que no se inspeccionaron.
 src:=pg_get_functiondef('public.operation_result(jsonb)'::regprocedure);
 if src not like '%vrf_lead%' then
  src:=replace(src,'from jsonb_each(leaves) a(k,v)','from weighted');
  src:=replace(src,'with components as (',$new$with base as materialized (
    select k,v from jsonb_each(leaves) a(k,v)
  ), systems as (
    select v->>'vrf' sid, sum((v->>'weight')::numeric) total, count(*)-1 n,
      max(k) filter(where v#>>'{reading,vrf_lead}'='true') principal,
      bool_or(v#>>'{reading,status}'='inoperativo') filter(where v#>>'{reading,vrf_lead}'='true') down
    from base where v->>'vrf' is not null group by 1
    having count(*)>1 and count(*) filter(where v#>>'{reading,vrf_lead}'='true')=1
  ), weighted as (
    select case when s.sid is null then v
      when k=s.principal then v||jsonb_build_object('weight',case when s.down then s.total else s.total*0.60 end)
      when s.down then v||jsonb_build_object('weight',0,'reading',null)
      else v||jsonb_build_object('weight',s.total*0.40/s.n) end v
    from base left join systems s on s.sid=v->>'vrf'
  ), components as ($new$);
  if src not like '%vrf_lead%' or src not like '%from weighted%' then raise exception 'Cierre incompatible'; end if;
  execute src;
 end if;
end $patch$;
