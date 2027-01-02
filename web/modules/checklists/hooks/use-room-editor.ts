'use client';

import { useEffect, useState } from 'react';
import {
  type Room,
  type Equipment,
  type Catalog,
  keyOf,
} from '@/modules/checklists/domain/rooms';
import { loadCatalog, saveRoom } from '@/modules/checklists/repositories/rooms';

import type { AdminEquipmentTypeRow } from '@/types/admin';

import {
  questionStats,
  makeQuestionDraft,
  questionDrafts,
  weightedQuestions,
  type QuestionDraft,
} from '@/modules/checklists/domain/questions';

export function useRoomEditor(
  propertyId: string,
  equipmentTypes: AdminEquipmentTypeRow[],
) {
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
  if (!catalog) return { ready: false as const, error };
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
      const { data: savedId, error } = await saveRoom(
        propertyId,
        room,
        weightedQuestions(questions),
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
  return {
    ready: true as const,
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
  };
}
