import { inventoryAccess } from '@/modules/inventory/domain/access';
import { RequestStatus } from '@/components/ui/request-status';
import { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Download,
  FileText,
  FileSpreadsheet,
  FileDown,
  Columns3,
  ChevronDown,
  Check,
} from 'lucide-react';
import { collect, total, type Scope, type overview } from './catalog';
import { headers } from './catalog';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import {
  assetRow,
  auditorFields,
  inventoryFields,
  retirementFields,
  csv,
} from './report-fields';
export { headers } from './catalog';
import type { Asset } from './types';
import s from './tools.module.css';
import { AssetSelector, useExportSelection } from './export-selection';

export interface ExportSource {
  title: 'Vigentes' | 'Bajas' | 'Historial';
  count: number;
  pageCount?: number;
  columns: string[];
  defaults: string[];
  current: (onProgress?: (count: number) => void) => Promise<string[][]>;
  all?: () => Promise<string[][]>;
  assets?: Asset[];
  scope?: Scope;
  selected?: boolean;
}

export function inventory(
  rows: Asset[],
  title: 'Vigentes' | 'Bajas',
  selected = false,
  scope?: Scope,
): ExportSource {
  const columns = title === 'Bajas' ? retirementFields : inventoryFields;
  return {
    title,
    scope,
    count: scope ? total(scope.groups) : rows.length,
    columns,
    defaults: columns.slice(0, title === 'Bajas' ? 7 : 5),
    assets: rows,
    selected,
    current: async onProgress =>
      (scope ? await collect(scope, undefined, onProgress) : rows).map(a =>
        assetRow(a, title),
      ),
  };
}
export function ExportPanel({
  source,
  catalog,
  close,
}: {
  source: ExportSource;
  catalog?: Awaited<ReturnType<typeof overview>>;
  close: () => void;
}) {
  const [progress, setProgress] = useState('');
  const [editing, setEditing] = useState(false);

  const { limited } = inventoryAccess(useAdminSession().user?.role);
  const available = limited ? auditorFields(source.title) : source.columns;
  const defaults = source.defaults.filter(c => available.includes(c));
  const customTitle = source.selected ? 'Selección actual' : 'Lista actual';
  const modal = useRef<HTMLDialogElement>(null);
  const [format, choose] = useState('Excel'),
    [mode, change] = useState(
      source.assets && !source.count ? 'custom' : source.all ? 'page' : 'all',
    ),
    [columns, include] = useState(defaults),
    [busy, wait] = useState(false),
    [error, warn] = useState('');
  // Only the current list inherits the search, filters or marked rows.
  const catalogScope = useMemo<Scope | undefined>(
    () =>
      catalog && source.title === 'Vigentes'
        ? { groups: catalog.groups, q: '', missing: [], limited }
        : undefined,
    [catalog, source.title, limited],
  );
  const selection = useExportSelection(
    source.title === 'Bajas' ? (catalog?.records ?? source.assets) : undefined,
    mode === 'custom' ? catalogScope : undefined,
  );
  useEffect(() => {
    const d = modal.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const count =
    mode === 'custom'
      ? selection.chosen.length
      : mode === 'page'
        ? source.pageCount || source.count
        : source.count;
  const disabled =
    busy ||
    !count ||
    !columns.length ||
    (mode === 'custom' && (selection.loading || selection.failed));
  async function save() {
    if (disabled) return;
    setProgress('Reuniendo activos…');
    wait(true);
    warn('');
    try {
      const indices = available.flatMap((v, i) =>
        columns.includes(v) ? [i] : [],
      );
      const names = indices.map(i => available[i]);
      let rows: string[][] | undefined;
      let selectionRequest;
      if (limited) {
        const scope = mode === 'custom' ? undefined : source.scope;
        const assets = mode === 'custom' ? selection.chosen : source.assets;
        selectionRequest = scope
          ? {
              groups: scope.groups.map(g => ({ site: g.siteId, kind: g.kind })),
              q: scope.q,
              missing: scope.missing,
            }
          : { ids: assets?.map(a => a.id) };
      } else {
        const base =
          mode === 'custom'
            ? selection.chosen.map(a => assetRow(a, source.title))
            : mode === 'all' && source.all
              ? await source.all()
              : await source.current(n =>
                  setProgress(
                    n.toLocaleString('es-PE') +
                      ' de ' +
                      count.toLocaleString('es-PE') +
                      ' activos…',
                  ),
                );
        rows = base.map(r => indices.map(i => r[i]));
      }
      setProgress('Generando ' + format + '…');
      let blob: Blob;
      if (format === 'CSV' && rows) blob = csv([names, ...rows]);
      else {
        const json = JSON.stringify({
          title: source.title,
          columns: names,
          ...(limited ? { selection: selectionRequest, count } : { rows }),
          format,
        });
        const compress = json.length > 1_000_000;
        const body = compress
          ? await new Response(
              new Blob([json])
                .stream()
                .pipeThrough(new CompressionStream('gzip')),
            ).blob()
          : json;
        const res = await fetch('/api/admin/activos/report', {
          method: 'POST',
          signal: AbortSignal.timeout(120000),
          headers: {
            ...(await headers()),
            'Content-Type': compress ? 'application/gzip' : 'application/json',
          },
          body,
        });
        if (limited && [400, 403, 409].includes(res.status)) {
          warn(
            'La selección o tus permisos cambiaron. Actualiza el inventario y vuelve a exportar.',
          );
          return;
        }
        if (!res.ok) throw Error();
        blob = await res.blob();
        if (
          !blob.size ||
          (format === 'PDF' && (await blob.slice(0, 5).text()) !== '%PDF-')
        )
          throw Error();
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download =
        'GEMA - ' +
        source.title +
        ' - ' +
        new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(
          new Date(),
        ) +
        '.' +
        (format === 'Excel' ? 'xlsx' : format.toLowerCase());
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      close();
    } catch {
      warn('No se pudo generar el archivo. Vuelve a intentarlo.');
    } finally {
      wait(false);
    }
  }
  const formats = [
    { text: 'Excel', Icon: FileSpreadsheet },
    { text: 'PDF', Icon: FileText },
    { text: 'CSV', Icon: FileDown },
  ];
  return (
    <dialog
      ref={modal}
      aria-labelledby="exportTitle"
      className={s.export}
      data-wide={!!source.assets}
      onCancel={e => {
        e.preventDefault();
        if (!busy) close();
      }}>
      <header>
        <div>
          <small>{source.title}</small>
          <h2 id="exportTitle">
            Exportar {source.all ? 'movimientos' : 'activos'}
          </h2>
        </div>
        <button disabled={busy} onClick={close} aria-label="Cerrar">
          <X size={19} />
        </button>
      </header>
      <fieldset disabled={busy}>
        <div className={s.preferences}>
          <div>
            <h3>Formato</h3>
            <div className={s.formats}>
              {formats.map(({ text, Icon }) => (
                <button
                  key={text}
                  aria-pressed={format === text}
                  onClick={() => choose(text)}>
                  <Icon size={19} />
                  {text}
                  {format === text && <Check size={15} />}
                </button>
              ))}
            </div>
          </div>
          <div>
            <h3>Registros</h3>
            <div className={s.segment}>
              {source.all && (
                <button
                  aria-pressed={mode === 'page'}
                  onClick={() => change('page')}>
                  Página actual
                </button>
              )}
              <button
                aria-pressed={mode === 'all'}
                disabled={!!source.assets && !source.count}
                onClick={() => change('all')}>
                {source.all ? 'Todos los resultados' : customTitle} ·{' '}
                {source.count.toLocaleString('es-PE')}
              </button>
              {source.assets && (
                <button
                  aria-pressed={mode === 'custom'}
                  onClick={() => {
                    if (mode !== 'custom') selection.reset();
                    change('custom');
                  }}>
                  Elegir activos
                </button>
              )}
            </div>
          </div>
        </div>
        {mode === 'custom' && <AssetSelector state={selection} />}
        <div className={s.columnToggle}>
          <button aria-expanded={editing} onClick={() => setEditing(!editing)}>
            <Columns3 size={16} />
            Columnas · {columns.length}
            <ChevronDown size={15} />
          </button>
          {editing ? (
            <button onClick={() => include(defaults)}>Restablecer</button>
          ) : (
            <small>
              {available.filter(c => columns.includes(c)).join(' · ') ||
                'Elige las columnas'}
            </small>
          )}
        </div>
        {editing && (
          <div className={s.columns}>
            {available.map(name => (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={columns.includes(name)}
                  onChange={() =>
                    include(
                      columns.includes(name)
                        ? columns.filter(c => c !== name)
                        : [...columns, name],
                    )
                  }
                />
                {name}
              </label>
            ))}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </fieldset>
      <footer>
        <span role="status">
          <strong>{count.toLocaleString('es-PE')}</strong>{' '}
          {source.assets
            ? count === 1
              ? 'activo'
              : 'activos'
            : count === 1
              ? 'movimiento'
              : 'movimientos'}
          {mode === 'custom' && !!count && (
            <small>
              {' '}
              · {selection.sitesCount}{' '}
              {selection.sitesCount === 1 ? 'inmueble' : 'inmuebles'} ·{' '}
              {selection.typesCount}{' '}
              {selection.typesCount === 1 ? 'tipo' : 'tipos'}
            </small>
          )}
        </span>
        <button onClick={save} disabled={disabled}>
          {busy ? (
            <RequestStatus>{progress}</RequestStatus>
          ) : (
            <Download size={16} />
          )}
          {!busy && 'Descargar ' + format}
        </button>
      </footer>
    </dialog>
  );
}
