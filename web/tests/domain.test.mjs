import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const load = createJiti(import.meta.url, {
  alias: { '@': fileURLToPath(new URL('../', import.meta.url)) },
});
const { compareText, compareNumber, compareUnit } = load('../lib/ordering');
const { scheduleWindow } = load('../lib/checklist-schedule-day');
const { readPeriod } = load('../lib/checklist-period');
const { progressProjectPatchSchema } = load('../schemas/progress.schema');

test('el orden natural es reversible y deja los valores sin evaluación al final', () => {
  for (const [order, sign] of [
    ['az', -1],
    ['za', 1],
  ]) {
    assert.equal(Math.sign(compareText('EV-2', 'EV-10', order)), sign);
    assert.ok(compareNumber(null, 0, order === 'az') > 0);
  }
  for (const [order, sign] of [
    ['place', -1],
    ['placeDesc', 1],
  ]) {
    const floor = ubicacion => ({ ubicacion });
    assert.equal(Math.sign(compareUnit(floor('2'), floor('10'), order)), sign);
    assert.ok(compareUnit(floor(null), floor('2'), order) > 0);
  }
});

const rule = {
  property_id: 'a',
  is_active: true,
  start_date: '2023-01-01',
  execution_range_days: 15,
  frequency: 'QUINCENAL',
};
const calendar = {
  config: { work_days: [1, 2, 3, 4, 5, 6, 7] },
  exceptions: [],
};
for (const [day, first, last] of [
  ['2024-02-15', '01', '15'],
  ['2024-02-16', '16', '29'],
  ['2025-02-28', '16', '28'],
  ['2026-12-31', '16', '31'],
  ['2027-01-01', '01', '15'],
  ['2027-04-30', '16', '30'],
]) {
  test('rango y programación coinciden el ' + day, () => {
    const month = day.slice(0, 8);
    assert.deepEqual(scheduleWindow(rule, day, calendar), {
      start: month + first,
      end: month + last,
    });
    assert.equal(
      readPeriod(new URLSearchParams({ range: 'fortnight' }), day).from,
      month + first,
    );
  });
}

test('la excepción del inmueble prevalece sobre el feriado general', () => {
  const day = '2026-12-25';
  const exceptions = [
    { exception_date: day, is_working_day: false },
    { exception_date: day, property_id: 'a', is_working_day: true },
  ];
  assert.ok(scheduleWindow(rule, day, { ...calendar, exceptions }));
  assert.equal(
    scheduleWindow({ ...rule, property_id: 'b' }, day, {
      ...calendar,
      exceptions,
    }),
    null,
  );
  assert.equal(
    scheduleWindow({ ...rule, is_active: false }, day, calendar),
    null,
  );
});

test('un cambio parcial de proyecto conserva el estado y la vigencia', () => {
  const changes = { observations: 'Segunda revisión' };
  assert.deepEqual(progressProjectPatchSchema.parse(changes), changes);
});

const { connectionWarning, difference, toggleUnits } = load(
  '../modules/vrv/domain/systems',
);
const outdoor = { id: 'c', sys: 's', out: true };
const indoor = { id: 'e', sys: 's', out: false };
test('VRV exige exactamente un condensador y al menos un evaporador', () => {
  for (const rows of [[], [indoor], [outdoor], [outdoor, outdoor, indoor]])
    assert.ok(connectionWarning(rows));
  assert.equal(connectionWarning([outdoor, ...Array(19).fill(indoor)]), '');
});
test('VRV desmarca la selección parcial y respeta las demás unidades', () => {
  assert.deepEqual(toggleUnits(['c', 'externo'], [outdoor, indoor]), [
    'externo',
  ]);
  assert.deepEqual(toggleUnits([], [outdoor, indoor]), ['c', 'e']);
});
test('VRV conserva versión y solo manda los cambios de relación o ficha', () => {
  const state = {
    version: 'v1',
    units: [outdoor, indoor],
    systems: [{ id: 's', name: 's' }],
  };
  assert.deepEqual(difference(state, state), {
    version: 'v1',
    systems: [],
    units: [],
  });
  const changed = { ...indoor, sys: 's2', changes: { brand: 'Midea' } };
  const added = { id: 'local-1', sys: 's', code: 'E2' };
  const delta = difference(state, {
    ...state,
    systems: [],
    units: [outdoor, changed, added],
  });
  assert.deepEqual(delta.units, [
    { id: 'e', sys: 's2', changes: changed.changes },
    added,
  ]);
  assert.equal(delta.systems[0].removed, true);
});

