import { FilterPicker, type PickerProps } from '@/components/ui/filter-picker';

export function SubcategoryPicker(props: PickerProps) {
  return (
    <FilterPicker
      {...props}
      label="Subcategoría de activos"
      allLabel="Todas las subcategorías"
      noun="subcategoría"
      grouped
    />
  );
}
