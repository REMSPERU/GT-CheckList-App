'use client';

import { useEffect, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import type { AdminEquipmentTypeRow } from '@/types/admin';
import { RoomHistory } from './room-history';

interface Room {
  id: string;
  name: string;
  active: boolean;
  version: number;
  system_id: string;
  source_key: string;
  edition: string;
  asset_ids: string[];
  frequency: string;
}
interface Template {
  source_key: string;
  edition: string;
  system_id: string;
  system_name: string;
  title: string;
  questions: { text: string }[];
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
}
const frequencies: Record<string, string> = {
  DIARIA: 'Diaria',
  SEMANAL: 'Semanal',
  MENSUAL: 'Mensual',
};
const button =
  'rounded-lg border border-slate-200 px-3 py-2 font-bold text-emerald-900 hover:bg-emerald-50';
const primary =
  'rounded-lg bg-emerald-950 px-4 py-2.5 font-bold text-white disabled:opacity-50';
const field =
  'min-h-10 w-full rounded-lg border border-slate-300 px-3 font-normal';
function keyOf(item: Pick<Template, 'source_key' | 'system_id' | 'edition'>) {
  return [item.system_id, item.source_key, item.edition].join('/');
}

async function loadCatalog(propertyId: string) {
  const db = getSupabaseClient();
  const [rooms, templates] = await Promise.all([
    db
      .from('checklist_rooms')
      .select('*')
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
  return { rooms: rooms.data, templates: templates.data, assets };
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
  const [editing, setEditing] = useState<Room | null>(null);
  const [history, setHistory] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    void loadCatalog(propertyId)
      .then(value => {
        if (active) setCatalog(value);
      })
      .catch(() => {
        if (active) setError('No se pudieron cargar los entornos.');
      });
    return () => {
      active = false;
    };
  }, [propertyId, reload]);
  function edit(room: Room | null) {
    setEditing(room);
    setSearch('');
    setHistory('');
    setError('');
    setMessage('');
  }
  if (!catalog) return <p role="status">{error || 'Cargando entornos…'}</p>;
  const { rooms, templates, assets } = catalog;
  const types = new Map(equipmentTypes.map(t => [t.id, t]));
  const template = editing && templates.find(t => keyOf(t) === keyOf(editing));
  const eligible = assets.filter(
    a => types.get(a.id_equipamento)?.systemId === editing?.system_id,
  );
  const assigned = new Set(
    rooms
      .filter(r => r.active && r.id !== editing?.id)
      .flatMap(r => r.asset_ids),
  );
  const match = search.trim().toLowerCase();
  const options = eligible.filter(a =>
    [a.codigo, a.ubicacion, types.get(a.id_equipamento)?.nombre]
      .join(' ')
      .toLowerCase()
      .includes(match),
  );
  async function save(room: Room) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { error } = await getSupabaseClient().rpc('save_checklist_room', {
        p_id: room.id || null,
        p_property: propertyId,
        p_name: room.name,
        p_system: room.system_id,
        p_assets: room.asset_ids,
        p_source: room.source_key,
        p_edition: room.edition,
        p_frequency: room.frequency,
        p_active: room.active,
        p_version: room.version,
      });
      if (error) {
        setError(
          error.code === '23505'
            ? 'Ya existe un entorno con ese nombre.'
            : error.code === 'P0001'
              ? error.message
              : 'No se pudo guardar el entorno.',
        );
        return;
      }
      edit(null);
      setCatalog(null);
      setReload(n => n + 1);
      setMessage('Entorno guardado.');
    } catch {
      setError('No se pudo guardar el entorno.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid min-w-0 gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">
            {editing
              ? editing.id
                ? 'Editar entorno'
                : 'Nuevo entorno'
              : 'Entornos compartidos'}
          </h2>
          <p className="mt-1 text-slate-600">
            El primer activo del grupo abre el checklist del entorno una vez por
            período.
          </p>
        </div>
        {!editing && (
          <button
            className={primary}
            onClick={() =>
              edit({
                id: '',
                name: '',
                frequency: 'DIARIA',
                asset_ids: [],
                system_id: '',
                source_key: '',
                edition: '',
                version: 0,
                active: false,
              })
            }>
            Nuevo entorno
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="text-emerald-800">
          {message}
        </p>
      )}
      {editing ? (
        <form
          onSubmit={e => {
            e.preventDefault();
            void save(editing);
          }}>
          <fieldset disabled={busy} className="grid min-w-0 gap-4">
            <div className="grid gap-3 md:grid-cols-3">
              <label className="grid gap-1 font-semibold md:col-span-2">
                Nombre
                <input
                  className={field}
                  required
                  maxLength={100}
                  value={editing.name}
                  onChange={e =>
                    setEditing({ ...editing, name: e.target.value })
                  }
                />
              </label>
              <label className="grid gap-1 font-semibold">
                Frecuencia
                <select
                  className={field}
                  value={editing.frequency}
                  onChange={e =>
                    setEditing({ ...editing, frequency: e.target.value })
                  }>
                  {Object.entries(frequencies).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid min-w-0 gap-1 font-semibold md:col-span-3">
                Plantilla
                <select
                  required
                  className={field}
                  value={template ? keyOf(template) : ''}
                  onChange={e => {
                    const selected = templates.find(
                      t => keyOf(t) === e.target.value,
                    );
                    if (selected)
                      setEditing({
                        ...editing,
                        asset_ids:
                          editing.system_id === selected.system_id
                            ? editing.asset_ids
                            : [],
                        system_id: selected.system_id,
                        source_key: selected.source_key,
                        edition: selected.edition,
                      });
                  }}>
                  <option value="" disabled>
                    Seleccionar plantilla
                  </option>
                  {templates.map(t => (
                    <option key={keyOf(t)} value={keyOf(t)}>
                      {t.system_name} · {t.title} · {t.edition}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {template && (
              <>
                <details>
                  <summary className="cursor-pointer font-bold text-emerald-900">
                    Ver {template.questions.length} preguntas
                  </summary>
                  <ol className="mt-2 list-decimal space-y-1 pl-5">
                    {template.questions.map((q, i) => (
                      <li key={i}>{q.text}</li>
                    ))}
                  </ol>
                </details>
                <label className="grid gap-2 font-semibold">
                  Activos seleccionados ({editing.asset_ids.length})
                  <input
                    type="search"
                    className={field}
                    placeholder="Buscar por código, categoría o ubicación"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                </label>
                <div className="max-h-72 divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-200">
                  {!options.length && (
                    <p className="p-4 text-slate-600">
                      No hay activos para esta búsqueda.
                    </p>
                  )}
                  {options.map(a => {
                    const selected = editing.asset_ids.includes(a.id);
                    return (
                      <label
                        key={a.id}
                        className="flex items-center gap-3 px-3 py-2.5 hover:bg-slate-50">
                        <input
                          type="checkbox"
                          className="accent-emerald-800"
                          checked={selected}
                          disabled={
                            !selected && assigned.has(a.id) && editing.active
                          }
                          onChange={e =>
                            setEditing({
                              ...editing,
                              asset_ids: e.target.checked
                                ? [...editing.asset_ids, a.id]
                                : editing.asset_ids.filter(id => id !== a.id),
                            })
                          }
                        />
                        <span>
                          <strong>{a.codigo}</strong> ·{' '}
                          {types.get(a.id_equipamento)?.nombre}{' '}
                          {a.ubicacion && ' · ' + a.ubicacion}
                          {assigned.has(a.id) && (
                            <span className="ml-2 text-amber-800">
                              En otro entorno activo
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {editing.asset_ids.some(
                  id => !eligible.some(a => a.id === id),
                ) && (
                  <button
                    type="button"
                    className={button}
                    onClick={() =>
                      setEditing({
                        ...editing,
                        asset_ids: editing.asset_ids.filter(id =>
                          eligible.some(a => a.id === id),
                        ),
                      })
                    }>
                    Retirar del grupo los activos que ya no están disponibles
                  </button>
                )}
              </>
            )}
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                className="accent-emerald-800"
                checked={editing.active}
                onChange={e =>
                  setEditing({ ...editing, active: e.target.checked })
                }
              />
              Entorno activo
            </label>
            {error && (
              <p role="alert" className="text-red-700">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className={button}
                onClick={() => edit(null)}>
                Cancelar
              </button>
              <button
                type="submit"
                className={primary}
                disabled={
                  !template ||
                  !editing.name.trim() ||
                  !editing.asset_ids.length ||
                  busy
                }>
                Guardar entorno
              </button>
            </div>
          </fieldset>
        </form>
      ) : (
        <ul className="divide-y divide-slate-200">
          {!rooms.length && (
            <li className="py-3 text-slate-600">
              Aún no hay entornos en este inmueble.
            </li>
          )}
          {rooms.map(r => (
            <li key={r.id} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <strong>{r.name}</strong>{' '}
                  <span
                    className={
                      r.active ? 'text-emerald-800' : 'text-slate-500'
                    }>
                    · {r.active ? 'Activo' : 'Inactivo'}
                  </span>
                  <p className="mt-1 text-slate-600">
                    {frequencies[r.frequency]} · {r.asset_ids.length}{' '}
                    {r.asset_ids.length === 1 ? 'activo' : 'activos'} ·{' '}
                    {templates.find(t => keyOf(t) === keyOf(r))?.title}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    className={button}
                    onClick={() => setHistory(history === r.id ? '' : r.id)}
                    aria-expanded={history === r.id}>
                    Respuestas
                  </button>
                  <button className={button} onClick={() => edit(r)}>
                    Editar
                  </button>
                </div>
              </div>
              {history === r.id && <RoomHistory roomId={r.id} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
