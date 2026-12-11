'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getSupabaseClient } from '@/lib/supabase-browser';
import type { AdminEquipmentDetailRow } from '@/types/admin';

interface ComponentRow {
  id: string;
  codigo: string;
  id_equipamento: string;
  equipamentos: { nombre: string } | null;
}

const SPLIT_TYPES = [
  '74db8729-b342-40ed-8a53-e22fb90466b3',
  '2720c775-d709-4376-a390-11664db338e1',
];

export function ChecklistComponents({
  equipment,
}: {
  equipment: AdminEquipmentDetailRow;
}) {
  const { user } = useAdminSession();
  if (
    user?.role !== 'SUPERADMIN' ||
    equipment.rawData.checklist_parent_id ||
    equipment.estatus?.toUpperCase() === 'INACTIVO'
  )
    return null;
  return <ComponentEditor key={equipment.id} equipment={equipment} />;
}

function ComponentEditor({
  equipment,
}: {
  equipment: AdminEquipmentDetailRow;
}) {
  const [rows, setRows] = useState<ComponentRow[]>([]);
  const [code, setCode] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await getSupabaseClient()
      .from('equipos')
      .select('id, codigo, id_equipamento, equipamentos!id_equipamento(nombre)')
      .eq('checklist_parent_id', equipment.id)
      .or('estatus.is.null,estatus.neq.INACTIVO')
      .order('codigo');
    if (error) throw error;
    return (data ?? []) as unknown as ComponentRow[];
  }, [equipment.id]);
  useEffect(() => {
    let current = true;
    void load()
      .then(items => {
        if (current) {
          setRows(items);
          setReady(true);
        }
      })
      .catch(() => {
        if (current) setError('No se pudieron cargar los subcomponentes.');
      });
    return () => {
      current = false;
    };
  }, [load]);
  async function save(split: boolean) {
    setError('');
    setBusy(true);
    try {
      const db = getSupabaseClient();
      const { error } = split
        ? await db.rpc('configure_split_components', { p_parent: equipment.id })
        : await db.rpc('attach_checklist_component', {
            p_parent: equipment.id,
            p_code: code.trim(),
          });
      if (error) {
        setError(
          error.code === 'P0001'
            ? error.message
            : 'No se pudo guardar el subcomponente.',
        );
        return;
      }
      setRows(await load());
      setCode('');
    } catch {
      setError('No se pudo actualizar la lista de subcomponentes.');
    } finally {
      setBusy(false);
    }
  }
  const isSplit =
    /split/i.test(
      equipment.equipmentName + ' ' + equipment.equipmentAbbreviation,
    ) && !SPLIT_TYPES.includes(equipment.id_equipamento ?? '');
  const needsSplit =
    isSplit &&
    SPLIT_TYPES.some(type => !rows.some(row => row.id_equipamento === type));
  return (
    <section className="mt-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="m-0 text-base font-bold text-slate-900">
        Subcomponentes del checklist
      </h2>
      {rows.length > 0 && (
        <ul className="grid gap-1 pl-5">
          {rows.map(row => (
            <li key={row.id}>
              <Link
                className="text-emerald-800 underline"
                href={'/admin/equipos/' + row.id}>
                {row.equipamentos?.nombre} · {row.codigo}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {ready && (
        <>
          {needsSplit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(true)}
              className="w-fit rounded-lg bg-emerald-800 px-3 py-2 text-white">
              Configurar condensador y evaporador
            </button>
          )}
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={e => {
              e.preventDefault();
              void save(false);
            }}>
            <label className="grid gap-1 text-sm">
              Código del activo a vincular
              <input
                value={code}
                disabled={busy}
                onChange={e => setCode(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <button
              disabled={busy || !code.trim()}
              className="rounded-lg border px-3 py-2 disabled:opacity-50">
              Vincular
            </button>
          </form>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      )}
    </section>
  );
}