const { groupByProperty } = load('../modules/checklists/domain/compliance');
test('cumplimiento agrupa por ID aunque dos inmuebles tengan el mismo nombre', () => {
  const row = {
    property_name: 'Torre',
    on_time: 2,
    late: 1,
    pending: 3,
    overdue: 4,
  };
  const groups = groupByProperty(
    ['a', 'b', 'a'].map(property_id => ({ ...row, property_id })),
  );
  assert.equal(groups.size, 2);
  assert.deepEqual(groups.get('a').counts, {
    on_time: 4,
    late: 2,
    pending: 6,
    overdue: 8,
  });
  assert.equal(groups.get('b').rows.length, 1);
});
const { scheduleTargets } = load('../modules/checklists/domain/targets');
const { status: ruleStatus } = load('../modules/checklists/domain/scheduling');
const target = {
  property_id: 'leu',
  property_name: 'Leuro',
  equipamento_id: 'fan',
  type_name: 'Fan coils',
  assets: 2,
  rule: null,
  template: 'general',
};
const scheduleFilter = {
  bySite: true,
  templates: false,
  today: '2026-12-15',
  scope: new Set(['leu', 'stark']),
  search: '',
  category: '',
  filter: '',
  onlyCommon: true,
  subset: 'all',
  categoryOf: () => 'Climatización',
  selectedGroups: 2,
};
test('programación masiva por inmueble y tipo, sin incluir combinaciones inexistentes', () => {
  const b = { ...target, property_id: 'stark', property_name: 'Torre Stark' };
  const pump = { ...target, equipamento_id: 'pump', type_name: 'Bomba' };
  const rows = [target, b, pump];
  assert.deepEqual(scheduleTargets(rows, scheduleFilter).targets, [target, b]);
  const other = {
    ...scheduleFilter,
    bySite: false,
    scope: new Set(['fan', 'pump']),
  };
  assert.deepEqual(scheduleTargets(rows, other).targets, [target, pump]);
  assert.equal(
    scheduleTargets([target, { ...b, template: 'missing' }], scheduleFilter)
      .targets.length,
    0,
  );
});
test('plantillas conserva activos sin plantilla y filtra sin tildes', () => {
  const missing = { ...target, template: 'missing' };
  const filter = {
    ...scheduleFilter,
    search: 'climatizacion',
    templates: true,
    onlyCommon: false,
    subset: 'missing',
  };
  assert.deepEqual(scheduleTargets([missing], filter).targets, [missing]);
  assert.equal(ruleStatus(missing, filter.today), 'Sin plantilla');
});
test('la programación está vigente en ambos extremos del rango', () => {
  const t = {
    ...target,
    rule: { start_date: '2026-12-15', end_date: '2026-12-16', is_active: true },
  };
  assert.deepEqual(
    [14, 15, 16, 17].map(d => ruleStatus(t, '2026-12-' + d)),
    ['Próxima', 'Vigente', 'Vigente', 'Finalizada'],
  );
});
const { questionStats, weightedQuestions, questionDrafts } = load(
  '../modules/checklists/domain/questions',
);
test('preguntas con coma decimal y pesos de ida y vuelta', () => {
  const rows = ['33,33', '33.33', '33.34'].map((percent, i) => ({
    percent,
    id: String(i),
    text: 'Revisión ' + i,
  }));
  assert.ok(questionStats(rows).valid);
  const stored = weightedQuestions(rows);
  assert.deepEqual(weightedQuestions(questionDrafts(stored)), stored);
  assert.equal(questionStats(rows.slice(1)).valid, false);
  for (const percent of ['0', '-1', '100.01', '2.001', 'a'])
    assert.equal(questionStats([{ text: 'Test', percent }]).valid, false);
});
const { propertyPayload } = load('../modules/properties/domain/form');
test('el formulario de inmueble preserva cero y distingue pisos sin registrar', () => {
  const form = {
    name: ' Torre ',
    code: ' ABC ',
    address: ' Av. 1 ',
    city: ' Lima ',
    floor: '0',
    basement: '',
    imageUrl: '',
    isActive: false,
  };
  assert.equal(
    'is_active' in propertyPayload({ ...form, isActive: undefined }),
    false,
  );
  assert.deepEqual(propertyPayload(form), {
    name: 'Torre',
    code: 'ABC',
    address: 'Av. 1',
    city: 'Lima',
    floor: 0,
    basement: null,
    image_url: null,
    is_active: false,
  });
  for (const field of ['name', 'code', 'city', 'address'])
    assert.throws(() => propertyPayload({ ...form, [field]: '  ' }));
  for (const value of ['2.5', '-1', '2a'])
    assert.throws(() => propertyPayload({ ...form, floor: value }));
});
const { movementItems } = load('../modules/inventory/domain/movement');
const { status, filterHistory } = load('../modules/inventory/domain/groups');
test('bajas preservan versión, reemplazo y movimiento anterior solo del seleccionado', () => {
  const asset = {
    id: 'a',
    version: '7',
    state: 'Bajas',
    events: [{ group: 'g', date: '2026-12-02', actor: 'A' }],
  };
  const next = { id: 'b', code: 'B', floor: '1', detail: 'Hall' };
  assert.deepEqual(movementItems([asset, next], new Set(['a']), { a: next }), [
    { id: 'a', version: '7', previous: 'g', replacement: next },
  ]);
  assert.equal(status(asset), 'Ejecutadas');
  assert.equal(status({ state: 'Programadas' }), 'Programadas');
  assert.equal(status({ events: [{ action: 'Reactivación' }] }), 'Reactivadas');
  assert.deepEqual(
    filterHistory([next, asset], {
      from: '2026-12-02',
      to: '2026-12-02',
      person: 'A',
      reason: '',
    }),
    [asset],
  );
});
const { projectChanges, stageChanges } = load(
  '../modules/progress/domain/changes',
);
test('el reintento de etapas no reenvía los datos guardados', () => {
  const project = {
    current_status: 'PAUSADO',
    observations: 'A',
    stages: [
      { id: 'x', is_completed: false },
      { id: 'y', is_completed: true },
    ],
  };
  const draft = { ...project, observations: 'B' };
  assert.deepEqual(projectChanges(project, draft), { observations: 'B' });
  assert.deepEqual(projectChanges(draft, draft), {});
  const changed = { id: 'x', is_completed: true };
  assert.deepEqual(stageChanges(project, [changed, project.stages[1]]), [
    changed,
  ]);
});

