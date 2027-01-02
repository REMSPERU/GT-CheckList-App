import { useState } from 'react';
import { SelectField } from '@/components/ui/select-field';
import { frequency } from './checklist-review';

const options = Object.entries(frequency).map(([value, label]) => ({
  value,
  label,
}));

export function FrequencySelect({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled?: boolean;
  onChange: (next: string) => void;
}) {
  return (
    <SelectField
      ariaLabel="Frecuencia"
      value={value}
      options={options}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

export function ScheduleFrequencyField({
  defaultValue,
}: {
  defaultValue: string;
}) {
  const [value, setValue] = useState(defaultValue);
  return (
    <>
      <input type="hidden" name="frequency" value={value} />
      <FrequencySelect value={value} onChange={setValue} />
    </>
  );
}
