'use client';

import { LoadingPanel, RequestStatus } from '@/components/ui/request-status';
import { ChevronRight, Layers, Plus } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { LatestAssetChecklist } from './latest-asset-checklist';
import { getGemaPermissions } from '../../../types/gema-role';
import { Button } from '@/components/ui/button';
import { SearchableSelectField } from '@/components/ui/searchable-select-field';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getSupabaseClient } from '@/lib/supabase-browser';
import type { AdminEquipmentDetailRow } from '@/types/admin';

import { AssetChecklistQuestions } from './asset-checklist-questions';
import { SPLIT_TYPES, componentLabel } from '@/lib/checklist-components';

interface ComponentRow {
  id: string;
  codigo: string;
  id_equipamento: string;
  equipamentos: { nombre: string } | null;
}

export function ChecklistComponents({
  equipment,
  configurationOnly = false,
}: {
  equipment: AdminEquipmentDetailRow;
  configurationOnly?: boolean;
}) {
  const { user } = useAdminSession();
  if (!user?.is_active || !getGemaPermissions(user.role).canViewInventory)
    return null;
  const canManage = user.role === 'SUPERADMIN' && !!equipment.id_property;
  if (
    equipment.rawData.checklist_parent_id ||
    equipment.estatus?.toUpperCase() === 'INACTIVO'
  )
    return (
      <>
        {!configurationOnly && (
          <LatestAssetChecklist
            key={equipment.id}
            assetId={equipment.id}
            typeId={equipment.id_equipamento}
          />
        )}
        {canManage && (
          <AssetChecklistQuestions key={equipment.id} equipment={equipment} />
        )}
      </>
    );
  return (
    <ComponentEditor
      key={equipment.id}
      equipment={equipment}
      canManage={canManage}
      configurationOnly={configurationOnly}
    />
  );
}

interface Candidate extends Pick<ComponentRow, 'id' | 'equipamentos'> {
  codigo: string | null;
  checklist_parent_id: string | null;
  estatus: string | null;
}

async function loadOptions(propertyId: string, parentId: string) {
  const candidates: Candidate[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await getSupabaseClient()
      .from('equipos')
      .select(
        'id, codigo, estatus, checklist_parent_id, equipamentos!id_equipamento(nombre)',
      )
      .eq('id_property', propertyId)
      .order('codigo')
      .order('id')
      .range(offset, offset + pageSize - 1)
      .returns<Candidate[]>();
    if (error) throw error;
    candidates.push(...data);
    if (data.length < pageSize) break;
  }

  const parents = new Set(candidates.map(item => item.checklist_parent_id));
  const codes = new Map<string, number>();
  for (const item of candidates) {
    const code = item.codigo?.trim().toUpperCase();
    if (code) codes.set(code, (codes.get(code) ?? 0) + 1);
  }
  return candidates
    .filter(
      item =>
        item.id !== parentId &&
        !item.checklist_parent_id &&
        !parents.has(item.id) &&
        item.estatus?.toUpperCase() !== 'INACTIVO' &&
        codes.get(item.codigo?.trim().toUpperCase() ?? '') === 1,
    )
    .map(item => ({
      value: item.codigo ?? '',
      label: [item.codigo, item.equipamentos?.nombre]
        .filter(Boolean)
        .join(' · '),
    }));
}