test('inventario comparte vista, conserva el alcance y limita las bajas', () => {
  const { inventoryAccess } = load('../modules/inventory/domain/access');
  for (const [role, allowed, limited, canRetire] of [
    ['SUPERADMIN', true, false, true],
    ['AUDITOR', true, true, true],
    ['SUPERVISOR', true, true, false],
    ['TECNICO', false, false, false],
    ['PROVEEDOR', false, false, false],
    [null, false, false, false],
  ]) {
    assert.deepEqual(inventoryAccess(role), { allowed, limited, canRetire });
  }
});

test('la ficha conserva campos adicionales y evita duplicados dentro de cada sección', () => {
  const { propertyInfoSchema, blank, contact } = load(
    '../app/api/admin/property-info/schema',
  );
  const field = { label: 'Acceso', value: 'Puerta lateral' };
  const sheet = {
    ...blank,
    additional: { building: [field], operation: [field] },
  };
  assert.deepEqual(propertyInfoSchema.parse(sheet), sheet);
  for (const label of [' acceso ', 'Categoría', 'Sotanos']) {
    assert.equal(
      propertyInfoSchema.safeParse({
        ...blank,
        additional: { building: [field, { label, value: 'Otro' }] },
      }).success,
      false,
    );
  }
  const entry = {
    name: 'Contacto',
    role: 'Administración',
    group: 'Administración',
    fields: [field],
  };
  assert.deepEqual(contact.parse(entry), entry);
  assert.equal(
    contact.safeParse({ ...entry, fields: [{ ...field, label: 'correo' }] })
      .success,
    false,
  );
  assert.deepEqual(
    propertyInfoSchema.parse({ ...blank, additional: undefined }).additional,
    {},
  );
});
