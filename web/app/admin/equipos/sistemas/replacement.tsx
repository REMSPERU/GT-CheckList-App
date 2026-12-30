import { useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import type { Asset, Data } from './studio';
import { unitCode, unitLabel } from './identity';
import { UBICACION_OPTIONS } from '@/lib/ubicacion';
import s from './studio.module.css';

export type Successor = {
  id: string;
  place?: string;
  model?: string;
  brand?: string;
};
export function Replacement({
  asset,
  data,
  close,
  submit,
  busy,
}: {
  asset: Asset;
  data: Data;
  close: () => void;
  submit: (next: Successor) => void;
  busy: boolean;
}) {
  const [selected, choose] = useState('');
  const [filter, search] = useState('');
  const [place, locate] = useState('');
  const [brand, make] = useState('');
  const [model, describe] = useState('');
  const [review, confirm] = useState(false);
  const options = data.units.filter(
    u => !u.sys && u.code && u.out === asset.out,
  );
  const next = options.find(u => u.id === selected);
  const creating = selected === 'new';
  const name = data.systems.find(x => x.id === asset.sys)?.name;
  const newCode = unitCode(
    data.prefix,
    asset.out,
    data.serials[asset.out ? 'COND' : 'EVA'],
  );
  const noun = asset.out ? 'condensador' : 'evaporador';
  return (
    <>
      <div className={s.body}>
        <div className={s.exchange}>
          <div>
            <small>
              {unitLabel(asset)} · {name}
            </small>
            <b>{asset.code}</b>
          </div>
          <ArrowRight size={16} />
          <div>
            <small>{creating ? 'Nuevo ' + noun : 'Reemplazo'}</small>
            <b>{creating ? newCode : next?.code || 'Por elegir'}</b>
          </div>
        </div>
        {review ? (
          <>
            <p>
              Hoy se dará de baja <b>{asset.code}</b>. Su reemplazo quedará en{' '}
              <b>{name}</b> con ficha y QR propios.
            </p>
            <p>Los registros anteriores seguirán en la ficha original.</p>
          </>
        ) : (
          <>
            <button
              className={s.tab}
              aria-pressed={creating}
              onClick={() => choose(creating ? '' : 'new')}>
              <Plus size={16} />
              Crear {noun}
            </button>
            {creating ? (
              <div className={s.inputs}>
                <label>
                  Ubicación
                  <select value={place} onChange={e => locate(e.target.value)}>
                    <option value="">Elegir ubicación</option>
                    {UBICACION_OPTIONS.map(o => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Marca
                  <input
                    value={brand}
                    maxLength={90}
                    onChange={e => make(e.target.value)}
                  />
                </label>
                <label>
                  Modelo
                  <input
                    value={model}
                    maxLength={90}
                    onChange={e => describe(e.target.value)}
                  />
                </label>
              </div>
            ) : options.length > 0 ? (
              <>
                <label className={s.field}>
                  Elegir {noun} sin asignar
                  {options.length > 5 && (
                    <input
                      value={filter}
                      placeholder="Código, modelo o ubicación"
                      onChange={e => search(e.target.value)}
                    />
                  )}
                </label>
                {options
                  .filter(u =>
                    [u.code, u.model, u.place]
                      .join(' ')
                      .toLowerCase()
                      .includes(filter.trim().toLowerCase()),
                  )
                  .map(u => (
                    <button
                      className={s.tab}
                      key={u.id}
                      aria-pressed={selected === u.id}
                      onClick={() => choose(u.id)}>
                      <b>{u.code}</b>
                      <small>{u.place}</small>
                    </button>
                  ))}
              </>
            ) : (
              <small>
                No hay otra unidad de este tipo disponible en el inmueble.
              </small>
            )}
          </>
        )}
      </div>
      <footer>
        <button
          disabled={busy}
          onClick={() => (review ? confirm(false) : close())}>
          {review ? 'Atrás' : 'Cancelar'}
        </button>
        <button
          className={s.primary}
          disabled={busy || !(creating ? place : next)}
          onClick={() =>
            review
              ? submit(
                  creating
                    ? { id: 'new', place, brand, model }
                    : { id: selected },
                )
              : confirm(true)
          }>
          {review ? 'Dar de baja y reemplazar' : 'Revisar reemplazo'}
        </button>
      </footer>
    </>
  );
}
