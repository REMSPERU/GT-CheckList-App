import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const local = path => fileURLToPath(new URL(path, import.meta.url));
const load = createJiti(import.meta.url, {
  alias: {
    '@/lib/supabase-browser': local('./support/local-client.mjs'),
    '@': local('../'),
  },
});
const reports = load('../modules/checklists/repositories/reports');
const templates = load('../modules/checklists/repositories/templates');
const operations = load('../modules/operability/repositories/reports');
const vrv = load('../modules/vrv/repositories/checklists');
const inventory = load('../modules/inventory/repositories/queries');
const signal = new AbortController().signal;

test('Seguimiento envía la fecha esperada por PostgREST', async () => {
  const { data, error } = await reports.trackingDay('2026-12-16', signal);
  assert.ifError(error);
  assert.equal(data.path, '/rest/v1/rpc/checklist_tracking');
  assert.deepEqual(data.body, { p_date: '2026-12-16' });
});
test('el histórico restringe técnicos y auditores y omite filtros vacíos', async () => {
  const { data } = await reports.portfolioHistory(
    '2026-12-01',
    '2026-12-31',
    ['t'],
    ['a'],
    signal,
  );
  assert.deepEqual(data.body.p_technicians, ['t']);
  assert.deepEqual(data.body.p_auditors, ['a']);
  const all = await reports.portfolioHistory(
    '2026-12-01',
    '2026-12-31',
    [],
    [],
    signal,
  );
  assert.ok(!('p_technicians' in all.data.body));
});
test('las plantillas de VRV conservan el tipo de unidad y la versión esperada', async () => {
  const { data } = await templates.publishVrfTemplate(
    'site',
    'condensador',
    4,
    [],
  );
  assert.deepEqual(data.body, {
    p: 'site',
    k: 'condensador',
    expected: 4,
    items: [],
  });
  const history = await templates.templateRevisions(
    'condensador',
    'site',
    'type',
  );
  assert.equal(history.data.query.kind, 'eq.condensador');
  assert.equal(history.data.query.property_id, 'eq.site');
});
test('la excepción operativa se quita solo del inmueble y día elegidos', async () => {
  const { data } = await operations.setCalendarOverride(
    'site',
    { work_day: '2026-12-25', is_working_day: false },
    true,
  );
  assert.equal(data.method, 'DELETE');
  assert.equal(data.query.work_day, 'eq.2026-12-25');
  assert.equal(data.query.property_id, 'eq.site');
});
test('el checklist de un sistema conserva sus identificadores', async () => {
  const { data } = await vrv.systemChecklist('site', 4, {});
  assert.deepEqual(data.body, { p: 'site', n: 4, cmd: {} });
});
test('el inventario pagina por inmueble y tipo con orden estable', async () => {
  const { data } = await inventory.assetPage('site', 'type', 20, 10, signal);
  assert.equal(data.query.id_property, 'eq.site');
  assert.equal(data.query.id_equipamento, 'eq.type');
  assert.equal(data.query.offset, '20');
  assert.equal(data.query.limit, '10');
  assert.equal(data.query.order, 'codigo.asc,id.asc');
});
