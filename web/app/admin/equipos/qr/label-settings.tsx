'use client';
import { useRef, useState } from 'react';
import { Minus, Plus, ChevronDown } from 'lucide-react';
import { fields, type Fields, type Grid } from './label-sheet';
import type { useAdminQr } from '@/hooks/admin/use-admin-qr';
import s from './qr-designs.module.css';

export const label = (n: number) =>
  n.toLocaleString('es-PE') + (n === 1 ? ' etiqueta' : ' etiquetas');
type Model = ReturnType<typeof useAdminQr>;
export const sizes = [
  ['mini', 'Mini', 5, 7],
  ['extra-compact', 'Reducido', 5, 6],
  ['compact', 'Compacto', 4, 5],
  ['normal', 'Normal', 3, 4],
  ['large', 'Grande', 2, 3],
] as const;
function Stepper({
  name,
  value,
  max,
  update,
}: {
  name: string;
  value: number;
  max: number;
  update: (n: number) => void;
}) {
  const [empty, clear] = useState(false);
  return (
    <div className={s.step}>
      <span>{name}</span>
      <div>
        <button
          aria-label={'Reducir ' + name.toLowerCase()}
          disabled={value <= 1}
          onClick={() => update(value - 1)}>
          <Minus size={13} />
        </button>
        <input
          aria-label={name}
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          value={empty ? '' : value}
          onFocus={e => e.target.select()}
          onKeyDown={e => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onChange={e => {
            const next = e.currentTarget.valueAsNumber;
            clear(!e.currentTarget.value);
            if (Number.isInteger(next))
              update(Math.min(max, Math.max(1, next)));
          }}
          onBlur={() => clear(false)}
        />
        <button
          aria-label={'Aumentar ' + name.toLowerCase()}
          disabled={value >= max}
          onClick={() => update(value + 1)}>
          <Plus size={13} />
        </button>
      </div>
    </div>
  );
}
export function Settings({
  qr,
  grid,
  customize,
  options,
  edit,
}: {
  qr: Model;
  grid: Grid;
  customize: (v: Grid | null) => void;
  options: Fields;
  edit: (v: Fields) => void;
}) {
  const [more, setMore] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const preset = sizes.find(([, , x, y]) => grid.cols === x && grid.rows === y);
  return (
    <section className={s.form}>
      <div className={s.sectionTitle}>
        Distribución <small>{preset?.[1] || 'Personalizada'}</small>
      </div>
      <div className={s.sizes}>
        {sizes.map(([key, name, x, y]) => (
          <button
            key={key}
            onClick={() => {
              qr.setPrintSize(key);
              customize({ cols: x, rows: y });
            }}
            aria-pressed={preset?.[0] === key}
            aria-label={name + ' · ' + label(x * y) + ' por hoja'}
            title={name + ' · ' + label(x * y) + ' por hoja'}>
            <span
              className={s.schema}
              style={{ gridTemplateColumns: 'repeat(' + x + ',1fr)' }}>
              {Array.from({ length: x * y }, (_, i) => (
                <i key={i} />
              ))}
            </span>
            <b>
              {x} × {y}
            </b>
          </button>
        ))}
      </div>
      <div className={s.dimensions}>
        <Stepper
          name="Columnas"
          value={grid.cols}
          max={6}
          update={cols => customize({ ...grid, cols })}
        />
        <Stepper
          name="Filas"
          value={grid.rows}
          max={10}
          update={rows => customize({ ...grid, rows })}
        />
      </div>
      <div className={s.capacity}>{label(grid.cols * grid.rows)} por hoja</div>
      <h3>Contenido</h3>
      {(Object.keys(fields) as (keyof Fields)[]).map(key => (
        <label key={key} className={s.flag}>
          {fields[key]}
          <input
            type="checkbox"
            role="switch"
            checked={options[key]}
            onChange={() => edit({ ...options, [key]: !options[key] })}
          />
        </label>
      ))}
      <div className={s.logoRow}>
        <button
          className={s.adjust}
          onClick={() => setMore(!more)}
          aria-expanded={more}>
          Logo <ChevronDown size={14} />
        </button>
        <input
          type="checkbox"
          role="switch"
          aria-label="Incluir logo"
          checked={qr.config.showLogo}
          onChange={() => qr.setShowLogo(!qr.config.showLogo)}
        />
      </div>
      {more && (
        <div className={s.extras}>
          <input
            hidden
            type="file"
            accept="image/*"
            ref={file}
            onChange={qr.handleLogoChange}
          />
          <button onClick={() => file.current?.click()}>
            {qr.config.logoDataUrl ? 'Cambiar imagen' : 'Subir imagen'}
          </button>
          {qr.config.logoDataUrl && (
            <button onClick={qr.removeLogo}>Quitar imagen</button>
          )}
          <label>
            <input
              type="checkbox"
              checked={qr.config.logoSize === 'large'}
              onChange={e =>
                qr.setLogoSize(e.target.checked ? 'large' : 'normal')
              }
            />{' '}
            Logo grande
          </label>
          <label>
            <input
              type="checkbox"
              checked={qr.config.logoRadius === 'soft'}
              onChange={e =>
                qr.setLogoRadius(e.target.checked ? 'soft' : 'square')
              }
            />{' '}
            Bordes suaves
          </label>
        </div>
      )}
    </section>
  );
}
