import { SelectField } from './select-field';

const sizes = [30, 50, 100].map(size => ({
  value: String(size),
  label: size + ' / pág',
}));

export function PageSizePicker({
  value,
  onChange,
  setPage,
}: {
  value: number;
  onChange: (size: number) => void;
  setPage: (page: number) => void;
}) {
  return (
    <div className="w-28">
      <SelectField
        compact
        ariaLabel="Resultados por página"
        value={String(value)}
        options={sizes}
        onChange={v => {
          onChange(Number(v));
          setPage(1);
        }}
      />
    </div>
  );
}
