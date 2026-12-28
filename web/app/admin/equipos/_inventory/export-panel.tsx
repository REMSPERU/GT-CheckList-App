import { useState, useEffect, useRef } from 'react';
import {
  X,
  Download,
  FileText,
  FileSpreadsheet,
  FileDown,
  Columns3,
  ChevronDown,
  Check,
  LoaderCircle,
} from 'lucide-react';
import { collect, total, type Scope } from './catalog';
import { headers } from './catalog';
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
  current: () => Promise<string[][]>;
  all?: () => Promise<string[][]>;
  assets?: Asset[];
  scope?: Scope;
  selected?: boolean;
}

const inventoryFields = [
  'Código',
  'Inmueble',
  'Tipo',
  'Ubicación',
  'Estado',
  'Categoría',
  'Marca',
  'Modelo',
];
const retirementFields = [
  'Código',
  'Inmueble',
  'Movimiento',
  'Fecha efectiva',
  'Motivo',
  'Responsable',
  'Reemplazo',
  'Tipo',
  'Ubicación',
  'Observaciones',
];

function assetRow(a: Asset, title: ExportSource['title']) {
  const e = a.events?.[0];
  const cells =
    title === 'Bajas'
      ? [
          a.code,
          a.site,
          e?.action || (a.state === 'Bajas' ? 'Baja' : 'Sin registrar'),
          e?.date || 'Sin fecha',
          e?.reason,
          e?.actor,
          e?.replacement?.code,
          a.type,
          a.loc,
          e?.note,
        ]
      : [
          a.code,
          a.site,
          a.type,
          a.loc,
          a.state === 'Programadas' ? 'Baja programada' : 'Vigente',
          a.cat,
          a.brand,
          a.model,
        ];
  return cells.map(v => v ?? '');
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
    current: async () =>
      (scope ? await collect(scope) : rows).map(a => assetRow(a, title)),
  };
}
function csv(rows: string[][]) {
  return new Blob(
    [
      '\uFEFF',
      rows
        .map(r =>
          r
            .map(
              v =>
                '"' +
                v
                  .replace(/^([\s]*[=+@-]|[\t\r])/, "'$1")
                  .replaceAll('"', '""') +
                '"',
            )
            .join(';'),
        )
        .join('\r\n'),
    ],
    { type: 'text/csv;charset=utf-8' },
  );
}
export function ExportPanel({
  source,
  close,
}: {
  source: ExportSource;
  close: () => void;
}) {
  const [editing, setEditing] = useState(false);

  const customTitle = source.selected ? 'Selección actual' : 'Lista actual';
  const modal = useRef<HTMLDialogElement>(null);
  const [format, choose] = useState('Excel'),
    [mode, change] = useState(source.all ? 'page' : 'all'),
    [columns, include] = useState(source.defaults),
    [busy, wait] = useState(false),
    [error, warn] = useState('');
  const selection = useExportSelection(
    source.assets,
    mode === 'custom' ? source.scope : undefined,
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
  async function save() {
    if (busy || !count || !columns.length) return;
    wait(true);
    warn('');
    try {
      const base =
        mode === 'custom'
          ? selection.chosen.map(a => assetRow(a, source.title))
          : await (
              mode === 'all' && source.all ? source.all : source.current
            )();
      const indices = source.columns.flatMap((v, i) =>
        columns.includes(v) ? [i] : [],
      );
      const names = indices.map(i => source.columns[i]);
      const rows = base.map(r => indices.map(i => r[i]));
      let blob: Blob;
      if (format === 'CSV') blob = csv([names, ...rows]);
      else {
        const json = JSON.stringify({
          title: source.title,
          columns: names,
          rows,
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
          headers: {
            ...(await headers()),
            'Content-Type': compress ? 'application/gzip' : 'application/json',
          },
          body,
        });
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
                onClick={() => change('all')}>
                {source.all ? 'Todos los resultados' : customTitle} ·{' '}
                {source.count.toLocaleString('es-PE')}
              </button>
              {source.assets && (
                <button
                  aria-pressed={mode === 'custom'}
                  onClick={() => change('custom')}>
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
            <button onClick={() => include(source.defaults)}>
              Restablecer
            </button>
          ) : (
            <small>
              {source.columns.filter(c => columns.includes(c)).join(' · ') ||
                'Elige las columnas'}
            </small>
          )}
        </div>
        {editing && (
          <div className={s.columns}>
            {source.columns.map(name => (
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
        <button onClick={save} disabled={!count || !columns.length || busy}>
          {busy ? (
            <LoaderCircle className="animate-spin" size={16} />
          ) : (
            <Download size={16} />
          )}
          {busy ? 'Preparando…' : 'Descargar ' + format}
        </button>
      </footer>
    </dialog>
  );
}