function ComponentEditor({
  equipment,
  configurationOnly,
  canManage,
}: {
  equipment: AdminEquipmentDetailRow;
  configurationOnly?: boolean;
  canManage: boolean;
}) {
  const [rows, setRows] = useState<ComponentRow[]>([]);
  const [code, setCode] = useState('');
  const [options, setOptions] = useState<Awaited<
    ReturnType<typeof loadOptions>
  > | null>(null);
  const [ready, setReady] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await getSupabaseClient()
      .from('equipos')
      .select('id, codigo, id_equipamento, equipamentos!id_equipamento(nombre)')
      .eq('checklist_parent_id', equipment.id)
      .or('estatus.is.null,estatus.not.ilike.INACTIVO')
      .not('id_equipamento', 'is', null)
      .order('codigo')
      .order('id');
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
  }, [load, revision]);

  function refresh() {
    setReady(false);
    setError('');
    setRevision(previous => previous + 1);
  }
  async function openSelector() {
    if (!equipment.id_property) return;
    setBusy(true);
    setError('');
    try {
      setOptions(await loadOptions(equipment.id_property, equipment.id));
    } catch {
      setError('No se pudieron cargar los activos del inmueble.');
    } finally {
      setBusy(false);
    }
  }

  function closeSelector() {
    setCode('');
    setOptions(null);
    setError('');
  }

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
      closeSelector();
      refresh();
    } catch {
      setError('No se pudo guardar el subcomponente.');
    } finally {
      setBusy(false);
    }
  }
  const isSplit =
    /split/i.test(
      equipment.equipmentName + ' ' + equipment.equipmentAbbreviation,
    ) && !SPLIT_TYPES.includes(equipment.id_equipamento ?? '');
  const missing = SPLIT_TYPES.filter(
    type => !rows.some(row => row.id_equipamento === type),
  );
  const splitAction =
    missing.length === 2
      ? 'Crear condensador y evaporador'
      : missing[0] === SPLIT_TYPES[0]
        ? 'Crear condensador'
        : 'Crear evaporador';

  const editor = (
    <section
      aria-busy={busy || (!ready && !error)}
      className="rounded-[22px] border border-slate-200/80 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-700">
            <Layers className="size-4" aria-hidden />
          </span>
          <h2 className="m-0 text-[13px] font-black uppercase tracking-[0.12em] text-slate-800">
            Subcomponentes
          </h2>
        </div>
        {ready && !options && (
          <Button variant="outline" disabled={busy} onClick={openSelector}>
            <Plus className="size-4" aria-hidden /> Vincular activo
          </Button>
        )}
      </div>
      {!ready && !error && (
        <p role="status" className="m-0 px-5 pb-4 text-sm text-slate-500">
          <RequestStatus>Cargando componentes…</RequestStatus>
        </p>
      )}
      {!ready && error && (
        <Button className="mx-5 mb-3" variant="outline" onClick={refresh}>
          Reintentar
        </Button>
      )}
      {ready && rows.length > 0 && (
        <ul className="m-0 list-none divide-y divide-slate-100 border-t border-slate-100 p-0">
          {rows.map(row => (
            <li key={row.id}>
              <Link
                className="group flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-emerald-50/60 focus-visible:bg-emerald-50 rounded-xl"
                href={'/admin/equipos/' + row.id}>
                <span className="grid min-w-0 gap-1">
                  <span className="text-sm font-bold text-slate-800 group-hover:text-emerald-800">
                    {row.equipamentos?.nombre?.replace(/^split\s*·\s*/i, '') ||
                      'Activo'}
                  </span>
                  <span className="break-all font-mono text-xs text-slate-500">
                    {row.codigo}
                  </span>
                </span>
                <ChevronRight
                  className="size-5 shrink-0 text-slate-400 group-hover:text-emerald-700"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {ready && !isSplit && !rows.length && !options && (
        <p className="m-0 px-5 pb-4 text-sm text-slate-500">
          Sin subcomponentes vinculados.
        </p>
      )}
      {ready && isSplit && missing.length > 0 && !options && (
        <div className="border-t border-slate-100 px-5 py-4">
          <Button disabled={busy} onClick={() => void save(true)}>
            <Plus className="size-4" aria-hidden /> {splitAction}
          </Button>
        </div>
      )}
      {options && (
        <form
          className="grid gap-3 rounded-b-[22px] border-t border-slate-100 bg-slate-50/60 p-5"
          onSubmit={event => {
            event.preventDefault();
            if (!busy && code) void save(false);
          }}>
          <span className="text-sm font-semibold text-slate-700">
            {equipment.propertyName}
          </span>
          {options.length > 0 ? (
            <SearchableSelectField
              ariaLabel="Activo a vincular"
              placeholder="Buscar por código o tipo de activo"
              options={options}
              value={code}
              disabled={busy}
              onChange={setCode}
            />
          ) : (
            <p className="m-0 text-sm text-slate-600">
              No hay activos disponibles para vincular.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={closeSelector}>
              Cancelar
            </Button>
            {options.length > 0 && (
              <Button type="submit" disabled={busy || !code}>
                {busy ? 'Vinculando…' : 'Vincular'}
              </Button>
            )}
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="m-0 px-5 pb-4 text-sm text-red-800">
          {error}
        </p>
      )}
    </section>
  );
  return (
    <>
      {!configurationOnly && ready && (
        <LatestAssetChecklist
          assetId={equipment.id}
          typeId={equipment.id_equipamento}
          components={rows}
        />
      )}
      {canManage && editor}
      {!canManage &&
        !ready &&
        (error ? (
          <Button variant="outline" onClick={refresh}>
            Reintentar carga de checklists
          </Button>
        ) : (
          <LoadingPanel>Cargando checklists…</LoadingPanel>
        ))}
      {canManage && ready && (
        <AssetChecklistQuestions
          key={revision}
          equipment={equipment}
          components={rows.map(row => ({
            id: row.id,
            typeId: row.id_equipamento,
            label: [
              componentLabel(row.equipamentos?.nombre || 'Activo'),
              row.codigo,
            ]
              .filter(Boolean)
              .join(' · '),
          }))}
        />
      )}
    </>
  );
}
