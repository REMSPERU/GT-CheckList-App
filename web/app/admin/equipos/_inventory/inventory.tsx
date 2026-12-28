'use client';
import { useState, useMemo, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { getSupabaseClient } from '@/lib/supabase-browser';
import Link from 'next/link';
import {
  Search,
  SlidersHorizontal,
  Plus,
  QrCode,
  Download,
  ArrowUpRight,
  IdCard,
  CalendarDays,
  ChevronDown,
  X,
  Check,
} from 'lucide-react';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import { HistoryPager } from '@/components/admin/history-controls';
import { Journal, RecentMovements } from './journal';
import { ExportPanel, inventory, type ExportSource } from './export-panel';
import { openPrintTab } from './print-panel';
import { Global, SiteSelect } from './global';
import { locationText } from './replacement';
import s from './view.module.css';

import type { Asset, EventRow } from './types';
import { Retirement } from './retirement';
const states = ['Vigentes', 'Bajas', 'Historial'];
const statuses = [
  'Todas',
  'Programadas',
  'Ejecutadas',
  'Reactivadas',
  'Canceladas',
];
function status(a: Asset) {
  if (a.state === 'Programadas') return 'Programadas';
  if (a.state === 'Bajas') return 'Ejecutadas';
  return a.events?.[0]?.action === 'Reactivación'
    ? 'Reactivadas'
    : a.events?.length
      ? 'Canceladas'
      : '';
}
const fmt = (n: number) => n.toLocaleString('es-PE');
const clean = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const nice = (v: string) =>
  v.toLocaleLowerCase('es').replace(/\b\w/g, c => c.toUpperCase());
const date = (v: string) =>
  v.slice(0, 10).split('-').reverse().join('/') + v.slice(10);
const group = (rows: Asset[], key: 'site' | 'cat' | 'type') => {
  const map = new Map<string, number>();
  for (const a of rows) map.set(a[key], (map.get(a[key]) || 0) + 1);
  return Array.from(map, ([name, count]) => ({ name, key: name, count })).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'),
  );
};

