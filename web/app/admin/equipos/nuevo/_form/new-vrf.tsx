import { RequestStatus } from '@/components/ui/request-status';
import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { formatUbicacion } from '@/lib/ubicacion';
import { NewSystemUnits } from '../../sistemas/new-system-units';
import { request } from '../../sistemas/system-data';
import { systemReference } from '../../sistemas/identity';
import type { Asset, Data } from '@/modules/vrv/domain/types';
import s from './form.module.css';
import e from '../../sistemas/system-editor.module.css';

export function NewVrf({
  site,
  busy,
  setBusy,
  children,
  done,
}: {
  site: string;
  busy: boolean;
  setBusy: (value: boolean) => void;
  children: ReactNode;
  done: (created: Asset[], code: string) => void;
}) {
  const [initialCount] = useState(() => {
    const n = Number(
      new URLSearchParams(window.location.search).get('evaporadores'),
    );
    return Number.isInteger(n) && n >= 1 && n <= 99 ? n : 1;
  });
  const [data, load] = useState<Data>();
  const [independent, standalone] = useState(false);
  const [review, show] = useState<Asset[]>();
  const [error, warn] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let alive = true;
    request(site)
      .then(d => {
        if (alive) load(d);
      })
      .catch(err => {
        if (alive) warn(err.message);
      });
    return () => {
      alive = false;
    };
  }, [site, attempt]);
  const id = String(data?.next);
  const code = data ? systemReference(data.prefix, id) : '';
  async function save() {
    if (!data || !review || busy) return;
    warn('');
    setBusy(true);
    try {
      const result = await request(site, {
        version: data.version,
        systems: [{ id, name: code }],
        units: review.map(a => ({ ...a, sys: id })),
      });
      const created = result.units.filter(a => a.sys === id);
      done(
        created.map(a => ({
          ...review.find(u => u.code === a.code)!,
          id: a.id,
        })),
        code,
      );
    } catch (err) {
      warn(err instanceof Error ? err.message : 'No se pudo crear el sistema.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.vrf}>
      {!review && (
        <div className={s.vrfTitle}>
          <h2>
            {independent ? 'Unidad independiente' : 'Sistema VRV/VRF'}{' '}
            {!independent && <small>{code}</small>}
          </h2>
          <button
            type="button"
            className={s.link}
            disabled={busy}
            onClick={() => standalone(!independent)}>
            {independent ? 'Volver al sistema' : 'Crear unidad sin sistema'}
          </button>
        </div>
      )}
      {independent && children}
      <section hidden={independent} className={s.panel}>
        {error && (
          <div role="alert" className={s.warning}>
            {error}{' '}
            <button
              type="button"
              className={s.link}
              onClick={() => {
                warn('');
                show(undefined);
                retry(attempt + 1);
              }}>
              Actualizar inventario
            </button>
          </div>
        )}
        {!data && !error && (
          <RequestStatus className={s.block}>Cargando sistema…</RequestStatus>
        )}
        {data && (
          <div hidden={!!review} className={e.inline}>
            <NewSystemUnits
              inline
              initialCount={initialCount}
              outside
              data={data}
              extra={[]}
              back={() => standalone(true)}
              onAdd={items => {
                show(items);
                window.scrollTo({ top: 0 });
              }}
            />
          </div>
        )}
        {review && (
          <>
            <div className={s.title}>
              <h2>{code}</h2>
              <strong>
                1 condensador · {review.length - 1}{' '}
                {review.length === 2 ? 'evaporador' : 'evaporadores'}
              </strong>
            </div>
            <div className={s.block}>
              {review.map(a => (
                <div key={a.id} className={s.reviewUnit}>
                  <strong>{a.code}</strong>
                  <span>
                    {[formatUbicacion(a.place), a.zone]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <span>
                    {[
                      a.brand,
                      a.model,
                      a.technical?.serie,
                      a.technical?.anio_operacion,
                      a.technical?.formato_interior,
                      a.technical?.caudal_aire != null
                        ? a.technical.caudal_aire + ' CFM'
                        : '',
                      a.technical?.cantidad_compresor != null
                        ? a.technical.cantidad_compresor + ' comp.'
                        : '',
                      a.technical?.capacidad != null
                        ? a.technical.capacidad +
                          ' ' +
                          a.technical.unidad_enfriamiento
                        : '',
                      a.technical?.voltaje != null
                        ? a.technical.voltaje + ' V'
                        : '',
                      a.technical?.refrigerante,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              ))}
            </div>
            <footer className={s.bottom}>
              <button
                type="button"
                className={s.edit}
                disabled={busy}
                onClick={() => {
                  warn('');
                  show(undefined);
                }}>
                <ArrowLeft size={15} />
                Editar
              </button>
              <button type="button" disabled={busy} onClick={save}>
                {busy ? 'Creando…' : 'Crear sistema'}
                <Check size={16} />
              </button>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
