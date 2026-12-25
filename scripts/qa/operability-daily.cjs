// Local, disposable PostgreSQL. Load @electric-sql/pglite from NODE_PATH.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const db = new PGlite();
const id = i => '00000000-0000-0000-0000-' + String(i).padStart(12, '0');
const prop = id(1);
const sql = async q => (await db.query(q)).rows;
const first = async q => (await sql(q))[0];
const migration = name =>
  db.exec(
    readFileSync(
      join(__dirname, '../../supabase/migrations', name + '.sql'),
      'utf8',
    ),
  );
// Run the same synthetic set against the previous RPC and the daily close.
// These counts illustrate Leuro's reference weights, not actual submissions.
async function checkCoverageParity() {
  await db.exec(`begin;
    delete from equipos;
    create temporary table reference_assets as
    with families(family,n,done,base) as (values
      ('Chillers',4,4,22),('Bombas HVAC',18,18,10),('Torres',5,5,9),
      ('Presurización',5,0,15),('CO',4,0,9),('Inyección',4,0,6),
      ('Fan coils',77,60,5),('Splits',11,0,4),('Jet fans',7,0,4),('Ablandadores',2,2,3))
    select gen_random_uuid() asset_id,family,base,i<=done evaluated,
      case when family='Chillers' then case when i=4 then 126 else 460 end else 1 end factor
    from families cross join lateral generate_series(1,n) i;
    insert into equipos(id,id_property,id_equipamento,codigo)
      select asset_id,'${prop}','${id(20)}',family from reference_assets;
    insert into checklist_weights(property_id,weights,families,factors)
      select '${prop}','{}',jsonb_object_agg(family,base)||'{"UMA":7,"Extracción general":6}'::jsonb,
        jsonb_object_agg(asset_id,jsonb_build_object('family',family,'factor',factor)) from reference_assets;
    insert into checklist_response(equipo_id,equipamento_id,respuestas_json,submitted_at,created_at,frequency,period_start)
      select asset_id,'${id(20)}','{"resumen":{"estado_operatividad":"operativo","puntaje_obtenido":100,"ponderado_total":100}}',
        now()-interval '1 day',now()-interval '1 day','SEMANAL',(now() at time zone 'America/Lima')::date-2
      from reference_assets where evaluated;
  `);
  const metric = () =>
    first(`select * from get_gema_property_indicators('${prop}')`);
  const previous = await metric();
  // Injection and extraction were assigned in the GT workbook but their
  // catalog types have no parent. Never include unrelated unmapped assets.
  await db.exec(`
    insert into equipamentos values ('${id(25)}','Inyección',null),('${id(26)}','CO',null);
    update equipos set id_equipamento=case when codigo='CO' then '${id(26)}'::uuid else '${id(25)}'::uuid end
    where codigo in ('CO','Inyección');
    insert into equipos(id,id_property,id_equipamento,codigo)
      values (gen_random_uuid(),'${prop}','${id(25)}','Sin asignación');
  `);
  await migration('20261216120000_operability_distribution');
  await migration('20261216121000_operability_daily');
  await db.exec('truncate operation_calendar; select run_operation_close()');
  for (const row of [previous, await metric()]) {
    assert.equal(row.assessed_assets, 89);
    assert.equal(row.hvac_assets, 137);
    assert.equal(
      ((100 * row.assessed_assets) / row.hvac_assets).toFixed(2),
      '64.96',
    );
    assert.equal(Number(row.coverage), 55.05);
  }
  await db.exec('rollback');
}
async function testRecoveredHistory() {
  const recover = () => migration('20261225193000_operation_recover_history');
  const history = () =>
    sql(
      `select to_jsonb(c) as row from operation_closures c order by property_id,work_day,revision`,
    );
  await db.exec(`
    savepoint recovery;
    alter table checklist_response add period_end date;
    create table equipos_historial(equipo_id uuid,changed_at timestamptz,version int,new_data jsonb);
    insert into equipos_historial
      select id,'2026-11-01 00:00-05',1,to_jsonb(e) from equipos e where id_property='${prop}';
    insert into equipos_historial
      select equipo_id,'2026-12-06 00:00-05',2,new_data||'{"estatus":"INACTIVO"}'::jsonb
      from equipos_historial where equipo_id='${id(31)}';
    update checklist_schedules set frequency='DIARIA',start_date='2026-12-12' where property_id='${prop}';
    truncate operation_calendar,operation_closures,operation_queue,checklist_response;
    insert into operation_calendar values('2026-12-15'),('2026-12-16');
    alter table checklist_response disable trigger user;
    insert into checklist_response(equipo_id,equipamento_id,respuestas_json,submitted_at,created_at,
      frequency,period_start,period_end,extraordinary_assignment_id)
      select e.id,e.id_equipamento,jsonb_build_object('resumen',jsonb_build_object('estado_operatividad',x.status)),
        x.at_time::timestamptz,x.at_time::timestamptz+interval '1 hour',x.frequency,x.start_day::date,x.end_day::date,
        case when x.extra then gen_random_uuid() end
      from (values
        ('E-30','2026-11-30 23:59-05','DIARIA','2026-11-30','2026-11-30','stand_by',false),
        ('E-30','2026-12-02 23:59-05','SEMANAL','2026-12-01','2026-12-14','inoperativo',false),
        ('E-31','2026-12-04 09:00-05','SEMANAL','2026-12-01','2026-12-07','stand_by',false),
        ('E-34','2026-12-09 09:00-05','DIARIA','2026-12-09','2026-12-09','stand_by',false),
        ('E-35','2026-12-10 10:00-05','DIARIA','2026-12-10','2026-12-10','inoperativo',false),
        ('E-30','2026-12-11 11:00-05','DIARIA','2026-12-11','2026-12-11','stand_by',true),
        ('E-30','2026-12-15 12:00-05','DIARIA','2026-12-15','2026-12-15','stand_by',false),
        ('E-30','2026-12-16 12:00-05','DIARIA','2026-12-16','2026-12-16','inoperativo',false)
      ) x(code,at_time,frequency,start_day,end_day,status,extra) join equipos e on e.codigo=x.code;
    alter table checklist_response enable trigger user;
  `);
  await migration('20261225184000_operation_initial_result');
  const existing = await history();
  assert.equal(existing.length, 1);
  assert.equal(existing[0].row.work_day, '2026-12-15');
  await recover();
  const recovered = await history();
  // The saved week ends on the 7th despite the malformed end date and
  // today's daily schedule. A partial split only counts if a part failed.
  assert.deepEqual(
    recovered.map(({ row }) => [
      row.work_day,
      row.result.assessed,
      row.result.percent,
    ]),
    [
      ['2026-12-02', 1, 0],
      ['2026-12-03', 1, 0],
      ['2026-12-04', 2, 50],
      ['2026-12-05', 2, 50],
      ['2026-12-06', 1, 0],
      ['2026-12-07', 1, 0],
      ['2026-12-10', 1, 0],
      ['2026-12-15', 1, 100],
    ],
  );
  assert.ok(recovered.every(({ row }) => row.result.reconstructed === true));
  assert.deepEqual(recovered.at(-1), existing[0]);
  assert.equal(recovered[4].row.leaves[id(31)], undefined);
  assert.equal(recovered[6].row.leaves[id(35)].root, id(32));
  const reading = recovered[0].row.leaves[id(30)].reading;
  assert.equal(
    Date.parse(reading.received) - Date.parse(reading.submitted),
    3600000,
  );
  await recover();
  assert.deepEqual(await history(), recovered);
  assert.deepEqual(
    await sql(
      'select work_day::text as day from operation_calendar order by 1',
    ),
    [{ day: '2026-12-15' }, { day: '2026-12-16' }],
  );
  assert.deepEqual(await sql('select * from operation_queue'), []);
  await db.exec('rollback to savepoint recovery');
  console.log(
    'OK: recuperación histórica de diciembre, vigencia, bajas, huecos e idempotencia',
  );
}
async function testDisplayDay() {
  const day = 'operation_work_day(statement_timestamp())';
  const report = async (date = 'null') =>
    (await first(`select get_operation_report('${prop}',${date}) rpt`)).rpt;
  const gallery = async () =>
    first('select * from get_gema_property_indicators()');
  await db.exec(`
    begin;
    create table users(id uuid primary key,first_name text,last_name text,username text);
    alter table checklist_response add user_created uuid, add equipo_ubicacion text, add total_observed integer;
    alter table checklist_schedules add work_days int[];
    create table checklist_workday_exceptions(exception_date date,is_working_day boolean);
    create table checklist_workday_config(work_days int[]);
    truncate operation_calendar,operation_closures,operation_queue,checklist_response;
    insert into operation_calendar values(${day});
    insert into checklist_response(equipo_id,equipamento_id,respuestas_json,submitted_at,frequency,period_start)
      values ('${id(30)}','${id(20)}','{"resumen":{"estado_operatividad":"inoperativo"}}',
        (${day}-1+time '22:00') at time zone 'America/Lima','SEMANAL',${day}-1);
  `);
  await migration('20261224123000_operation_timeline');
  await migration('20261225183000_operation_latest_result');
  await migration('20261225184000_operation_initial_result');
  const { yesterday, previous } = await first(
    `select ${day}::text yesterday, (${day}-1)::text previous`,
  );
  const initial = await report();
  assert.equal(initial.metrics.snapshot.day, yesterday);
  assert.equal(initial.metrics.percent, 0);
  assert.equal(initial.metrics.snapshot.pending, false);
  assert.equal(initial.metrics.snapshot.readings.length, 1);
  assert.equal(
    (await first(`select get_operation_timeline('${prop}',${day},${day}) rows`))
      .rows[0].reconstructed,
    true,
  );
  // A changed schedule must not extend a legacy reading's validity.
  await db.exec(`
    truncate operation_closures;
    update checklist_response set frequency='DIARIA',
      checklist_schedule_id=(select id from checklist_schedules where property_id='${prop}' and equipamento_id='${id(20)}');
  `);
  await migration('20261225184000_operation_initial_result');
  assert.equal((await report()).metrics.snapshot.day, previous);
  await migration('20261225184000_operation_initial_result');
  assert.equal((await report()).days.length, 1);
  await db.exec(`
    insert into operation_closures(property_id,work_day,revision,config_version,leaves,result)
      select '${prop}',${day},n,1,'{}',jsonb_build_object('units','[]'::jsonb,'percent',case when n=1 then 93 end)
      from generate_series(1,2) n;
  `);
  const latest = await gallery();
  assert.equal(Number(latest.percent), 0);
  assert.equal(latest.snapshot.day, previous);
  assert.equal(latest.snapshot.previous, true);
  assert.equal(latest.snapshot.pending, false);
  const summary = await report();
  assert.deepEqual(summary.days, [yesterday, previous]);
  assert.equal(summary.metrics.snapshot.day, previous);
  assert.equal(summary.metrics.percent, 0);
  assert.equal(summary.metrics.snapshot.pending, false);
  const requested = await report(day);
  assert.equal(requested.metrics.percent, null);
  assert.equal(requested.metrics.snapshot.day, yesterday);
  assert.equal(requested.metrics.snapshot.revision, 2);
  assert.equal((await report(day + '-4')).metrics, null);
  await sql(`delete from operation_closures where work_day<${day}`);
  assert.equal((await gallery()).percent, null);
  assert.equal((await report()).metrics.snapshot.day, yesterday);
  await testRecoveredHistory();
  await db.exec("set gema.role='TECNICO'; set role authenticated");
  assert.equal((await report()).metrics, null);
  assert.deepEqual((await gallery()).snapshot.units, []);
  await assert.rejects(
    sql(`select operation_display_day('${prop}')`),
    e => e.code === '42501',
  );
  await db.exec('rollback');
  console.log(
    'OK: reconstrucción, fecha explícita, 0 %, última revisión y permisos',
  );
}
async function test() {
  await db.exec(`
create role anon;
create role authenticated;
create function public.get_user_role() returns text language sql as $$ select coalesce(current_setting('gema.role',true),'SUPERADMIN') $$;
create function public.can_read_property(uuid) returns boolean language sql as $$ select $1='${prop}'::uuid $$;
create table properties(id uuid primary key,is_active boolean default true);
create table sistemas(id uuid primary key,nombre text,activo boolean default true);
create table equipamentos(id uuid primary key,nombre text,id_sistema uuid);
create table equipos(id uuid primary key,id_property uuid,id_equipamento uuid,codigo text,estatus text,checklist_parent_id uuid,created_at timestamptz);
create table checklist_response(id uuid primary key default gen_random_uuid(),equipo_id uuid,equipamento_id uuid,
  respuestas_json jsonb,submitted_at timestamptz,created_at timestamptz,frequency text,period_start date,
  extraordinary_assignment_id uuid,checklist_schedule_id uuid);
create table checklist_schedules(id uuid primary key default gen_random_uuid(),property_id uuid,equipamento_id uuid,
  frequency text,start_date date,end_date date,is_active boolean default true);
create function public.get_gema_property_hvac_operability()
returns table(property_id uuid,percent numeric,assessed_assets integer,hvac_assets integer)
language sql as $$ select null::uuid,null::numeric,0,0 $$;
insert into properties(id) values ('${prop}'),('${id(2)}');
insert into sistemas(id,nombre) values ('${id(10)}','HVAC'),('${id(11)}','Agua');
insert into equipamentos values ('${id(20)}','Bombas','${id(10)}'),('${id(21)}','Split','${id(10)}'),
  ('${id(22)}','Motor','${id(11)}'),('${id(23)}','Evaporador','${id(10)}'),('${id(24)}','Condensador','${id(10)}');
insert into checklist_schedules(property_id,equipamento_id,frequency,start_date)
  select '${prop}',id,'SEMANAL',(now() at time zone 'America/Lima')::date-9 from equipamentos;
`);
  for (const [i, t, parent] of [
    [30, 20],
    [31, 20],
    [32, 21],
    [33, 22],
    [34, 23, 32],
    [35, 24, 32],
  ]) {
    await sql(`insert into equipos(id,id_property,id_equipamento,codigo,checklist_parent_id)
 values ('${id(i)}','${prop}','${id(t)}','E-${i}',${parent ? "'" + id(parent) + "'" : 'null'})`);
  }
  await migration('20261214161000_checklist_weights');
  await migration('20261215170000_property_asset_weights');
  await migration('20261215190000_hvac_service_coverage');
  await checkCoverageParity();
  await sql(`insert into checklist_weights(property_id,weights,families,factors)
 values ('${prop}','{}','{"Bombas HVAC":60,"Splits":40}',
 '{"${id(30)}":{"family":"Bombas HVAC","factor":460},"${id(32)}":{"family":"Splits","factor":126}}')`);
  await migration('20261216120000_operability_distribution');
  await migration('20261216121000_operability_daily');
  const shares = async () =>
    (
      await sql(
        'select round(weight,2) w from operability_shares order by codigo',
      )
    ).map(x => Number(x.w));
  assert.deepEqual(await shares(), [15, 15, 20, 50]);
  const set = (levels, ver) =>
    sql(
      `select set_operation_weights('${prop}',${ver},'${JSON.stringify(levels)}')`,
    );
  await set({ [id(10)]: 40 }, 1);
  assert.deepEqual(await shares(), [25, 25, 50, 0]);
  await assert.rejects(set({}, 1), e => e.code === '40001');
  await assert.rejects(set({ [id(30)]: 10 }, 2), e => e.code === '22023');
  await set({ [id(11)]: 0 }, 2);
  assert.deepEqual(await shares(), [25, 25, 50, 0]);
  await set({}, 3);
  assert.deepEqual(await shares(), [12.5, 12.5, 25, 50]);
  assert.equal(
    (
      await first(
        "select operation_period('2024-03-30','2024-01-31','MENSUAL')='2024-02-29' ok",
      )
    ).ok,
    true,
  );
  // Verify Lima midnight without relying on the PostgreSQL session time zone.
  await db.exec("set timezone='Asia/Tokyo'");
  const midnight = await first(`select
    operation_work_day('2026-12-13 04:59:59.999999+00')::text before_cut,
    operation_work_day('2026-12-13 05:00:00+00')::text at_cut,
    operation_period('2025-02-28','2025-01-31','MENSUAL')::text february,
    operation_period('2026-01-01','2025-12-17','QUINCENAL')::text next_year`);
  assert.deepEqual(midnight, {
    before_cut: '2026-12-11',
    at_cut: '2026-12-12',
    february: '2025-02-28',
    next_year: '2026-01-01',
  });
  await db.exec("set timezone='UTC'");
  const day = "(now() at time zone 'America/Lima')::date";
  const read = async (asset, type, status, pts, ago, period, at = 12) => {
    return first(`insert into checklist_response(equipo_id,equipamento_id,respuestas_json,submitted_at,created_at,frequency,period_start)
 values('${id(asset)}','${id(type)}','{"resumen":{"estado_operatividad":"${status}","puntaje_obtenido":${pts},"ponderado_total":100}}',
 (${day}-${ago}+time '${at}:00') at time zone 'America/Lima','2000-01-01','SEMANAL',${day}-${period}) returning id,created_at`);
  };
  // Simulate old on-time receipts before the trigger was installed.
  await db.exec('alter table checklist_response disable trigger user');
  // A separate property demonstrates cumulative registrations in one week
  // and an independent start in the following week.
  await db.exec(`
    insert into checklist_schedules(property_id,equipamento_id,frequency,start_date)
      values ('${id(2)}','${id(20)}','SEMANAL',${day}-9);
    insert into equipos(id,id_property,id_equipamento,codigo)
      select gen_random_uuid(),'${id(2)}','${id(20)}',n::text from generate_series(1,30) n;
    insert into checklist_response(equipo_id,equipamento_id,respuestas_json,submitted_at,created_at,frequency,period_start)
      select e.id,e.id_equipamento,'{"resumen":{"estado_operatividad":"stand_by"}}',
        (${day}-x.ago+time '12:00') at time zone 'America/Lima','2000-01-01','SEMANAL',${day}-x.period
      from equipos e cross join (values(7,9,1,15),(6,9,16,17),(2,2,1,2)) x(ago,period,lo,hi)
      where e.id_property='${id(2)}' and case when e.id_property='${id(2)}' then e.codigo::int between x.lo and x.hi end;
  `);
  await read(30, 20, 'stand_by', 0, 2, 2);
  await read(31, 20, 'inoperativo', 0, 3, 9);
  await read(34, 23, 'operativo', 100, 2, 2);
  await read(33, 22, 'operativo', 80, 2, 2);
  await db.exec(
    'alter table checklist_response enable trigger user; truncate operation_calendar;',
  );
  const run = () => sql('select run_operation_close()');
  const latest = async () =>
    first(`select * from get_gema_property_indicators('${prop}')`);
  await sql(`select operation_close(${day}-7)`);
  await sql(`select operation_close(${day}-6)`);
  await sql(`select operation_close(${day}-3)`);
  await sql(`select operation_close(${day}-2)`);
  // While a job is pending, continue showing the most recent dated result.
  assert.equal((await latest()).snapshot.pending, true);
  await run();
  assert.equal((await latest()).snapshot.pending, false);
  const accumulated =
    await sql(`select result->>'assessed' n,result->>'coverage' w,result->>'percent' pct
    from operation_closures where property_id='${id(2)}' order by work_day`);
  assert.deepEqual(
    accumulated.map(x => Number(x.n)),
    [15, 17, 17, 2, 2],
  );
  assert.deepEqual(
    accumulated.map(x => Number(x.w)),
    [50, 56.67, 56.67, 6.67, 6.67],
  );
  assert.ok(accumulated.every(x => Number(x.pct) === 100));
  let result = await latest();
  assert.equal(result.assessed_assets, 2);
  assert.equal(Number(result.percent), 84);
  assert.equal(Number(result.coverage), 62.5);
  assert.equal(
    result.snapshot.units.find(u => u.id === id(30)).state,
    'reserve',
  );
  assert.equal(result.snapshot.units.find(u => u.id === id(32)).score, null);
  await set({ [id(10)]: 0 }, 4);
  const late = await read(35, 24, 'inoperativo', 0, 2, 2);
  assert.notEqual(late.created_at.getUTCFullYear(), 2000);
  await run();
  result = await latest();
  assert.equal(result.snapshot.revision, 2);
  assert.equal(result.snapshot.correction.response, late.id);
  assert.equal(result.snapshot.version, 4);
  assert.equal(Number(result.percent), 60);
  assert.equal(Number(result.coverage), 87.5);
  await read(35, 24, 'operativo', 100, 2, 2, 10);
  await read(31, 20, 'operativo', 100, 3, 9, 16);
  await run();
  await run();
  assert.equal((await latest()).snapshot.revision, 2);
  const history = await sql(`select * from get_operation_history('${prop}')`);
  assert.deepEqual(
    history.map(r => r.revision),
    [2, 1, 2, 1, 2, 1, 1, 1],
  );
  assert.equal(Number(history[1].percent), 84);
  assert.equal(Number(history[4].percent), 100);
  assert.equal(
    (await sql('select * from get_gema_property_indicators()')).length,
    1,
  );
  const initial = await first(
    `select get_operation_settings('${prop}') settings`,
  );
  assert.equal(initial.settings.assets.length, 4);
  const answer = await first(
    `select operation_result('{"one":{"root":"1","weight":100,"reading":{"score":90}},"two":{"root":"1","weight":100,"reading":{"score":20}}}') result`,
  );
  assert.equal(answer.result.percent, 55);
  // Simulated downtime. An edit at 00:00 must not reweight yesterday.
  await db.exec(`
    truncate operation_queue,operation_closures,operation_calendar;
    insert into operation_calendar values (${day}-4);
    alter table checklist_response disable trigger user;
    delete from checklist_response;
    insert into checklist_response(equipo_id,equipamento_id,respuestas_json,submitted_at,created_at,frequency,period_start)
    select e.id,e.id_equipamento,'{"resumen":{"estado_operatividad":"stand_by"}}',
      cutoff-delta,cutoff-interval '1 microsecond','SEMANAL',${day}-2
    from equipos e join (values('E-33',interval '1 microsecond'),('E-30',interval '0 seconds')) x(code,delta) on e.codigo=x.code
    cross join (select ${day}::timestamp at time zone 'America/Lima' cutoff) t;
    alter table checklist_response enable trigger user;
  `);
  await set({}, 5);
  await run();
  const caught =
    await sql(`select revision,config_version, result->>'assessed' assessed,result->>'percent' score,leaves
    from operation_closures where property_id='${prop}' order by work_day`);
  assert.equal(caught.length, 3);
  assert.ok(caught.every(r => r.revision === 1 && r.config_version === 5));
  assert.equal(caught[2].leaves[id(30)].reading, null);
  assert.equal(caught[2].leaves[id(33)].reading.status, 'stand_by');
  assert.equal(caught[2].assessed, '1');
  assert.equal(Number(caught[2].score), 100);
  assert.equal(caught[1].score, null);
  // A registration at midnight never changes the previous day.
  await db.exec(`insert into checklist_response(equipo_id,equipamento_id,respuestas_json,submitted_at,frequency,period_start)
    select '${id(33)}','${id(22)}','{"resumen":{"estado_operatividad":"inoperativo"}}',
    ${day}::timestamp at time zone 'America/Lima','SEMANAL',${day}-2`);
  await run();
  assert.equal((await latest()).snapshot.revision, 1);
  // A 23:59:59 observation uploaded at exactly midnight must generate
  // a correction, not silently appear in the original or be lost on retry.
  await db.exec(`
    truncate operation_calendar,operation_closures,operation_queue;
    insert into operation_calendar values(${day}-2);
    alter table checklist_response disable trigger user;
    with arrival as (
      insert into checklist_response(equipo_id,equipamento_id,respuestas_json,submitted_at,created_at,frequency,period_start)
      select '${id(30)}','${id(20)}','{"resumen":{"estado_operatividad":"inoperativo"}}',
        cut-interval '1 second',cut,'SEMANAL',${day}-2
      from (select ${day}::timestamp at time zone 'America/Lima' cut) x returning id,created_at
    ) insert into operation_queue select id,created_at from arrival;
    alter table checklist_response enable trigger user;
  `);
  await run();
  await run();
  const versions = await sql(
    `select revision, result->>'percent' score,correction from operation_closures where property_id='${prop}' order by revision`,
  );
  assert.deepEqual(
    versions.map(r => Number(r.score)),
    [100, 80],
  );
  assert.equal(versions[1].correction.reason, 'late_sync');
  assert.equal(
    Date.parse(versions[1].correction.received) -
      Date.parse(versions[1].correction.submitted),
    1000,
  );
  await testDisplayDay();
  await db.exec("set gema.role='TECNICO';set role authenticated");
  assert.equal((await latest()).snapshot.units.length, 0);
  assert.equal(
    (await sql(`select * from get_operation_history('${prop}')`)).length,
    0,
  );
  await assert.rejects(run(), e => e.code === '42501');
  await assert.rejects(
    sql('select * from operation_closures'),
    e => e.code === '42501',
  );
  await assert.rejects(
    sql(`select set_checklist_asset_weights('${prop}','{}','{}',5)`),
    e => e.code === '42501',
  );
  console.log(
    'OK: pesos, grupos, standby, componentes, períodos, cierres, correcciones y permisos',
  );
}
test()
  .catch(e => {
    console.error(
      e.message,
      e.detail,
      e.where,
      e.position,
      e.stack?.slice(0, 650),
    );
    process.exitCode = 1;
  })
  .finally(() => db.close());
