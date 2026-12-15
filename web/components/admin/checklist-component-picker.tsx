'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { SearchableSelectField } from '@/components/ui/searchable-select-field';
import {
  propertyChecklistGroups,
  type ChecklistAsset,
  type ChecklistTarget,
} from '@/lib/checklist-components';
import type { AdminEquipmentTypeRow } from '@/types/admin';

interface Choice {
  id: string;
  label: string;
}

export function ComponentButtons({
  items,
  selected,
  onSelect,
  disabled = false,
}: {
  disabled?: boolean;
  items: Choice[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Subcomponentes"
      className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
      {items.map(item => (
        <button
          key={item.id}
          type="button"
          disabled={disabled}
          aria-pressed={selected === item.id}
          className={`min-h-10 rounded-lg px-4 py-2 text-sm font-bold ${selected === item.id ? 'bg-emerald-950 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          onClick={() => onSelect(item.id)}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

// Keep visited panels mounted so a switch never discards an unpublished edit.
export function ComponentPanels<T extends Choice>({
  items,
  children,
}: {
  items: T[];
  children: (item: T) => ReactNode;
}) {
  const [selected, setSelected] = useState(items[0]?.id);
  const [visited, setVisited] = useState(() => new Set([items[0]?.id]));
  const current = items.find(item => item.id === selected) ?? items[0];
  if (!current) return null;
  return (
    <>
      {items.length > 1 ? (
        <ComponentButtons
          items={items}
          selected={current.id}
          onSelect={id => {
            setVisited(previous => new Set(previous).add(id));
            setSelected(id);
          }}
        />
      ) : (
        <h3 className="m-0 text-sm font-bold text-emerald-900">
          {current.label}
        </h3>
      )}
      {items.map(
        item =>
          (visited.has(item.id) || item.id === current.id) && (
            <div key={item.id} hidden={item.id !== current.id}>
              {children(item)}
            </div>
          ),
      )}
    </>
  );
}

export interface PropertyPickerProps {
  equipmentTypes: AdminEquipmentTypeRow[];
  assets: ChecklistAsset[];
}

export function PropertyChecklistPicker({
  assets,
  equipmentTypes,
  children,
}: PropertyPickerProps & {
  children: (target: ChecklistTarget) => ReactNode;
}) {
  const [selected, setSelected] = useState('');
  const groups = useMemo(
    () => propertyChecklistGroups(assets, equipmentTypes),
    [assets, equipmentTypes],
  );
  const group = groups.find(option => option.value === selected);
  if (!groups.length) return <p>El inmueble no tiene activos disponibles.</p>;
  return (
    <>
      <SearchableSelectField
        value={selected}
        options={groups}
        onChange={setSelected}
        placeholder="Seleccionar tipo de activo"
        ariaLabel="Tipo de activo"
        inlineOptions
      />
      {group &&
        (group.targets.length === 1 && group.targets[0].id === group.value ? (
          <div key={group.value}>{children(group.targets[0])}</div>
        ) : (
          <ComponentPanels key={group.value} items={group.targets}>
            {children}
          </ComponentPanels>
        ))}
    </>
  );
}
