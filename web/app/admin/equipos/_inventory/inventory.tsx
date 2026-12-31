'use client';
import { RequestStatus } from '@/components/ui/request-status';
import {
  useState,
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
  Suspense,
} from 'react';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import dynamic from 'next/dynamic';
import { EquipmentDetailLoading } from '@/components/admin/equipment-detail/loading';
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
  ArrowRight,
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
import { printSource, type PrintSource } from './print-panel';
import { Global, SiteSelect } from './global';
import {
  overview,
  unpackSummary,
  prepareMovement,
  preflight,
  total,
  type Group,
  type Scope,
} from './catalog';
import s from './view.module.css';

import type { Asset, EventRow } from './types';
const PrintWorkspace = dynamic(
  () => import('../qr/print-workspace').then(m => m.PrintWorkspace),
  {
    loading: () => (
      <p className="p-6" role="status">
        Preparando impresión…
      </p>
    ),
  },
);
const Retirement = dynamic(
  () => import('./retirement').then(m => m.Retirement),
  { loading: () => <p role="status">Cargando formulario…</p> },
);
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
const nice = (v: string) =>
  v.toLocaleLowerCase('es').replace(/\b\w/g, c => c.toUpperCase());
const date = (v: string) =>
  v.slice(0, 10).split('-').reverse().join('/') + v.slice(10);
const group = (rows: Group[], key: 'site' | 'cat' | 'type') => {
  const map = new Map<string, number>();
  for (const a of rows) map.set(a[key], (map.get(a[key]) || 0) + a.count);
  return Array.from(map, ([name, count]) => ({ name, key: name, count })).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'),
  );
};

export default function Page() {
  return (
    <Suspense>
      <InventoryBrowser />
    </Suspense>
  );
}
const Detail = dynamic(
  () =>
    import('@/components/admin/equipment-detail-view').then(
      m => m.EquipmentDetailView,
    ),
  {
    loading: EquipmentDetailLoading,
  },
);

