'use client';
import { RequestStatus } from '@/components/ui/request-status';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import {
  ArrowDown,
  CircleAlert,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  History,
  Plus,
  Search,
  Trash2,
  Undo2,
  MinusCircle,
  X,
  Pencil,
  ArrowLeftRight,
} from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { formatUbicacion } from '@/lib/ubicacion';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import { Inspection } from './inspection';
import { ClipboardCheck, FileSpreadsheet } from 'lucide-react';
import { exportRelations, readRelations } from './relations';
import { systemReference, unitLabel } from './identity';
import { Replacement, type Successor } from './replacement';
import { Unit } from './units';
import { EditSheets, describeSheet } from './edit-sheets';
import { NewSystemUnits } from './new-system-units';
import { request, parseState, type State, type Row } from './system-data';
import type { levelsFor } from '../nuevo/_form/inventory';
import s from './studio.module.css';
import e from './system-editor.module.css';

export type Asset = {
  ordinal?: number | null;
  duplicate?: boolean;
  id: string;
  code: string;
  place: string;
  model: string;
  voltage?: string;
  gas?: string;
  brand: string;
  out: boolean;
  sys: string;
  suggestion?: string;
  zone?: string;
  changes?: Record<string, unknown>;
  summary?: string[];
  technical?: Record<string, unknown>;
};
type System = { id: string; name: string };
export type Data = {
  prefix: string;
  levels: ReturnType<typeof levelsFor>;
  site: string;
  serials: { COND: number; EVA: number };
  version: string;
  others: Row[];
  units: Asset[];
  systems: System[];
  log: string[];
  next: number;
};

const path = '/admin/equipos';
const UNASSIGNED = 'Activos sin asignar';
const label = (a: Asset) => (a.out ? 'Condensador' : 'Evaporador');
const count = (list: Asset[], out: boolean) =>
  list.filter(u => u.out === out).length;
const assetCount = (n: number) => n + (n === 1 ? ' activo' : ' activos');
const totals = (list: Asset[]) =>
  [true, false]
    .map(o => {
      const n = count(list, o);
      return (
        n + ' ' + (o ? 'condensador' : 'evaporador') + (n === 1 ? '' : 'es')
      );
    })
    .join(' · ');

function selectionLabel(units: Asset[]) {
  const outside = count(units, true);
  if (outside && outside < units.length)
    return assetCount(units.length) + ' seleccionados';
  const noun = outside ? 'condensador' : 'evaporador';
  return units.length === 1
    ? '1 ' + noun + ' seleccionado'
    : units.length + ' ' + noun + 'es seleccionados';
}

