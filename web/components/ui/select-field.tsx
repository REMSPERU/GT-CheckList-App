'use client';

import { memo } from 'react';
import { FilterPicker } from './filter-picker';
import styles from './select-field.module.css';

export interface SelectFieldProps {
  value: string;
  options: readonly { value: string; label: string; selectedLabel?: string }[];
  onChange: (value: string) => void;
  className?: string;
  ariaLabel?: string;
  placeholder?: string;
  searchable?: boolean;
  clearable?: boolean;
  disabled?: boolean;
  required?: boolean;
  compact?: boolean;
}

export const SelectField = memo(function SelectField({
  value,
  options,
  onChange,
  className,
  placeholder = 'Seleccionar',
  ariaLabel = placeholder,
  searchable = false,
  clearable = false,
  disabled,
  required = false,
  compact,
}: SelectFieldProps) {
  return (
    <FilterPicker
      className={[styles.field, compact && styles.compact, className]
        .filter(Boolean)
        .join(' ')}
      label={ariaLabel}
      noun="opción"
      allLabel={placeholder}
      options={options.map(({ value: key, label: name, selectedLabel }) => ({
        key,
        name,
        selectedLabel,
      }))}
      value={value}
      onChange={onChange}
      required
      mandatory={required}
      clearable={clearable}
      disabled={disabled}
      searchable={searchable}
    />
  );
});

export function SearchableSelect(props: SelectFieldProps) {
  return <SelectField {...props} searchable />;
}
