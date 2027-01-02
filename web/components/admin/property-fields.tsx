import { listPropertyCities } from '@/services/admin/properties.service';
import { useState, useEffect } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { FilterPicker } from '@/components/ui/filter-picker';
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
  const [cities, setCities] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    void listPropertyCities(getSupabaseClient(), controller.signal)
      .then(options => {
        if (!controller.signal.aborted) setCities(options);
      })
      .catch(() => {
        // La ciudad se puede escribir incluso sin sugerencias.
      });
    return () => controller.abort();
  }, []);
  return (
    <fieldset
      disabled={disabled}
      className="grid min-w-0 gap-4 min-[440px]:grid-cols-2">
      {fields.map(([key, label, placeholder]) => {
        if (key === 'city')
          return (
            <div className="min-w-0" key={key}>
              <span className="mb-1.5 block text-[13px] font-semibold text-[#284355]">
                Ciudad <span className="text-red-700">*</span>
              </span>
              <FilterPicker
                className="!m-0 !border-[#cbdcde] !bg-white !text-sm [--leaf:#007457] [--ink:#243e50] [&_input]:h-[38px]"
                label="Ciudad"
                noun="ciudad"
                allLabel="Elegir o escribir"
                required
                allowCustom
                showArrow
                value={values.city}
                onChange={setters.city}
                disabled={disabled}
                options={Array.from(
                  new Set([...cities, values.city].filter(Boolean)),
                ).map(key => ({ key, name: key }))}
              />
            </div>
          );
        const numeric = key === 'floor' || key === 'basement';
        return (
          <label
            key={key}
            className={
              key === 'name' || key === 'address' ? 'col-span-full' : 'min-w-0'
            }>
            <span className="mb-1.5 block text-[13px] font-semibold text-[#284355]">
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
              className="w-full min-w-0 rounded-lg border border-[#cbdcde] bg-white px-3 py-2 text-sm font-normal text-slate-800 outline-none transition focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
            />
          </label>
        );
      })}
    </fieldset>
  );
}
