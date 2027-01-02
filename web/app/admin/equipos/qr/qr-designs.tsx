'use client';
import { RequestStatus } from '@/components/ui/request-status';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  Printer,
  Download,
  LoaderCircle,
  Search,
  X,
  Minus,
  Plus,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  ChevronDown,
  RotateCcw,
} from 'lucide-react';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import {
  fields,
  planLabels,
  Sheet,
  type Fields,
  type Grid,
} from './label-sheet';
import { saveLabels } from './save-labels';
import { formatUbicacion } from '@/lib/ubicacion';
import { mapTipoLabel } from '@/lib/equipment-labels';
import type { AdminEquipmentQrRow } from '@/types/admin';
import type { useAdminQr } from '@/hooks/admin/use-admin-qr';
import s from './qr-designs.module.css';

type Row = AdminEquipmentQrRow & { site?: string };
type Model = ReturnType<typeof useAdminQr>;
interface Props {
  onReturn?: () => void;
  back?: () => void;
  qr: Model;
  items: Row[];
  error?: string | null;
  selected: boolean;
  batch: number;
  chunk: number;
  total: number;
  move: (page: number) => void;
  loading: boolean;
}
const sizes = [
  ['mini', 'Mini', 5, 7],
  ['extra-compact', 'Reducido', 5, 6],
  ['compact', 'Compacto', 4, 5],
  ['normal', 'Normal', 3, 4],
  ['large', 'Grande', 2, 3],
] as const;
const location = (a: Row) =>
  [formatUbicacion(a.ubicacion), a.detalle_ubicacion]
    .filter(Boolean)
    .join(' · ');
const normalize = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const label = (n: number) =>
  n.toLocaleString('es-PE') + (n === 1 ? ' etiqueta' : ' etiquetas');
