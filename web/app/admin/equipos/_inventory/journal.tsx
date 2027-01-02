import { LoadingPanel, RequestStatus } from '@/components/ui/request-status';
import { useState, useEffect, useRef } from 'react';
import {
  Search,
  ChevronDown,
  History,
  X,
  Download,
  ArrowRight,
  ClipboardList,
  Warehouse,
  Wrench,
  QrCode,
  FileCheck2,
} from 'lucide-react';
import Link from 'next/link';
import { HistoryPager } from '@/components/admin/history-controls';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import { useDebouncedValue } from '@/hooks/admin/use-debounced-value';
import { headers, type ExportSource } from './export-panel';
import s from './tools.module.css';

import {
  readAssetActivity,
  JOURNAL_PAGE_SIZE as size,
  type JournalPage as Result,
} from '@/services/admin/asset-activity.service';

type Movement = Result['rows'][number];
const labels: Record<string, string> = {
  codigo: 'Código',
  id_property: 'Inmueble',
  id_equipamento: 'Tipo de activo',
  ubicacion: 'Ubicación',
  detalle_ubicacion: 'Detalle de ubicación',
  estatus: 'Estado',
  config: 'Configuración',
  equipment_detail: 'Ficha técnica',
  checklist_parent_id: 'Activo principal',
  checklist_excluded_question_ids: 'Preguntas excluidas',
  start_date: 'Inicio',
  end_date: 'Fin',
  reason: 'Motivo',
  frequency: 'Frecuencia',
  resolved: 'Resuelto',
  effective_from: 'Vigente desde',
  tipo_mantenimiento: 'Mantenimiento',
};
const kinds = [
  'Alta',
  'Edición',
  'Traslado',
  'Cambio de código',
  'Subcomponente',
  'Excepciones',
  'Baja',
  'Baja programada',
  'Cancelación',
  'Reactivación',
  'Reemplazo',
  'Copia consolidada',
  'Checklist',
  'Programación',
  'Inspección extraordinaria',
  'Cuarto técnico',
  'Reporte QR',
  'Mantenimiento',
  'Intervención',
  'Hallazgo',
  'Tablero',
];

const date = (stamp: string) =>
  stamp.slice(0, 10).split('-').reverse().join('/');
const value = (v: unknown): string =>
  v === null || v === undefined || v === ''
    ? '—'
    : typeof v === 'boolean'
      ? v
        ? 'Sí'
        : 'No'
      : typeof v === 'object'
        ? JSON.stringify(v)
        : String(v);
