'use client';
import { useSearchParams } from 'next/navigation';
import {
  GeneralEditor,
  GeneralSummary,
  type BaseType,
} from './general-templates';
import { readGeneralQuestions } from '@/services/admin/checklist-general-templates';
import { useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  Building2,
  Layers,
  Plus,
  Pencil,
  Trash2,
  FileText,
  CalendarDays,
  CheckCheck,
  X,
  Search,
} from 'lucide-react';
import type { AdminEquipmentTypeRow } from '@/types/admin';
import {
  readScheduleInventory,
  type ScheduleTarget as Target,
} from '@/services/admin/checklist-schedule-batch';
import { useChecklistReport, useLimaDay } from '@/hooks/use-checklist-report';
import { frequency } from './checklist-review';
import { FilterPicker } from './operation-subcategory-picker';
import { HistoryPager } from './history-controls';
import { BatchEditor, days, hours, targetKey } from './schedule-batch-editor';
import { ConfigurationBatch } from './configuration-batch';
import s from './global-schedules.module.css';
import r from './property-responses.module.css';

const normalize = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
function status(t: Target, today: string) {
  if (!t.assets) return 'Sin activos';
  if (t.template === 'missing') return 'Sin plantilla';
  if (!t.rule) return 'Sin programación';
  if (!t.rule.is_active) return 'Pausada';
  if (t.rule.end_date && t.rule.end_date < today) return 'Finalizada';
  return t.rule.start_date > today ? 'Próxima' : 'Vigente';
}
const schedulable = (t: Target) => t.assets > 0 && t.template !== 'missing';
const sort = (a: string, b: string) =>
  a.localeCompare(b, 'es', { sensitivity: 'base' });
const size = 9;

function groupBy(rows: Target[], sites: boolean, templates: boolean) {
  const byId = new Map<
    string,
    { id: string; name: string; rows: Target[]; scheduled: number }
  >();
  for (const t of rows) {
    const id = sites ? t.property_id : t.equipamento_id;
    let g = byId.get(id);
    if (!g) {
      g = {
        id,
        name: sites ? t.property_name : t.type_name,
        rows: [],
        scheduled: 0,
      };
      byId.set(id, g);
    }
    g.rows.push(t);
    if (templates ? t.template === 'property' : t.rule) g.scheduled++;
  }
  return [...byId.values()].sort(
    (a, b) =>
      b.scheduled - a.scheduled ||
      b.rows.length - a.rows.length ||
      sort(a.name, b.name),
  );
}
const amount = (n: number, singular: string, plural = singular + 's') =>
  n.toLocaleString('es-PE') + ' ' + (n === 1 ? singular : plural);