export default function Page() {
  return (
    <Suspense>
      <Workspace />
    </Suspense>
  );
}
function Workspace() {
  const params = useSearchParams();

  const [source, exportRows] = useState<ExportSource>();
  const [revision, refresh] = useState(0);
  const [phase, filterPhase] = useState('Todas'),
    [expanded, expand] = useState(''),
    [marked, mark] = useState<string[]>([]),
    [from, start] = useState(''),
    [to, end] = useState(''),
    [reason, filterReason] = useState(''),
    [person, filterPerson] = useState('');
  const [many, setMany] = useState(() =>
    Array.from(new Set(params.getAll('inmueble').filter(Boolean))),
  );
  const [more, showMore] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const [data, setData] = useState<Asset[]>([]),
    [error, setError] = useState(''),
    [state, setState] = useState(
      params.get('tab') === 'historial'
        ? 'Historial'
        : params.get('tab') === 'bajas'
          ? 'Bajas'
          : 'Vigentes',
    ),
    [cat, setCat] = useState(''),
    [type, setType] = useState(''),
    [q, setQ] = useState(params.get('buscar') || ''),
    [page, setPage] = useState(0),
    [batch, setBatch] = useState<Asset[]>([]),
    [actor, setActor] = useState(''),
    [msg, setMsg] = useState('');
  const movement = params.get('movimiento');
  useEffect(() => {
    const c = new AbortController();
    getSupabaseClient()
      .auth.getSession()
      .then(({ data }) =>
        c.signal.aborted
          ? Promise.reject()
          : fetch('/api/admin/activos', {
              signal: c.signal,
              headers: {
                Authorization: 'Bearer ' + data.session?.access_token,
              },
            }),
      )
      .then(async r => {
        if (!r.ok) throw Error();
        const raw: Asset[] = await r.json();
        const assets = raw.map(a => ({
          ...a,
          loc: locationText(a.floor, a.detail),
        }));
        if (c.signal.aborted) return;
        assets.sort(
          (a, b) =>
            a.code.localeCompare(b.code) || a.site.localeCompare(b.site),
        );
        setData(assets);
        setActor(decodeURIComponent(r.headers.get('x-inventory-actor') || ''));
        if (!assets.length)
          setError('No hay activos en los inmuebles vigentes.');
        if (!revision && movement) {
          const asset = assets.find(a => a.id === movement);
          if (asset) setBatch([asset]);
        }
      })
      .catch(() => {
        if (!c.signal.aborted)
          setError(
            revision
              ? 'Movimiento guardado. No se pudo actualizar la lista.'
              : 'No se pudo cargar el inventario. Verifica tu sesión.',
          );
      });
    return () => c.abort();
  }, [revision, movement]);
  const sites = useMemo(() => group(data, 'site'), [data]);
  const scoped = useMemo(
    () => (many.length ? data.filter(a => many.includes(a.site)) : data),
    [data, many],
  );
  const cats = useMemo(() => group(scoped, 'cat'), [scoped]);
  const types = useMemo(
    () =>
      group(
        scoped.filter(a => !cat || cat === a.cat),
        'type',
      ),
    [scoped, cat],
  );
  const filtered = useMemo(() => {
    const search = clean(q.trim());
    return scoped.filter(
      a =>
        (!cat || a.cat === cat) &&
        (!type || a.type === type) &&
        (!missing.length ||
          missing.some(
            v =>
              !(
                v === 'Sin marca'
                  ? a.brand
                  : v === 'Sin modelo'
                    ? a.model
                    : a.loc
              )?.trim(),
          )) &&
        (!search ||
          clean(
            [a.code, a.type, a.loc, a.brand, a.model, a.site].join(' '),
          ).includes(search)),
    );
  }, [scoped, q, type, cat, missing]);

  const journal = state === 'Historial';
  const history = state === 'Bajas';
  const current = useMemo(
    () =>
      filtered.filter(a => a.state === 'Vigentes' || a.state === 'Programadas'),
    [filtered],
  );
  const records = useMemo(() => filtered.filter(a => !!status(a)), [filtered]);
  const counts = [current.length, records.length];
  const options = (arr: (string | undefined)[]) =>
    Array.from(new Set(arr.filter((x): x is string => !!x)))
      .sort()
      .map(name => ({ name, key: name, count: 1 }));
  const log = useMemo(
    () =>
      records
        .filter(a => {
          const e = a.events?.[0],
            day = e?.date.slice(0, 10);
          return (
            (!from || (day && day >= from)) &&
            (!to || (day && day <= to)) &&
            (!person || e?.actor === person) &&
            (!reason || e?.reason === reason)
          );
        })
        .sort(
          (a, b) =>
            (b.events?.[0]?.date || '').localeCompare(
              a.events?.[0]?.date || '',
            ) ||
            (b.events?.[0]?.timestamp || '').localeCompare(
              a.events?.[0]?.timestamp || '',
            ),
        ),
    [records, from, to, person, reason],
  );
  const rows = !history
    ? current
    : phase === 'Todas'
      ? log
      : log.filter(a => status(a) === phase);
  const size = 10,
    offset = page * size;
  const additional = [
    cat,
    type,
    ...missing,
    ...(history ? [from, to, reason, person] : []),
  ].filter(Boolean).length;
  const action = 'Dar de baja',
    canAct = !history;
  function reset() {
    setPage(0);
    setMsg('');
    expand('');
    mark([]);
  }
  function resetHistory() {
    filterPhase('Todas');
    start('');
    end('');
    filterReason('');
    filterPerson('');
  }
  function open(list: Asset[]) {
    if (
      !history &&
      list.length > 1 &&
      list.some(a => a.state === 'Programadas')
    ) {
      setMsg('Cancela primero las bajas programadas de la selección.');
      return;
    }
    setBatch(list);
  }
  async function apply(
    ids: Set<string>,
    event: EventRow,
    replacements: Record<string, Asset>,
    receipt?: File,
  ) {
    const items = data
      .filter(a => ids.has(a.id))
      .map(a => {
        const r = replacements[a.id];
        return {
          id: a.id,
          version: a.version,
          previous: a.events?.[0]?.group,
          replacement: r
            ? { id: r.id, code: r.code, floor: r.floor, detail: r.detail }
            : null,
        };
      });
    const attachment = receipt
      ? await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = () =>
            reject(new Error('No se pudo leer el archivo.'));
          reader.readAsDataURL(receipt);
        })
      : undefined;
    // El RPC valida el rol en la misma transacción y acepta la evidencia de 5 MB.
    const { error } = await getSupabaseClient().rpc('gema_move_assets', {
      cmd: { ...event, items, filename: receipt?.name, file: attachment },
    });
    if (error)
      throw Error(
        error.code === '23505'
          ? 'Código o reemplazo repetido. Verifica la selección.'
          : ['P0001', '42501'].includes(error.code)
            ? error.message
            : 'No se pudo completar el movimiento. Revisa los datos.',
      );
    const url = new URL(window.location.href);
    url.searchParams.delete('movimiento');
    url.searchParams.set('tab', 'bajas');
    window.history.replaceState(null, '', url);
    setBatch([]);
    reset();
    resetHistory();
    setState('Bajas');
    setMsg(
      event.action +
        ' registrada · ' +
        fmt(ids.size) +
        (ids.size === 1 ? ' activo' : ' activos'),
    );
    setData([]);
    setError('');
    refresh(n => n + 1);
  }
  const pickField = (
    options: typeof sites,
    value: string,
    label: string,
    fn: (v: string) => void,
  ) => (
    <FilterPicker
      className={s.picker}
      options={options}
      label={label}
      allLabel={label}
      noun={label}
      value={value}
      onChange={v => {
        reset();
        fn(v);
      }}
    />
  );
  const pager = (
    <HistoryPager
      count={rows.length}
      page={page}
      size={size}
      label="activos"
      go={setPage}
    />
  );
  function linked(a: Asset) {
    const id = a.events?.[0]?.replacement?.id;
    return id ? data.find(b => b.id === id) : undefined;
  }
  function details(a: Asset) {
    const replacement = linked(a);
    const href =
      '/admin/equipos/' + a.id + (history ? '?back=tab%3Dbajas' : '');
    return (
      <div className={s.detail}>
        <div className={s.identity}>
          <span>{a.cat}</span>
          <h2>{a.code}</h2>
          <span>{a.type}</span>
        </div>
        <dl>
          <dt>Inmueble</dt>
          <dd>{nice(a.site)}</dd>
          <dt>Ubicación</dt>
          <dd>{a.loc || 'Sin ubicación'}</dd>
          {a.brand && (
            <>
              <dt>Marca</dt>
              <dd>{a.brand}</dd>
            </>
          )}
          {a.model && (
            <>
              <dt>Modelo</dt>
              <dd>{a.model}</dd>
            </>
          )}
          {a.parent && (
            <>
              <dt>Activo principal</dt>
              <dd>{a.parent}</dd>
            </>
          )}
          <dt>Inventario</dt>
          <dd>
            {a.state === 'Vigentes'
              ? 'Vigente'
              : a.state === 'Programadas'
                ? 'Baja programada'
                : 'Dado de baja'}
          </dd>
          {a.state === 'Programadas' && a.events?.[0]?.date && (
            <>
              <dt>Fecha de baja</dt>
              <dd>
                {date(a.events[0].date)}
                {a.events[0].issue && (
                  <span role="alert" className="block text-red-700">
                    {a.events[0].issue}
                  </span>
                )}
              </dd>
            </>
          )}
          {replacement && (
            <>
              <dt>
                {a.state === 'Programadas'
                  ? 'Reemplazo previsto'
                  : 'Reemplazado por'}
              </dt>
              <dd>
                <Link href={'/admin/equipos/' + replacement.id} target="_blank">
                  {replacement.code}
                  <ArrowUpRight size={14} />
                </Link>{' '}
              </dd>
            </>
          )}
        </dl>
        <div className={s.events}>
          <RecentMovements key={a.id} id={a.id} href={href} />
        </div>
        <footer>
          <Link className={s.openFile} href={href} target="_blank">
            <IdCard size={17} /> Ver ficha <ArrowUpRight size={14} />
          </Link>
          {
            <button className={s.outline} onClick={() => open([a])}>
              {a.state === 'Bajas'
                ? 'Reactivar'
                : a.state === 'Programadas'
                  ? 'Cancelar programación'
                  : action}
            </button>
          }
        </footer>
      </div>
    );
  }
  if (!data.length && !journal)
    return (
      <div className={s.loading} role="status">
        <b>
          {error ||
            (revision ? 'Actualizando inventario…' : 'Cargando inventario…')}
        </b>
        {error ? (
          <button onClick={() => window.location.reload()}>
            Volver a intentar
          </button>
        ) : (
          <>
            <span />
            <span />
            <span />
          </>
        )}
      </div>
    );
  return (
    <main className={s.root}>
      <header>
        <div>
          <h1>Activos</h1>
          {!journal && (
            <span className={s.context}>{fmt(sites.length)} inmuebles</span>
          )}
        </div>
        <div className={s.actions}>
          {!journal && (
            <button
              onClick={() =>
                exportRows(inventory(rows, history ? 'Bajas' : 'Vigentes'))
              }
              disabled={!rows.length}>
              <Download size={16} />
              Exportar
            </button>
          )}
          {!history && !journal ? (
            <button
              disabled={!rows.length}
              onClick={() => openPrintTab(rows, false, data, setMsg)}>
              <QrCode size={16} /> Imprimir QR
            </button>
          ) : (
            <button onClick={() => openPrintTab([], false, data, setMsg)}>
              <QrCode size={16} />
              Imprimir QR
            </button>
          )}
          <Link
            href="/admin/equipos/nuevo"
            target="_blank"
            className={s.primary}>
            <Plus size={16} />
            Nuevo activo
          </Link>
        </div>
      </header>
      <nav>
        {states.map((v, i) => (
          <button
            key={v}
            aria-pressed={state === v}
            onClick={() => {
              reset();

              setState(v);
              const url = new URL(window.location.href);
              url.searchParams.delete('movimiento');
              if (v === 'Vigentes') url.searchParams.delete('tab');
              else url.searchParams.set('tab', v.toLowerCase());
              window.history.replaceState(null, '', url);
              resetHistory();
            }}>
            {v}
            {counts[i] > 0 && <small>{fmt(counts[i])}</small>}
          </button>
        ))}
      </nav>
      {journal && msg && (
        <div className={s.note} role="alert">
          {msg}
        </div>
      )}
      {journal ? (
        <Journal exportRows={exportRows} />
      ) : (
        <>
          <section className={s.filters}>
            <label>
              <Search size={16} />
              <input
                placeholder="Código, tipo, marca o ubicación"
                aria-label="Buscar activo"
                value={q}
                onChange={e => {
                  reset();
                  setQ(e.target.value);
                }}
              />
              {q && (
                <button
                  onClick={() => {
                    reset();
                    setQ('');
                  }}
                  aria-label="Borrar búsqueda">
                  <X size={15} />
                </button>
              )}
            </label>
            <SiteSelect
              sites={sites.map(x => x.name)}
              selected={many}
              change={list => {
                reset();
                setMany(list);
                setCat('');
                setType('');
              }}
            />
            <button
              className={s.more}
              aria-expanded={more}
              onClick={() => showMore(!more)}>
              <SlidersHorizontal size={15} />
              Filtros{additional > 0 && ' · ' + additional}
            </button>
          </section>
          {more && (
            <section className={s.extra}>
              {pickField(cats, cat, 'Todas las categorías', v => {
                setCat(v);
                setType('');
              })}
              {pickField(types, type, 'Todos los tipos', setType)}
              <div className={s.missing}>
                {['Sin ubicación', 'Sin marca', 'Sin modelo'].map(v => (
                  <button
                    key={v}
                    aria-pressed={missing.includes(v)}
                    onClick={() => {
                      reset();
                      setMissing(
                        missing.includes(v)
                          ? missing.filter(x => x !== v)
                          : [...missing, v],
                      );
                    }}>
                    {missing.includes(v) && <Check size={14} />}
                    {v}
                  </button>
                ))}
              </div>
              {history && (
                <div className={s.advanced}>
                  {
                    <>
                      {pickField(
                        options(records.map(a => a.events?.[0]?.reason)),
                        reason,
                        'Todos los motivos',
                        filterReason,
                      )}
                      {pickField(
                        options(records.map(a => a.events?.[0]?.actor)),
                        person,
                        'Todos los responsables',
                        filterPerson,
                      )}
                      <label>
                        Desde
                        <input
                          type="date"
                          max={to || undefined}
                          value={from}
                          onChange={e => {
                            reset();
                            start(e.target.value);
                          }}
                        />
                      </label>
                      <label>
                        Hasta
                        <input
                          type="date"
                          min={from || undefined}
                          value={to}
                          onChange={e => {
                            reset();
                            end(e.target.value);
                          }}
                        />
                      </label>
                    </>
                  }
                </div>
              )}
            </section>
          )}
          {!more && additional > 0 && (
            <div className={s.tags}>
              {history &&
                [from, to, reason, person].map(
                  (v, i) =>
                    v && (
                      <button
                        key={'f' + i}
                        onClick={() => {
                          reset();
                          [start, end, filterReason, filterPerson][i]('');
                        }}>
                        {i < 2 ? (i ? 'Hasta ' : 'Desde ') + date(v) : v}
                        <X size={14} />
                      </button>
                    ),
                )}
              {[cat, type, ...missing].filter(Boolean).map((v, i) => (
                <button
                  key={i}
                  onClick={() => {
                    reset();
                    if (v === cat) setCat('');
                    else if (v === type) setType('');
                    else setMissing(missing.filter(x => x !== v));
                  }}>
                  {v}
                  <X size={14} />
                </button>
              ))}
            </div>
          )}
          {msg && (
            <p role="status" className={s.note}>
              {msg}
            </p>
          )}
          {history ? (
            <>
              {
                <div className={s.phases}>
                  {statuses.map(v => (
                    <button
                      key={v}
                      aria-pressed={phase === v}
                      onClick={() => {
                        reset();
                        filterPhase(v);
                      }}>
                      {v}
                      <small>
                        {v === 'Todas'
                          ? log.length
                          : log.filter(a => status(a) === v).length}
                      </small>
                    </button>
                  ))}
                </div>
              }
              {marked.length > 0 && (
                <div className={s.bulk}>
                  {marked.length}{' '}
                  {marked.length === 1 ? 'seleccionado' : 'seleccionados'}
                  <button
                    aria-label="Exportar selección"
                    onClick={() =>
                      exportRows(
                        inventory(
                          rows.filter(a => marked.includes(a.id)),
                          'Bajas',
                          true,
                        ),
                      )
                    }>
                    <Download size={15} /> Exportar
                  </button>
                  <button
                    onClick={() =>
                      open(rows.filter(a => marked.includes(a.id)))
                    }>
                    {phase === 'Ejecutadas'
                      ? 'Reactivar'
                      : 'Cancelar programación'}
                  </button>
                </div>
              )}
              <section className={s.box}>
                <div className={s.line}>
                  <span />
                  <b>Activo</b>
                  <b>Inmueble</b>
                  <b>Fecha</b>
                  <b>Último movimiento</b>
                </div>
                {rows.slice(offset, offset + size).map(a => {
                  const e = a.events?.[0],
                    opened = expanded === a.id;
                  return (
                    <div key={a.id}>
                      <div className={s.line} data-open={opened}>
                        {['Ejecutadas', 'Programadas'].includes(phase) ? (
                          <input
                            type="checkbox"
                            aria-label={'Seleccionar ' + a.code}
                            checked={marked.includes(a.id)}
                            onChange={() =>
                              mark(
                                marked.includes(a.id)
                                  ? marked.filter(k => k !== a.id)
                                  : [...marked, a.id],
                              )
                            }
                          />
                        ) : (
                          <span />
                        )}
                        <button
                          aria-expanded={opened}
                          onClick={() => expand(opened ? '' : a.id)}>
                          <span>
                            <b>{a.code}</b>
                            <small>{a.type}</small>
                          </span>
                          <span>{nice(a.site)}</span>
                          <span>
                            {e ? date(e.date.slice(0, 10)) : 'Sin fecha'}
                          </span>
                          <span>
                            <strong data-state={status(a)}>
                              {status(a).slice(0, -1)}
                            </strong>
                            <small>{e?.issue || e?.reason}</small>
                          </span>
                          <ChevronDown size={15} />
                        </button>
                      </div>
                      {opened && details(a)}
                    </div>
                  );
                })}
                {!rows.length && <p className={s.empty}>Sin resultados</p>}
                {rows.length > size && pager}
              </section>
            </>
          ) : !rows.length ? (
            <div className={s.box}>
              <div className={s.empty}>
                <CalendarDays size={28} />
                <h2>
                  {state === 'Programadas'
                    ? 'Sin bajas programadas'
                    : 'Sin resultados'}
                </h2>
                {state === 'Programadas' && (
                  <button
                    className={s.outline}
                    onClick={() => {
                      reset();
                      setState('Vigentes');
                    }}>
                    Seleccionar activos
                  </button>
                )}
              </div>
            </div>
          ) : (
            <Global
              key={JSON.stringify([state, q, many, cat, type, missing])}
              sites={many}
              rows={rows}
              action={canAct ? action : ''}
              open={open}
              exportRows={exportRows}
              printRows={picked => openPrintTab(picked, true, data, setMsg)}
              details={details}
            />
          )}
        </>
      )}

      {source && (
        <ExportPanel source={source} close={() => exportRows(undefined)} />
      )}
      {batch.length > 0 && (
        <Retirement
          inventory={data}
          selected={batch}
          state={batch[0].state}
          actor={actor}
          cancel={() => setBatch([])}
          apply={apply}
        />
      )}
    </main>
  );
}
