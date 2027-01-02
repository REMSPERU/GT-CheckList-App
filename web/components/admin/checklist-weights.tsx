'use client';

import { RequestStatus } from '@/components/ui/request-status';
import { useState, useEffect, useId } from 'react';
import { useOperationWeights } from '@/hooks/admin/use-operation-weights';
import {
  Save,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  LockKeyhole,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  assetShares,
  distribution,
  type Settings,
} from '@/lib/operation-weights';
import { percent } from './property-metrics';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { formatDate } from '@/utils/date';
import type { HvacSnapshot } from '@/lib/hvac-services';
import { operationBreakdown } from '@/lib/operation-breakdown';
import css from './checklist-weights.module.css';

type System = ReturnType<typeof distribution>[number];
type Group = System['groups'][number];
const name = (s: System) => s.groups[0].units[0].system;
const title = (g: Group) => g.units[0].group;
const count = (s: System) => s.groups.reduce((n, g) => n + g.units.length, 0);
const fmt = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 4 });
const assets = (n: number) =>
  n.toLocaleString('es-PE') + (n === 1 ? ' activo' : ' activos');
const match = (v: string | null) =>
  v
    ?.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase() ?? '';
const colors = [
  '#00866e',
  '#3977c9',
  '#e89536',
  '#8567bf',
  '#12a7b4',
  '#dc645a',
  '#77a54f',
  '#c05188',
  '#485c88',
];

// Redondear solo las esquinas. En porciones pequeñas el espacio entre
// segmentos también debe reducirse para que ninguna desaparezca.
function segmentPath(start: number, share: number) {
  const turn = Math.PI * 2;
  const span = share * turn;
  const gap = Math.min(0.016, span * 0.08);
  const a = start * turn - Math.PI / 2 + gap,
    b = a + span - 2 * gap;
  const outer = 109,
    inner = 88;
  const corner = Math.min(4, (b - a) * inner * 0.3);
  const point = (r: number, angle: number) =>
    [120 + r * Math.cos(angle), 120 + r * Math.sin(angle)].join(' ');
  const arc = (r: number, direction: 0 | 1) => {
    const offset = corner / r;
    const large = b - a - 2 * offset > Math.PI ? 1 : 0;
    return (
      'A ' +
      r +
      ' ' +
      r +
      ' 0 ' +
      large +
      ' ' +
      direction +
      ' ' +
      point(r, direction ? b - offset : a + offset)
    );
  };
  return [
    'M',
    point(outer, a + corner / outer),
    arc(outer, 1),
    'Q',
    point(outer, b),
    point(outer - corner, b),
    'L',
    point(inner + corner, b),
    'Q',
    point(inner, b),
    point(inner, b - corner / inner),
    arc(inner, 0),
    'Q',
    point(inner, a),
    point(inner + corner, a),
    'L',
    point(outer - corner, a),
    'Q',
    point(outer, a),
    point(outer, a + corner / outer),
    'Z',
  ].join(' ');
}

