import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { FilterPicker } from './operation-subcategory-picker';
import s from './property-responses.module.css';

const options = [
  { key: 'recent', name: 'Más recientes' },
  { key: 'oldest', name: 'Más antiguas' },
  { key: 'asc', name: 'Menor porcentaje' },
  { key: 'desc', name: 'Mayor porcentaje' },
  { key: 'az', name: 'Código de A a Z' },
  { key: 'za', name: 'Código de Z a A' },
];

export function ResponseOrder({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const Icon = ['asc', 'az', 'oldest'].includes(value)
    ? ArrowUpNarrowWide
    : ArrowDownWideNarrow;
  return (
    <div className={s.order}>
      <Icon size={16} aria-hidden />
      <FilterPicker
        required
        searchable={false}
        label="Orden de las respuestas"
        noun="orden"
        allLabel="Más recientes"
        options={options}
        value={value || 'recent'}
        onChange={key => onChange(key === 'recent' ? '' : key)}
      />
    </div>
  );
}