function connectionWarning(units: Asset[]) {
  if (!units.length) return 'Sin activos';
  if (!count(units, true)) return 'Falta el condensador';
  if (count(units, true) > 1) return 'Deja un solo condensador';
  if (!count(units, false)) return 'Faltan evaporadores';

  return '';
}
function Pop({
  title,
  close,
  children,
  large = false,
  editorCode,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  large?: boolean;
  editorCode?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className={editorCode ? s.pop + ' ' + e.editor : s.pop}
      data-large={large}
      ref={ref}
      onCancel={e => {
        e.preventDefault();
        close();
      }}>
      <header>
        <h2>
          {title}
          {editorCode && <span>{editorCode}</span>}
        </h2>
        <button aria-label="Cerrar" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
type Site = { id: string; name: string; code: string };
function difference(before: Data, after: Data) {
  const prior = new Map(before.units.map(a => [a.id, a.sys]));
  return {
    version: before.version,
    systems: [
      ...before.systems
        .filter(x => !after.systems.some(y => y.id === x.id))
        .map(x => ({ ...x, removed: true })),
      ...after.systems.filter(
        x => !before.systems.some(y => y.id === x.id && y.name === x.name),
      ),
    ],
    units: after.units
      .filter(a => a.changes || prior.get(a.id) !== a.sys)
      .map(a =>
        a.id.startsWith('local')
          ? a
          : { id: a.id, sys: a.sys, changes: a.changes },
      ),
  };
}
function siteTitle(name: string) {
  if (name !== name.toUpperCase()) return name;
  return name.replace(/\p{L}+/gu, (word, offset) => {
    if (/^(?:[IVX]+|[A-Z])$/.test(word)) return word;
    if (offset && /^(?:DE|DEL|LA|LOS|LAS|Y|EN)$/.test(word))
      return word.toLowerCase();
    return word[0] + word.slice(1).toLocaleLowerCase('es');
  });
}

export default function Studio() {
  const { user } = useAdminSession();
  const [fromSite, setFromSite] = useState(false);
  const [sites, setSites] = useState<Site[]>([]),
    [site, select] = useState(''),
    [data, set] = useState<Data>(),
    [err, error] = useState(''),
    [attempt, retry] = useState(0);
  useEffect(() => {
    if (!user) return;
    let live = true;
    getSupabaseClient()
      .rpc('gema_vrf')
      .abortSignal(AbortSignal.timeout(30000))
      .then(({ data: rows, error: failure }) => {
        if (!live) return;
        if (failure || !rows?.length) {
          error(
            failure
              ? 'No se pudieron cargar los inmuebles.'
              : 'Sin inmuebles disponibles',
          );
          return;
        }
        const sites = rows as Site[];
        setSites(sites);
        const q = new URLSearchParams(window.location.search);
        setFromSite(q.get('origen') === 'inmueble');
        const preferred = q.get('propertyId') || '';
        if (sites.some(x => x.id === preferred)) select(preferred);
        else if (sites.length === 1) select(sites[0].id);
      });
    return () => {
      live = false;
    };
  }, [user, attempt]);
  useEffect(() => {
    if (!site) return;
    let live = true;
    request(site)
      .then(d => {
        if (live) set(d);
      })
      .catch(e => {
        if (live) error(e.message);
      });
    return () => {
      live = false;
    };
  }, [site, attempt]);
  return (
    <>
      <nav className={s.selector} aria-label="Inventario">
        <a
          href={
            fromSite && site
              ? '/admin/inmuebles/' + site
              : site
                ? path +
                  '?inmueble=' +
                  encodeURIComponent(sites.find(x => x.id === site)?.name ?? '')
                : path
          }>
          <ArrowLeft size={15} aria-hidden />{' '}
          {fromSite ? 'Activos del inmueble' : 'Activos'}
        </a>
        <span aria-hidden>/</span>
        <FilterPicker
          className={s.sitePicker}
          label="Inmueble"
          allLabel={
            sites.length ? 'Seleccionar inmueble' : 'Cargando inmuebles…'
          }
          noun="inmueble"
          required
          disabled={!sites.length}
          value={site}
          options={sites.map(x => ({
            key: x.id,
            name: siteTitle(x.name),
            category: x.code || '',
          }))}
          onChange={id => {
            if (id === site) return;
            error('');
            set(undefined);
            select(id);
            window.history.replaceState(
              null,
              '',
              path +
                '/sistemas?propertyId=' +
                id +
                (fromSite ? '&origen=inmueble' : ''),
            );
          }}
        />
      </nav>
      {err ? (
        <div className={s.root}>
          <div className={s.notice} role="alert">
            {err}
            <button
              onClick={() => {
                error('');
                retry(n => n + 1);
              }}>
              Reintentar
            </button>
          </div>
        </div>
      ) : !site ? (
        <div className={s.root}>
          <h1>Sistemas VRV/VRF</h1>
          <p className={s.empty}>
            {sites.length ? (
              'Selecciona un inmueble para gestionar sus sistemas.'
            ) : (
              <RequestStatus>Cargando inmuebles…</RequestStatus>
            )}
          </p>
        </div>
      ) : !data ? (
        <RequestStatus className={s.empty}>Cargando sistemas…</RequestStatus>
      ) : (
        <Board
          key={site}
          data={data}
          admin={user?.role === 'SUPERADMIN'}
          edit={user?.role === 'SUPERADMIN' || user?.role === 'SUPERVISOR'}
          refreshData={next =>
            set(current => (current?.site === next.site ? next : current))
          }
          save={async next => {
            set(await request(site, difference(data, next)));
          }}
        />
      )}
    </>
  );
}
function Board({
  refreshData,
  data,
  save,
  admin,
  edit,
}: {
  data: Data;
  save: (d: Data) => Promise<void>;
  refreshData: (d: Data) => void;
  admin: boolean;
  edit: boolean;
}) {
  const { units, systems, log } = data;
  const sysCode = (id: string) => systemReference(data.prefix, id);
  const [editorError, setEditorError] = useState('');
  const [busy, setBusy] = useState(false),
    [failure, fail] = useState('');
  const pending = useRef(false);
  const [preview, show] = useState<Awaited<ReturnType<typeof readRelations>>>();
  const [issue, report] = useState(''),
    [reading, read] = useState(false);
  const args = new URLSearchParams(window.location.search);
  const target = units.find(a => a.id === args.get('unidad'));
  const [panel, open] = useState(() => {
      const focus = args.get('sistema');
      if (
        edit &&
        args.get('editar') === '1' &&
        systems.some(x => x.id === focus)
      )
        return 'edit' + focus;
      const n =
        args.get('checklist') === 'unidad'
          ? target?.sys
          : args.get('checklist');
      return n ? 'check' + n : '';
    }),
    [q, search] = useState(''),
    [chosen, pick] = useState<string[]>([]),
    [notice, tell] = useState(
      args.get('unidad') && !target?.sys
        ? target
          ? target.code + ' aún no pertenece a un sistema.'
          : 'La unidad no está disponible. Revisa el tipo y el estado del activo.'
        : '',
    );
  const title = (id: string) => sysCode(id) || 'Sin asignar';
  const all = (id: string) => units.filter(a => a.sys === id);
  const free = all('');
  const sheet =
    args.get('ficha') === '1'
      ? systems.find(x => x.id === args.get('sistema'))
      : undefined;
  const shownUnits = sheet ? all(sheet.id) : units;
  const replacing = units.find(a => a.sys && panel === 'replace' + a.id);
  const detached = units.find(a => panel === 'detach' + a.id);
  const checking = systems.find(x => panel === 'check' + x.id);
  const editing = edit ? systems.find(x => panel === 'edit' + x.id) : undefined;
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('editar')) return;
    url.searchParams.delete('editar');
    window.history.replaceState(window.history.state, '', url);
  }, []);
  const removing = systems.find(x => panel === 'delete' + x.id);
  const visible = units.filter(a =>
    [
      a.code,
      a.model,
      a.place,
      unitLabel(a),
      a.sys ? title(a.sys) : UNASSIGNED,
      sysCode(a.sys),
    ]
      .join(' ')
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  const finish = async (msg: string, next: Data) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    fail('');
    setEditorError('');
    try {
      await save(next);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'No se pudo guardar.';
      if (editing || panel === 'new') {
        setEditorError(message);
        return;
      }
      open('');
      fail(message);
      return;
    } finally {
      pending.current = false;
      setBusy(false);
    }

    tell(msg);
    pick([]);
    inspect('');
    fold([]);
    search('');
    open('');
  };
  const move = (id: string, ids: string[]) => {
    const changed = units.filter(a => ids.includes(a.id) && a.sys !== id);
    if (!changed.length) {
      open('');
      return;
    }
    finish(
      changed.map(a => a.code + ' (' + title(a.sys) + ')').join(', ') +
        ' → ' +
        title(id),
      {
        ...data,
        units: units.map(a => (ids.includes(a.id) ? { ...a, sys: id } : a)),
      },
    );
  };
  const actions = (x: System) => (
    <div className={s.actions}>
      <button
        disabled={!all(x.id).length}
        onClick={() => {
          focusOn(all(x.id).find(a => a.id === inspected)?.id || '');
          open('check' + x.id);
        }}>
        <ClipboardCheck size={15} /> Ver checklist
      </button>
      {edit && (
        <button onClick={() => open('edit' + x.id)}>
          <Pencil size={14} />
          Editar
        </button>
      )}
      {admin && (
        <button
          className={s.dangerIcon}
          aria-label={'Eliminar ' + sysCode(x.id)}
          onClick={() => open('delete' + x.id)}>
          <Trash2 size={15} />
        </button>
      )}
    </div>
  );
  const [collapsed, fold] = useState<string[]>(() => {
    const focus = target?.sys || args.get('sistema') || args.get('checklist');
    return focus && systems.some(x => x.id === focus)
      ? systems.filter(x => x.id !== focus).map(x => x.id)
      : [];
  });
  const [inspected, inspect] = useState(target?.id || '');
  const [priority, prioritize] = useState(
    target?.sys || args.get('sistema') || args.get('checklist') || '',
  );
  const [focusUnit, focusOn] = useState(target?.id || '');
  const focusSystem = (d: Data, unit: Asset) => {
    refreshData(d);
    prioritize(unit.sys);
    fold(d.systems.filter(x => x.id !== unit.sys).map(x => x.id));
    inspect(unit.id);
    focusOn(unit.id);
    search('');
    pick([]);
    window.history.replaceState(
      null,
      '',
      path + '/sistemas?propertyId=' + d.site + '&unidad=' + unit.id,
    );
  };
  async function replaceUnit(asset: Asset, next: Successor) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    fail('');
    try {
      const { data: result, error } = await getSupabaseClient().rpc(
        'gema_vrf_replace',
        {
          p: data.site,
          old_unit: asset.id,
          replacement: next,
          expected: data.version,
        },
      );
      if (error) throw Error(error.message);
      const d = parseState(data.site, result as State);
      const successor = d.units.find(
        a =>
          a.id === next.id ||
          (next.id === 'new' && !units.some(old => old.id === a.id)),
      );
      if (successor) focusSystem(d, successor);
      else refreshData(d);
      tell(asset.code + ' reemplazado por ' + successor?.code);
    } catch (e) {
      fail(
        e instanceof Error ? e.message : 'No se pudo realizar el reemplazo.',
      );
    } finally {
      pending.current = false;
      setBusy(false);
      open('');
    }
  }
  const freeHeading = useRef<HTMLButtonElement>(null);
  function showUnassigned() {
    search('');
    fold(previous => previous.filter(id => id !== ''));
    requestAnimationFrame(() => {
      freeHeading.current?.focus({ preventScroll: true });
      freeHeading.current?.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
    });
  }
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!inspected || panel) return;
    const el = detailRef.current;
    if (el)
      el.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
  }, [inspected, panel]);
  const [logFilter, filterLog] = useState('');
  const [limit, more] = useState(50);
  const events = log.filter(l =>
    l.toLowerCase().includes(logFilter.trim().toLowerCase()),
  );
  const selected = units.filter(a => chosen.includes(a.id));
  // Al volver de otra pestaña, no sustituir una selección o un formulario en curso.
  useEffect(() => {
    if (busy || panel || chosen.length) return;
    let live = true;
    async function resume() {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await request(data.site);
        if (live && next.version !== data.version) refreshData(next);
      } catch {
        if (live) fail('No se pudieron comprobar los cambios del inmueble.');
      }
    }
    document.addEventListener('visibilitychange', resume);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', resume);
    };
  }, [busy, panel, chosen.length, data.site, data.version, refreshData]);
  const toggle = (group: Asset[]) => {
    const ids = group.map(a => a.id);
    pick(
      ids.some(id => chosen.includes(id))
        ? chosen.filter(id => !ids.includes(id))
        : [...chosen, ...ids],
    );
  };
  function checkbox(group: Asset[], name: string) {
    const n = group.filter(a => chosen.includes(a.id)).length;
    return edit && group.length > 0 ? (
      <input
        type="checkbox"
        aria-label={name}
        ref={el => {
          if (el) el.indeterminate = n > 0 && n < group.length;
        }}
        checked={n === group.length}
        onChange={() => toggle(group)}
      />
    ) : null;
  }
  function tile(a: Asset) {
    return (
      <div
        key={a.id}
        className={s.tile}
        title={a.sys ? 'Sistema · ' + sysCode(a.sys) : a.code}
        data-out={a.out}
        data-selected={chosen.includes(a.id)}
        data-focus={inspected === a.id}>
        {checkbox([a], 'Seleccionar ' + a.code)}
        <button
          aria-expanded={inspected === a.id}
          onClick={() => inspect(inspected === a.id ? '' : a.id)}>
          <Unit outside={a.out} />
          <span>
            <b>{a.code}</b>
            <small>{[unitLabel(a), a.place].filter(Boolean).join(' · ')}</small>
          </span>
        </button>
      </div>
    );
  }
  function diagram(x: System) {
    const group = x.id ? all(x.id) : visible.filter(a => !a.sys),
      outside = group.filter(a => a.out),
      inside = group.filter(a => !a.out);
    if (!x.id && !group.length) return null;
    const heading = sysCode(x.id) || x.name;
    const warning = x.id && connectionWarning(group);
    const asset = group.find(a => a.id === inspected);
    const closed = collapsed.includes(x.id);
    if (
      !group.some(a => visible.includes(a)) &&
      q.trim() &&
      !heading.toLowerCase().includes(q.trim().toLowerCase()) &&
      !x.name.toLowerCase().includes(q.trim().toLowerCase())
    )
      return null;
    return (
      <section key={x.id} className={s.card}>
        <header>
          <div className={s.systitle}>
            {checkbox(group, 'Seleccionar ' + heading)}
            <h2>
              <button
                ref={x.id ? undefined : freeHeading}
                title={x.id ? x.name : undefined}
                aria-expanded={!closed}
                onClick={() =>
                  fold(
                    closed
                      ? collapsed.filter(k => k !== x.id)
                      : [...collapsed, x.id],
                  )
                }>
                <ChevronRight size={16} aria-hidden />
                {heading}
                {!x.id && <span className={s.freeCount}>({group.length})</span>}
              </button>
            </h2>
            {warning && (
              <span className={s.systemWarning}>
                <CircleAlert size={15} aria-hidden />
                {warning}
              </span>
            )}
          </div>
          {x.id && actions(x)}
        </header>
        {!closed && (
          <>
            {!x.id ? (
              <div className={s.unassignedRows}>
                {group.map(a => (
                  <div key={a.id} className={s.unassignedRow}>
                    {tile(a)}
                    {edit && !chosen.length && (
                      <button
                        className={s.assignUnit}
                        onClick={() => {
                          pick([a.id]);
                          open('assign');
                        }}>
                        Asignar a sistema <ArrowRight size={14} aria-hidden />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className={s.network} data-linked={!warning}>
                {[outside, inside].map((items, i) => (
                  <div key={i} className={s.bank}>
                    <div className={s.caption}>
                      {checkbox(
                        items,
                        'Seleccionar ' +
                          (i ? 'evaporadores' : 'condensadores') +
                          ' de ' +
                          heading,
                      )}
                      {i ? 'Evaporadores' : 'Condensadores'}{' '}
                      <span>{items.length}</span>
                    </div>
                    <div className={s.cells}>
                      {items.map(tile)}
                      {!items.length && <small>Sin unidades</small>}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {asset && (
              <div ref={detailRef} className={s.inspector} key={asset.id}>
                <header>
                  <b>
                    {unitLabel(asset)} · {asset.code}
                    {asset.sys && <small>Sistema · {sysCode(asset.sys)}</small>}
                  </b>
                  <button
                    onClick={() => inspect('')}
                    aria-label="Cerrar detalle">
                    <X size={16} />
                  </button>
                </header>
                <dl>
                  {Object.entries({
                    Ubicación: asset.place,
                    Marca: asset.brand,
                    Modelo: asset.model,
                    Voltaje: asset.voltage,
                    Refrigerante: asset.gas,
                  }).map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v || '—'}</dd>
                    </div>
                  ))}
                </dl>
                <div className={s.actions}>
                  {!asset.id.startsWith('local') && (
                    <a href={path + '/' + asset.id}>
                      Ver ficha del activo <ArrowUpRight size={14} />
                    </a>
                  )}
                  {asset.sys && (
                    <button
                      onClick={() => {
                        focusOn(asset.id);
                        open('check' + asset.sys);
                      }}>
                      <ClipboardCheck size={14} />
                      Ver checklist
                    </button>
                  )}
                  {admin && asset.sys && !chosen.length && (
                    <button onClick={() => open('replace' + asset.id)}>
                      <ArrowLeftRight size={14} />
                      Reemplazar
                    </button>
                  )}
                  {edit && asset.sys && !chosen.length && (
                    <button onClick={() => open('detach' + asset.id)}>
                      Desvincular
                    </button>
                  )}
                  {edit && asset.sys && !chosen.length && (
                    <button
                      onClick={() => {
                        pick([asset.id]);
                        open('assign');
                      }}>
                      Asignar a sistema
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </section>
    );
  }
  return (
    <main className={s.root}>
      <div role="status" className={s.saving} hidden={!busy}>
        {busy && <RequestStatus>Guardando cambios…</RequestStatus>}
      </div>
      {failure && (
        <div role="alert" className={s.notice}>
          {failure}
          {(failure.includes('Actualiza') ||
            failure.includes('comprobar los cambios')) && (
            <button
              onClick={async () => {
                try {
                  const next = await request(data.site);
                  refreshData(next);
                  pick([]);
                  fail('');
                } catch {
                  fail('No se pudieron comprobar los cambios del inmueble.');
                }
              }}>
              Recargar datos
            </button>
          )}
          <button onClick={() => fail('')}>Cerrar</button>
        </div>
      )}
      <header className={s.head}>
        <h1>
          {sheet ? (
            'Ficha del sistema'
          ) : (
            <>
              Sistemas VRV/VRF{' '}
              <span className={s.totalSystems}>({systems.length})</span>
            </>
          )}
        </h1>
        <div className={s.actions}>
          {sheet ? (
            <button
              type="button"
              onClick={() =>
                window.location.assign(
                  path +
                    '/sistemas?propertyId=' +
                    data.site +
                    '&sistema=' +
                    sheet.id,
                )
              }>
              Ver todos los sistemas <ChevronRight size={15} />
            </button>
          ) : (
            <>
              <button
                onClick={() => {
                  show(undefined);
                  report('');
                  open('excel');
                }}>
                <FileSpreadsheet size={16} />
                Excel
              </button>
              <button onClick={() => open('log')}>
                <History size={16} />
                Historial
              </button>
              {edit && (
                <button className={s.primary} onClick={() => open('new')}>
                  <Plus size={17} />
                  Nuevo sistema
                </button>
              )}
            </>
          )}
        </div>
      </header>
      <div className={s.tools} data-selecting={!!selected.length}>
        {selected.length ? (
          <div
            className={s.selection}
            role="group"
            aria-label="Acciones de selección">
            <button
              className={s.clear}
              aria-label="Quitar selección"
              title="Quitar selección"
              onClick={() => pick([])}>
              <X size={15} aria-hidden />
            </button>
            <b role="status" title={totals(selected)}>
              {selectionLabel(selected)}
            </b>
            <button className={s.assign} onClick={() => open('assign')}>
              Asignar a sistema <ArrowRight size={14} aria-hidden />
            </button>
          </div>
        ) : (
          <div className={s.stats}>
            {[true, false].map(outside => {
              const n = count(shownUnits, outside);
              return (
                <span key={String(outside)}>
                  <Unit outside={outside} />
                  <b>{n}</b> {outside ? 'condensador' : 'evaporador'}
                  {n !== 1 && 'es'}
                </span>
              );
            })}
          </div>
        )}
        {!sheet && !selected.length && free.length > 0 && (
          <button className={s.unassignedLink} onClick={showUnassigned}>
            Sin asignar <b>{free.length}</b>
            <ArrowDown size={14} aria-hidden />
          </button>
        )}
        {!sheet && (
          <label className={s.search}>
            <Search size={16} />
            <input
              type="search"
              aria-label="Buscar sistema, código o modelo"
              placeholder="Sistema, código o modelo"
              value={q}
              onChange={e => {
                search(e.target.value);
                fold([]);
              }}
            />
          </label>
        )}
      </div>
      {notice && (
        <div className={s.notice} role="status">
          <Check size={16} />
          {notice.length > 100 ? 'Cambios guardados en el historial.' : notice}
          <button onClick={() => tell('')} aria-label="Ocultar aviso">
            <X size={14} />
          </button>
        </div>
      )}
      {!units.length && !systems.length && (
        <p className={s.empty}>
          No hay condensadores ni evaporadores. Puedes crearlos desde Nuevo
          sistema.
        </p>
      )}
      {!sheet &&
        units
          .filter(a => a.suggestion && !a.sys)
          .map(a => (
            <div className={s.notice} key={a.id}>
              {a.code} · Reemplazo sin asignar{' '}
              {edit && (
                <button onClick={() => move(a.suggestion!, [a.id])}>
                  Incorporar a {title(a.suggestion!)}
                </button>
              )}
            </div>
          ))}
      {sheet
        ? diagram(sheet)
        : [...systems]
            .sort(
              (a, b) => Number(b.id === priority) - Number(a.id === priority),
            )
            .map(diagram)}
      {!sheet && !!free.length && diagram({ id: '', name: UNASSIGNED })}
      {!sheet && !!data.others.length && (
        <details className={s.details}>
          <summary>
            <ChevronRight size={15} aria-hidden />
            Otros activos VRV · {data.others.length}
          </summary>
          {data.others.map(a => (
            <div className={s.line} key={a.id}>
              <a href={path + '/' + a.id}>
                {a.code} <ArrowUpRight size={14} />
              </a>
              <span>
                {a.kind === 'torre_vrf'
                  ? 'Torre VRF'
                  : a.kind === 'placa'
                    ? 'Placa'
                    : 'Revisar tipo en la ficha'}
              </span>
              <span>
                {a.id.startsWith('local') ? formatUbicacion(a.place) : a.place}
              </span>
            </div>
          ))}
        </details>
      )}
      {!visible.length && !!q.trim() && (
        <div className={s.empty}>Sin resultados</div>
      )}
      {(editing || panel === 'new') && (
        <Editor
          data={data}
          existing={editing}
          initial={chosen}
          saving={busy}
          saveError={editorError}
          close={() => {
            if (!busy) {
              setEditorError('');
              open('');
            }
          }}
          remove={
            editing && admin
              ? () => {
                  setEditorError('');
                  open('delete' + editing.id);
                }
              : undefined
          }
          done={(next, x) => {
            finish(
              (editing ? 'Sistema actualizado' : 'Sistema creado') +
                ' · ' +
                sysCode(x.id) +
                ' · ' +
                totals(next.units.filter(a => a.sys === x.id)),
              next,
            );
          }}
        />
      )}
      {panel === 'assign' && (
        <Pop
          title={
            'Asignar ' +
            chosen.length +
            (chosen.length === 1 ? ' activo' : ' activos')
          }
          close={() => open('')}>
          <div className={s.body}>
            {count(selected, true) > 1 && (
              <p role="status">
                Elige un solo condensador para asignar a un sistema.
              </p>
            )}
            {systems.map(x => (
              <button
                key={x.id}
                className={s.tab}
                disabled={
                  selected.every(u => u.sys === x.id) ||
                  (selected.some(u => u.out && u.sys !== x.id) &&
                    (count(selected, true) > 1 || all(x.id).some(u => u.out)))
                }
                onClick={() => move(x.id, chosen)}>
                {sysCode(x.id)}
                <small>
                  {selected.some(u => u.out && u.sys !== x.id) &&
                  all(x.id).some(u => u.out)
                    ? 'Ya tiene condensador'
                    : assetCount(all(x.id).length)}
                </small>
                <ChevronRight size={16} />
              </button>
            ))}
            <button
              className={s.tab}
              disabled={count(selected, true) > 1}
              onClick={() => open('new')}>
              <Plus size={15} /> Crear sistema con la selección
            </button>
            <button
              disabled={!selected.some(a => a.sys)}
              className={s.tab}
              onClick={() => move('', chosen)}>
              Dejar sin asignar
            </button>
          </div>
        </Pop>
      )}
      {detached && (
        <Pop title={'Desvincular ' + detached.code} close={() => open('')}>
          <div className={s.body}>
            El activo saldrá de {title(detached.sys)} y conservará su ficha, QR
            e historial.
          </div>
          <footer>
            <button onClick={() => open('')}>Cancelar</button>
            <button
              disabled={busy}
              className={s.primary}
              onClick={() => move('', [detached.id])}>
              Desvincular
            </button>
          </footer>
        </Pop>
      )}
      {admin && replacing && (
        <Pop
          title="Reemplazar unidad"
          close={() => {
            if (!busy) open('');
          }}>
          <Replacement
            asset={replacing}
            data={data}
            busy={busy}
            close={() => open('')}
            submit={next => replaceUnit(replacing, next)}
          />
        </Pop>
      )}
      {checking && (
        <Pop
          large
          title={'Checklist · ' + sysCode(checking.id)}
          close={() => open('')}>
          <Inspection
            code={sysCode(checking.id)}
            settings={
              args.get('configurar') === '1' &&
              args.get('checklist') === checking.id
            }
            focusUnit={focusUnit}
            configure={() => open('edit' + checking.id)}
            site={data.site}
            num={Number(checking.id)}
            admin={admin}
          />
        </Pop>
      )}
      {panel === 'excel' && (
        <Pop title="Relaciones en Excel" close={() => open('')}>
          <div className={s.body}>
            <button
              className={s.primary}
              disabled={!units.length}
              onClick={() =>
                exportRelations(data).catch(() =>
                  report('No se pudo descargar el archivo.'),
                )
              }>
              Descargar relaciones
            </button>
            {edit && (
              <>
                <p>
                  En Sistema, escribe el código de destino o deja la celda vacía
                  para desvincular. Para crear un sistema, usa el mismo texto
                  nuevo en sus filas. Verás el código antes de guardar. Las
                  filas omitidas se conservan.
                </p>
                <input
                  type="file"
                  accept=".xlsx"
                  aria-label="Importar relaciones"
                  disabled={reading}
                  onChange={async e => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    e.currentTarget.value = '';
                    read(true);
                    report('');
                    show(undefined);
                    try {
                      show(await readRelations(data, file));
                    } catch (err) {
                      report(
                        err instanceof Error ? err.message : 'Archivo inválido',
                      );
                    } finally {
                      read(false);
                    }
                  }}
                />
                {preview && (
                  <>
                    <h3>
                      {preview.changes.length === 1
                        ? '1 cambio'
                        : preview.changes.length + ' cambios'}
                      {preview.next.next > data.next &&
                        (preview.next.next - data.next === 1
                          ? ' · 1 sistema nuevo'
                          : ' · ' +
                            (preview.next.next - data.next) +
                            ' sistemas nuevos')}
                    </h3>
                    {preview.changes.map(c => (
                      <p key={c}>{c}</p>
                    ))}
                  </>
                )}
              </>
            )}
            {issue && <p role="alert">{issue}</p>}
          </div>
          <footer>
            <button onClick={() => open('')}>Cerrar</button>
            {preview && (
              <button
                className={s.primary}
                disabled={busy}
                onClick={() => finish('Relaciones actualizadas', preview.next)}>
                Aplicar cambios
              </button>
            )}
          </footer>
        </Pop>
      )}
      {panel === 'log' && (
        <Pop large title="Historial de sistemas" close={() => open('')}>
          <div className={s.body}>
            {!log.length && <p>Aún no hay movimientos.</p>}
            {log.length > 0 && (
              <label className={s.search}>
                <Search size={16} />
                <input
                  type="search"
                  placeholder="Buscar activo, sistema o responsable"
                  value={logFilter}
                  onChange={e => {
                    filterLog(e.target.value);
                    more(50);
                  }}
                />
              </label>
            )}
            <ol className={s.timeline}>
              {events.slice(0, limit).map((line, i) => {
                const [stamp, author, ...parts] = line.split(' · ');
                return (
                  <li key={i}>
                    <time>{stamp}</time>
                    <div>
                      <strong>{parts.join(' · ') || line}</strong>
                      <small>{author}</small>
                    </div>
                  </li>
                );
              })}
            </ol>
            {events.length > limit && (
              <button onClick={() => more(limit + 50)}>Mostrar más</button>
            )}
            {events.length === 0 && !!log.length && <p>Sin coincidencias</p>}
          </div>
        </Pop>
      )}
      {removing && (
        <Pop title={'Eliminar ' + sysCode(removing.id)} close={() => open('')}>
          <div className={s.body}>
            Los activos quedarán sin asignar y conservarán su ficha y su QR.
          </div>
          <footer>
            <button onClick={() => open('')}>Cancelar</button>
            <button
              className={s.dangerAction}
              disabled={busy}
              onClick={() =>
                finish('Sistema eliminado · ' + sysCode(removing.id), {
                  ...data,
                  systems: systems.filter(x => x !== removing),
                  units: units.map(a =>
                    a.sys === removing.id ? { ...a, sys: '' } : a,
                  ),
                })
              }>
              Eliminar sistema
            </button>
          </footer>
        </Pop>
      )}
    </main>
  );
}
function Editor({
  saving,
  saveError,
  initial,
  data,
  existing,
  close,
  done,
  remove,
}: {
  data: Data;
  initial: string[];
  saving: boolean;
  saveError: string;
  existing?: System;
  close: () => void;
  done: (d: Data, x: System) => void;
  remove?: () => void;
}) {
  const id = existing?.id || String(data.next);
  const code = systemReference(data.prefix, id);
  const original = data.units.filter(a => a.sys === id);
  const [selected, set] = useState(() =>
    existing ? original.map(a => a.id) : initial,
  );
  const [edits, put] = useState<Record<string, Asset>>({});
  const [targets, openSheets] = useState<Asset[]>([]);
  const [picked, pick] = useState<string[]>([]);
  const edited = Object.values(edits);
  const [extra, add] = useState<Asset[]>([]);
  const [filter, search] = useState('');
  const [query, find] = useState('');
  const [discard, confirmDiscard] = useState(false);
  const [history, setHistory] = useState<
    { ids: string[]; drafts: Asset[]; edits: Record<string, Asset> }[]
  >([]);
  const systemCode = (key: string) => systemReference(data.prefix, key);
  const [adding, setAdding] = useState(false);
  const [review, setReview] = useState(false);
  const [showError, setShowError] = useState(false);
  const selectedIds = new Set(selected);
  const list = [
    ...data.units.filter(a => selectedIds.has(a.id)).map(a => edits[a.id] ?? a),
    ...extra,
  ];
  const unlinked = data.units.filter(
    a => a.sys === id && !selectedIds.has(a.id),
  );
  const linked = list.filter(a => a.sys !== id);
  const modified =
    !existing || edited.length + linked.length + unlinked.length > 0;
  const error =
    count(list, true) > 1
      ? 'Cada sistema admite un solo condensador.'
      : !existing &&
          data.systems.some(x => x.name.toLowerCase() === code.toLowerCase())
        ? 'Ya existe un sistema con este nombre.'
        : '';
  const valid =
    modified &&
    !error &&
    list.length > 0 &&
    edited.length + linked.length + unlinked.length <= 500;
  const warning = connectionWarning(list);
  const max = 100 - extra.length;
  const term = filter.toLocaleLowerCase().trim();
  const sources = new Map<string, Asset[]>();
  const sourceLabel = (key: string) =>
    key === id
      ? 'Retirados del sistema'
      : key
        ? systemCode(key)
        : 'Sin asignar';
  const names = new Map(data.systems.map(x => [x.id, x.name]));
  for (const a of data.units) {
    if (selectedIds.has(a.id)) continue;
    const origin = sourceLabel(a.sys);
    if (
      term &&
      ![a.code, a.model, a.brand, a.place, label(a), origin, names.get(a.sys)]
        .join(' ')
        .toLocaleLowerCase()
        .includes(term)
    )
      continue;
    const group = sources.get(a.sys) ?? [];
    group.push(a);
    sources.set(a.sys, group);
  }
  const origins = [
    '',
    id,
    ...data.systems.filter(x => x.id !== id).map(x => x.id),
  ].filter(key => sources.has(key));
  const describe = (a: Asset) =>
    a.id.startsWith('local-')
      ? [formatUbicacion(a.place), a.zone].filter(Boolean).join(' · ')
      : a.place;
  const inSystem = query.trim().toLocaleLowerCase();
  const matches = list.filter(
    a =>
      !inSystem ||
      [a.code, describe(a), a.model, a.brand, label(a)]
        .join(' ')
        .toLocaleLowerCase()
        .includes(inSystem),
  );
  function changeUnits(ids: string[], drafts = extra, nextEdits = edits) {
    if (existing) {
      setHistory([
        ...(modified ? history.slice(-49) : []),
        { ids: selected, drafts: extra, edits },
      ]);
      confirmDiscard(false);
    }
    set(ids);
    add(drafts);
    pick([]);
    put(
      Object.fromEntries(
        Object.entries(nextEdits).filter(([key]) => ids.includes(key)),
      ),
    );
  }
  function include(group: Asset[]) {
    find('');
    changeUnits([...selected, ...group.map(a => a.id)]);
  }
  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory(history.slice(0, -1));
    set(previous.ids);
    add(previous.drafts);
    put(previous.edits);
    pick([]);
    find('');
  }
  function requestClose() {
    if (saving) return;
    if (existing && modified) confirmDiscard(!discard);
    else close();
  }
  function removeUnits(group: Asset[]) {
    const ids = new Set(group.map(a => a.id));
    changeUnits(
      selected.filter(key => !ids.has(key)),
      extra.filter(a => !ids.has(a.id)),
    );
  }
  function saveSystem() {
    if (!valid) return;
    const system = existing ?? { id, name: code };
    done(
      {
        ...data,
        next: existing ? data.next : data.next + 1,
        systems: existing ? data.systems : [...data.systems, system],
        units: data.units
          .map(a => ({
            ...(edits[a.id] ?? a),
            sys: selectedIds.has(a.id) ? id : a.sys === id ? '' : a.sys,
          }))
          .concat(extra.map(a => ({ ...a, sys: id }))),
      },
      system,
    );
  }
  function inventoryGroup(key: string) {
    const group = sources.get(key)!;
    const other = !!key && key !== id;
    const source = sourceLabel(key);
    return (
      <details
        key={key + (term ? '-search' : '')}
        className={e.origin}
        open={!other || !!term || undefined}>
        <summary>
          <ChevronRight size={15} aria-hidden />
          {source} <span>{assetCount(group.length)}</span>
        </summary>
        {[true, false].map(outside => {
          const items = group.filter(a => a.out === outside);
          if (!items.length) return null;
          return (
            <div key={String(outside)}>
              {items.length > 1 && (
                <div className={e.bulk}>
                  {outside ? 'Condensadores' : 'Evaporadores'}
                  {!outside && (
                    <button onClick={() => include(items)}>
                      <Plus size={13} aria-hidden />
                      Añadir {items.length}
                    </button>
                  )}
                </div>
              )}
              {items.map(a => (
                <button
                  key={a.id}
                  className={e.candidate}
                  disabled={outside && list.some(u => u.out)}
                  title={
                    outside && list.some(u => u.out)
                      ? 'Quita el condensador actual para añadir otro'
                      : undefined
                  }
                  aria-label={'Añadir ' + a.code + ' · ' + source}
                  onClick={() => include([a])}>
                  <Unit outside={a.out} />
                  <span>
                    <b>{a.code}</b>
                    <small>
                      {[a.place, a.model].filter(Boolean).join(' · ')}
                    </small>
                  </span>
                  <Plus size={16} aria-hidden />
                </button>
              ))}
            </div>
          );
        })}
      </details>
    );
  }
  function selectedGroup(outside: boolean) {
    const items = matches.filter(a => a.out === outside);
    if (inSystem && !items.length) return null;
    const locations = new Map<string, Asset[]>();
    for (const a of items) {
      const key = describe(a) || 'Sin ubicación';
      const group = locations.get(key) ?? [];
      group.push(a);
      locations.set(key, group);
    }
    const noun = outside ? 'Condensadores' : 'Evaporadores';
    const rows = Array.from(locations);
    const canEditSheet = (a: Asset) =>
      a.id.startsWith('local-') || (!!existing && a.sys === id);
    const available = items.filter(canEditSheet);
    const chosen = available.filter(a => picked.includes(a.id));
    if (existing)
      rows.sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true }));
    return (
      <section
        key={noun}
        className={e.group}
        data-zones={Array.from(locations.keys()).some(key => key.length > 11)}>
        <h3>
          <Unit outside={outside} />
          {noun}{' '}
          <span>
            {items.length}
            {inSystem && ' de ' + count(list, outside)}
          </span>
          {items.length > 1 && (
            <button
              onClick={() => removeUnits(items)}
              aria-label={
                inSystem
                  ? 'Quitar ' +
                    items.length +
                    ' ' +
                    noun.toLowerCase() +
                    ' visibles'
                  : 'Quitar todos los ' + noun.toLowerCase()
              }>
              <MinusCircle size={14} aria-hidden />
              {inSystem
                ? 'Quitar ' + items.length + ' visibles'
                : 'Quitar todos'}
            </button>
          )}
        </h3>
        {!outside && available.length > 1 && (
          <div className={e.chooseSheets}>
            <label>
              <input
                type="checkbox"
                checked={chosen.length === available.length}
                ref={el => {
                  if (el)
                    el.indeterminate =
                      chosen.length > 0 && chosen.length < available.length;
                }}
                onChange={() =>
                  pick(chosen.length ? [] : available.map(a => a.id))
                }
              />
              {chosen.length
                ? chosen.length === 1
                  ? '1 seleccionado'
                  : chosen.length + ' seleccionados'
                : 'Seleccionar todos'}
            </label>
            <button
              type="button"
              disabled={!chosen.length}
              onClick={() => openSheets(chosen)}>
              <Pencil size={13} />{' '}
              {chosen.length === 1 ? 'Editar ficha' : 'Editar fichas'}
            </button>
          </div>
        )}
        {rows.map(([location, assets]) => (
          <div key={location} className={e.location}>
            <small>{location}</small>
            <div>
              {assets.map(a =>
                canEditSheet(a) ? (
                  <div
                    key={a.id}
                    className={e.sheetChip}
                    data-active={picked.includes(a.id)}
                    data-edited={!!a.changes || a.id.startsWith('local-')}>
                    {!outside && available.length > 1 && (
                      <input
                        type="checkbox"
                        aria-label={'Seleccionar ' + a.code}
                        checked={picked.includes(a.id)}
                        onChange={ev =>
                          pick(
                            ev.target.checked
                              ? [...picked, a.id]
                              : picked.filter(k => k !== a.id),
                          )
                        }
                      />
                    )}
                    <button
                      title={'Editar ficha de ' + a.code}
                      aria-label={'Editar ficha de ' + a.code}
                      onClick={() => openSheets([a])}>
                      {a.code.startsWith(data.prefix + '-VRV-')
                        ? a.code.slice(data.prefix.length + 5)
                        : a.code}
                      {a.changes ? <Check size={13} /> : <Pencil size={12} />}
                    </button>
                    <button
                      title={'Quitar ' + a.code}
                      aria-label={'Quitar ' + a.code}
                      onClick={() => removeUnits([a])}>
                      <X size={13} />
                    </button>
                  </div>
                ) : (
                  <button
                    key={a.id}
                    aria-label={'Quitar ' + a.code}
                    data-changed={a.sys !== id}
                    title={
                      a.code +
                      (a.sys && a.sys !== id
                        ? ' · Desde ' + systemCode(a.sys)
                        : a.id.startsWith('local-')
                          ? ' · Nuevo'
                          : '')
                    }
                    onClick={() => removeUnits([a])}>
                    {a.code.startsWith(data.prefix + '-VRV-')
                      ? a.code.slice(data.prefix.length + 5)
                      : a.code}
                    <X size={13} aria-hidden />
                  </button>
                ),
              )}
            </div>
          </div>
        ))}
      </section>
    );
  }
  const assignedFromInventory = linked.filter(
    a => !a.sys && !a.id.startsWith('local-'),
  );
  const changes = [
    { title: 'Fichas editadas', rows: edited },
    {
      title: extra.length === 1 ? 'Nuevo activo' : 'Nuevos activos',
      rows: extra,
    },
    {
      title:
        assignedFromInventory.length === 1 ? 'Se incorpora' : 'Se incorporan',
      rows: assignedFromInventory,
    },
    {
      title: 'Traslados',
      rows: linked.filter(a => a.sys),
    },
    {
      title: unlinked.length === 1 ? 'Queda sin asignar' : 'Quedan sin asignar',
      rows: unlinked,
    },
  ];
  const affected = review
    ? Array.from(new Set(linked.map(a => a.sys).filter(Boolean)), source => {
        const before = data.units.filter(a => a.sys === source);
        const after = before.filter(a => !selectedIds.has(a.id));
        const warning = connectionWarning(after);
        return {
          source,
          warning:
            !warning || warning === connectionWarning(before)
              ? ''
              : !after.length
                ? 'Quedará sin activos'
                : count(after, true)
                  ? 'Quedará sin evaporadores'
                  : 'Quedará sin condensador',
        };
      }).filter(item => item.warning)
    : [];
  if (targets.length)
    return (
      <Pop
        large
        editorCode={code}
        title={
          targets.length === 1
            ? targets[0].code
            : 'Editar ' + targets.length + ' evaporadores'
        }
        close={() => openSheets([])}>
        <EditSheets
          data={data}
          targets={targets}
          back={() => openSheets([])}
          apply={updates => {
            const next = { ...edits };
            const drafts = new Map(extra.map(a => [a.id, a]));
            for (const a of updates) {
              if (drafts.has(a.id)) {
                drafts.set(a.id, a);
                continue;
              }
              if (a.changes) next[a.id] = a;
              else delete next[a.id];
            }
            changeUnits(selected, Array.from(drafts.values()), next);
            openSheets([]);
          }}
        />
      </Pop>
    );
  if (adding)
    return (
      <Pop
        title="Nuevos activos"
        editorCode={code}
        large
        close={() => setAdding(false)}>
        <NewSystemUnits
          data={data}
          extra={extra}
          outside={!list.some(a => a.out)}
          back={() => setAdding(false)}
          onAdd={group => {
            find('');
            changeUnits(selected, [...extra, ...group]);
            search('');
            setAdding(false);
          }}
        />
      </Pop>
    );
  const library = (
    <div className={e.library}>
      <div className={e.inventoryHead}>
        <h3>{existing ? 'Añadir al sistema' : 'Activos del inmueble'}</h3>
        <button disabled={max === 0} onClick={() => setAdding(true)}>
          <Plus size={15} aria-hidden />
          Crear activos
        </button>
      </div>
      <label className={s.search}>
        <Search size={15} aria-hidden />
        <input
          type="search"
          aria-label="Buscar activos"
          value={filter}
          onChange={event => search(event.target.value)}
          placeholder="Código, ubicación o modelo"
        />
      </label>
      <div className={e.sources}>
        {origins.map(inventoryGroup)}
        {!origins.length && (
          <div className={e.hint}>
            {term ? 'Sin coincidencias' : 'No hay más activos disponibles.'}
          </div>
        )}
      </div>
    </div>
  );
  const target = (
    <div className={e.target}>
      <div className={e.destinationTitle}>
        Activos del sistema
        {existing && <span>{assetCount(list.length)}</span>}
      </div>
      {existing && (
        <label className={s.search}>
          <Search size={15} aria-hidden />
          <input
            type="search"
            aria-label="Buscar en el sistema"
            value={query}
            onChange={event => {
              pick([]);
              find(event.target.value);
            }}
            placeholder="Buscar por código o ubicación"
          />
        </label>
      )}
      {error && <span className={s.warning}>{error}</span>}
      <div className={e.assigned}>
        {[true, false].map(selectedGroup)}
        {!matches.length ? (
          <div className={e.hint}>
            {!list.length
              ? 'Añade activos del inmueble o crea nuevos.'
              : 'Sin coincidencias en el sistema.'}
          </div>
        ) : (
          warning && (
            <span className={s.systemWarning}>
              <CircleAlert size={15} />
              {warning}
            </span>
          )
        )}
      </div>
    </div>
  );
  return (
    <Pop
      title={
        review
          ? 'Revisar cambios'
          : existing
            ? 'Editar sistema'
            : 'Nuevo sistema'
      }
      close={requestClose}
      large
      editorCode={code}>
      {review ? (
        <div className={e.changes}>
          <div className={e.result}>
            {existing && totals(original) !== totals(list) && (
              <span>Antes · {totals(original)}</span>
            )}
            {existing ? (
              <strong>Al guardar · {totals(list)}</strong>
            ) : (
              <span>{totals(list)}</span>
            )}
          </div>
          {affected.map(({ source, warning }) => (
            <div key={source} className={s.systemWarning}>
              <CircleAlert size={15} aria-hidden />
              {systemCode(source)} · {warning}
            </div>
          ))}
          {warning && (
            <span className={s.systemWarning}>
              <CircleAlert size={15} />
              {warning}
            </span>
          )}
          {changes.map(
            ({ title, rows }) =>
              rows.length > 0 && (
                <section key={title}>
                  <h3>
                    {title} <span>{rows.length}</span>
                  </h3>
                  {rows.map(a => (
                    <div className={e.change} key={a.id}>
                      <Unit outside={a.out} />
                      <b>{a.code}</b>
                      <span>
                        {label(a)} · {describe(a)}
                      </span>
                      {a.summary ? (
                        <span>{a.summary.join(' · ')}</span>
                      ) : a.id.startsWith('local-') ? (
                        <span>{describeSheet(a)}</span>
                      ) : null}
                      {a.sys && a.sys !== id && (
                        <strong>Desde {systemCode(a.sys)}</strong>
                      )}
                    </div>
                  ))}
                </section>
              ),
          )}
        </div>
      ) : (
        <div className={e.workspace} data-editing={!!existing}>
          {existing ? (
            <>
              {target}
              {library}
            </>
          ) : (
            <>
              {library}
              {target}
            </>
          )}
        </div>
      )}
      {saveError && review && showError && (
        <div role="alert" className={e.saveError}>
          {saveError}
        </div>
      )}
      <footer>
        {discard ? (
          <>
            <strong className={e.discard}>¿Descartar los cambios?</strong>
            <button onClick={() => confirmDiscard(false)}>
              Continuar editando
            </button>
            <button className={e.delete} onClick={close}>
              Descartar
            </button>
          </>
        ) : (
          <>
            {remove && !review && !modified && (
              <button
                className={e.delete}
                aria-label="Eliminar sistema"
                title="Eliminar sistema"
                onClick={remove}>
                <Trash2 size={16} />
              </button>
            )}
            {existing && !review && modified && history.length > 0 && (
              <button className={e.undo} onClick={undo}>
                <Undo2 size={15} aria-hidden />
                Deshacer
              </button>
            )}
            <small role="status">
              {edited.length + linked.length + unlinked.length > 500
                ? 'Máximo 500 cambios'
                : existing && modified && !review
                  ? [
                      edited.length &&
                        (edited.length === 1
                          ? '1 ficha editada'
                          : edited.length + ' fichas editadas'),
                      linked.length && linked.length + ' por incorporar',
                      unlinked.length && unlinked.length + ' por retirar',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : !review && modified && list.length > 0
                    ? assetCount(list.length)
                    : ''}
            </small>
            <button
              disabled={saving}
              onClick={() => (review ? setReview(false) : requestClose())}>
              {review ? 'Atrás' : 'Cancelar'}
            </button>
            <button
              className={s.primary}
              disabled={!valid || saving}
              onClick={() => {
                setShowError(review);
                if (review) saveSystem();
                else setReview(true);
              }}>
              {saving
                ? 'Guardando…'
                : review
                  ? existing
                    ? 'Guardar cambios'
                    : 'Crear sistema'
                  : 'Revisar'}
              {!review && <ArrowRight size={14} />}
            </button>
          </>
        )}
      </footer>
    </Pop>
  );
}