function AssetSeries({
  label,
  prefix,
  units,
  compact,
}: {
  label: string;
  prefix: string;
  units: Group['units'];
  compact: boolean;
}) {
  const [page, setPage] = useState(0);
  const size = compact ? 12 : 24;
  const pages = Math.ceil(units.length / size);
  const start = Math.min(page, pages - 1) * size;
  return (
    <div className={css.series} data-compact={compact}>
      <div className={css.seriesName}>
        {label && <b>{label}</b>}
        {prefix && <span>{prefix}</span>}
      </div>
      <ul aria-label={label || prefix || 'Activos'} data-numbered={!!prefix}>
        {units.slice(start, start + size).map(u => {
          const code = u.code?.trim() || 'Sin código';
          const short = prefix ? code.slice(prefix.length + 1) : code;
          return (
            <li key={u.id} title={code} data-long={short.length > 4}>
              <span className="sr-only">{prefix && prefix + '-'}</span>
              {short}
            </li>
          );
        })}
      </ul>
      {pages > 1 && (
        <div className={css.pages}>
          <span aria-live="polite">
            {start + 1}–{Math.min(start + size, units.length)} de {units.length}
          </span>
          <button
            type="button"
            aria-label={'Activos anteriores de ' + (label || prefix)}
            disabled={!start}
            onClick={() => setPage(page - 1)}>
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            aria-label={'Activos siguientes de ' + (label || prefix)}
            disabled={start + size >= units.length}
            onClick={() => setPage(page + 1)}>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

function Units({
  group,
  portion,
  filter,
  propertyId,
}: {
  group: Group;
  portion: number;
  filter: string;
  propertyId: string;
}) {
  const [types, setTypes] = useState<Map<string, string>>(new Map());
  const key = group.key;
  const family = group.units[0].family;
  useEffect(() => {
    // Las familias GT reúnen activos de varios tipos del catálogo.
    if (!family) return;
    const controller = new AbortController();
    async function loadTypes() {
      const { data } = await getSupabaseClient()
        .from('operability_inventory')
        .select('asset_id,type_name')
        .eq('property_id', propertyId)
        .eq('group_id', key)
        .abortSignal(controller.signal);
      if (data && !controller.signal.aborted)
        setTypes(
          new Map(
            data.map(item => [item.asset_id, item.type_name?.trim() || '']),
          ),
        );
    }
    void loadTypes();
    return () => controller.abort();
  }, [propertyId, key, family]);
  const parts = assetShares(group.units.map(u => u.id));
  const series = new Map<
    string,
    { label: string; prefix: string; units: Group['units'] }
  >();
  const list = group.units.filter(u => match(u.code).includes(filter));
  for (const u of list) {
    const prefix = u.code?.trim().match(/^(.+)-\d+$/)?.[1] ?? '';
    const label = types.get(u.id) ?? '';
    const id = JSON.stringify([label, prefix]);
    const row = series.get(id) ?? { label, prefix, units: [] };
    row.units.push(u);
    series.set(id, row);
  }
  return (
    <div className={css.inventory}>
      <div className={css.perUnit}>
        <span>
          {filter
            ? list.length + ' de ' + assets(group.units.length)
            : series.size > 1
              ? series.size + ' tipos de activo'
              : assets(group.units.length)}
        </span>
        <span>
          <b>{fmt.format(portion * parts[group.units[0].id])} %</b> por activo
          en el inmueble
        </span>
      </div>
      {[...series].map(([id, row]) => (
        <AssetSeries
          key={id}
          {...row}
          compact={series.size > 1}
          label={match(row.label) === match(title(group)) ? '' : row.label}
        />
      ))}
    </div>
  );
}
export default function ChecklistWeights({
  propertyId,
  settings,
}: {
  propertyId: string;
  settings: Settings;
}) {
  const {
    saved: original,
    draft: levels,
    validDraft,
    invalid,
    edit: setLevels,
    systems,
    dirty,
    busy,
    error,
    message,
    save,
  } = useOperationWeights(propertyId, settings);
  const anchorId = useId();
  const [search, setSearch] = useState('');
  const [current, select] = useState('');
  const [opened, open] = useState('');
  const [inside, setInside] = useState(false);
  const [hover, setHover] = useState('');
  const [help, setHelp] = useState(false);
  const [snapshot, setSnapshot] = useState<HvacSnapshot | null | 'error'>();
  useEffect(() => {
    if (snapshot !== undefined) return;
    let active = true;
    async function read() {
      try {
        const { data, error } = await getSupabaseClient().rpc(
          'get_operation_report',
          { p_property: propertyId, p_day: null },
        );
        if (error) throw error;
        if (active) setSnapshot(data?.metrics?.snapshot ?? null);
      } catch {
        if (active) setSnapshot('error');
      }
    }
    void read();
    return () => {
      active = false;
    };
  }, [propertyId, snapshot]);

  const saved = distribution(settings.assets, original.levels);
  function adjusted(share: number, previous: number) {
    const value = percent(share * 100);
    return (
      <div
        className={css.adjusted}
        data-changed={value !== percent(previous * 100)}>
        <b>{value}</b>
        <span aria-hidden="true">
          <i style={{ width: share * 100 + '%' }} />
        </span>
      </div>
    );
  }
  function shareNow(next: number, original: number) {
    const value = percent(next * 100);
    const previous = percent(original * 100);
    return (
      <div className={css.actual}>
        <strong>{value}</strong>
        {value !== previous && <small>Actual {previous}</small>}
      </div>
    );
  }
  function closing(s: System, g: Group) {
    if (snapshot === 'error')
      return (
        <p className={css.closing}>No se pudo consultar el último cierre.</p>
      );
    if (!snapshot)
      return (
        <p className={css.closing}>
          {snapshot === null ? (
            'Sin cierre disponible'
          ) : (
            <RequestStatus>Cargando cierre…</RequestStatus>
          )}
        </p>
      );
    const group = operationBreakdown(snapshot.units).groups.find(
      item => item.name === title(g) && item.system === name(s),
    );
    return (
      <div className={css.closing}>
        {group ? (
          <>
            <span>
              Peso en el inmueble <b>{percent(group.totalWeight)}</b>
            </span>
            <span>
              Peso evaluado <b>{percent(group.weight)}</b>
            </span>
          </>
        ) : (
          <span>Sin registro en este cierre</span>
        )}
      </div>
    );
  }
  const lost = systems.filter(
    item =>
      item.share === 0 &&
      saved.some(prev => prev.id === item.id && prev.share > 0),
  ).length;
  const term = match(search.trim());
  const groups = (s: System) =>
    s.groups.filter(
      g =>
        !term ||
        match(name(s)).includes(term) ||
        match(title(g)).includes(term) ||
        g.units.some(u => match(u.code).includes(term)),
    );
  const filtered = systems.filter(s => groups(s).length);
  const selected = filtered.find(s => s.id === current) ?? filtered[0];
  const showGroups =
    inside ||
    (!!term &&
      current !== 'collapsed' &&
      filtered.length === 1 &&
      !match(name(selected)).includes(term));
  function reveal(id: string, top: number) {
    requestAnimationFrame(() => {
      const node = document.getElementById(anchorId + '-' + id);
      if (!node) return;
      const y = node.getBoundingClientRect().top;
      if (y < top || y > window.innerHeight * 0.42)
        window.scrollBy({ top: y - top, behavior: 'instant' });
    });
  }
  function toggleCategory(id: string) {
    const collapse = showGroups && selected.id === id;
    select(collapse ? 'collapsed' : id);
    setInside(!collapse);
    setHover('');
    open('');
    reveal(id, 64);
  }
  function toggleGroup(id: string) {
    open(opened === id ? '' : id);
    reveal(id, 174);
  }
  function jumpToWeight(id: string) {
    if (term) {
      select(showGroups ? selected.id : '');
      setInside(showGroups);
      setSearch('');
    }
    requestAnimationFrame(() => {
      const input = document.getElementById(anchorId + '-weight-' + id);
      input?.focus({ preventScroll: true });
      input?.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }
  function field(key: string, label: string, missing = false) {
    return (
      <label
        className={css.field}
        data-missing={missing}
        data-changed={levels[key] !== original.levels[key]}>
        <input
          id={anchorId + '-weight-' + key}
          aria-label={'Peso de ' + label + (missing ? ', sin asignar' : '')}
          type="number"
          disabled={busy}
          aria-invalid={invalid.has(key)}
          min="0"
          max="100"
          step="0.01"
          value={levels[key] ?? ''}
          placeholder="—"
          onChange={e => {
            const next = { ...levels };
            if (e.target.value === '') delete next[key];
            else next[key] = e.target.valueAsNumber;
            setLevels(next);
          }}
        />{' '}
        %
      </label>
    );
  }
  function members(s: System, g: Group) {
    const filter =
      match(name(s)).includes(term) || match(title(g)).includes(term)
        ? ''
        : term;
    return (
      <Units
        key={JSON.stringify([g.key, filter])}
        group={g}
        propertyId={propertyId}
        portion={s.share * g.share * 100}
        filter={filter}
      />
    );
  }
  function groupRows(s: System, missing?: Set<string>) {
    const base = saved.find(item => item.id === s.id);
    return groups(s).map(g => {
      const active = opened === g.key;

      const previous = base?.groups.find(b => b.key === g.key)?.share ?? 0;
      return (
        <div
          key={g.key}
          id={anchorId + '-' + g.key}
          className={css.subgroup}
          data-expanded={active}>
          <div
            className={css.row}
            onFocus={() => setHover(g.key)}
            onBlur={() => setHover('')}
            data-highlight={hover === g.key || (!hover && active)}
            onMouseEnter={() => setHover(g.key)}
            onMouseLeave={() => setHover('')}>
            <button aria-expanded={active} onClick={() => toggleGroup(g.key)}>
              <ChevronRight size={15} />
              <i
                className={css.dot}
                style={{
                  background: colors[s.groups.indexOf(g) % colors.length],
                }}
              />
              <span>
                {title(g)}
                <small>{assets(g.units.length)}</small>
              </span>
            </button>
            {field(g.key, name(s) + ' · ' + title(g), missing?.has(g.key))}

            {adjusted(g.share, previous)}
            {shareNow(s.share * g.share, (base?.share ?? 0) * previous)}
          </div>
          {active && (
            <div className={css.detail}>
              {members(s, g)}
              <details className={css.history}>
                <summary>
                  <ChevronRight size={14} />
                  Cierre
                  {snapshot && snapshot !== 'error'
                    ? ' · ' + formatDate(snapshot.day)
                    : ''}
                </summary>
                {closing(s, g)}
              </details>
            </div>
          )}
        </div>
      );
    });
  }
  const headers = (
    <div className={css.head}>
      <span>Subcategoría</span>
      <span>Asignado</span>
      <span>Ajustado</span>
      <span>En inmueble</span>
    </div>
  );
  function graph(s: System) {
    const rows = showGroups
      ? s.groups.map(g => ({
          id: g.key,
          label: title(g),
          share: g.share,
          qty: g.units.length,
        }))
      : systems.map(item => ({
          id: item.id,
          label: name(item),
          share: item.share,
          qty: count(item),
        }));
    const tier = showGroups ? 'subcategoría' : 'categoría';
    const highlight = hover || (showGroups ? opened : '');
    const focusIndex = rows.findIndex(r => r.id === highlight);
    const focus = rows[focusIndex];
    let offset = 0;
    function drill(id: string) {
      if (!showGroups) {
        if (!filtered.some(item => item.id === id)) setSearch('');
        toggleCategory(id);
      } else {
        if (!groups(s).some(g => g.key === id)) {
          setSearch('');
          setInside(true);
          select(s.id);
        }
        toggleGroup(id);
      }
    }
    const included = rows.filter(r => r.share > 0).length;
    const omitted = rows.length - included;
    const ring = (
      <div className={css.ring}>
        <svg
          viewBox="0 0 240 240"
          role="group"
          aria-label="Distribución de pesos">
          {!included && (
            <circle
              cx="120"
              cy="120"
              r="99"
              stroke="#294b53"
              fill="none"
              strokeWidth="21"
            />
          )}
          {rows.map((r, i) => {
            const start = offset;
            offset += r.share * 100;
            if (!r.share) return null;
            const length = r.share * 100;
            const color = colors[i % colors.length];
            const label = r.label + ' · ' + percent(length);
            const events = {
              onMouseEnter: () => setHover(r.id),
              onMouseLeave: () => setHover(''),
              onClick: () => drill(r.id),
            };
            const active = highlight === r.id;
            return (
              <g
                key={r.id}
                className={css.segment}
                data-active={active}
                data-muted={!!focus && focus.share > 0 && !active}
                {...events}>
                <title>{label}</title>
                {included === 1 ? (
                  <circle
                    cx="120"
                    cy="120"
                    r="98.5"
                    stroke={color}
                    strokeWidth="21"
                    fill="none"
                  />
                ) : (
                  <path d={segmentPath(start / 100, r.share)} fill={color} />
                )}
              </g>
            );
          })}
        </svg>
        <div>
          <b>{focus ? percent(focus.share * 100) : included}</b>
          <span>
            {focus
              ? focus.label
              : tier +
                (included === 1 ? '' : 's') +
                (omitted ? ' con peso' : '')}
          </span>
        </div>
      </div>
    );
    const eligible = systems.filter(item => item.groups.some(g => g.share > 0));
    const ids = showGroups
      ? s.groups.map(g => g.key)
      : eligible.map(item => item.id);
    const assigned = ids.reduce((sum, key) => sum + (validDraft[key] ?? 0), 0);
    const missing = new Set(
      assigned > 0 ? ids.filter(id => levels[id] == null) : [],
    );
    const otherOmissions = omitted - missing.size;
    const categoryHead = (
      <div className={css.head} data-root="true">
        <span>Categoría</span>
        <span>Asignado</span>
        <span>Ajustado</span>
        <span>Actual</span>
      </div>
    );

    return (
      <section className={css.workspace}>
        <header className={css.top}>
          <h2>Pesos del inmueble</h2>
          <span>{assets(settings.assets.length)}</span>
          <button
            type="button"
            aria-expanded={help}
            aria-controls={anchorId + '-help'}
            onClick={() => setHelp(!help)}>
            <CircleHelp size={16} aria-hidden="true" />
            Cómo leer los pesos
          </button>
        </header>
        <dl className={css.guide} id={anchorId + '-help'} hidden={!help}>
          <div>
            <dt>Asignado</dt>
            <dd>El porcentaje que ingresas.</dd>
          </div>
          <div>
            <dt>Ajustado</dt>
            <dd>
              El 100 % se reparte entre los pesos positivos de cada nivel. Si
              todos están vacíos, se divide por igual.
            </dd>
          </div>
          <div>
            <dt>Actual</dt>
            <dd>El peso guardado de la categoría en este inmueble.</dd>
          </div>
          <div>
            <dt>En inmueble</dt>
            <dd>
              El peso ajustado de la subcategoría multiplicado por el de su
              categoría.
            </dd>
          </div>
        </dl>
        <div className={css.level}>
          <div className={css.weights}>
            {categoryHead}
            {filtered.map(item => {
              const active = showGroups && s.id === item.id;
              const currentShare =
                saved.find(prev => prev.id === item.id)?.share ?? 0;
              return (
                <div
                  key={item.id}
                  className={css.branch}
                  data-open={active}
                  id={anchorId + '-' + item.id}>
                  <div className={css.branchHeading}>
                    <div
                      className={css.row}
                      data-root="true"
                      data-highlight={!showGroups && hover === item.id}
                      onMouseEnter={() => setHover(showGroups ? '' : item.id)}
                      onMouseLeave={() => setHover('')}>
                      <button
                        type="button"
                        aria-expanded={active}
                        onClick={() => toggleCategory(item.id)}
                        onFocus={() => setHover(showGroups ? '' : item.id)}
                        onBlur={() => setHover('')}>
                        <ChevronRight size={16} />
                        {!showGroups && (
                          <i
                            className={css.dot}
                            style={{
                              background:
                                colors[systems.indexOf(item) % colors.length],
                            }}
                          />
                        )}
                        <span>
                          {name(item)}
                          <small>
                            {!eligible.includes(item)
                              ? 'Sin subcategorías con peso'
                              : item.groups.length +
                                (item.groups.length === 1
                                  ? ' subcategoría'
                                  : ' subcategorías') +
                                ' · ' +
                                assets(count(item))}
                          </small>
                        </span>
                      </button>
                      {field(
                        item.id,
                        name(item),
                        !showGroups && missing.has(item.id),
                      )}
                      {adjusted(item.share, currentShare)}
                      <span className={css.stored}>
                        {percent(currentShare * 100)}
                      </span>
                    </div>
                    {active && headers}
                  </div>
                  {active && (
                    <div className={css.children}>
                      {groupRows(item, missing)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <aside className={css.chart} aria-label="Distribución de pesos">
            <div className={css.plot}>
              <div className={css.chartTitle}>
                <h3>{showGroups ? name(s) : 'Distribución del inmueble'}</h3>
                {showGroups && (
                  <span>{percent(s.share * 100)} del inmueble</span>
                )}
              </div>
              {ring}
              <div className={css.caption}>
                {focus ? (
                  <>
                    <i
                      style={{
                        background: colors[focusIndex % colors.length],
                      }}
                    />
                    <span>
                      {showGroups
                        ? 'Aporte al inmueble · ' +
                          percent(focus.share * s.share * 100)
                        : assets(focus.qty)}
                    </span>
                  </>
                ) : !included ? (
                  'Sin peso'
                ) : assigned > 0 ? (
                  'Reparto proporcional'
                ) : (
                  'Reparto equitativo'
                )}
              </div>
            </div>
            <div className={css.explain}>
              {included > 0 && (
                <div className={css.total}>
                  {assigned > 0 ? 'Total asignado' : 'Por ' + tier}
                  <strong>
                    {percent(assigned > 0 ? assigned : 100 / included)}
                  </strong>
                </div>
              )}
              {missing.size > 0 && (
                <div className={css.missing}>
                  <h4>
                    Sin asignar
                    {missing.size > 1 ? ' (' + missing.size + ')' : ''}
                  </h4>
                  <ul>
                    {rows
                      .filter(r => missing.has(r.id))
                      .map(r => (
                        <li key={r.id}>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => jumpToWeight(r.id)}
                            aria-label={'Asignar peso a ' + r.label}>
                            {r.label}
                            <ChevronRight size={15} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              )}
              {otherOmissions > 0 && (
                <p>
                  {otherOmissions} {tier}
                  {otherOmissions === 1 ? '' : 's'} sin peso
                </p>
              )}
              {showGroups && s.share === 0 && (
                <p>La categoría no aporta al inmueble.</p>
              )}
              {!!term && (
                <button
                  className={css.allWeights}
                  onClick={() => setSearch('')}>
                  Ver todos los porcentajes
                </button>
              )}
            </div>
          </aside>
        </div>
      </section>
    );
  }
  return (
    <section className={css.editor}>
      <div className={css.searchRow} id={anchorId}>
        <label>
          <Search size={16} />
          <input
            type="search"
            aria-label="Buscar categoría o activo"
            placeholder="Buscar categoría, subcategoría o código"
            value={search}
            onChange={e => {
              setSearch(e.target.value);
              setInside(false);
              select('');
              open('');
              setHover('');
            }}
          />
        </label>
        <div className={css.mode} role="group" aria-label="Peso por activo">
          <span>Peso por activo</span>
          <div className={css.choices}>
            <span>
              <Check aria-hidden="true" size={15} strokeWidth={2.5} />
              <span className="sr-only">Seleccionado, </span>Equitativo
            </span>
            <button type="button" disabled title="Personalizado no disponible">
              <LockKeyhole size={13} aria-hidden="true" />
              Personalizado
            </button>
          </div>
        </div>
      </div>
      {!selected ? (
        <p className={css.panel}>
          {systems.length ? 'Sin coincidencias.' : 'Sin activos disponibles.'}
        </p>
      ) : (
        graph(selected)
      )}
      {!!systems.length && (
        <footer className={css.actions}>
          <div>
            {invalid.size ? (
              <span role="alert">
                Usa porcentajes del 0 % al 100 % con hasta dos decimales.
              </span>
            ) : error ? (
              <span role="alert">{error}</span>
            ) : message ? (
              <span role="status">{message}</span>
            ) : dirty ? (
              <span role="status">
                {!systems.some(item => item.share > 0)
                  ? 'El inmueble quedará sin peso.'
                  : lost > 0
                    ? lost +
                      (lost === 1
                        ? ' categoría quedará'
                        : ' categorías quedarán') +
                      ' sin peso en el próximo cierre.'
                    : 'Cambios para el próximo cierre'}
              </span>
            ) : null}
          </div>
          {dirty && (
            <button
              className={css.reset}
              disabled={busy}
              onClick={() => setLevels(original.levels)}>
              <RotateCcw size={14} /> Restablecer
            </button>
          )}
          <button
            className={css.save}
            disabled={busy || !dirty || invalid.size > 0}
            onClick={() => void save()}>
            <Save size={16} aria-hidden="true" />
            {busy ? 'Guardando…' : 'Guardar ponderaciones'}
          </button>
        </footer>
      )}
    </section>
  );
}
