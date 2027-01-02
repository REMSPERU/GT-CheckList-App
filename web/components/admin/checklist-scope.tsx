'use client';

import { useSearchParams, usePathname, useRouter } from 'next/navigation';
import type { HistoryCatalogItem } from '@/services/admin/checklist-compliance.service';
import { FilterPicker } from './operation-subcategory-picker';
import s from './checklist-history.module.css';

export function useChecklistScope() {
  const params = useSearchParams();
  const value = (key: string) => {
    const id = params.get(key) ?? '';
    return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ? id : '';
  };
  const specialty = value('especialidadCierre');
  const assetType = value('tipoCierre');
  const query: Record<string, string> = {};
  if (specialty) query.especialidadCierre = specialty;
  if (assetType) query.tipoCierre = assetType;
  return { specialty, assetType, query };
}

export function ChecklistScope({ catalog }: { catalog: HistoryCatalogItem[] }) {
  const { specialty, assetType } = useChecklistScope();
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const systems = new Map<string, string>();
  const types = new Map<string, string>();
  for (const item of catalog) {
    systems.set(item.system_id, item.specialty);
    if (!specialty || item.system_id === specialty)
      types.set(item.type_id, item.name);
  }
  if (specialty && !systems.has(specialty))
    systems.set(specialty, 'Especialidad sin cierres');
  if (assetType && !types.has(assetType))
    types.set(assetType, 'Tipo sin cierres');
  const options = (values: Map<string, string>) =>
    Array.from(values, ([key, name]) => ({ key, name })).sort((a, b) =>
      a.name.localeCompare(b.name, 'es'),
    );
  function update(system: string, type: string) {
    const next = new URLSearchParams(params.toString());
    for (const key of [
      'fila',
      'pagCierres',
      'resultsPage',
      'especialidadCierre',
      'tipoCierre',
      'code',
      'day',
      'result',
      'pendiente',
      'system',
      'frequency',
    ])
      next.delete(key);
    if (system) next.set('especialidadCierre', system);
    if (type) next.set('tipoCierre', type);
    router.replace(path + '?' + next, { scroll: false });
  }
  return (
    <div className={s.scope}>
      <FilterPicker
        className={s.field}
        options={options(systems)}
        label="Especialidad"
        noun="especialidad"
        allLabel="Todas las especialidades"
        value={specialty}
        onChange={key => update(key, '')}
      />
      <FilterPicker
        className={s.field}
        options={options(types)}
        label="Tipo de activo"
        noun="tipo de activo"
        allLabel="Todos los tipos de activo"
        value={assetType}
        onChange={key =>
          update(
            key
              ? (catalog.find(t => t.type_id === key)?.system_id ?? specialty)
              : specialty,
            key,
          )
        }
      />
    </div>
  );
}
