import { UBICACION_OPTIONS, locationText } from '@/lib/ubicacion';
import { SelectField } from '@/components/ui/select-field';

export function LocationSelect({
  value,
  onChange,
  empty = 'Sin ubicación',
}: {
  value: string;
  onChange: (next: string) => void;
  empty?: string;
}) {
  const existing =
    value && !UBICACION_OPTIONS.some(o => o.value === value)
      ? [{ value, label: locationText(value, null) || value }]
      : [];
  return (
    <SelectField
      searchable
      ariaLabel="Ubicación"
      value={value}
      onChange={onChange}
      options={[{ value: '', label: empty }, ...existing, ...UBICACION_OPTIONS]}
    />
  );
}
