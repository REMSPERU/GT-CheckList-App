'use client';

import { useSearchParams } from 'next/navigation';
import { SystemList } from './operation-vrf';
import { vrfCode, vrfRole, vrfSystems } from '@/lib/vrf-operation';
import vr from './operation-vrf.module.css';
import { useId, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  Search,
  X,
} from 'lucide-react';
import type { OperationSummary } from '@/lib/operation-breakdown';
import type { ClosureReading, HvacUnit } from '@/lib/hvac-services';
import { SubcategoryPicker } from './operation-subcategory-picker';
import { formatUbicacion } from '@/lib/ubicacion';
import { formatDate } from '@/utils/date';
import { OperationReading } from './operation-reading';
import { percent, impactPercent } from './property-metrics';
import {
  OperationBreakdown,
  OperationRow,
  Pager,
  weightText,
} from './operation-breakdown';
import styles from './operation-views.module.css';

type Group = OperationSummary['groups'][number];
type Row = Group['items'][number];
type Props = Pick<OperationSummary, 'categories'> & {
  propertyId: string;
  day: string;
  readings: Map<string, ClosureReading[]>;
  pending: boolean;
  focus?: number;
};
const states = {
  ok: ['Operativos', '#58d8a5'],
  noted: ['Operativos con observaciones', '#ffb552'],
  down: ['Inoperativos', '#ff716d'],
  reserve: ['Stand by', '#82b8fd'],
} as const;
type State = keyof typeof states;

function status(unit: HvacUnit): State {
  if (unit.state === 'down' || unit.state === 'reserve') return unit.state;
  return unit.score != null && unit.score < 100 ? 'noted' : 'ok';
}

function place(reading?: ClosureReading) {
  if (reading?.location && !reading.location.includes(' - '))
    return formatUbicacion(reading.location);
  return reading?.location
    ?.trim()
    .replace(/^(\d+)\s*-\s*/, 'Piso $1 · ')
    .replace(/^AZOTEA\s*-\s*/, 'Azotea · ');
}

function Evidence({ row, context }: { row: Row; context: Props }) {
  const kind = state(row);
  if (kind === 'missing')
    return (
      <p className={styles.reason}>
        {row.unit.weight
          ? 'Sin resultado para este cierre. El activo queda fuera del promedio.'
          : 'Este activo no tiene peso asignado y queda fuera del promedio.'}
      </p>
    );
  const refs = context.readings.get(row.unit.id) ?? [];
  return (
    <div className={styles.evidence}>
      {!refs.length && (
        <p className="py-4 text-slate-600">
          Sin respuesta asociada a este cierre.
        </p>
      )}
      {refs.map(r => (
        <OperationReading
          key={r.response}
          compact
          systemNumber={row.unit.vrf?.number}
          reading={r}
          day={context.day}
          propertyId={context.propertyId}
          component={row.unit.code !== r.code}
        />
      ))}
    </div>
  );
}

const labels = {
  ok: 'Operativo',
  noted: 'Operativo con observaciones',
  down: 'Inoperativo',
  reserve: 'Stand by',
};
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const codeOrder = new Intl.Collator('es', { numeric: true });
const priority = { down: 0, noted: 1, ok: 2, reserve: 2, missing: 3 };
const state = (row: Row) => (!row.weight ? 'missing' : status(row.unit));
const label = (row: Row) =>
  !row.weight
    ? row.unit.weight
      ? 'Sin evaluar'
      : 'Sin peso'
    : row.unit.vrf?.blocked &&
        !row.unit.vrf.principal &&
        row.unit.vrf.state !== 'inoperativo'
      ? 'Sin servicio por el principal'
      : labels[status(row.unit)];
const groupName = (row: Row) =>
  row.unit.group_name || row.unit.family || 'Sin subcategoría';
const assetOrder = (a: Row, b: Row) =>
  priority[state(a)] - priority[state(b)] ||
  codeOrder.compare(a.unit.code ?? '', b.unit.code ?? '');
const PREVIEW = 9;

