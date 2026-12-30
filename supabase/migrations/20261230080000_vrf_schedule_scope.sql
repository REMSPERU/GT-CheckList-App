-- Un destino por sistema. Mantener visibles las agrupaciones incompletas,
-- sin incluirlas en los horarios ni exponer el inventario técnico completo.
create function public.gema_vrf_schedule_scope(p uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare prefix text;
begin
 if coalesce(public.get_user_role()::text,'') not in ('SUPERADMIN','SUPERVISOR','AUDITOR')
    or not coalesce(public.gema_web_session_is_active(auth.uid(),auth.jwt()->>'session_id'),false)
    or not exists(select from auth.users where id=auth.uid() and deleted_at is null and (banned_until is null or banned_until<=now()))
 then raise insufficient_privilege; end if;
 select upper(trim(code)) into prefix from public.properties
 where id=p and is_active and public.can_read_property(p);
 if not found then raise insufficient_privilege; end if;

 return (with members as (
   select l.num,jsonb_agg(jsonb_build_object('code',e.codigo,
      'out',e.equipment_detail->>'tipo'='condensador','place',e.ubicacion) order by e.codigo,e.id) units
   from gema_internal.vrf_links l join public.equipos e on e.id=l.asset and e.id_property=l.site
   where l.site=p and not gema_internal.retired(e.estatus) group by l.num
 )
 select coalesce(jsonb_agg(jsonb_build_object('num',s.num,'lead',g.lead_id,'prefix',prefix,
   'units',coalesce(m.units,'[]'::jsonb)) order by s.num),'[]'::jsonb)
 from gema_internal.vrf_systems s left join gema_internal.vrf_groups g using(site,num)
 left join members m on m.num=s.num where s.site=p and not s.removed);
end $$;
revoke all on function public.gema_vrf_schedule_scope(uuid) from public,anon;
grant execute on function public.gema_vrf_schedule_scope(uuid) to authenticated;

-- Comprobar que el principal sigue en el mismo sistema antes de guardar.
-- El guardado común resuelve versiones, vigencia, días y restablecimiento.
create function public.save_vrf_schedule_override(
 p_schedule_id uuid,p_equipo_id uuid,p_num integer,p_expected_id uuid,
 p_frequency text,p_window_start time,p_window_end time,p_work_days smallint[]
) returns uuid language plpgsql security definer set search_path='' as $$
declare p uuid;
begin
 if public.get_user_role() is distinct from 'SUPERADMIN'
    or not coalesce(public.gema_web_session_is_active(auth.uid(),auth.jwt()->>'session_id'),false)
    or not exists(select from auth.users where id=auth.uid() and deleted_at is null and (banned_until is null or banned_until<=now()))
 then raise insufficient_privilege; end if;
 select s.property_id into p from public.checklist_schedules s
 join public.equipamentos t on t.id=s.equipamento_id and t.abreviatura='VRF'
 join public.properties b on b.id=s.property_id and b.is_active
 where s.id=p_schedule_id and public.can_read_property(s.property_id);
 if not found then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended('vrf:'||p::text,0));
 if not exists(select from gema_internal.vrf_groups g where g.site=p and g.num=p_num and g.lead_id=p_equipo_id)
   or p_expected_id='00000000-0000-0000-0000-000000000000'::uuid
 then raise exception 'El sistema cambió. Vuelve a abrir su programación.' using errcode='40001'; end if;
 return public.save_checklist_schedule_override(p_schedule_id,p_equipo_id,p_frequency,p_window_start,p_window_end,p_work_days,p_expected_id);
end $$;
revoke all on function public.save_vrf_schedule_override(uuid,uuid,integer,uuid,text,time,time,smallint[]) from public,anon;
grant execute on function public.save_vrf_schedule_override(uuid,uuid,integer,uuid,text,time,time,smallint[]) to authenticated;
notify pgrst,'reload schema';
