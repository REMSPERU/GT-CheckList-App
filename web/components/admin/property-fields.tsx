const fields = [
  ['name', 'Nombre del inmueble', 'Ej. Edificio Premium San Isidro'],
  ['code', 'Código', 'Ej. EP-SI'],
  ['city', 'Ciudad', 'Ej. Lima'],
  ['address', 'Dirección', 'Ej. Av. Javier Prado Este 1230'],
  ['floor', 'Número de pisos', 'Ej. 10'],
  ['basement', 'Número de sótanos', 'Ej. 2'],
] as const;

type FieldName = (typeof fields)[number][0];

export function PropertyFields({
  values,
  setters,
  disabled,
}: {
  values: Record<FieldName, string>;
  setters: Record<FieldName, (next: string) => void>;
  disabled: boolean;
}) {
  return (
    <fieldset
      disabled={disabled}
      className="grid min-w-0 gap-4 min-[440px]:grid-cols-2">
      {fields.map(([key, label, placeholder]) => {
        const numeric = key === 'floor' || key === 'basement';
        return (
          <label
            key={key}
            className={
              key === 'name' || key === 'address' ? 'col-span-full' : 'min-w-0'
            }>
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
              {label}{' '}
              {!numeric && (
                <span className="text-red-700" aria-hidden>
                  *
                </span>
              )}
            </span>
            <input
              id={'property-' + key}
              type={numeric ? 'number' : 'text'}
              required={!numeric}
              min={numeric ? 0 : undefined}
              pattern={numeric ? undefined : String.raw`.*\S.*`}
              placeholder={placeholder}
              value={values[key]}
              onChange={event => setters[key](event.target.value)}
              className="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 outline-none transition focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
            />
          </label>
        );
      })}
    </fieldset>
  );
}