function AssetResults({
  system = false,
  group,
  items,
  context,
  compact = false,
}: {
  system?: boolean;
  group?: Group;
  items: Row[];
  context: Props;
  compact?: boolean;
}) {
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [expandedTypes, setExpandedTypes] = useState<string[]>([]);
  const pageSize = group ? 36 : 10;
  const codes =
    (system ? items : group?.items)?.map(item => item.unit.code ?? '') ?? [];
  const numbered = !!group && codes.every(code => /^.+-\d+$/.test(code));
  const repeated = new Set<string>();
  const seen = new Set<string>();
  for (const item of items) {
    const code = item.unit.code?.trim();
    if (!code) continue;
    if (seen.has(code)) repeated.add(code);
    seen.add(code);
  }
  const omitSite =
    codes.every(code => /^[^-]+-[^-]+-\d+$/.test(code)) &&
    new Set(codes.map(code => code.split('-')[0])).size === 1;
  function prefix(row: Row) {
    if (!numbered) return '';
    const code = row.unit.code!;
    return omitSite ? code.split('-')[1] : code.slice(0, code.lastIndexOf('-'));
  }
  function series(row: Row) {
    return JSON.stringify([row.unit.type_name?.trim(), prefix(row)]);
  }
  const mixed = !system && !!group && new Set(items.map(series)).size > 1;
  const preview = compact && !expanded && !mixed && items.length > PREVIEW + 1;
  const sorted = [...items].sort(
    system
      ? (a, b) =>
          Number(!!b.unit.vrf?.outside) - Number(!!a.unit.vrf?.outside) ||
          codeOrder.compare(a.unit.code ?? '', b.unit.code ?? '')
      : assetOrder,
  );
  // Mantener la navegación del detalle en el mismo orden que las filas.
  const buckets = new Map<string, Row[]>();
  if (mixed)
    for (const row of sorted) {
      const key = series(row);
      const entries = buckets.get(key) ?? [];
      entries.push(row);
      buckets.set(key, entries);
    }
  const ordered = mixed ? Array.from(buckets.values()).flat() : sorted;
  const visible = preview
    ? ordered.slice(0, PREVIEW)
    : ordered.slice(page * pageSize, (page + 1) * pageSize);
  const [id, choose] = useState('');
  const current = ordered.find(r => r.unit.id === id);
  const detail = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const position = current ? ordered.indexOf(current) : -1;
  const sheet = current && (
    <section className={styles.sheet} aria-live="polite">
      <header>
        <h3 id={titleId}>{current.unit.code ?? groupName(current)}</h3>
        <strong>{percent(current.unit.score)}</strong>
      </header>
      <div className={styles.assetState} data-kind={state(current)}>
        {label(current)}
      </div>
      <div className={styles.category}>
        {current.unit.vrf
          ? [
              vrfCode(current.unit) || 'Sin asignar',
              vrfRole(current.unit),
              place(context.readings.get(current.unit.id)?.[0]),
            ]
              .filter(Boolean)
              .join(' · ')
          : [
              ...new Set([
                current.unit.system_name,
                groupName(current),
                current.unit.type_name,
              ]),
            ]
              .filter(Boolean)
              .join(' / ')}
      </div>
      {!current.unit.vrf &&
        place(context.readings.get(current.unit.id)?.[0]) && (
          <p>{place(context.readings.get(current.unit.id)?.[0])}</p>
        )}
      {current.unit.code && repeated.has(current.unit.code.trim()) && (
        <p className={styles.duplicate}>Código compartido por varias fichas.</p>
      )}
      {current.unit.vrf?.currentCode && (
        <p>Código actual · {current.unit.vrf.currentCode}</p>
      )}
      {current.unit.vrf?.blocked &&
        !current.unit.vrf.principal &&
        current.unit.vrf.individual != null && (
          <p className={styles.reason}>
            Revisión individual · {percent(current.unit.vrf.individual)}. El
            condensador principal quedó inoperativo.
          </p>
        )}
      <Evidence key={current.unit.id} context={context} row={current} />
      <dl className={styles.facts}>
        <div>
          <dt>Cierre</dt>
          <dd>{formatDate(context.day)}</dd>
        </div>
        {current.unit.weight != null && (
          <div>
            <dt>Peso del activo</dt>
            <dd>{weightText(current.unit.weight)}</dd>
          </div>
        )}
        {current.loss != null && (
          <div>
            <dt>Impacto en el inmueble</dt>
            <dd>{impactPercent(current.loss)}</dd>
          </div>
        )}
      </dl>
      <a
        className={styles.assetLink}
        href={'/admin/equipos/' + encodeURIComponent(current.unit.id)}
        target="_blank"
        rel="noreferrer">
        Ver ficha del activo <ArrowUpRight aria-hidden size={15} />
        <span className="sr-only"> en otra pestaña</span>
      </a>
    </section>
  );
  function renderAsset(row: Row) {
    const code = row.unit.code ?? groupName(row);
    const parts = code.split('-');
    const duplicate = repeated.has(code.trim());
    const suffix = parts.at(-1);
    const sameNumber =
      system &&
      items.some(
        other =>
          other.unit.id !== row.unit.id &&
          other.unit.vrf?.outside === row.unit.vrf?.outside &&
          other.unit.code?.split('-').at(-1) === suffix,
      );
    const description = [
      code,
      vrfCode(row.unit),
      vrfRole(row.unit),
      ...(duplicate ? ['Código repetido'] : []),
      ...(!group ? [groupName(row), row.unit.system_name] : []),
      label(row),
      percent(row.unit.score),
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <button
        type="button"
        key={row.unit.id}
        data-state={state(row)}
        aria-label={description}
        title={description}
        aria-haspopup="dialog"
        aria-pressed={id === row.unit.id}
        onClick={() => {
          choose(row.unit.id);
          detail.current?.showModal();
        }}>
        {!group ? (
          <>
            <span className={styles.assetName}>
              <b>{code}</b>
              <small>
                {row.unit.vrf
                  ? [vrfCode(row.unit), vrfRole(row.unit)]
                  : [row.unit.system_name, groupName(row)]
                      .filter(Boolean)
                      .join(' / ')}
              </small>
            </span>
            <span className={styles.resultStatus}>
              <i aria-hidden />
              {label(row)}
            </span>
            <strong>{percent(row.unit.score)}</strong>
            <ChevronRight size={15} aria-hidden />
          </>
        ) : numbered ? (
          <>
            {sameNumber ? code : suffix}
            {duplicate && <sup className={styles.mark}>*</sup>}
          </>
        ) : (
          code
        )}
      </button>
    );
  }
  const more = preview && (
    <button
      className={styles.more}
      type="button"
      aria-label={
        'Mostrar ' + (items.length - PREVIEW) + ' activos más de ' + group?.name
      }
      onClick={() => setExpanded(true)}>
      +{items.length - PREVIEW}
    </button>
  );
  return (
    <>
      {system ? (
        [true, false, undefined].map(out => {
          const roleRows = visible.filter(r => r.unit.vrf?.outside === out);
          if (!roleRows.length) return null;
          const titles =
            out === undefined
              ? ['Unidad', 'Unidades']
              : out
                ? ['Condensador', 'Condensadores']
                : ['Evaporador', 'Evaporadores'];
          return (
            <div className={vr.role} key={String(out)}>
              <span>
                {titles[roleRows.length === 1 ? 0 : 1]}{' '}
                <small>{roleRows.length > 1 ? roleRows.length : null}</small>
              </span>
              <div className={styles.tiles + ' ' + vr.units}>
                {roleRows.map(renderAsset)}
              </div>
            </div>
          );
        })
      ) : mixed ? (
        <div className={styles.series}>
          {[...buckets].map(([key, rows]) => {
            const code = prefix(rows[0]);
            const name = rows[0].unit.type_name?.trim();
            const title =
              [name, code].filter(Boolean).join(' · ') || 'Sin tipo';
            const capped = rows.length > PREVIEW + 1;
            const open = expandedTypes.includes(key);
            const extra = rows.length - PREVIEW;
            return (
              <div
                key={key}
                className={styles.seriesRow}
                role="group"
                aria-label={title}>
                <div className={styles.prefix}>
                  <b>{name || code || 'Sin tipo'}</b>
                  {name && code && <span>{code}</span>}
                  {capped && open && (
                    <button
                      type="button"
                      aria-label={'Ver menos de ' + title}
                      onClick={() =>
                        setExpandedTypes(prev => prev.filter(k => k !== key))
                      }>
                      Ver menos
                    </button>
                  )}
                </div>
                <div className={styles.tiles}>
                  {(capped && !open ? rows.slice(0, PREVIEW) : rows).map(
                    renderAsset,
                  )}
                  {capped && !open && (
                    <button
                      className={styles.more}
                      type="button"
                      aria-label={
                        'Mostrar ' + extra + ' activos más de ' + title
                      }
                      onClick={() => setExpandedTypes(prev => [...prev, key])}>
                      +{extra}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className={group ? styles.tiles : styles.resultList}>
          {visible.map(renderAsset)}
          {more}
        </div>
      )}
      {group && repeated.size > 0 && (
        <p className={styles.duplicate}>* Código repetido</p>
      )}
      {!mixed && !preview && (!system || ordered.length > pageSize) && (
        <div className={styles.resultFooter}>
          {compact && expanded && (
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                setExpanded(false);
                setPage(0);
              }}>
              Ver menos
            </button>
          )}
          <Pager
            page={page}
            size={pageSize}
            total={ordered.length}
            label="activos"
            onChange={setPage}
          />
        </div>
      )}
      <dialog
        ref={detail}
        className={styles.drawer}
        aria-labelledby={titleId}
        onClose={() => {
          if (mixed && current) {
            const key = series(current);
            const rows = buckets.get(key)!;
            if (
              rows.length > PREVIEW + 1 &&
              rows.indexOf(current) >= PREVIEW &&
              !expandedTypes.includes(key)
            )
              setExpandedTypes(prev => [...prev, key]);
          } else if (position >= 0) {
            if (preview && position >= PREVIEW) setExpanded(true);
            setPage(Math.floor(position / pageSize));
          }
          choose('');
        }}
        onClick={event => {
          if (event.target === event.currentTarget) detail.current?.close();
        }}>
        {current && (
          <div className={styles.drawerBody}>
            <div className={styles.detailTop}>
              <button
                type="button"
                aria-label="Activo anterior"
                disabled={position === 0}
                onClick={() => {
                  choose(ordered[position - 1].unit.id);
                  detail.current?.scrollTo(0, 0);
                }}>
                <ChevronLeft size={19} />
              </button>
              <span>
                {position + 1} de {ordered.length}
              </span>
              <button
                type="button"
                aria-label="Activo siguiente"
                disabled={position >= ordered.length - 1}
                onClick={() => {
                  choose(ordered[position + 1].unit.id);
                  detail.current?.scrollTo(0, 0);
                }}>
                <ChevronRight size={19} />
              </button>
              <button
                type="button"
                aria-label="Cerrar detalle"
                onClick={() => detail.current?.close()}>
                <X size={20} />
              </button>
            </div>
            {sheet}
          </div>
        )}
      </dialog>
    </>
  );
}

function AssetSection({
  group,
  context,
  compact = false,
}: {
  group: Group;
  context: Props;
  compact?: boolean;
}) {
  const systems = vrfSystems(group.items);
  return (
    <section className={styles.assets} aria-label={group.name}>
      <header>
        <h3>{group.name}</h3>
        <small>
          {group.total
            ? group.assessed + ' de ' + group.total + ' evaluados'
            : 'Sin peso'}
        </small>
        {group.score != null && <strong>{percent(group.score)}</strong>}
      </header>
      {systems.length ? (
        <SystemList
          key={context.focus ?? 0}
          focus={context.focus}
          systems={systems}
          render={v => (
            <AssetResults
              system
              group={group}
              items={v.rows}
              context={context}
            />
          )}
        />
      ) : (
        <AssetResults
          group={group}
          items={group.items}
          context={context}
          compact={compact}
        />
      )}
    </section>
  );
}

export function OperationViews(context: Props) {
  const [query, setQuery] = useState('');
  const requested = Number(useSearchParams().get('sistema'));
  const initial = requested
    ? context.categories
        .flatMap(c => c.subcategories)
        .find(g => g.items.some(r => r.unit.vrf?.number === requested))
    : undefined;
  const [requestId, reopen] = useState(0);
  const [focus, setFocus] = useState<number | undefined>(
    initial ? requested : undefined,
  );
  const [subcategory, setSubcategory] = useState(initial?.key ?? '');
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const [categoryPage, setCategoryPage] = useState(0);
  const groups = context.categories.flatMap(category => category.subcategories);
  const grid = useRef<HTMLElement>(null);
  const rows = groups.flatMap(g => g.items.filter(i => i.weight > 0));
  const [choice, setChoice] = useState<State | 'review' | null>(null);
  function select(value: typeof choice) {
    setChoice(value);
    setCategoryPage(0);
  }
  function viewSubcategory(key: string, reviewOnly: boolean, system?: number) {
    setFocus(system);
    if (system) reopen(n => n + 1);
    setSubcategory(key);
    setOpenCategory(null);
    setQuery('');
    select(reviewOnly ? 'review' : null);
    grid.current?.focus({ preventScroll: true });
    grid.current?.scrollIntoView({ block: 'start' });
  }
  const segments = (Object.keys(states) as State[]).map(key => ({
    key,
    items: rows.filter(r => status(r.unit) === key),
  }));
  const term = normalize(query);
  const reviewing =
    choice === 'review' || choice === 'down' || choice === 'noted';
  const isReview = (r: Row) => state(r) === 'down' || state(r) === 'noted';
  const byName = groups.map(group => {
    const same =
      !term ||
      normalize([group.system, group.name].filter(Boolean).join(' ')).includes(
        term,
      );
    const items = same
      ? group.items
      : group.items.filter(r =>
          normalize(
            [
              r.unit.code,
              r.unit.type_name,
              vrfCode(r.unit),
              vrfRole(r.unit),
              r.unit.vrf?.currentCode,
            ].join(' '),
          ).includes(term),
        );
    const shown = !choice
      ? items
      : items.filter(i =>
          choice === 'review' ? isReview(i) : state(i) === choice,
        );
    return { group, items, shown };
  });
  const scoped = byName.filter(
    ({ group }) => !subcategory || group.key === subcategory,
  );
  const allItems = scoped.flatMap(s => s.items);
  const total = allItems.length;
  const down = allItems.filter(r => state(r) === 'down').length;
  const noted = allItems.filter(r => state(r) === 'noted').length;
  const review = down + noted;
  const matches = scoped.flatMap(({ group, shown }) =>
    shown.length ? [{ group, items: shown }] : [],
  );
  const direct = !!(choice || term);
  const perPage = 6;
  const visible = context.categories.slice(
    categoryPage * perPage,
    (categoryPage + 1) * perPage,
  );
  const selectedGroup = subcategory ? matches[0]?.group : undefined;
  const options = byName.map(({ group, shown }) => ({
    key: group.key,
    name: group.name,
    category: group.system || 'Sin categoría',
    count: shown.length,
  }));
  const colors = segments.flatMap(({ key, items }, index) => {
    if (!items.length) return [];
    const offset = segments
      .slice(0, index)
      .reduce((n, s) => n + s.items.length, 0);
    return [
      states[key][1] +
        ' ' +
        (100 * offset) / rows.length +
        '% ' +
        (100 * (offset + items.length)) / rows.length +
        '%',
    ];
  });
  return (
    <section className={styles.base} aria-label="Resumen de activos">
      <div className={styles.side}>
        <div className={styles.stats}>
          <div
            className={styles.ring}
            style={{
              background: rows.length
                ? 'conic-gradient(' + colors.join(',') + ')'
                : '#47636b',
            }}>
            <div>
              <b>{rows.length}</b>
              {rows.length === 1 ? 'evaluado' : 'evaluados'}
            </div>
          </div>
          <div
            className={styles.filters}
            role="group"
            aria-label="Estado del activo">
            {segments.map(({ key, items }) => (
              <button
                type="button"
                key={key}
                disabled={!items.length}
                aria-pressed={choice === key}
                onClick={() => {
                  setQuery('');
                  setSubcategory('');
                  select(choice === key ? null : key);
                }}>
                <i aria-hidden style={{ background: states[key][1] }} />
                <span>{states[key][0]}</span>
                <strong>{items.length}</strong>
              </button>
            ))}
          </div>
        </div>
      </div>
      <section
        className={styles.work}
        ref={grid}
        tabIndex={-1}
        aria-label="Activos por categoría">
        <div className={styles.title}>
          <h2>Activos por categoría</h2>
          {review > 0 || reviewing ? (
            <div
              className={styles.scope}
              role="group"
              aria-label="Filtrar activos">
              <button
                type="button"
                aria-pressed={choice === null}
                onClick={() => select(null)}>
                Todos <span>{total}</span>
              </button>
              <button
                type="button"
                aria-pressed={reviewing}
                onClick={() => select('review')}>
                Por revisar <span>{review}</span>
              </button>
            </div>
          ) : (
            choice && (
              <button
                type="button"
                className={styles.reset}
                onClick={() => select(null)}>
                Ver todos
              </button>
            )
          )}
        </div>
        {context.pending && <p>Cierre pendiente</p>}
        {(choice === 'ok' || choice === 'reserve') && (
          <p className={styles.applied}>
            {states[choice][0]} ·{' '}
            {matches.reduce((sum, g) => sum + g.items.length, 0)}
            <button
              type="button"
              aria-label="Quitar filtro de estado"
              onClick={() => select(null)}>
              <X size={15} />
            </button>
          </p>
        )}
        <div className={styles.map}>
          <div className={styles.tools}>
            <label className={styles.search}>
              <Search size={16} aria-hidden />
              <input
                type="search"
                aria-label="Buscar por categoría, subcategoría o código"
                placeholder="Buscar por nombre o código"
                value={query}
                onChange={e => {
                  setQuery(e.target.value);
                  setOpenCategory(null);
                  setCategoryPage(0);
                }}
              />
            </label>
            <SubcategoryPicker
              value={subcategory}
              options={options}
              onChange={key => {
                setSubcategory(key);
                setOpenCategory(null);
                setCategoryPage(0);
              }}
            />
          </div>
          {reviewing && (
            <div
              className={styles.reviewFilters}
              role="group"
              aria-label="Estado por revisar">
              {(
                [
                  ['review', 'Todos', review],
                  ['down', states.down[0], down],
                  ['noted', states.noted[0], noted],
                ] as const
              ).map(([key, name, count]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={choice === key}
                  data-kind={key}
                  onClick={() => select(key)}>
                  {name} <span>{count}</span>
                </button>
              ))}
            </div>
          )}
          {direct || subcategory ? (
            !matches.length ? (
              <p className={styles.empty}>
                No hay activos con estos filtros.{' '}
                <button
                  type="button"
                  className={styles.link}
                  onClick={() => {
                    setQuery('');
                    setSubcategory('');
                    select(null);
                  }}>
                  Limpiar filtros
                </button>
              </p>
            ) : direct ? (
              <AssetResults
                key={JSON.stringify([term, subcategory, choice])}
                items={matches.flatMap(m => m.items)}
                context={context}
              />
            ) : (
              selectedGroup && (
                <AssetSection
                  group={selectedGroup}
                  key={selectedGroup.key + ':' + requestId}
                  context={{ ...context, focus }}
                />
              )
            )
          ) : (
            <>
              <div className={styles.columns} data-compact="true" aria-hidden>
                <span>Categoría</span>
                <span>Operatividad</span>
              </div>
              {visible.map(category => {
                const expanded = openCategory === category.name;
                const issues = category.subcategories.reduce(
                  (n, g) => n + g.items.filter(isReview).length,
                  0,
                );
                return (
                  <OperationRow
                    key={category.name}
                    item={category}
                    summary={
                      <>
                        {category.subcategories.length}{' '}
                        {category.subcategories.length === 1
                          ? 'subcategoría'
                          : 'subcategorías'}
                        {issues > 0 && <em> · {issues} por revisar</em>}
                      </>
                    }
                    expanded={expanded}
                    onToggle={() =>
                      setOpenCategory(expanded ? null : category.name)
                    }>
                    {expanded && (
                      <div className={styles.assetSections}>
                        {category.subcategories.map(group => (
                          <AssetSection
                            key={group.key}
                            group={group}
                            context={context}
                            compact
                          />
                        ))}
                      </div>
                    )}
                  </OperationRow>
                );
              })}
              <Pager
                page={categoryPage}
                label="categorías de activos"
                total={context.categories.length}
                size={perPage}
                onChange={page => {
                  setOpenCategory(null);
                  setCategoryPage(page);
                  grid.current?.scrollIntoView({ block: 'nearest' });
                }}
              />
            </>
          )}
        </div>
      </section>
      <OperationBreakdown
        categories={context.categories}
        onView={viewSubcategory}
      />
    </section>
  );
}
