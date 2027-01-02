'use client';
import { useState } from 'react';
import {
  CircleAlert,
  ArrowRight,
  Check,
  ChevronRight,
  Plus,
  Search,
  Trash2,
  Undo2,
  MinusCircle,
  X,
  Pencil,
} from 'lucide-react';
import { formatUbicacion } from '@/lib/ubicacion';
import { systemReference } from './identity';
import { Unit } from './units';
import { EditSheets, describeSheet } from './edit-sheets';
import { NewSystemUnits } from './new-system-units';
import s from './studio.module.css';
import e from './system-editor.module.css';

import { type Asset, type Data, type System } from '@/modules/vrv/domain/types';
import {
  label,
  count,
  assetCount,
  totals,
  connectionWarning,
} from '@/modules/vrv/domain/systems';
import { Pop } from './system-dialog';
export function Editor({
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