function Check({
  name,
  total,
  count,
  pick,
}: {
  name: string;
  total: number;
  count: number;
  pick: (add: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      aria-label={name}
      ref={el => {
        if (el) el.indeterminate = count > 0 && count < total;
      }}
      disabled={!total}
      checked={!!total && count === total}
      onChange={() => pick(count === 0)}
    />
  );
}
function SearchField({
  placeholder,
  value,
  change,
}: {
  placeholder: string;
  value: string;
  change: (text: string) => void;
}) {
  return (
    <label className={s.search}>
      <Search size={15} />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={e => change(e.target.value)}
      />
    </label>
  );
}
function origin(t: Target) {
  return t.template === 'property'
    ? 'Personalizada'
    : t.template === 'general'
      ? 'General'
      : 'Sin plantilla';
}
function TemplateCell({
  t,
  edit,
}: {
  t: Target;
  edit: (targets: Target[]) => void;
}) {
  return (
    <>
      <span>{origin(t)}</span>
      <span className={s.textAction}>
        <button
          onClick={() => edit([t])}
          disabled={!t.assets && t.template !== 'property'}>
          {t.template === 'property'
            ? 'Ver y editar'
            : t.template === 'general'
              ? 'Personalizar'
              : 'Crear plantilla'}
        </button>
      </span>
      <span />
    </>
  );
}
function Schedule({
  row: t,
  today,
  open,
}: {
  row: Target;
  today: string;
  open: (id: string) => void;
}) {
  const label = status(t, today);
  return (
    <>
      {t.rule && schedulable(t) ? (
        <>
          <span className={s.frequency}>
            {frequency[t.rule.frequency]}
            {t.rule.occurrences_per_day > 1 &&
              ' × ' + t.rule.occurrences_per_day}
            <small data-state={label}>{label}</small>
          </span>
          <span className={s.hours}>
            {hours(t.rule)}
            <small>{days(t.rule.work_days)}</small>
          </span>
        </>
      ) : (
        <span className={s.absent} data-state={label}>
          {label}
        </span>
      )}
      <button
        className={s.arrow}
        aria-label={'Gestionar ' + t.property_name}
        title={'Gestionar ' + t.property_name}
        onClick={() => open(t.property_id)}>
        <ArrowUpRight size={16} />
      </button>
    </>
  );
}
export default function GlobalSchedules({
  types,
  open,
}: {
  types: AdminEquipmentTypeRow[];
  open: (id: string) => void;
}) {
  const { state, refresh } = useChecklistReport(readScheduleInventory, false);
  const today = useLimaDay();
  const params = useSearchParams();
  const general = useChecklistReport(readGeneralQuestions, false);
  const [baseEdit, setBaseEdit] = useState<{
    types: BaseType[];
    remove: boolean;
  } | null>(null);
  const sheet = useRef<HTMLElement>(null);
  const [otherScope, setOtherScope] = useState(new Set<string>());
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(new Set<string>());
  const [bySite, setBySite] = useState(params.get('por') === 'inmueble');
  const [templates, setTemplates] = useState(
    params.get('seccion') === 'plantillas',
  );
  const [remove, setRemove] = useState(false);
  const [subset, setSubset] = useState<
    'all' | 'new' | 'existing' | 'general' | 'missing'
  >('all');
  const exists = (t: Target) =>
    templates ? t.template === 'property' : Boolean(t.rule);
  const available = (t: Target) =>
    templates ? t.assets > 0 || exists(t) : schedulable(t) || exists(t);
  const labelOf = (t: Target) => (templates ? origin(t) : status(t, today));
  const [scope, setScope] = useState(
    () => new Set(params.getAll(bySite ? 'sede' : 'tipo')),
  );
  const [query, setQuery] = useState('');
  const [common, setCommon] = useState(false);
  const [expanded, setExpanded] = useState('');
  const [detailPage, setDetailPage] = useState(0);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Target[] | null>(null);
  const [message, setMessage] = useState('');
  const all = state?.report ?? [];
  if (baseEdit)
    return (
      <GeneralEditor
        {...baseEdit}
        cancel={() => {
          setBaseEdit(null);
          general.refresh();
          refresh();
        }}
        done={n => {
          setBaseEdit(null);
          setMessage(
            (baseEdit.remove ? 'Se eliminó' : 'Se guardó') +
              (n === 1
                ? ' la plantilla general.'
                : ' el cambio en ' + n + ' plantillas generales.'),
          );
          setSubset('all');
          setSelected(new Set());
          resetList();
          general.refresh();
          refresh();
        }}
      />
    );
  if (editing && (templates || remove))
    return (
      <ConfigurationBatch
        templates={templates}
        remove={remove}
        targets={editing}
        cancel={() => {
          setEditing(null);
          setRemove(false);
          refresh();
        }}
        done={n => {
          setEditing(null);
          setRemove(false);
          setSelected(new Set());
          setSubset('all');
          setFilter('');
          resetList();
          setMessage(
            (remove
              ? n === 1
                ? 'Se eliminó'
                : 'Se eliminaron'
              : n === 1
                ? 'Se guardó'
                : 'Se guardaron') +
              ' ' +
              (templates
                ? amount(n, 'plantilla')
                : amount(n, 'programación', 'programaciones')) +
              '.',
          );
          refresh();
        }}
      />
    );
  if (editing)
    return (
      <BatchEditor
        targets={editing}
        sources={all}
        cancel={() => {
          setEditing(null);
          refresh();
        }}
        saved={n => {
          setEditing(null);
          setSubset('all');
          setFilter('');
          resetList();
          setSelected(new Set());
          setMessage(
            n === 1
              ? 'Se guardó 1 programación.'
              : 'Se guardaron ' + n + ' programaciones.',
          );
          refresh();
        }}
      />
    );
  if (state?.error)
    return (
      <p role="alert" className={s.empty}>
        No se pudo leer el inventario.{' '}
        <button onClick={refresh}>Reintentar</button>
      </p>
    );
  if (!state?.report)
    return (
      <p className={s.empty} role="status">
        Cargando programaciones…
      </p>
    );

  const typeNames = new Map(types.map(t => [t.id, t.systemName]));
  const categoryOf = (t: Target) =>
    typeNames.get(t.equipamento_id) || 'Sin categoría';
  const keyOf = (t: Target) => (bySite ? t.property_id : t.equipamento_id);
  const primary = groupBy(all, bySite, templates);
  if (templates && !bySite) {
    const keys = new Set(primary.map(g => g.id));
    for (const t of types)
      if (!keys.has(t.id))
        primary.push({ id: t.id, name: t.nombre, rows: [], scheduled: 0 });
  }
  const term = normalize(query);
  const left = primary.filter(
    g =>
      normalize(g.name).includes(term) ||
      (templates &&
        !bySite &&
        general.state?.report?.some(
          q =>
            q.typeId === g.id && q.active && normalize(q.text).includes(term),
        )),
  );
  const chosen = primary.filter(g => scope.has(g.id));
  const single = chosen.length === 1 ? chosen[0] : null;
  const bases: BaseType[] =
    templates && !bySite
      ? chosen.map(g => ({
          ...g,
          previous: general.state?.report?.filter(q => q.typeId === g.id) ?? [],
        }))
      : [];
  const onlyCommon = common && chosen.length > 1;
  const matches = normalize(search);
  const scoped = all.filter(t => !scope.size || scope.has(keyOf(t)));
  const categories = new Set(scoped.map(categoryOf));
  const statuses = new Set<string>(scoped.map(labelOf));
  if (category) categories.add(category);
  if (filter) statuses.add(filter);
  const filtered = scoped.filter(
    t =>
      (!category || category === categoryOf(t)) &&
      (!filter || filter === labelOf(t)) &&
      (!matches ||
        normalize(
          [
            bySite ? t.type_name : t.property_name,
            categoryOf(t),
            templates ? origin(t) : t.rule?.frequency,
          ].join(' '),
        ).includes(matches)),
  );
  const commonIds = onlyCommon
    ? new Set(
        groupBy(filtered, !bySite, templates)
          .filter(g => g.rows.filter(available).length === chosen.length)
          .map(g => g.id),
      )
    : null;
  const eligible = commonIds
    ? filtered.filter(t =>
        commonIds.has(bySite ? t.equipamento_id : t.property_id),
      )
    : filtered;
  const newCount = eligible.filter(t => available(t) && !exists(t)).length;
  const existingCount = eligible.filter(exists).length;
  const displayed = eligible.filter(t => {
    if (subset === 'all') return true;
    if (subset === 'general' || subset === 'missing')
      return t.template === subset;
    return available(t) && (subset === 'existing') === exists(t);
  });
  const counters: { id: typeof subset; name: string; count: number }[] =
    templates
      ? [
          { id: 'all', name: 'Todas', count: eligible.length },
          {
            id: 'general',
            name: 'General',
            count: eligible.filter(t => t.template === 'general').length,
          },
          { id: 'existing', name: 'Personalizadas', count: existingCount },
          {
            id: 'missing',
            name: 'Sin plantilla',
            count: eligible.filter(t => t.template === 'missing').length,
          },
          ...(subset === 'new'
            ? [{ id: 'new' as const, name: 'Por crear', count: newCount }]
            : []),
        ]
      : [
          { id: 'all', name: 'Todas', count: newCount + existingCount },
          { id: 'new', name: 'Sin programar', count: newCount },
          { id: 'existing', name: 'Programadas', count: existingCount },
        ];
  const groups = groupBy(displayed, !bySite, templates);
  const targets = groups.flatMap(g => g.rows.filter(available));
  const summary =
    chosen
      .slice(0, 2)
      .map(g => g.name)
      .join(' · ') + (chosen.length > 2 ? ' +' + (chosen.length - 2) : '');
  const title =
    templates && single && !bySite
      ? single.name
      : bySite
        ? 'Tipos de activo'
        : 'Inmuebles';
  const leftName = bySite ? 'inmuebles' : 'tipos de activo';
  const rightName = bySite ? 'tipos de activo' : 'inmuebles';
  const selection = all
    .filter(t => available(t) && selected.has(targetKey(t)))
    .sort(
      (a, b) =>
        sort(a.property_name, b.property_name) ||
        sort(a.type_name, b.type_name),
    );
  const hiddenCount =
    selection.length - targets.filter(t => selected.has(targetKey(t))).length;
  const sites = new Set(selection.map(t => t.property_id)).size;
  const existing = selection.filter(exists);
  const editable = templates ? selection : selection.filter(schedulable);
  const blocked = selection.length - editable.length;
  const createCount = editable.filter(t => !exists(t)).length;
  const noun = templates ? 'plantilla' : 'programación';
  const plural = templates ? 'plantillas' : 'programaciones';
  const verb = editable.some(exists)
    ? createCount
      ? 'Crear y editar'
      : 'Editar'
    : 'Crear';
  function remember(tab: boolean, properties: boolean, ids: Set<string>) {
    const url = new URL(window.location.href);
    url.searchParams.delete('tipo');
    url.searchParams.delete('sede');
    if (properties) url.searchParams.set('por', 'inmueble');
    else url.searchParams.delete('por');
    for (const id of ids)
      url.searchParams.append(properties ? 'sede' : 'tipo', id);
    if (tab) url.searchParams.set('seccion', 'plantillas');
    else url.searchParams.delete('seccion');
    window.history.replaceState(null, '', url);
  }
  function chooseSection(value: boolean) {
    if (value === templates) return;
    remember(value, bySite, scope);
    setTemplates(value);
    setQuery('');
    setSelected(new Set());
    setFilter('');
    setSubset('all');
    setMessage('');
    setSearch('');
    resetList();
  }
  const count = (rows: Target[]) =>
    rows.filter(t => selected.has(targetKey(t))).length;
  const pos = Math.min(page, Math.max(0, Math.ceil(groups.length / size) - 1));
  function resetList() {
    setPage(0);
    setExpanded('');
    setDetailPage(0);
  }
  function pick(rows: Target[], add: boolean) {
    const next = new Set(selected);
    for (const t of rows) {
      if (add) next.add(targetKey(t));
      else next.delete(targetKey(t));
    }
    setSelected(next);
    setMessage('');
  }
  function limit(next: Set<string>) {
    setScope(next);
    remember(templates, bySite, next);
    if (next.size < 2) setCommon(false);
    if (next.size)
      pick(
        selection.filter(t => !next.has(keyOf(t))),
        false,
      );
    else if (scope.size) setSelected(new Set());
    resetList();
  }
  function invert() {
    setOtherScope(scope);
    setMessage('');
    setBySite(!bySite);
    const next = selection.length
      ? new Set(selection.map(t => (bySite ? t.equipamento_id : t.property_id)))
      : otherScope;
    setScope(next);
    remember(templates, !bySite, next);
    setQuery('');
    setSearch('');
    setCommon(false);
    setCategory('');
    setFilter('');
    resetList();
  }
  function options(set: Set<string>) {
    return [...set].sort(sort).map(name => ({ key: name, name }));
  }
  const activeLeft = left.filter(g => scope.has(g.id)).length;
  return (
    <div className={s.global}>
      <div className={s.toolbar}>
        <div className={s.sections} role="group" aria-label="Gestionar">
          <button
            aria-pressed={!templates}
            onClick={() => chooseSection(false)}>
            <CalendarDays size={15} />
            Programaciones
          </button>
          <button aria-pressed={templates} onClick={() => chooseSection(true)}>
            <FileText size={15} />
            Plantillas
          </button>
        </div>
        <div className={s.batch}>
          {selection.length > 0 && (
            <>
              <div className={s.picked} aria-live="polite">
                <CheckCheck size={16} />
                <strong>{amount(selection.length, noun, plural)}</strong>
                <span>{amount(sites, 'inmueble')}</span>
                {hiddenCount > 0 && (
                  <span className="text-amber-800">
                    {hiddenCount} fuera del filtro
                  </span>
                )}
                <button
                  aria-label="Quitar selección"
                  title="Quitar selección"
                  onClick={() => setSelected(new Set())}>
                  <X size={14} />
                </button>
              </div>
              {existing.length > 0 && (
                <button
                  className={s.remove}
                  onClick={() => {
                    setRemove(true);
                    setEditing(existing);
                  }}
                  aria-label={
                    'Eliminar ' + amount(existing.length, noun, plural)
                  }
                  title={'Eliminar ' + amount(existing.length, noun, plural)}>
                  <Trash2 size={16} />
                </button>
              )}
            </>
          )}
          <button
            disabled={!!selection.length && !editable.length}
            onClick={() => {
              if (selection.length) setEditing(editable);
              else {
                setSubset('new');
                setFilter('');
                setCategory('');
                setCommon(false);
                setSearch('');
                resetList();
                setMessage(
                  templates
                    ? 'Selecciona dónde crear una plantilla personalizada.'
                    : 'Selecciona dónde crear la programación.',
                );
              }
            }}>
            {editable.some(exists) ? <Pencil size={15} /> : <Plus size={16} />}
            {selection.length
              ? verb +
                ' ' +
                (blocked
                  ? amount(editable.length, noun, plural)
                  : editable.length === 1
                    ? noun
                    : plural)
              : templates
                ? 'Personalizar por inmueble'
                : 'Nueva programación'}
          </button>
        </div>
      </div>
      {blocked > 0 && (
        <div className={s.warn}>
          {blocked === 1
            ? 'Se omite 1 programación'
            : 'Se omiten ' + blocked + ' programaciones'}{' '}
          sin activos o sin plantilla al editar.
        </div>
      )}
      {message && (
        <div className={s.message} role="status">
          {message}
          <button aria-label="Cerrar aviso" onClick={() => setMessage('')}>
            <X size={15} />
          </button>
        </div>
      )}
      <div className={s.layout}>
        <aside className={s.scope}>
          {' '}
          <div role="group" aria-label="Empezar por" className={s.mode}>
            <button
              aria-pressed={!bySite}
              onClick={() => {
                if (bySite) invert();
              }}>
              <Layers size={16} />
              Por tipo de activo
            </button>
            <button
              aria-pressed={bySite}
              onClick={() => {
                if (!bySite) invert();
              }}>
              <Building2 size={16} />
              Por inmueble
            </button>
          </div>
          <SearchField
            placeholder={
              bySite
                ? 'Buscar inmueble'
                : templates
                  ? 'Buscar tipo o pregunta'
                  : 'Buscar tipo de activo'
            }
            value={query}
            change={setQuery}
          />
          <div className={s.all}>
            <label>
              <Check
                name={'Seleccionar ' + leftName + ' visibles'}
                total={left.length}
                count={activeLeft}
                pick={add => {
                  const next = new Set(scope);
                  for (const g of left) {
                    if (add) next.add(g.id);
                    else next.delete(g.id);
                  }
                  limit(next);
                }}
              />
              {query ? 'Resultados' : bySite ? 'Inmuebles' : 'Tipos de activo'}{' '}
              <span>{left.length}</span>
            </label>
            {scope.size > 0 && (
              <button
                onClick={() => {
                  limit(new Set());
                  setQuery('');
                }}>
                Quitar ({scope.size})
              </button>
            )}
          </div>
          <div className={s.list} key={bySite ? 'properties' : 'types'}>
            {left.map(g => (
              <label key={g.id} data-active={scope.has(g.id)}>
                <input
                  type="checkbox"
                  checked={scope.has(g.id)}
                  aria-label={g.name}
                  onChange={e => {
                    const next = new Set(scope);
                    if (e.target.checked) next.add(g.id);
                    else next.delete(g.id);
                    limit(next);
                  }}
                />
                <span>
                  {g.name}
                  <small>
                    {bySite
                      ? amount(g.rows.length, 'tipo', 'tipos')
                      : amount(g.rows.length, 'inmueble')}{' '}
                    ·{' '}
                    {templates
                      ? amount(g.scheduled, 'personalizada')
                      : amount(g.scheduled, noun, plural)}
                  </small>
                </span>
              </label>
            ))}
            {!left.length && <p className={s.empty}>Sin coincidencias</p>}
          </div>
        </aside>
        <section ref={sheet} className={s.sheet}>
          <div className={s.head}>
            <div>
              <h2>{title}</h2>
              <small>
                {templates && single && !bySite
                  ? typeNames.get(single.id)
                  : summary ||
                    amount(
                      groups.length,
                      bySite ? 'tipo de activo' : 'inmueble',
                      rightName,
                    ) +
                      ' · ' +
                      amount(
                        displayed.reduce((n, t) => n + t.assets, 0),
                        'activo',
                      )}
              </small>
            </div>
          </div>
          {bases.length > 0 &&
            (general.state?.error ? (
              <div className={s.warn} role="alert">
                No se cargaron las preguntas.{' '}
                <button onClick={general.refresh}>Reintentar</button>
              </div>
            ) : general.state?.report ? (
              <GeneralSummary
                key={bases.map(b => b.id).join(':')}
                types={bases}
                manage={remove =>
                  setBaseEdit({
                    types: remove
                      ? bases.filter(b => b.previous.some(q => q.active))
                      : bases,
                    remove,
                  })
                }
              />
            ) : (
              <p className={s.empty}>Cargando preguntas…</p>
            ))}
          {templates && !bySite && !chosen.length && (
            <div className={s.hint}>
              Selecciona uno o más tipos de activo para gestionar sus plantillas
              generales.
            </div>
          )}
          <div className={s.filters} data-templates={templates}>
            <SearchField
              placeholder={
                templates
                  ? bySite
                    ? 'Buscar tipo'
                    : 'Buscar inmueble o plantilla'
                  : bySite
                    ? 'Buscar tipo o frecuencia'
                    : 'Buscar inmueble o frecuencia'
              }
              value={search}
              change={q => {
                setSearch(q);
                resetList();
              }}
            />
            <FilterPicker
              label="Categoría"
              noun="categoría"
              value={category}
              options={options(categories)}
              allLabel="Categorías"
              className={r.picker}
              onChange={v => {
                setCategory(v);
                resetList();
              }}
            />
            {!templates && (
              <FilterPicker
                label="Estado"
                noun="estado"
                value={filter}
                options={options(statuses)}
                allLabel="Estados"
                className={r.picker}
                onChange={v => {
                  setFilter(v);
                  resetList();
                }}
              />
            )}
          </div>

          <div className={s.tools}>
            <div className={s.options}>
              {counters
                .filter(c => c.id !== 'missing' || c.count || subset === c.id)
                .map(({ id: k, name, count }) => (
                  <button
                    key={k}
                    aria-pressed={subset === k}
                    onClick={() => {
                      setSubset(k);
                      resetList();
                      setMessage('');
                    }}>
                    {name}
                    <span>{count}</span>
                  </button>
                ))}
            </div>
            {chosen.length > 1 && (
              <button
                className={s.common}
                aria-pressed={common}
                onClick={() => {
                  setCommon(!common);
                  resetList();
                }}>
                Solo en común
              </button>
            )}
          </div>
          {groups.length ? (
            <>
              <div className={s.columns}>
                <label>
                  <Check
                    name={'Seleccionar ' + rightName + ' disponibles'}
                    total={targets.length}
                    count={count(targets)}
                    pick={add => pick(targets, add)}
                  />
                  {bySite ? 'Tipo de activo' : 'Inmueble'}
                </label>
                <span>{templates ? 'Origen' : 'Frecuencia'}</span>
                <span>
                  {templates
                    ? single
                      ? 'Preguntas'
                      : 'Personalizadas'
                    : single
                      ? 'Horario'
                      : bySite
                        ? 'Inmuebles con programación'
                        : 'Tipos con programación'}
                </span>
              </div>
              {groups.slice(pos * size, (pos + 1) * size).map(g => {
                const rows = g.rows.filter(available);
                const n = rows.length;
                const programmed = rows.filter(exists).length;
                const frequencies = [
                  ...new Set(
                    rows.flatMap(t =>
                      templates
                        ? [origin(t)]
                        : t.rule
                          ? [frequency[t.rule.frequency]]
                          : [],
                    ),
                  ),
                ];
                const partial = chosen.length > 1 && n > 0 && n < chosen.length;
                const assets = g.rows.reduce((sum, t) => sum + t.assets, 0);
                const unfolded = expanded === g.id;
                const details = g.rows
                  .slice()
                  .sort(
                    (a, b) =>
                      Number(!!b.rule) - Number(!!a.rule) ||
                      sort(
                        bySite ? a.property_name : a.type_name,
                        bySite ? b.property_name : b.type_name,
                      ),
                  );
                const missing =
                  unfolded && chosen.length > 1
                    ? chosen.filter(
                        c =>
                          !c.rows.some(
                            t =>
                              (bySite ? t.equipamento_id : t.property_id) ===
                              g.id,
                          ),
                      )
                    : [];
                const idx = Math.max(
                  0,
                  Math.min(detailPage, Math.ceil(details.length / 6) - 1),
                );
                const toggle = () => {
                  setExpanded(unfolded ? '' : g.id);
                  setDetailPage(0);
                };
                return (
                  <div key={g.id} className={s.group} data-expanded={unfolded}>
                    <div className={s.row} data-picked={count(rows) > 0}>
                      <label>
                        <Check
                          name={
                            (templates ? 'Plantilla ' : 'Programar ') + g.name
                          }
                          total={n}
                          count={count(rows)}
                          pick={add => pick(rows, add)}
                        />
                        <span>
                          {g.name}
                          <small>
                            {amount(assets, 'activo')}
                            {bySite && ' · ' + categoryOf(g.rows[0])}
                            {partial && (
                              <span className={s.partial}>
                                {n === 1
                                  ? 'Solo ' +
                                    (bySite
                                      ? 'en ' + rows[0].property_name
                                      : rows[0].type_name)
                                  : 'Solo en ' +
                                    n +
                                    ' de ' +
                                    chosen.length +
                                    ' ' +
                                    leftName}
                              </span>
                            )}
                          </small>
                        </span>
                      </label>
                      {single ? (
                        templates ? (
                          <TemplateCell t={g.rows[0]} edit={setEditing} />
                        ) : (
                          <Schedule row={g.rows[0]} today={today} open={open} />
                        )
                      ) : (
                        <button
                          className={s.expand}
                          aria-expanded={unfolded}
                          aria-label={'Desglose de ' + g.name}
                          onClick={toggle}>
                          <span className={s.intervals}>
                            {frequencies.length > 1
                              ? templates
                                ? 'Varios'
                                : amount(frequencies.length, 'frecuencia')
                              : frequencies[0] || '—'}
                          </span>
                          {n ? (
                            <span className={s.progress}>
                              <span>
                                <i
                                  style={{
                                    width: (100 * programmed) / n + '%',
                                  }}
                                />
                              </span>
                              {programmed} de {n}
                              <span className={s.mobileUnit}>
                                {bySite ? 'inmuebles' : 'tipos'}
                              </span>
                            </span>
                          ) : (
                            <small>{labelOf(g.rows[0])}</small>
                          )}
                          <ChevronDown size={16} />
                        </button>
                      )}
                    </div>
                    {unfolded && !single && (
                      <div className={s.details}>
                        {details.slice(idx * 6, (idx + 1) * 6).map(t => {
                          const name = bySite ? t.property_name : t.type_name;
                          return (
                            <div
                              className={s.row}
                              data-picked={selected.has(targetKey(t))}
                              key={targetKey(t)}>
                              <label>
                                <Check
                                  name={
                                    (templates ? 'Plantilla ' : 'Programar ') +
                                    g.name +
                                    ' · ' +
                                    name
                                  }
                                  total={Number(available(t))}
                                  count={count([t])}
                                  pick={add => pick([t], add)}
                                />
                                <span>
                                  {name}
                                  <small>{amount(t.assets, 'activo')}</small>
                                </span>
                              </label>
                              {templates ? (
                                <TemplateCell t={t} edit={setEditing} />
                              ) : (
                                <Schedule row={t} today={today} open={open} />
                              )}
                            </div>
                          );
                        })}
                        {missing.length > 0 && (
                          <p>
                            {bySite
                              ? 'Sin activos de este tipo'
                              : 'Tipos sin activos'}{' '}
                            · {missing.map(c => c.name).join(', ')}
                          </p>
                        )}
                        <HistoryPager
                          size={6}
                          page={idx}
                          count={details.length}
                          label={leftName}
                          go={setDetailPage}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
              <HistoryPager
                size={size}
                page={pos}
                count={groups.length}
                label={rightName}
                go={v => {
                  setPage(v);
                  setExpanded('');
                  const el = sheet.current;
                  if (el && el.getBoundingClientRect().top < 0)
                    el.scrollIntoView({
                      block: 'start',
                      behavior: window.matchMedia(
                        '(prefers-reduced-motion: reduce)',
                      ).matches
                        ? 'instant'
                        : 'smooth',
                    });
                }}
              />
            </>
          ) : (
            <p className={s.empty}>
              {onlyCommon
                ? 'Sin coincidencias en común'
                : subset === 'new'
                  ? templates
                    ? 'No hay plantillas por crear en esta selección.'
                    : 'No hay pendientes de programar en esta selección.'
                  : 'Sin coincidencias'}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
