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
  await run();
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
