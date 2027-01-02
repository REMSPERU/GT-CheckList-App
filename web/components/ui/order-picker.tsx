'use client';

import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { FilterPicker } from '@/components/ui/filter-picker';
import styles from './select-field.module.css';

const names = [
  { key: 'az', name: 'Nombre de A a Z' },
  { key: 'za', name: 'Nombre de Z a A' },
];
const codes = [
  { key: 'az', name: 'Código de A a Z' },
  { key: 'za', name: 'Código de Z a A' },
];
const scores = [
  { key: 'asc', name: 'Menor operatividad' },
  { key: 'desc', name: 'Mayor operatividad' },
];
const orders = {
  properties: [...names, ...scores],
  breakdown: [
    { key: 'impact', name: 'Mayor impacto' },
    { key: 'leastImpact', name: 'Menor impacto' },
    ...scores,
    ...names,
  ],
  types: [
    { key: 'most', name: 'Más activos' },
    { key: 'least', name: 'Menos activos' },
    ...names,
  ],
  units: [
    ...codes,
    { key: 'place', name: 'Ubicación ascendente' },
    { key: 'placeDesc', name: 'Ubicación descendente' },
  ],
  responses: [
    { key: 'recent', name: 'Más recientes' },
    { key: 'oldest', name: 'Más antiguas' },
    { key: 'asc', name: 'Menor porcentaje' },
    { key: 'desc', name: 'Mayor porcentaje' },
    ...codes,
  ],
};

export function OrderPicker({
  kind,
  value,
  onChange,
  label = 'Ordenar por',
  className,
}: {
  kind: keyof typeof orders;
  value: string;
  onChange: (value: string) => void;
  label?: string;
  className?: string;
}) {
  const Icon = [
    'asc',
    'az',
    'least',
    'leastImpact',
    'place',
    'oldest',
  ].includes(value)
    ? ArrowUpNarrowWide
    : ArrowDownWideNarrow;
  const picker = (
    <FilterPicker
      required
      searchable={false}
      label={label}
      noun="orden"
      allLabel="Ordenar"
      options={orders[kind]}
      value={value}
      onChange={onChange}
      className={className ? undefined : styles.field}
    />
  );
  return className ? (
    <div className={className} data-units={kind === 'units' || undefined}>
      <Icon size={16} aria-hidden />
      {picker}
    </div>
  ) : (
    picker
  );
}
