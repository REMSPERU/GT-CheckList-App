'use client';

import { useRoomEditor } from '@/modules/checklists/hooks/use-room-editor';

import { LoadingPanel } from '@/components/ui/request-status';
import { useState } from 'react';
import {
  type Template,
  type Equipment,
  keyOf,
  assetCount,
} from '@/modules/checklists/domain/rooms';

import type { AdminEquipmentTypeRow } from '@/types/admin';
import { Pencil, Plus, ChevronRight, Search, Copy, Check } from 'lucide-react';
import { RemoveChecklistSetting } from './remove-checklist-setting';
import { FilterPicker } from '@/components/ui/filter-picker';
import s from './checklist-settings.module.css';
import r from './checklist-rooms.module.css';

import { QuestionEditor, AddQuestion } from './weighted-question-editor';
import { questionDrafts } from '@/modules/checklists/domain/questions';
import ui from './checklist-edit.module.css';

const frequencies: Record<string, string> = {
  DIARIA: 'Diaria',
  SEMANAL: 'Semanal',
  MENSUAL: 'Mensual',
};
export default function ChecklistRooms({
  propertyId,
  equipmentTypes,
}: {
  propertyId: string;
  equipmentTypes: AdminEquipmentTypeRow[];
}) {
  const state = useRoomEditor(propertyId, equipmentTypes);
  if (!state.ready)
    return state.error ? (
      <p role="alert">{state.error}</p>
    ) : (
      <LoadingPanel>Cargando cuartos técnicos…</LoadingPanel>
    );
  const {
    questionsForm: {
      questions,
      setQuestions,
      copy,
      showCopy,
      reference,
      setReference,
      valid,
      totalUnits,
      examples,
      example,
    },
    list: {
      setCatalog,
      setReload,
      picked,
      pick,
      onlyLinked,
      setOnlyLinked,
      query,
      setQuery,
      rooms,
      current,
      source,
      buckets,
      searchTerm,
      matchesAsset,
    },
    equipment: {
      group,
      setGroup,
      search,
      setSearch,
      types,
      systemOptions,
      subcategories,
      assigned,
      match,
      options,
      byId,
      selected,
      eligibleIds,
      missing,
      conflict,
      selectable,
    },
    form: {
      editing,
      setEditing,
      error,
      busy,
      message,
      setMessage,
      edit,
      save,
      members,
    },
  } = state;
  if (editing)
    return (
      <form
        className={r.panel}
        onSubmit={e => {
          e.preventDefault();
          if (
            valid &&
            editing.system_id &&
            !missing &&
            !conflict &&
            editing.name.trim() &&
            selected.length
          )
            void save(editing);
        }}>
        <fieldset disabled={busy}>
          <header className={r.header}>
            <h2>
              {editing.id ? 'Editar cuarto técnico' : 'Nuevo cuarto técnico'}
            </h2>
            <button
              type="button"
              role="switch"
              aria-checked={editing.active}
              className={r.toggle}
              onClick={() =>
                setEditing({ ...editing, active: !editing.active })
              }>
              Activo
              <i />
            </button>
          </header>
          <div className={r.fields}>
            <label>
              <span>
                Nombre del cuarto{' '}
                <span className={r.mark} aria-hidden>
                  *
                </span>
              </span>
              <input
                required
                maxLength={100}
                value={editing.name}
                placeholder="Ej. Cuarto de máquinas de ascensores"
                onChange={e => setEditing({ ...editing, name: e.target.value })}
              />
            </label>
            <div>
              <span>
                Frecuencia{' '}
                <span className={r.mark} aria-hidden>
                  *
                </span>
              </span>
              <div className={s.switch}>
                {Object.entries(frequencies).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={editing.frequency === id}
                    onClick={() => setEditing({ ...editing, frequency: id })}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className={r.levels}>
              <div>
                <span>
                  Categoría{' '}
                  <span className={r.mark} aria-hidden>
                    *
                  </span>
                </span>
                <FilterPicker
                  required
                  className={r.picker}
                  value={editing.system_id}
                  allLabel="Seleccionar categoría"
                  label="Categoría del cuarto"
                  noun="categoría"
                  options={systemOptions}
                  onChange={key => {
                    if (key === editing.system_id) return;
                    setSearch('');
                    setGroup('');
                    setOnlyLinked(false);
                    showCopy(false);
                    setReference('');
                    setEditing({
                      ...editing,
                      asset_ids: [],
                      system_id: key,
                      source_key: null,
                      edition: null,
                    });
                  }}
                />
              </div>
              <div>
                <span>
                  Subcategoría <small className={r.optional}>Opcional</small>
                </span>
                <FilterPicker
                  disabled={!editing.system_id}
                  className={r.picker}
                  label="Subcategoría del cuarto"
                  noun="subcategoría"
                  allLabel={
                    editing.system_id
                      ? 'Todas las subcategorías'
                      : 'Selecciona primero una categoría'
                  }
                  options={subcategories}
                  value={group}
                  onChange={key => {
                    setGroup(key);
                    setSearch('');
                    setOnlyLinked(false);
                  }}
                />
              </div>
            </div>
          </div>
          {editing.system_id && (
            <>
              <div className={r.link}>
                <div className={s.top}>
                  <h3>
                    Activos vinculados · {selected.length}{' '}
                    <span className={r.mark} aria-hidden>
                      *
                    </span>
                  </h3>
                  <button
                    className={s.line}
                    type="button"
                    aria-pressed={onlyLinked}
                    onClick={() => setOnlyLinked(!onlyLinked)}>
                    Solo vinculados
                  </button>
                </div>
                <div className={s.toolbar}>
                  <label>
                    <Search size={16} />
                    <input
                      type="search"
                      placeholder="Buscar por código, tipo o ubicación"
                      aria-label="Buscar activos del cuarto"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                    />
                  </label>
                </div>
                {options.length > 0 && (
                  <div className={r.batch}>
                    <span>
                      {options.length}{' '}
                      {options.length === 1 ? 'activo' : 'activos'} ·{' '}
                      {options.filter(a => selected.includes(a.id)).length}{' '}
                      vinculados
                    </span>
                    {selectable.length > 0 && (
                      <button
                        type="button"
                        className={s.line}
                        onClick={() =>
                          setEditing({
                            ...editing,
                            asset_ids: [
                              ...selected,
                              ...selectable.map(a => a.id),
                            ],
                          })
                        }>
                        <Plus size={14} />
                        Vincular {selectable.length}{' '}
                        {selectable.length === 1 ? 'disponible' : 'disponibles'}
                      </button>
                    )}
                    {options.some(a => selected.includes(a.id)) && (
                      <button
                        type="button"
                        className={s.line}
                        onClick={() => {
                          const visible = new Set(options.map(a => a.id));
                          setEditing({
                            ...editing,
                            asset_ids: selected.filter(id => !visible.has(id)),
                          });
                        }}>
                        Desvincular selección
                      </button>
                    )}
                  </div>
                )}
                <div className={r.options} key={group + match + onlyLinked}>
                  {!options.length && (
                    <p className={r.note}>Sin coincidencias</p>
                  )}
                  {options.map(a => {
                    const linked = selected.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        aria-pressed={linked}
                        disabled={
                          !linked && assigned.has(a.id) && editing.active
                        }
                        onClick={() =>
                          setEditing({
                            ...editing,
                            asset_ids: linked
                              ? selected.filter(id => id !== a.id)
                              : [...selected, a.id],
                          })
                        }>
                        <b>{a.codigo}</b>
                        <span>
                          {types.get(a.id_equipamento)?.nombre}
                          {a.ubicacion ? ' · ' + a.ubicacion : ''}
                        </span>
                        {assigned.has(a.id) && (
                          <small>En otro cuarto activo</small>
                        )}
                        {linked ? (
                          <Check size={17} />
                        ) : assigned.has(a.id) && editing.active ? null : (
                          <Plus size={17} />
                        )}
                      </button>
                    );
                  })}
                </div>
                {missing && (
                  <button
                    type="button"
                    className={s.line}
                    onClick={() =>
                      setEditing({
                        ...editing,
                        asset_ids: selected.filter(id => eligibleIds.has(id)),
                      })
                    }>
                    Retirar activos no disponibles
                  </button>
                )}
                {conflict && (
                  <p role="alert">
                    Retira los activos vinculados a otro cuarto activo.
                  </p>
                )}
              </div>
            </>
          )}
          <section className={ui.form}>
            <div className={r.questionTitle}>
              <h3>
                Checklist del cuarto{' '}
                <span className={r.mark} aria-hidden>
                  *
                </span>
              </h3>
              {examples.length > 0 && (
                <button
                  type="button"
                  aria-expanded={copy}
                  className={s.line}
                  onClick={() => showCopy(!copy)}>
                  <Copy size={14} />
                  Usar plantilla
                </button>
              )}
            </div>
            <div className={ui.scroll}>
              {copy && (
                <div className={ui.reference}>
                  <FilterPicker
                    required
                    className={ui.source}
                    value={reference}
                    label="Plantilla del cuarto"
                    noun="plantilla"
                    allLabel="Seleccionar plantilla"
                    options={examples.map(t => ({
                      key: keyOf(t),
                      name: t.title + ' · ' + t.edition,
                    }))}
                    onChange={setReference}
                  />
                  <button
                    type="button"
                    className={s.line}
                    disabled={!example}
                    onClick={() => {
                      if (!example) return;
                      setQuestions(questionDrafts(example.questions));
                      setEditing({
                        ...editing,
                        source_key: example.source_key,
                        edition: example.edition,
                      });
                      showCopy(false);
                    }}>
                    {questions.some(q => q.text.trim())
                      ? 'Reemplazar preguntas'
                      : 'Cargar preguntas'}
                  </button>
                </div>
              )}
              <QuestionEditor
                rows={questions}
                change={setQuestions}
                saving={busy}
              />
              <div className={ui.actions}>
                <AddQuestion
                  rows={questions}
                  change={setQuestions}
                  saving={busy}
                />
                {questions.length > 1 && (
                  <button
                    type="button"
                    className={s.line}
                    onClick={() =>
                      setQuestions(
                        questions.map((q, i) => ({
                          ...q,
                          percent: String(
                            (Math.floor(10000 / questions.length) +
                              (i < 10000 % questions.length ? 1 : 0)) /
                              100,
                          ),
                        })),
                      )
                    }>
                    Repartir por igual
                  </button>
                )}
                <strong data-valid={valid}>Total {totalUnits / 100} %</strong>
              </div>
            </div>
          </section>
          <footer className={r.footer}>
            {error ? (
              <p role="alert">{error}</p>
            ) : (
              <span role="status">
                {!editing.name.trim() ? (
                  <>
                    <span className={r.mark} aria-hidden>
                      *
                    </span>{' '}
                    Campos obligatorios
                  </>
                ) : !editing.system_id ? (
                  'Selecciona la categoría del cuarto.'
                ) : !selected.length ? (
                  'Vincula al menos un activo.'
                ) : !valid ? (
                  totalUnits !== 10000 ? (
                    'Los pesos deben sumar 100 %.'
                  ) : (
                    'Revisa las preguntas y sus pesos.'
                  )
                ) : (
                  ''
                )}
              </span>
            )}
            <button className={s.line} type="button" onClick={() => edit(null)}>
              Cancelar
            </button>
            <button
              className={r.primary}
              type="submit"
              disabled={
                !editing.system_id ||
                !valid ||
                !editing.name.trim() ||
                !selected.length ||
                missing ||
                conflict ||
                busy
              }>
              {busy ? 'Guardando…' : 'Guardar cuarto'}
            </button>
          </footer>
        </fieldset>
      </form>
    );
  return (
    <>
      <div className={s.toolbar}>
        <label>
          <Search size={16} />
          <input
            type="search"
            aria-label="Buscar cuarto técnico"
            placeholder="Buscar cuarto, subcategoría o activo"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </label>

        <button
          type="button"
          className={r.primary}
          onClick={() =>
            edit({
              id: '',
              name: '',
              frequency: 'DIARIA',
              asset_ids: [],
              system_id: '',
              source_key: null,
              edition: null,
              custom_questions: null,
              version: 0,
              active: false,
            })
          }>
          <Plus size={16} />
          Nuevo cuarto
        </button>
      </div>

      {message && !picked && (
        <p className={s.notice} role="status">
          {message}
        </p>
      )}
      {!current ? (
        <p className={s.empty}>
          {rooms.length
            ? 'Sin coincidencias'
            : 'Aún no hay cuartos técnicos en este inmueble.'}
        </p>
      ) : (
        <div className={s.split}>
          <div
            className={s.list}
            role="group"
            aria-label="Cuartos del inmueble">
            {[...buckets]
              .sort(([a], [b]) => a.localeCompare(b, 'es'))
              .map(([name, items]) => (
                <section key={name}>
                  <h3>{name}</h3>
                  {items.map(room => (
                    <button
                      key={room.id}
                      type="button"
                      aria-pressed={room === current}
                      onClick={() => {
                        setMessage('');
                        pick(room.id);
                      }}>
                      <span>
                        {room.name}
                        <small>
                          {room.active
                            ? frequencies[room.frequency]
                            : 'Inactivo'}{' '}
                          · {assetCount(room)}
                        </small>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </section>
              ))}
          </div>
          <section className={s.detail} key={current.id}>
            <header>
              <div>
                <h2>{current.name}</h2>
                <span>
                  {current.active ? 'Activo' : 'Inactivo'} · Versión{' '}
                  {current.version} · {frequencies[current.frequency]} ·{' '}
                  {assetCount(current)}
                </span>
              </div>
              <div className={r.roomActions}>
                {message && current.id === picked && (
                  <span className={ui.saved} role="status">
                    <Check size={15} aria-hidden />
                    {message}
                  </span>
                )}
                <button
                  type="button"
                  className={s.line}
                  onClick={() => edit(current)}>
                  <Pencil size={14} />
                  Editar cuarto
                </button>
                <RemoveChecklistSetting
                  propertyId={propertyId}
                  kind="room"
                  target={current.id}
                  name={current.name}
                  version={current.version}
                  onRemoved={msg => {
                    setCatalog(null);
                    pick('');
                    setQuery('');
                    setReload(n => n + 1);
                    setMessage(msg);
                  }}
                />
              </div>
            </header>
            <div className={r.groups}>
              {[...members].map(([name, ids]) => (
                <MemberGroup
                  key={name}
                  name={name}
                  ids={
                    searchTerm
                      ? [...ids].sort(
                          (a, b) =>
                            Number(matchesAsset(b)) - Number(matchesAsset(a)),
                        )
                      : ids
                  }
                  assets={byId}
                />
              ))}
            </div>
            <h3 className={r.questionCount}>
              Preguntas <span>{source?.questions.length}</span>
            </h3>
            {source ? (
              <Questions template={source} />
            ) : (
              <p>Plantilla no disponible</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}
function Questions({ template }: { template: Pick<Template, 'questions'> }) {
  return (
    <ol className={r.questions}>
      {template.questions.map((q, i) => (
        <li key={i}>
          <span>{i + 1}</span>
          {q.text}
          <b>{Number((q.weight * 100).toFixed(2))} %</b>
        </li>
      ))}
    </ol>
  );
}

function MemberGroup({
  name,
  ids,
  assets,
}: {
  name: string;
  ids: string[];
  assets: Map<string, Equipment>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section>
      <h3>
        {name}
        <span>
          {ids.length} {ids.length === 1 ? 'activo' : 'activos'}
        </span>
      </h3>
      <div className={r.members}>
        {ids.slice(0, open ? ids.length : 8).map(id => (
          <span key={id} title={assets.get(id)?.ubicacion ?? undefined}>
            {assets.get(id)?.codigo ?? 'Activo no disponible'}
          </span>
        ))}
        {ids.length > 8 && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}>
            {open ? 'Ver menos' : 'Ver ' + (ids.length - 8) + ' más'}
          </button>
        )}
      </div>
    </section>
  );
}