function InventoryBrowser() {
  const params = useSearchParams();
  const [source, setSource] = useState<PrintSource | null>(null);
  const printing = params.get('imprimir') === 'qr';
  const active = !!params.get('ficha') || printing;
  function print(rows: Asset[], filter?: Scope) {
    origin.current = {
      el:
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
      scroll: window.scrollY,
    };
    setSource(printSource(rows, filter));
    const url = new URL(window.location.href);
    url.searchParams.set('imprimir', 'qr');
    window.history.pushState({ fromList: true }, '', url);
  }
  const origin = useRef<{ el: HTMLElement | null; scroll: number } | null>(
    null,
  );
  const [version, saved] = useState(0);
  function view(id: string, history = false) {
    origin.current = {
      el:
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
      scroll: window.scrollY,
    };
    const url = new URL(window.location.href);
    url.searchParams.set('ficha', id);
    if (history) url.searchParams.set('historial', '1');
    window.history.pushState({ fromList: true }, '', url);
  }
  function back() {
    if (origin.current && window.history.state?.fromList) {
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('imprimir');
    url.searchParams.delete('ficha');
    url.searchParams.delete('historial');
    window.history.replaceState(null, '', url);
  }
  useLayoutEffect(() => {
    if (active) window.scrollTo({ top: 0, behavior: 'instant' });
    else if (origin.current) {
      origin.current.el?.focus({ preventScroll: true });
      window.scrollTo({ top: origin.current.scroll, behavior: 'instant' });
    }
  }, [active]);
  return (
    <>
      <div hidden={active}>
        <Workspace
          key={params.get('movimiento') || 'inventory'}
          view={view}
          print={print}
          version={version}
        />
      </div>
      {printing ? (
        <PrintWorkspace origin={source} onReturn={back} />
      ) : (
        active && <Detail onReturn={back} onSaved={() => saved(v => v + 1)} />
      )}
    </>
  );
}
function Workspace({
  print,
  view,
  version,
}: {
  print: (rows: Asset[], filter?: Scope) => void;
  view: (id: string, history?: boolean) => void;
  version: number;
}) {
  const params = useSearchParams();
  const { user, initialInventory, initialJournal, clearInventory } =
    useAdminSession();
  const auditor = user?.role === 'AUDITOR';
  const [initialSites] = useState(() =>
    (params.get('properties') || params.get('property') || '')
      .split(',')
      .filter(Boolean),
  );
  const actorName =
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') ||
    user?.email ||
    '';
  useEffect(() => {
    if (initialInventory || initialJournal) clearInventory();
  }, [initialInventory, initialJournal, clearInventory]);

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
  const [data, setData] = useState<
      Awaited<ReturnType<typeof overview>> | undefined
    >(() =>
      initialInventory ? unpackSummary(initialInventory, actorName) : undefined,
    ),
    [searchResult, found] = useState<{
      key: string;
      result: Awaited<ReturnType<typeof overview>>;
    }>(),
    [error, setError] = useState(''),
    [state, setState] = useState(
      !auditor && params.get('tab') === 'historial'
        ? 'Historial'
        : params.get('tab') === 'bajas' ||
            (auditor &&
              (params.get('tab') === 'inactivos' ||
                params.get('status') === 'INACTIVO'))
          ? 'Bajas'
          : 'Vigentes',
    ),
    [cat, setCat] = useState(''),
    [type, setType] = useState(''),
    [q, setQ] = useState(
      params.get('buscar') || (auditor ? params.get('search') : '') || '',
    ),
    [page, setPage] = useState(0),
    [batch, setBatch] = useState<Asset[]>([]),
    [actor, setActor] = useState(actorName),
    [msg, setMsg] = useState('');
  const movement = params.get('movimiento');
  const [prepared, setPrepared] =
    useState<Awaited<ReturnType<typeof prepareMovement>>>();
  const [failure, setFailure] = useState('');

  useEffect(() => {
    if (!version) return;
    const ctrl = new AbortController();
    overview('', [], ctrl.signal, '', auditor)
      .then(next => {
        if (!ctrl.signal.aborted) setData(next);
      })
      .catch(() => {
        if (!ctrl.signal.aborted)
          setError('No se pudo actualizar el inventario.');
      });
    return () => ctrl.abort();
  }, [auditor, version]);
  const needCatalog = state !== 'Historial' && !data;
  useEffect(() => {
    if (!batch.length) return;
    const ctrl = new AbortController();
    prepareMovement(batch, ctrl.signal, auditor)
      .then(result => {
        if (!ctrl.signal.aborted) setPrepared(result);
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted)
          setFailure(
            err instanceof Error && !(err instanceof TypeError)
              ? err.message
              : 'No se pudieron consultar los activos. Vuelve a intentarlo.',
          );
      });
    return () => ctrl.abort();
  }, [batch, auditor]);
  function closeMovement() {
    setPrepared(undefined);
    setFailure('');
    setBatch([]);
  }
  useEffect(() => {
    const c = new AbortController();
    if (!needCatalog) return;
    Promise.all([
      overview('', [], c.signal, '', auditor),
      !revision && movement
        ? preflight([movement], c.signal, auditor)
        : Promise.resolve([]),
    ])
      .then(([result, assets]) => {
        if (c.signal.aborted) return;
        setData(result);
        setActor(result.actor || actorName);
        if (!revision && initialSites.length) {
          const selected = [...result.groups, ...result.records].filter(row =>
            initialSites.includes(row.siteId),
          );
          setMany([...new Set(selected.map(row => row.site))]);
        }
        const asset = assets.find(a => a.id === movement);
        if (asset && (!auditor || asset.state === 'Vigentes'))
          setBatch([asset]);
        else if (movement && !revision)
          setMsg('Este activo no está disponible para dar de baja.');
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
  }, [revision, movement, needCatalog, auditor, actorName, initialSites]);
  const searchKey = JSON.stringify([
    q.trim(),
    missing,
    revision,
    version,
    state,
  ]);
  const searching = !!(q.trim() || missing.length);
  const journal = state === 'Historial',
    history = state === 'Bajas';
  useEffect(() => {
    if (!searching || journal) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      const request = overview(q.trim(), missing, ctrl.signal, '', auditor);
      request
        .then(result => {
          if (!ctrl.signal.aborted) found({ key: searchKey, result });
        })
        .catch(() => {
          if (!ctrl.signal.aborted)
            setError('No se pudo buscar en el inventario.');
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, missing, searchKey, searching, journal, auditor, state]);
  const result = searching
    ? searchResult?.key === searchKey
      ? searchResult.result
      : undefined
    : data;
  const index = useMemo(
    () => [
      ...(data?.groups ?? []),
      ...(data?.records ?? [])
        .filter(a => a.state === 'Bajas')
        .map(a => ({ ...a, kind: null, count: 1 })),
    ],
    [data],
  );
  const sites = useMemo(() => group(index, 'site'), [index]);
  const scoped = useMemo(
    () => (many.length ? index.filter(a => many.includes(a.site)) : index),
    [index, many],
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
  const { current, records } = useMemo(() => {
    const match = (a: Asset | Group) =>
      (!many.length || many.includes(a.site)) &&
      (!cat || cat === a.cat) &&
      (!type || type === a.type);
    return {
      current: result?.groups.filter(match) ?? [],
      records: result?.records.filter(match) ?? [],
    };
  }, [cat, type, many, result]);
  const scope: Scope = useMemo(
    () => ({ groups: current, q: q.trim(), missing, auditor }),
    [current, q, missing, auditor],
  );
  const tabs = states.filter(tab => !auditor || tab !== 'Historial');
  const counts = [total(current), records.length];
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
  const rows = phase === 'Todas' ? log : log.filter(a => status(a) === phase);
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
    if (auditor && list.length > 5000) {
      setMsg('Selecciona hasta 5.000 activos por baja.');
      return;
    }
    if (auditor && list.some(a => a.state !== 'Vigentes')) {
      setMsg('Selecciona solo activos vigentes sin baja programada.');
      return;
    }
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
    if (!prepared) throw Error('Actualiza el inventario.');
    const items = prepared.inventory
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
    if (auditor) {
      for (const key of ['inmueble', 'property', 'properties', 'status'])
        url.searchParams.delete(key);
    }
    url.searchParams.set('tab', 'bajas');
    window.history.replaceState(null, '', url);
    closeMovement();
    reset();
    resetHistory();
    setState('Bajas');
    setMsg(
      event.action +
        ' registrada · ' +
        fmt(ids.size) +
        (ids.size === 1 ? ' activo' : ' activos'),
    );
    setData(undefined);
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
    return a.events?.[0]?.replacement;
  }
  function details(a: Asset) {
    const replacement = linked(a);
    const href =
      '/admin/equipos/' + a.id + (history ? '?back=tab%3Dbajas' : '');
    return (
      <div className={s.detail} data-assigned={auditor}>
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
        {!auditor && (
          <div className={s.events}>
            <RecentMovements
              key={a.id + version}
              id={a.id}
              href={href}
              view={view}
            />
          </div>
        )}
        <footer>
          <Link
            className={s.openFile}
            href={href}
            onNavigate={ev => {
              ev.preventDefault();
              view(a.id);
            }}>
            <IdCard size={17} /> Ver ficha <ArrowRight size={14} />
          </Link>
          {(!auditor || (a.state === 'Vigentes' && !history)) && (
            <button className={s.outline} onClick={() => open([a])}>
              {a.state === 'Bajas'
                ? 'Reactivar'
                : a.state === 'Programadas'
                  ? 'Cancelar programación'
                  : action}
            </button>
          )}
        </footer>
      </div>
    );
  }
  if ((!data || error) && !journal)
    return (
      <div className={s.loading} role="status">
        <b>
          {error || (
            <RequestStatus>
              {revision ? 'Actualizando inventario…' : 'Cargando inventario…'}
            </RequestStatus>
          )}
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
            <span className={s.context}>
              {fmt(sites.length)}{' '}
              {sites.length === 1 ? 'inmueble' : 'inmuebles'}
            </span>
          )}
        </div>
        <div className={s.actions}>
          {!journal && (
            <button
              onClick={() =>
                exportRows(
                  history
                    ? inventory(rows, 'Bajas')
                    : inventory([], 'Vigentes', false, scope),
                )
              }
              disabled={
                !result ||
                (history ? !data?.records.length : !data?.groups.length)
              }>
              <Download size={16} />
              Exportar
            </button>
          )}
          {!history && !journal ? (
            <button
              disabled={history ? !rows.length : !current.length}
              onClick={() => print([], scope)}>
              <QrCode size={16} /> Imprimir QR
            </button>
          ) : (
            <button onClick={() => print([])}>
              <QrCode size={16} />
              Imprimir QR
            </button>
          )}
          <Link
            href={{
              pathname: '/admin/equipos/nuevo',
              query: {
                ...(many.length === 1 && scoped[0]?.siteId
                  ? { propertyId: scoped[0].siteId }
                  : {}),
                ...(cat && { category: cat }),
                ...(type && { type }),
              },
            }}
            target="_blank"
            className={s.primary}>
            <Plus size={16} />
            Nuevo activo
          </Link>
        </div>
      </header>
      <nav>
        {tabs.map((v, i) => (
          <button
            key={v}
            aria-pressed={state === v}
            onClick={() => {
              reset();

              setState(v);
              const url = new URL(window.location.href);
              url.searchParams.delete('movimiento');
              if (auditor) {
                for (const key of [
                  'inmueble',
                  'property',
                  'properties',
                  'status',
                ])
                  url.searchParams.delete(key);
              }
              if (v === 'Vigentes') url.searchParams.delete('tab');
              else url.searchParams.set('tab', v.toLowerCase());
              window.history.replaceState(null, '', url);
              resetHistory();
            }}>
            {v}
            {counts[i] > 0 && <small>{fmt(counts[i])}</small>}
          </button>
        ))}
        <button
          onClick={() =>
            window.location.assign(
              '/admin/equipos/sistemas' +
                (many.length === 1 && scoped[0]?.siteId
                  ? '?propertyId=' + scoped[0].siteId
                  : ''),
            )
          }>
          Sistemas VRV/VRF
        </button>
      </nav>
      {journal && msg && (
        <div className={s.note} role="alert">
          {msg}
        </div>
      )}
      {journal ? (
        <Journal
          key={user?.id}
          initialPage={initialJournal}
          exportRows={exportRows}
          view={view}
          version={version}
        />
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
                      {!auditor &&
                        pickField(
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
                  {statuses
                    .filter(
                      v =>
                        !auditor ||
                        ['Todas', 'Ejecutadas', 'Programadas'].includes(v),
                    )
                    .map(v => (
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
                  {!auditor && (
                    <button
                      onClick={() =>
                        open(rows.filter(a => marked.includes(a.id)))
                      }>
                      {phase === 'Ejecutadas'
                        ? 'Reactivar'
                        : 'Cancelar programación'}
                    </button>
                  )}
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
          ) : !result ? (
            <p role="status" className={s.empty}>
              <RequestStatus>Buscando activos…</RequestStatus>
            </p>
          ) : !current.length ? (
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
              scope={scope}
              action={canAct ? action : ''}
              open={open}
              exportRows={exportRows}
              printRows={picked => print(picked)}
              details={details}
            />
          )}
        </>
      )}

      {source && (
        <ExportPanel
          source={source}
          catalog={data}
          close={() => exportRows(undefined)}
        />
      )}
      {batch.length > 0 && !prepared && (
        <dialog
          ref={el => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={closeMovement}
          className="m-auto rounded-xl p-6 shadow-lg backdrop:bg-black/25">
          <p role="status">{failure || 'Consultando activos…'}</p>
          <button className={s.outline} onClick={closeMovement}>
            {failure ? 'Cerrar' : 'Cancelar'}
          </button>
        </dialog>
      )}
      {prepared && (
        <Retirement
          immediateOnly={auditor}
          inventory={prepared.inventory}
          selected={prepared.selected}
          state={prepared.selected[0].state}
          actor={actor}
          cancel={closeMovement}
          apply={apply}
        />
      )}
    </main>
  );
}
