'use client';

import { LoadingPanel } from '@/components/ui/request-status';
import { useEffect, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import type { AdminEquipmentTypeRow } from '@/types/admin';
import { Pencil, Plus, ChevronRight, Search, Copy, Check } from 'lucide-react';
import { RemoveChecklistSetting } from './remove-checklist-setting';
import { FilterPicker } from './operation-subcategory-picker';
import s from './checklist-settings.module.css';
import r from './checklist-rooms.module.css';

import {
  QuestionEditor,
  AddQuestion,
  questionStats,
  makeQuestionDraft,
  questionDrafts,
  weightedQuestions,
  type WeightedQuestion,
  type QuestionDraft,
} from './weighted-question-editor';
import ui from './checklist-edit.module.css';

interface Room {
  custom_questions: WeightedQuestion[] | null;
  id: string;
  name: string;
  active: boolean;
  version: number;
  system_id: string;
  source_key: string | null;
  edition: string | null;
  asset_ids: string[];
  frequency: string;
}
interface Template {
  source_key: string;
  edition: string;
  system_id: string;
  system_name: string;
  title: string;
  questions: WeightedQuestion[];
}
interface Equipment {
  id: string;
  codigo: string;
  ubicacion: string | null;
  id_equipamento: string;
}
interface Catalog {
  rooms: Room[];
  templates: Template[];
  assets: Equipment[];
  groups: Map<string, string>;
}
const frequencies: Record<string, string> = {
  DIARIA: 'Diaria',
  SEMANAL: 'Semanal',
  MENSUAL: 'Mensual',
};
function keyOf(item: Pick<Room, 'source_key' | 'system_id' | 'edition'>) {
  return [item.system_id, item.source_key, item.edition].join('/');
}

async function loadCatalog(propertyId: string) {
  const db = getSupabaseClient();
  const [rooms, templates] = await Promise.all([
    db
      .from('checklist_rooms')
      .select('*')
      .is('archived_at', null)
      .eq('property_id', propertyId)
      .order('name'),
    db
      .from('checklist_room_templates')
      .select('*')
      .order('system_name')
      .order('title')
      .order('edition', { ascending: false }),
  ]);
  if (rooms.error || templates.error) throw rooms.error || templates.error;
  const groups = new Map<string, string>();
  for (let start = 0; ; start += 500) {
    const { data, error } = await db
      .from('operability_inventory')
      .select('asset_id,group_name')
      .eq('property_id', propertyId)
      .order('asset_id')
      .range(start, start + 499);
    if (error) throw error;
    for (const asset of data) groups.set(asset.asset_id, asset.group_name);
    if (data.length < 500) break;
  }
  const assets: Equipment[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await db
      .from('equipos')
      .select('id,codigo,ubicacion,id_equipamento')
      .eq('id_property', propertyId)
      .is('checklist_parent_id', null)
      .or('estatus.is.null,estatus.neq.INACTIVO')
      .order('codigo')
      .order('id')
      .range(start, start + 499);
    if (error) throw error;
    assets.push(...data.filter(row => row.codigo?.trim()));
    if (data.length < 500) break;
  }
  return { rooms: rooms.data, templates: templates.data, assets, groups };
}

export default function ChecklistRooms({
  propertyId,
  equipmentTypes,
}: {
  propertyId: string;
  equipmentTypes: AdminEquipmentTypeRow[];
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [reload, setReload] = useState(0);
  const [questions, setQuestions] = useState<QuestionDraft[]>([]);
  const [copy, showCopy] = useState(false);
  const [reference, setReference] = useState('');
  const [editing, setEditing] = useState<Room | null>(null);
  const [picked, pick] = useState('');
  const [onlyLinked, setOnlyLinked] = useState(false);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');

  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!message || !catalog) return;
    const timer = window.setTimeout(() => setMessage(''), 3200);
    return () => window.clearTimeout(timer);
  }, [message, catalog]);
  useEffect(() => {
    let active = true;
    void loadCatalog(propertyId)
      .then(value => {
        if (active) setCatalog(value);
      })
      .catch(() => {
        if (active) setError('No se pudieron cargar los cuartos técnicos.');
      });
    return () => {
      active = false;
    };
  }, [propertyId, reload]);
  function edit(room: Room | null) {
    const original =
      room &&
      (room.custom_questions ??
        catalog?.templates.find(t => keyOf(t) === keyOf(room))?.questions);
    setQuestions(
      original ? questionDrafts(original) : [makeQuestionDraft('', '100')],
    );
    showCopy(false);
    setReference('');
    setEditing(room);
    setGroup('');
    setOnlyLinked(false);
    setSearch('');

    setError('');
    setMessage('');
  }
  if (!catalog)
    return error ? (
      <p role="alert">{error}</p>
    ) : (
      <LoadingPanel>Cargando cuartos técnicos…</LoadingPanel>
    );
  const { rooms, templates, assets } = catalog;
  const types = new Map(equipmentTypes.map(t => [t.id, t]));
  const { valid, totalUnits } = questionStats(questions);
  const availableSystems = new Map<string, string>();
  for (const a of assets) {
    const type = types.get(a.id_equipamento);
    if (type?.systemId)
      availableSystems.set(type.systemId, type.systemName || 'Otros');
  }
  for (const room of rooms)
    if (!availableSystems.has(room.system_id))
      availableSystems.set(
        room.system_id,
        templates.find(t => t.system_id === room.system_id)?.system_name ??
          'Otros',
      );
  const systemOptions = [...availableSystems]
    .map(([key, name]) => ({ key, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const examples = templates.filter(t => t.system_id === editing?.system_id);
  const example = examples.find(t => keyOf(t) === reference);
  const eligible = assets.filter(
    a => types.get(a.id_equipamento)?.systemId === editing?.system_id,
  );
  const groupName = (a?: Equipment) =>
    a
      ? catalog.groups.get(a.id) ||
        types.get(a.id_equipamento)?.nombre ||
        'Sin subcategoría'
      : 'No disponibles';
  const counts = new Map<string, number>();
  for (const a of eligible)
    counts.set(groupName(a), (counts.get(groupName(a)) ?? 0) + 1);
  const subcategories = [...counts]
    .map(([name, count]) => ({ key: name, name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const assigned = new Set(
    rooms
      .filter(r => r.active && r.id !== editing?.id)
      .flatMap(r => r.asset_ids),
  );
  const match = search.trim().toLowerCase();
  const originalIds = new Set(
    rooms.find(room => room.id === editing?.id)?.asset_ids,
  );
  const rank = (id: string) =>
    originalIds.has(id) ? 0 : assigned.has(id) ? 2 : 1;
  const options = eligible
    .filter(
      a =>
        (!group || groupName(a) === group) &&
        (!onlyLinked || editing?.asset_ids.includes(a.id)) &&
        [
          a.codigo,
          groupName(a),
          a.ubicacion,
          types.get(a.id_equipamento)?.nombre,
        ]
          .join(' ')
          .toLowerCase()
          .includes(match),
    )
    .sort((a, b) => rank(a.id) - rank(b.id));
  async function save(room: Room) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { data: savedId, error } = await getSupabaseClient().rpc(
        'save_checklist_room',
        {
          p_id: room.id || null,
          p_property: propertyId,
          p_name: room.name,
          p_system: room.system_id,
          p_assets: room.asset_ids,
          p_source: room.source_key,
          p_questions: weightedQuestions(questions),
          p_edition: room.edition,
          p_frequency: room.frequency,
          p_active: room.active,
          p_version: room.version,
        },
      );
      if (error) {
        setError(
          error.code === '23505'
            ? 'Ya existe un cuarto con ese nombre.'
            : error.code === 'P0001'
              ? error.message
              : 'No se pudo guardar el cuarto.',
        );
        return;
      }
      if (savedId) pick(savedId);
      setQuery('');
      edit(null);
      setCatalog(null);
      setReload(n => n + 1);
      setMessage('Cuarto guardado');
    } catch {
      setError('No se pudo guardar el cuarto.');
    } finally {
      setBusy(false);
    }
  }

  const byId = new Map(assets.map(asset => [asset.id, asset]));
  const selected = editing?.asset_ids ?? [];
  const eligibleIds = new Set(eligible.map(a => a.id));
  const missing = selected.some(id => !eligibleIds.has(id));
  const conflict = editing?.active && selected.some(id => assigned.has(id));
  const selectable = options.filter(
    a => !selected.includes(a.id) && (!editing?.active || !assigned.has(a.id)),
  );
  const filtered = rooms.filter(room =>
    [
      room.name,
      availableSystems.get(room.system_id),
      ...room.asset_ids.flatMap(id => [
        byId.get(id)?.codigo,
        groupName(byId.get(id)),
        byId.get(id)?.ubicacion,
      ]),
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  );
  const firstCode = (room: Room) =>
    byId.get(room.asset_ids[0])?.codigo ?? room.name;
  filtered.sort(
    (a, b) =>
      Number(b.active) - Number(a.active) ||
      firstCode(a).localeCompare(firstCode(b), 'es', { numeric: true }),
  );
  const current = filtered.find(room => room.id === picked) ?? filtered[0];
  const source =
    current &&
    (current.custom_questions
      ? { questions: current.custom_questions }
      : templates.find(t => keyOf(t) === keyOf(current)));
  const buckets = new Map<string, Room[]>();
  for (const room of filtered) {
    const name = availableSystems.get(room.system_id) ?? 'Otros';
    buckets.set(name, [...(buckets.get(name) ?? []), room]);
  }
  const searchTerm = query.trim().toLowerCase();
  const matchesAsset = (id: string) =>
    [byId.get(id)?.codigo, byId.get(id)?.ubicacion].some(v =>
      v?.toLowerCase().includes(searchTerm),
    );
  const members = new Map<string, string[]>();
  for (const id of current?.asset_ids ?? []) {
    const name = groupName(byId.get(id));
    const ids = members.get(name) ?? [];
    ids.push(id);
    members.set(name, ids);
  }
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
function assetCount(room: Room) {
  return (
    room.asset_ids.length +
    (room.asset_ids.length === 1 ? ' activo' : ' activos')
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
