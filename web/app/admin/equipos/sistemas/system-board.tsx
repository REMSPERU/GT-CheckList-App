'use client';
import { SelectionCheckbox } from '@/components/ui/group-checkbox';

import { RequestStatus } from '@/components/ui/request-status';
import { useState, useEffect, useRef } from 'react';
import {
  ArrowDown,
  CircleAlert,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  History,
  Plus,
  Search,
  Trash2,
  X,
  Pencil,
  ArrowLeftRight,
} from 'lucide-react';
import { formatUbicacion } from '@/lib/ubicacion';
import { Inspection } from './inspection';
import { ClipboardCheck, FileSpreadsheet } from 'lucide-react';
import { exportRelations, readRelations } from './relations';
import { systemReference, unitLabel } from './identity';
import { Replacement } from './replacement';
import { Unit } from './units';
import { request, replaceSystemUnit } from './system-data';
import s from './studio.module.css';

import {
  type Asset,
  type Data,
  type System,
  type Successor,
} from '@/modules/vrv/domain/types';
import {
  toggleUnits,
  UNASSIGNED,
  count,
  assetCount,
  totals,
  selectionLabel,
  connectionWarning,
} from '@/modules/vrv/domain/systems';
import { Pop } from './system-dialog';
import { Editor } from './system-editor';
const path = '/admin/equipos';
export function Board({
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
      const d = await replaceSystemUnit(
        data.site,
        data.version,
        asset.id,
        next,
      );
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
    pick(current => toggleUnits(current, group));
  };
  function checkbox(group: Asset[], name: string) {
    const count = group.filter(a => chosen.includes(a.id)).length;
    return edit && group.length > 0 ? (
      <SelectionCheckbox
        name={name}
        total={group.length}
        count={count}
        pick={() => toggle(group)}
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
