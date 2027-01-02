import { inventoryAccess } from '@/modules/inventory/domain/access';
import { LoadingPanel, LoadingSpinner } from '@/components/ui/request-status';
import { useEffect, useMemo, useState, useRef } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ListFilter,
  ListChecks,
} from 'lucide-react';
import Link from 'next/link';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { AssetSelector, useExportSelection } from './export-selection';
import {
  collect,
  overview,
  total,
  type Scope as InventoryScope,
} from './catalog';
import type { Asset } from './types';

import s from './print-panel.module.css';

const n = (count: number) => count.toLocaleString('es-PE');
export interface PrintSource {
  filter?: InventoryScope;
  ids: string[];
  count: number;
  site: string;
  type: string;
  marked: boolean;
}
function summarize(rows: Asset[], marked = false): PrintSource {
  const codes = new Set<string>(),
    duplicates = new Set<string>();
  const code = (a: Asset) => a.code?.trim().toUpperCase();
  const sites = new Set<string>(),
    types = new Set<string>();
  for (const row of rows) {
    const value = code(row);
    if (codes.has(value)) duplicates.add(value);
    else codes.add(value);
    sites.add(row.site);
    types.add(row.type);
  }
  const ids: string[] = [];
  for (const row of rows) {
    const value = code(row);
    if (value && value !== 'SIN CÓDIGO' && !duplicates.has(value))
      ids.push(row.id);
  }
  return {
    marked,
    count: rows.length,
    ids,
    site: sites.size === 1 ? rows[0].site : n(sites.size) + ' inmuebles',
    type: types.size === 1 ? rows[0].type : n(types.size) + ' tipos de activo',
  };
}

export function printSource(
  rows: Asset[],
  filter?: InventoryScope,
): PrintSource | null {
  if (!filter?.groups.length) return rows.length ? summarize(rows, true) : null;
  const sites = new Set(filter.groups.map(g => g.site));
  const types = new Set(filter.groups.map(g => g.type));
  return {
    ids: [],
    marked: false,
    filter,
    count: total(filter.groups),
    site:
      sites.size === 1 ? filter.groups[0].site : n(sites.size) + ' inmuebles',
    type:
      types.size === 1
        ? filter.groups[0].type
        : n(types.size) + ' tipos de activo',
  };
}

export function PrintPanel({
  preview,
  origin,
  onReturn,
}: {
  preview: (ids: string[]) => void;
  origin: PrintSource | null;
  onReturn?: () => void;
}) {
  const { limited } = inventoryAccess(useAdminSession().user?.role);
  const controller = useRef<AbortController | null>(null);
  const [progress, report] = useState(0);
  useEffect(() => () => controller.current?.abort(), []);
  const [rows, store] = useState<InventoryScope>();
  const [manualMode, choose] = useState(false);
  const custom = manualMode || origin === null;
  const [error, warn] = useState(false);
  const [retry, refresh] = useState(0);
  const [omit, skip] = useState<PrintSource>();
  const scope = useExportSelection(undefined, custom ? rows : undefined);
  const manual = useMemo(() => summarize(scope.chosen), [scope.chosen]);
  const [resolved, resolve] = useState<PrintSource>();
  const [busy, wait] = useState(false);
  useEffect(() => {
    if (!custom || rows) return;
    const ctrl = new AbortController();
    overview('', [], ctrl.signal, '', limited)
      .then(({ groups }) => {
        if (!ctrl.signal.aborted)
          store({ groups, q: '', missing: [], limited });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) warn(true);
      });
    return () => ctrl.abort();
  }, [custom, rows, retry, limited]);
  const source = custom ? manual : (resolved ?? origin);
  const count = source?.filter ? source.count : (source?.ids.length ?? 0);
  const excluded = (source?.count ?? 0) - count;
  async function proceed() {
    if (!source || busy) return;
    if (!source.filter) {
      preview(source.ids);
      return;
    }
    if (controller.current) return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    report(0);
    wait(true);
    warn(false);
    try {
      const list = summarize(await collect(source.filter, ctrl.signal, report));
      if (ctrl.signal.aborted) return;
      resolve(list);
      if (list.count === list.ids.length) preview(list.ids);
    } catch {
      if (!ctrl.signal.aborted) warn(true);
    } finally {
      controller.current = null;
      if (!ctrl.signal.aborted) wait(false);
    }
  }
  return (
    <main className={s.root}>
      <header>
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
      </header>

      <section className={s.panel}>
        <h2>¿Qué activos quieres imprimir?</h2>
        <div className={s.choices}>
          {origin && (
            <button
              disabled={busy}
              aria-pressed={!custom}
              onClick={() => choose(false)}>
              <ListChecks size={20} />
              <span>
                <b>
                  {origin.marked ? 'Selección actual' : 'Lista actual'} ·{' '}
                  {n(origin.count)}
                </b>
                <small>
                  {origin.site} · {origin.type}
                </small>
              </span>
              {!custom && <Check size={17} />}
            </button>
          )}
          <button
            disabled={busy}
            aria-pressed={custom}
            onClick={() => choose(true)}>
            <ListFilter size={19} />
            <span>
              <b>Elegir activos</b>
              <small>Por inmueble, tipo o activo</small>
            </span>
            {custom && <Check size={17} />}
          </button>
        </div>
        {custom &&
          (rows ? (
            <AssetSelector state={scope} />
          ) : error ? (
            <div role="alert">
              No se pudo cargar el inventario.{' '}
              <button
                onClick={() => {
                  warn(false);
                  refresh(v => v + 1);
                }}>
                Reintentar
              </button>
            </div>
          ) : (
            <LoadingPanel>Cargando activos…</LoadingPanel>
          ))}
        {!custom && error && (
          <p role="alert">
            No se pudo obtener la lista. Actualiza el inventario.
          </p>
        )}
        {!!excluded && (
          <label className={s.conflict}>
            <input
              type="checkbox"
              checked={omit === source}
              disabled={!count}
              onChange={e =>
                skip(e.target.checked && source ? source : undefined)
              }
            />
            Omitir {n(excluded)} {excluded === 1 ? 'activo' : 'activos'} sin
            código o con código repetido
          </label>
        )}
        <footer>
          <span role="status">
            {busy ? (
              <>
                Preparando etiquetas · {n(progress)} de {n(count)}
              </>
            ) : (
              <>
                <b>{n(count)}</b> {count === 1 ? 'etiqueta' : 'etiquetas'}
                {count > 100 && ' · ' + n(Math.ceil(count / 100)) + ' lotes'}
              </>
            )}
          </span>
          <button
            disabled={busy || !count || (!!excluded && omit !== source)}
            onClick={proceed}>
            {busy ? <><LoadingSpinner /> Preparando…</> : <>Vista previa <ArrowRight size={16} /></>}
          </button>
        </footer>
      </section>
    </main>
  );
}