function changes(m: Movement) {
  const a = m.extra?.before || {},
    b = m.extra?.after || {};
  const list = new Set(m.fields || [...Object.keys(a), ...Object.keys(b)]);
  return Array.from(list).flatMap(key => {
    if (
      key === 'equipment_detail' &&
      typeof a[key] !== 'string' &&
      typeof b[key] !== 'string'
    ) {
      const prev = (a[key] || {}) as Record<string, unknown>,
        next = (b[key] || {}) as Record<string, unknown>;
      return Array.from(new Set([...Object.keys(prev), ...Object.keys(next)]))
        .filter(k => value(prev[k]) !== value(next[k]))
        .map(k => [k.replaceAll('_', ' '), value(prev[k]), value(next[k])]);
    }
    return value(a[key]) === value(b[key])
      ? []
      : [
          [
            labels[key] || key.replaceAll('_', ' '),
            value(a[key]),
            value(b[key]),
          ],
        ];
  });
}
function summary(m: Movement) {
  return (
    m.detail ||
    (m.kind === 'Alta'
      ? m.type
      : m.fields?.map(k => labels[k] || k).join(' · ')) ||
    ''
  );
}
function row(m: Movement) {
  return [
    date(m.stamp),
    m.stamp.slice(11),
    m.code,
    m.site,
    m.kind,
    m.actor || 'Sin registrar',
    summary(m),
    m.type,
    m.extra?.effective ? date(m.extra.effective) : '',
    m.extra?.replacement,
    m.extra?.notes,
  ].map(v => v || '');
}
async function get(
  filters: string,
  offset: number,
  limit: number,
  signal?: AbortSignal,
): Promise<Result> {
  if (limit <= size && new URLSearchParams(filters).get('asset')) {
    const { journal } = await readAssetActivity(
      null,
      {
        ...Object.fromEntries(new URLSearchParams(filters)),
        offset,
        size: limit,
      },
      signal,
    );
    if (!journal) throw Error('Historial no disponible');
    return journal;
  }
  const res = await fetch(
    '/api/admin/activos?journal=1&' +
      filters +
      '&offset=' +
      offset +
      '&size=' +
      limit,
    { signal, headers: await headers() },
  );
  if (!res.ok) throw Error();
  return res.json();
}
export function RecentMovements({
  id,
  href,
  view,
}: {
  id: string;
  href: string;
  view: (id: string, history?: boolean) => void;
}) {
  const [data, set] = useState<Result | null>();
  const [retry, reload] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    get(new URLSearchParams({ asset: id }).toString(), 0, 3, ctrl.signal)
      .then(r => {
        if (!ctrl.signal.aborted) set(r);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) set(null);
      });
    return () => ctrl.abort();
  }, [id, retry]);
  return (
    <section className={s.recent}>
      <header>
        <b>Últimos movimientos</b>
        <Link
          href={href + (href.includes('?') ? '&' : '?') + 'historial=1'}
          onNavigate={ev => {
            ev.preventDefault();
            view(id, true);
          }}>
          Ver historial <ArrowRight size={14} />
        </Link>
      </header>
      {data === undefined ? (
        <LoadingPanel>Cargando movimientos…</LoadingPanel>
      ) : data === null ? (
        <button
          onClick={() => {
            set(undefined);
            reload(retry + 1);
          }}>
          Reintentar carga
        </button>
      ) : !data.total ? (
        'Sin movimientos registrados'
      ) : (
        <ol>
          {data.rows.map(m => (
            <li key={m.key}>
              <div>
                <strong>{m.kind}</strong>
                <time>
                  {date(m.stamp)} · {m.stamp.slice(11, 16)}
                </time>
              </div>
              <small>{[summary(m), m.actor].filter(Boolean).join(' · ')}</small>
              {m.extra?.file && m.extra.batch && (
                <Evidence file={m.extra.file} batch={m.extra.batch} />
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
function Evidence({ file, batch }: { file: string; batch: string }) {
  const [error, fail] = useState(false);
  async function download() {
    fail(false);
    try {
      const r = await fetch(
        '/api/admin/activos?evidence=' + encodeURIComponent(batch),
        { headers: await headers() },
      );
      if (!r.ok) throw Error();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await r.blob());
      link.download = file;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      fail(true);
    }
  }
  return (
    <>
      <button onClick={download}>
        <Download size={14} />
        {file}
      </button>
      {error && <span role="alert">No se pudo descargar la evidencia.</span>}
    </>
  );
}
export function Journal({
  assetId,
  view,
  version = 0,
  initialPage,
  exportRows,
}: {
  assetId?: string;
  view?: (id: string) => void;
  version?: number;
  initialPage?: Result;
  exportRows: (source: ExportSource) => void;
}) {
  const [q, search] = useState(''),
    [from, start] = useState(''),
    [to, end] = useState(''),
    [kind, filter] = useState(''),
    [page, go] = useState(0),
    [expanded, expand] = useState(''),
    [retry, reload] = useState(0);

  const debounced = useDebouncedValue(q.trim(), 180);
  const query = q.trim() ? debounced : '';
  const typing = query !== q.trim();
  const params = new URLSearchParams({
    q: query,
    asset: assetId || '',
    kind,
    from,
    to,
  }).toString();
  const request = params + '-' + page + '-' + retry + '-' + version;
  const [result, set] = useState<
    (Result & { request: string; error?: boolean }) | undefined
  >(() => initialPage && { ...initialPage, request });
  const firstRequest = useRef(initialPage ? request : null);
  // Caché privada de esta vista, acotada por tiempo y cantidad de páginas.
  const cache = useRef(new Map<string, { data: Result; until: number }>());
  useEffect(() => {
    if (typing) return;
    const pages = cache.current;
    if (request === firstRequest.current && initialPage) {
      if (!assetId)
        pages.set(request, { data: initialPage, until: Date.now() + 20000 });
      return;
    }
    if (request === firstRequest.current) return;
    firstRequest.current = null;
    const c = new AbortController();
    const cached = pages.get(request);
    const load =
      cached && cached.until > Date.now()
        ? Promise.resolve(cached.data)
        : get(params, page * size, size, c.signal);
    load
      .then(data => {
        if (c.signal.aborted) return;
        if (!assetId && data !== cached?.data) {
          pages.delete(request);
          if (pages.size >= 8) pages.delete(pages.keys().next().value!);
          pages.set(request, { data, until: Date.now() + 20000 });
        }
        set({ ...data, request });
      })
      .catch(() => {
        if (!c.signal.aborted)
          set({ rows: [], total: 0, request, error: true, asOf: '' });
      });
    return () => c.abort();
  }, [params, page, request, typing, assetId, initialPage]);
  function reset() {
    go(0);
    expand('');
  }
  const ready = result?.request === request && query === q.trim();
  function download() {
    if (!result || !ready) return;
    const columns = [
      'Fecha',
      'Hora (Lima)',
      'Código',
      'Inmueble',
      'Movimiento',
      'Responsable',
      'Detalle',
      'Tipo',
      'Fecha efectiva',
      'Reemplazo',
      'Observaciones',
    ];
    exportRows({
      title: 'Historial',
      count: result.total,
      pageCount: result.rows.length,
      columns,
      defaults: columns.slice(0, 7),
      current: async () => result.rows.map(row),
      all: async () => {
        const lines: string[][] = [];
        while (lines.length < result.total) {
          const res = await get(
            params + '&asOf=' + encodeURIComponent(result.asOf),
            lines.length,
            5000,
          );
          if (!res.rows.length || res.total !== result.total) throw Error();
          lines.push(...res.rows.map(row));
        }
        return lines;
      },
    });
  }
  return (
    <section className={s.journal}>
      <div className={s.tools}>
        <label className={s.search}>
          <Search size={16} />
          <input
            placeholder={
              assetId
                ? 'Buscar responsable o código anterior'
                : 'Código, inmueble o responsable'
            }
            aria-label="Buscar movimiento"
            value={q}
            onChange={e => {
              search(e.target.value);
              reset();
            }}
          />
          {q && (
            <button
              aria-label="Borrar búsqueda"
              onClick={() => {
                search('');
                reset();
              }}>
              <X size={14} />
            </button>
          )}
        </label>
        <FilterPicker
          className={s.kind}
          options={kinds.map(name => ({ name, key: name }))}
          label="Movimiento"
          allLabel="Todos los movimientos"
          noun="movimiento"
          value={kind}
          onChange={v => {
            filter(v);
            reset();
          }}
        />
        <label>
          Desde
          <input
            type="date"
            value={from}
            max={to}
            onChange={e => {
              start(e.target.value);
              reset();
            }}
          />
        </label>
        <label>
          Hasta
          <input
            type="date"
            value={to}
            min={from}
            onChange={e => {
              end(e.target.value);
              reset();
            }}
          />
        </label>
      </div>
      <div className={s.count}>
        <div>
          <span>
            {!ready
              ? <RequestStatus>Buscando movimientos…</RequestStatus>
              : result?.error
                ? 'No se pudo obtener el historial'
                : result?.total.toLocaleString('es-PE') + ' movimientos'}
          </span>
        </div>
        <button disabled={!ready || !result?.total} onClick={download}>
          <Download size={15} />
          Exportar historial
        </button>
      </div>
      <div className={s.table} data-single={!!assetId} aria-busy={!ready}>
        <div className={s.head}>
          <span>Fecha y hora</span>
          {!assetId && <span>Activo e inmueble</span>}
          <span>Movimiento</span>
          <span>Responsable</span>
        </div>
        {result?.rows.map(m => {
          const open = expanded === m.key,
            info = m.extra,
            Icon =
              m.kind === 'Reporte QR'
                ? QrCode
                : m.kind === 'Checklist'
                  ? ClipboardList
                  : m.kind === 'Mantenimiento' || m.kind === 'Intervención'
                    ? Wrench
                    : m.kind === 'Traslado'
                      ? Warehouse
                      : m.kind === 'Alta'
                        ? FileCheck2
                        : History;
          return (
            <div className={s.entry} key={m.key}>
              <button
                className={s.row}
                aria-expanded={open}
                onClick={() => expand(open ? '' : m.key)}>
                <span>
                  {date(m.stamp)}
                  <small>{m.stamp.slice(11)}</small>
                </span>
                {!assetId && (
                  <span>
                    <b>{m.code}</b>
                    <small>{m.site}</small>
                  </span>
                )}
                <span className={s.movement}>
                  <Icon size={16} />
                  <span>
                    {m.kind}
                    <small>{summary(m)}</small>
                  </span>
                </span>
                <span>{m.actor || 'Sin registrar'}</span>
                <ChevronDown size={15} />
              </button>
              {open && (
                <div className={s.expanded}>
                  <div>
                    <b>{m.type}</b> · {m.site}
                    {m.detail && <p>{m.detail}</p>}
                    {info?.effective && (
                      <p>Fecha efectiva · {date(info.effective)}</p>
                    )}
                    {info?.replacement && <p>Reemplazo · {info.replacement}</p>}
                    {info?.notes && <p>{info.notes}</p>}
                    {info?.file && info.batch && (
                      <Evidence file={info.file} batch={info.batch} />
                    )}
                  </div>
                  {!assetId && (
                    <Link
                      onNavigate={ev => {
                        if (view) {
                          ev.preventDefault();
                          view(m.asset);
                        }
                      }}
                      href={
                        '/admin/equipos/' + m.asset + '?back=tab%3Dhistorial'
                      }>
                      Ver ficha <ArrowRight size={15} />
                    </Link>
                  )}
                  {changes(m).map(([k, a, b]) => (
                    <div className={s.diff} key={k}>
                      <span>{k}</span>
                      <span>{a}</span>
                      <ArrowRight size={13} />
                      <b>{b}</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {ready && result?.error && (
          <button className={s.retry} onClick={() => reload(retry + 1)}>
            Reintentar
          </button>
        )}
        {ready && !result?.error && !result?.total && (
          <p className={s.retry}>No hay movimientos con estos filtros.</p>
        )}
        {result && result.total > size && (
          <HistoryPager
            count={result.total}
            size={size}
            page={page}
            label="movimientos"
            go={v => {
              go(v);
              expand('');
            }}
          />
        )}
      </div>
    </section>
  );
}