function Pager({
  page,
  count,
  go,
  name,
}: {
  page: number;
  count: number;
  go: (p: number) => void;
  name: string;
}) {
  return (
    <div className={s.pager}>
      <button
        aria-label={name + ' anterior'}
        disabled={!page}
        onClick={() => go(page - 1)}>
        <ChevronLeft size={16} />
      </button>
      <span>
        {name} {page + 1} de {count}
      </span>
      <button
        aria-label={name + ' siguiente'}
        disabled={page + 1 >= count}
        onClick={() => go(page + 1)}>
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
function Stepper({
  name,
  value,
  max,
  update,
}: {
  name: string;
  value: number;
  max: number;
  update: (n: number) => void;
}) {
  const [empty, clear] = useState(false);
  return (
    <div className={s.step}>
      <span>{name}</span>
      <div>
        <button
          aria-label={'Reducir ' + name.toLowerCase()}
          disabled={value <= 1}
          onClick={() => update(value - 1)}>
          <Minus size={13} />
        </button>
        <input
          aria-label={name}
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          value={empty ? '' : value}
          onFocus={e => e.target.select()}
          onKeyDown={e => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onChange={e => {
            const next = e.currentTarget.valueAsNumber;
            clear(!e.currentTarget.value);
            if (Number.isInteger(next))
              update(Math.min(max, Math.max(1, next)));
          }}
          onBlur={() => clear(false)}
        />
        <button
          aria-label={'Aumentar ' + name.toLowerCase()}
          disabled={value >= max}
          onClick={() => update(value + 1)}>
          <Plus size={13} />
        </button>
      </div>
    </div>
  );
}
function Settings({
  qr,
  grid,
  customize,
  options,
  edit,
}: {
  qr: Model;
  grid: Grid;
  customize: (v: Grid | null) => void;
  options: Fields;
  edit: (v: Fields) => void;
}) {
  const [more, setMore] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const preset = sizes.find(([, , x, y]) => grid.cols === x && grid.rows === y);
  return (
    <section className={s.form}>
      <div className={s.sectionTitle}>
        Distribución <small>{preset?.[1] || 'Personalizada'}</small>
      </div>
      <div className={s.sizes}>
        {sizes.map(([key, name, x, y]) => (
          <button
            key={key}
            onClick={() => {
              qr.setPrintSize(key);
              customize({ cols: x, rows: y });
            }}
            aria-pressed={preset?.[0] === key}
            aria-label={name + ' · ' + label(x * y) + ' por hoja'}
            title={name + ' · ' + label(x * y) + ' por hoja'}>
            <span
              className={s.schema}
              style={{ gridTemplateColumns: 'repeat(' + x + ',1fr)' }}>
              {Array.from({ length: x * y }, (_, i) => (
                <i key={i} />
              ))}
            </span>
            <b>
              {x} × {y}
            </b>
          </button>
        ))}
      </div>
      <div className={s.dimensions}>
        <Stepper
          name="Columnas"
          value={grid.cols}
          max={6}
          update={cols => customize({ ...grid, cols })}
        />
        <Stepper
          name="Filas"
          value={grid.rows}
          max={10}
          update={rows => customize({ ...grid, rows })}
        />
      </div>
      <div className={s.capacity}>{label(grid.cols * grid.rows)} por hoja</div>
      <h3>Contenido</h3>
      {(Object.keys(fields) as (keyof Fields)[]).map(key => (
        <label key={key} className={s.flag}>
          {fields[key]}
          <input
            type="checkbox"
            role="switch"
            checked={options[key]}
            onChange={() => edit({ ...options, [key]: !options[key] })}
          />
        </label>
      ))}
      <div className={s.logoRow}>
        <button
          className={s.adjust}
          onClick={() => setMore(!more)}
          aria-expanded={more}>
          Logo <ChevronDown size={14} />
        </button>
        <input
          type="checkbox"
          role="switch"
          aria-label="Incluir logo"
          checked={qr.config.showLogo}
          onChange={() => qr.setShowLogo(!qr.config.showLogo)}
        />
      </div>
      {more && (
        <div className={s.extras}>
          <input
            hidden
            type="file"
            accept="image/*"
            ref={file}
            onChange={qr.handleLogoChange}
          />
          <button onClick={() => file.current?.click()}>
            {qr.config.logoDataUrl ? 'Cambiar imagen' : 'Subir imagen'}
          </button>
          {qr.config.logoDataUrl && (
            <button onClick={qr.removeLogo}>Quitar imagen</button>
          )}
          <label>
            <input
              type="checkbox"
              checked={qr.config.logoSize === 'large'}
              onChange={e =>
                qr.setLogoSize(e.target.checked ? 'large' : 'normal')
              }
            />{' '}
            Logo grande
          </label>
          <label>
            <input
              type="checkbox"
              checked={qr.config.logoRadius === 'soft'}
              onChange={e =>
                qr.setLogoRadius(e.target.checked ? 'soft' : 'square')
              }
            />{' '}
            Bordes suaves
          </label>
        </div>
      )}
    </section>
  );
}

export function QrDesigns(props: Props) {
  const { qr, items, error, selected, batch, chunk, total, move, loading } =
    props;
  const params = useSearchParams();
  const [custom, customize] = useState<Grid | null>(null);
  const [options, edit] = useState<Fields>({
    code: true,
    type: true,
    floor: true,
    detail: true,
    guides: true,
  });
  const initial = useRef(false);
  useEffect(() => {
    if (initial.current || selected || !qr.properties.length) return;
    initial.current = true;
    const site = params.get('inmueble');
    if (site && qr.properties.some(p => p.id === site)) {
      qr.setPropertyId(site);
      const type = qr.equipmentTypes.find(t => t.id === params.get('tipo'));
      if (type) qr.changeScope(type.systemId || '', type.id);
    }
  }, [params, qr, selected]);
  const [advanced, show] = useState(false);
  const filteredTypes = qr.equipmentTypes.filter(
    t => !qr.systemId || t.systemId === qr.systemId,
  );
  const pick = (
    name: string,
    value: string,
    options: { key: string; name: string }[],
    change: (v: string) => void,
    placeholder: string,
    required = false,
  ) => (
    <div className={s.field}>
      <span>{name}</span>
      <FilterPicker
        className={s.picker}
        label={name}
        value={value}
        onChange={change}
        options={options}
        required={required}
        allLabel={placeholder}
        noun={name.toLowerCase()}
      />
    </div>
  );
  const siteCount = new Set(items.map(a => a.site)).size;
  const typeCount = new Set(items.map(a => a.equipmentName)).size;
  const filter = (
    <div className={s.filters}>
      {selected ? (
        <>
          <button className={s.editSelection} onClick={props.back}>
            <ChevronLeft size={15} />
            Cambiar selección
          </button>
          {!loading && items.length > 0 && (
            <span className={s.context}>
              {siteCount === 1 ? items[0].site : siteCount + ' inmuebles'} ·{' '}
              {typeCount === 1
                ? items[0].equipmentName
                : typeCount + ' tipos de activo'}
              {total > chunk && ' · ' + label(total)}
            </span>
          )}
          {total > chunk && (
            <Pager
              page={batch}
              count={Math.ceil(total / chunk)}
              go={move}
              name="Lote"
            />
          )}
        </>
      ) : (
        <>
          {pick(
            'Inmueble',
            qr.propertyId,
            qr.properties.map(p => ({ key: p.id, name: p.name })),
            v => {
              qr.setPropertyId(v);
              qr.changeScope('', '');
            },
            'Elegir inmueble',
            true,
          )}
          {pick(
            'Categoría',
            qr.systemId,
            qr.systems.map(p => ({ key: p.id, name: p.nombre })),
            v => qr.changeScope(v, ''),
            'Todas las categorías',
          )}
          {pick(
            'Tipo de activo',
            qr.equipmentTypeId,
            filteredTypes.map(t => ({ key: t.id, name: t.nombre })),
            v => qr.changeScope(qr.systemId, v),
            'Todos los tipos',
          )}
          {!!qr.tipos.length && (
            <button
              className={s.advanced}
              aria-label="Más filtros"
              title="Más filtros"
              aria-expanded={advanced}
              onClick={() => show(!advanced)}>
              <SlidersHorizontal size={16} />
              {qr.tipo && <i />}
            </button>
          )}
          {advanced && !!qr.tipos.length && (
            <div className={s.advancedFields}>
              {pick(
                'Tipo',
                qr.tipo,
                qr.tipos.map(t => ({ key: t, name: mapTipoLabel(t) })),
                qr.setTipo,
                'Todos',
              )}
              {qr.tipo &&
                !!qr.subtipos.length &&
                pick(
                  'Subtipo',
                  qr.subtipo,
                  qr.subtipos.map(t => ({ key: t, name: mapTipoLabel(t) })),
                  qr.setSubtipo,
                  'Todos',
                )}
            </div>
          )}
        </>
      )}
    </div>
  );
  const scope = JSON.stringify([
    qr.propertyId,
    qr.systemId,
    qr.equipmentTypeId,
    qr.tipo,
    qr.subtipo,
    batch,
    selected,
  ]);
  return (
    <Workspace
      {...props}
      key={scope}
      custom={custom}
      customize={customize}
      options={options}
      edit={edit}
      filter={filter}
      items={loading || error ? [] : items}
    />
  );
}
function FloorRows({
  expanded,
  render,
}: {
  expanded: boolean;
  render: () => React.ReactNode;
}) {
  const [mounted, mount] = useState(expanded);
  if (expanded && !mounted) mount(true);
  return (
    <div
      className={s.reveal}
      data-expanded={expanded}
      inert={!expanded}
      onTransitionEnd={e => {
        if (!expanded && e.target === e.currentTarget) mount(false);
      }}>
      <div>{mounted && render()}</div>
    </div>
  );
}
function Workspace({
  onReturn,
  qr,
  total,
  batch: sourceBatch,
  items,
  loading,
  error,
  selected,
  chunk,
  filter,
  custom,
  customize,
  options,
  edit,
}: Props & {
  filter: React.ReactNode;
  custom: Grid | null;
  customize: (v: Grid | null) => void;
  options: Fields;
  edit: (v: Fields) => void;
}) {
  const [query, search] = useState('');
  const [excluded, set] = useState(new Set<string>());
  const [active, focus] = useState('');
  const [sheet, turn] = useState(0);
  const [lot, nextLot] = useState(0);
  const [opened, open] = useState<Record<string, boolean>>({});
  const [zoom, enlarge] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const preset = sizes.find(o => o[0] === qr.config.printSize) ?? sizes[3];
  const grid = custom ?? { cols: preset[2], rows: preset[3] };
  const perPage = grid.cols * grid.rows;
  const [only, limit] = useState(false);
  const [saving, wait] = useState(false);
  const [pdfError, warn] = useState(false);
  const printArea = useRef<HTMLDivElement>(null);
  function printPage() {
    const area = printArea.current;
    if (!area) return;
    const target = area.children[paper];
    if (!target) return;
    target.setAttribute('data-print-current', '');
    const restore = () => target.removeAttribute('data-print-current');
    window.addEventListener('afterprint', restore, { once: true });
    try {
      window.print();
    } catch (err) {
      restore();
      throw err;
    }
  }
  const multiSite = items.some(a => a.site !== items[0].site);
  const showType = selected
    ? items.some(a => a.equipmentName !== items[0].equipmentName)
    : !qr.equipmentTypeId;
  const floorName = (a: Row) =>
    [multiSite && a.site, formatUbicacion(a.ubicacion)]
      .filter(Boolean)
      .join(' · ');
  const term = normalize(query);
  const rows = term
    ? items.filter(a =>
        normalize(
          [a.codigo, a.equipmentName, a.site, location(a)].join(' '),
        ).includes(term),
      )
    : items;
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const floor = floorName(row);
    if (!groups.has(floor)) groups.set(floor, []);
    groups.get(floor)!.push(row);
  }
  const floors = Array.from(groups).sort(([a], [b]) =>
    a.localeCompare(b, 'es', { numeric: true }),
  );
  const chosen = floors.flatMap(([, r]) => r).filter(a => !excluded.has(a.id));
  const batch = Math.min(
    lot,
    Math.max(0, Math.ceil(chosen.length / chunk) - 1),
  );
  const output = chosen.slice(batch * chunk, (batch + 1) * chunk);
  const pages = Math.ceil(output.length / perPage);
  const paper = Math.min(sheet, Math.max(0, pages - 1));
  const blocked =
    new Set(chosen.map(a => normalize(a.codigo))).size !== chosen.length;
  const plan = planLabels(output, grid, options, qr.config.showLogo);
  function pick(a: Row, scroll = false) {
    const idx = chosen.findIndex(i => i.id === a.id);
    if (idx < 0) return;
    focus(a.id);
    nextLot(Math.floor(idx / chunk));
    turn(Math.floor((idx % chunk) / perPage));
    if (scroll) {
      open(prev => ({ ...prev, [floorName(a)]: true }));
      requestAnimationFrame(() => {
        const el = list.current?.querySelector<HTMLElement>(
          '[data-focus="true"]',
        );
        el?.scrollIntoView({
          block: 'nearest',
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
            .matches
            ? 'instant'
            : 'smooth',
        });
      });
    }
  }
  const resetPage = () => {
    turn(0);
    focus('');
    enlarge(false);
    nextLot(0);
  };
  function toggle(list: Row[]) {
    const remove = list.some(a => !excluded.has(a.id));
    const updated = new Set(excluded);
    for (const a of list)
      if (remove) updated.add(a.id);
      else updated.delete(a.id);
    set(updated);
    if (remove && list.some(a => a.id === active)) focus('');
    const last = Math.max(0, rows.filter(a => !updated.has(a.id)).length - 1);
    const nextBatch = Math.min(batch, Math.floor(last / chunk));
    nextLot(nextBatch);
    turn(
      Math.min(
        paper,
        Math.floor(Math.min(chunk - 1, last - nextBatch * chunk) / perPage),
      ),
    );
  }
  function mark(list: Row[], name: string) {
    const some = list.some(a => !excluded.has(a.id));
    const all = some && list.every(a => !excluded.has(a.id));
    return (
      <input
        type="checkbox"
        aria-label={name}
        checked={all}
        ref={el => {
          if (el) el.indeterminate = some && !all;
        }}
        onChange={() => toggle(list)}
      />
    );
  }
  const finder = (
    <label className={s.search}>
      <Search size={16} />
      <input
        placeholder="Buscar código o ubicación"
        aria-label="Buscar código o ubicación"
        value={query}
        onChange={e => {
          list.current?.scrollTo(0, 0);
          search(e.target.value);
          open({});
          resetPage();
        }}
      />
      {query && (
        <button
          aria-label="Borrar búsqueda"
          onClick={() => {
            list.current?.scrollTo(0, 0);
            search('');
            open({});
            resetPage();
          }}>
          <X size={14} />
        </button>
      )}
    </label>
  );
  const reset = excluded.size > 0 && (
    <button
      className={s.reset}
      onClick={() => {
        set(new Set());
        resetPage();
      }}>
      <RotateCcw size={14} />
      Restablecer
    </button>
  );
  const empty =
    error ||
    (loading
      ? 'Cargando activos…'
      : !selected && !qr.propertyId
        ? 'Elige un inmueble para ver sus activos.'
        : !rows.length
          ? 'Sin activos para estos filtros.'
          : '');
  const one = only && pages > 1;
  const count = one
    ? Math.min(output.length - paper * perPage, perPage)
    : output.length;
  const disabled = !count || blocked || !!empty || !plan.valid;
  async function download() {
    if (disabled || saving) return;
    wait(true);
    warn(false);
    try {
      await saveLabels(
        plan,
        qr.config,
        options.guides,
        one ? paper : null,
        selected && total > chunk
          ? sourceBatch
          : chosen.length > chunk
            ? batch
            : null,
      );
    } catch {
      warn(true);
    } finally {
      wait(false);
    }
  }
  const header = (
    <>
      <header className={s.header}>
        <div>
          <Link
            href="/admin/equipos"
            onNavigate={
              onReturn
                ? e => {
                    e.preventDefault();
                    onReturn();
                  }
                : undefined
            }>
            <ChevronLeft size={15} />
            Activos
          </Link>
          <h1>Imprimir QR</h1>
        </div>
        <div className={s.actions}>
          {pages > 1 && plan.valid && (
            <div
              className={s.range}
              role="group"
              aria-label="Hojas para imprimir o guardar">
              <button aria-pressed={!only} onClick={() => limit(false)}>
                Todas · {pages}
              </button>
              <button aria-pressed={only} onClick={() => limit(true)}>
                Esta hoja
              </button>
            </div>
          )}
          <button
            className={s.download}
            disabled={disabled || saving}
            onClick={download}>
            {saving ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <Download size={16} />
            )}
            {saving ? 'Guardando…' : 'Guardar PDF'}
          </button>
          <button
            className={s.print}
            disabled={disabled}
            onClick={one ? printPage : () => window.print()}>
            <Printer size={17} />
            Imprimir {count || ''}
          </button>
        </div>
      </header>
      {pdfError && (
        <p role="alert">No se pudo guardar el PDF. Vuelve a intentarlo.</p>
      )}
      {filter}
      {blocked && (
        <p role="alert">
          Hay códigos repetidos. Revisa la selección antes de imprimir.
        </p>
      )}
      {chosen.length > chunk && (
        <div className={s.lot}>
          Se imprimirán las etiquetas {batch * chunk + 1}–
          {batch * chunk + output.length} de {chosen.length}
          <Pager
            name="Lote"
            count={Math.ceil(chosen.length / chunk)}
            page={batch}
            go={v => {
              nextLot(v);
              focus('');
              turn(0);
            }}
          />
        </div>
      )}
    </>
  );
  return (
    <main className={'qr-print-page ' + s.root}>
      <div className="qr-print-controls">
        {header}
        {empty ? (
          <div role="status" className={s.empty}>
            {loading && !error ? (
              <RequestStatus>Preparando etiquetas QR…</RequestStatus>
            ) : (
              empty
            )}
            {!loading && finder}
          </div>
        ) : (
          <div className={s.workspace}>
            <section className={s.inventory}>
              <div className={s.bar}>{finder}</div>
              <div className={s.selectAll}>
                {mark(rows, 'Todos los activos')}
                <b>
                  {chosen.length} de {rows.length} activos
                </b>
                {reset}
              </div>
              <div className={s.floors} ref={list}>
                {floors.map(([name, group], i) => {
                  const expanded = opened[name] ?? (!!term || i === 0);
                  const qty = group.filter(a => !excluded.has(a.id)).length;
                  return (
                    <div className={s.group} key={name}>
                      <div className={s.groupTitle}>
                        {mark(group, name)}
                        <button
                          aria-expanded={expanded}
                          onClick={() =>
                            open({ ...opened, [name]: !expanded })
                          }>
                          <span>{name}</span>
                          <small>
                            {qty} / {group.length}
                          </small>
                          <ChevronDown size={15} />
                        </button>
                      </div>
                      <FloorRows
                        expanded={expanded}
                        render={() =>
                          group.map(a => (
                            <div
                              className={s.row}
                              key={a.id}
                              data-focus={a.id === active}
                              data-muted={excluded.has(a.id)}>
                              {mark([a], a.codigo)}
                              <button
                                onClick={() =>
                                  excluded.has(a.id) ? toggle([a]) : pick(a)
                                }
                                title={
                                  excluded.has(a.id)
                                    ? 'Incluir ' + a.codigo
                                    : 'Ver en la hoja'
                                }>
                                <span>
                                  <b>{a.codigo}</b>
                                  {showType && <small>{a.equipmentName}</small>}
                                </span>
                                <span>{a.detalle_ubicacion}</span>
                                <ChevronRight size={14} />
                              </button>
                            </div>
                          ))
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </section>
            <section className={s.preview}>
              <div
                className={s.proof}
                data-zoom={zoom && !!output.length && plan.valid}>
                <div className={s.toolbar}>
                  <b>A4 · {label(count)}</b>
                  {!!output.length && plan.valid && (
                    <Pager
                      page={paper}
                      count={pages}
                      name="Hoja"
                      go={v => {
                        turn(v);
                        focus('');
                      }}
                    />
                  )}
                  <div className={s.sheetTools}>
                    <button
                      disabled={!zoom && (!output.length || !plan.valid)}
                      aria-label={zoom ? 'Reducir hoja' : 'Ampliar hoja'}
                      aria-pressed={zoom}
                      onClick={() => enlarge(!zoom)}>
                      {zoom ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                    </button>
                  </div>
                </div>
                <div className={s.studio}>
                  {!output.length ? (
                    <p>Selecciona los activos que quieres imprimir.</p>
                  ) : !plan.valid ? (
                    <div className={s.warning} role="alert">
                      <b>Falta espacio en la etiqueta</b>
                      {plan.maxRows && plan.maxCols ? (
                        <>
                          <span>
                            Reduce las filas o columnas para mantener el QR
                            legible.
                          </span>
                          <button
                            onClick={() => {
                              customize({
                                cols: Math.min(plan.maxCols, grid.cols),
                                rows: Math.min(plan.maxRows, grid.rows),
                              });
                              turn(0);
                            }}>
                            Usar {Math.min(plan.maxCols, grid.cols)} ×{' '}
                            {Math.min(plan.maxRows, grid.rows)}
                          </button>
                        </>
                      ) : (
                        <span>Quita algún dato de la etiqueta.</span>
                      )}
                    </div>
                  ) : (
                    <div
                      className={s.paper}
                      key={
                        batch + '-' + paper + '-' + grid.cols + '-' + grid.rows
                      }>
                      <Sheet
                        plan={plan}
                        config={qr.config}
                        start={paper * perPage}
                        guides={options.guides}
                        focus={active}
                        onPick={a => pick(a, true)}
                      />
                    </div>
                  )}
                </div>
              </div>
              <Settings
                qr={qr}
                grid={grid}
                customize={v => {
                  const nextSize = v ? v.cols * v.rows : perPage;
                  const index = output.findIndex(item => item.id === active);
                  customize(v);
                  turn(
                    Math.floor(
                      (index >= 0 ? index : paper * perPage) / nextSize,
                    ),
                  );
                }}
                options={options}
                edit={edit}
              />
            </section>
          </div>
        )}
      </div>
      {!blocked && !empty && plan.valid && (
        <div ref={printArea} className={s.printOnly}>
          {Array.from({ length: pages }, (_, i) => (
            <Sheet
              key={i}
              plan={plan}
              config={qr.config}
              start={i * perPage}
              guides={options.guides}
            />
          ))}
        </div>
      )}
    </main>
  );
}
