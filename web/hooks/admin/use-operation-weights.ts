'use client';

import { useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { distribution, type Settings } from '@/lib/operation-weights';

type Levels = Record<string, number>;

export function useOperationWeights(propertyId: string, settings: Settings) {
  const [saved, setSaved] = useState(settings);
  const [draft, setDraft] = useState<Levels>(settings.levels);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const invalid = new Set(
    Object.keys(draft).filter(key => {
      const n = draft[key];
      return (
        !Number.isFinite(n) || n < 0 || n > 100 || Number(n.toFixed(2)) !== n
      );
    }),
  );
  const validDraft = { ...draft };
  for (const key of invalid) {
    if (saved.levels[key] == null) delete validDraft[key];
    else validDraft[key] = saved.levels[key];
  }
  const systems = distribution(settings.assets, validDraft);

  const dirty = Object.keys({ ...saved.levels, ...draft }).some(
    k => saved.levels[k] !== draft[k],
  );
  function edit(next: Levels) {
    setDraft(next);
    setMessage('');
    setError('');
  }
  async function save() {
    if (busy || !dirty) return;
    const keys = systems.flatMap(s => [s.id, ...s.groups.map(g => g.key)]);
    const levels = Object.fromEntries(
      keys.filter(k => draft[k] != null).map(k => [k, draft[k]]),
    );
    if (invalid.size) {
      setError('Usa porcentajes del 0 % al 100 % con hasta dos decimales.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { data, error } = await getSupabaseClient().rpc(
        'set_operation_weights',
        { p_property: propertyId, p_version: saved.version, p_levels: levels },
      );
      if (error?.code === '40001') {
        setError(
          'Las ponderaciones cambiaron. Recarga la página antes de editar.',
        );
        return;
      }
      if (error || typeof data !== 'number') throw error;
      setSaved({ ...saved, levels, version: data });
      setDraft(levels);
      setMessage('Guardado para el próximo cierre.');
    } catch {
      setError('No se pudieron guardar las ponderaciones.');
    } finally {
      setBusy(false);
    }
  }

  return {
    saved,
    draft,
    validDraft,
    invalid,
    systems,
    dirty,
    busy,
    error,
    message,
    edit,
    save,
  };
}
