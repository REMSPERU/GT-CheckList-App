'use client';
import {
  calendarOverrides,
  setCalendarOverride,
} from '@/modules/operability/repositories/reports';

import { SelectField } from '@/components/ui/select-field';
import { useEffect, useState } from 'react';
import { formatDate } from '@/utils/date';
import styles from './operation-history.module.css';

interface Day {
  work_day: string;
  is_working_day: boolean;
}
export function OperationDayOverrides({
  propertyId,
  latest,
  onChange,
}: {
  propertyId: string;
  latest: string;
  onChange: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(latest);
  const [working, setWorking] = useState(false);
  const [dates, setDates] = useState<Day[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let active = true;
    async function load() {
      setBusy(true);
      setError('');
      try {
        const { data, error } = await calendarOverrides(propertyId);
        if (error) throw error;
        if (active) setDates(data);
      } catch {
        if (active)
          setError('No se pudo consultar el calendario. Vuelve a abrirlo.');
      } finally {
        if (active) setBusy(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [open, propertyId]);
  async function save(date: string, remove: boolean) {
    setBusy(true);
    setError('');
    try {
      const row = { work_day: date, is_working_day: working };
      const { error } = await setCalendarOverride(propertyId, row, remove);
      if (error) throw error;
      setDates(prev =>
        [
          ...prev.filter(x => x.work_day !== date),
          ...(remove ? [] : [row]),
        ].sort((a, b) => b.work_day.localeCompare(a.work_day)),
      );
      onChange();
    } catch {
      setError('No se pudo guardar el cambio. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.calendar}>
      <button
        type="button"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen(!open)}>
        {open ? 'Cerrar calendario' : 'Calendario del inmueble'}
      </button>
      {open && (
        <div>
          <p>
            El gráfico usa los días programados y los feriados registrados.
            Estas excepciones solo cambian el gráfico de este inmueble.
          </p>
          <form
            onSubmit={e => {
              e.preventDefault();
              void save(day, false);
            }}>
            <input
              type="date"
              aria-label="Fecha especial"
              value={day}
              required
              onChange={e => setDay(e.target.value)}
            />
            <SelectField
              ariaLabel="Tipo de día"
              value={working ? 'yes' : 'no'}
              onChange={v => setWorking(v === 'yes')}
              options={[
                { value: 'no', label: 'No laborable' },
                { value: 'yes', label: 'Laborable' },
              ]}
            />
            <button disabled={busy} type="submit">
              Guardar
            </button>
          </form>
          {error && <p role="alert">{error}</p>}
          {dates.map(d => (
            <div key={d.work_day}>
              {formatDate(d.work_day)} ·{' '}
              {d.is_working_day ? 'Laborable' : 'No laborable'}{' '}
              <button
                type="button"
                disabled={busy}
                aria-label={'Quitar excepción del ' + formatDate(d.work_day)}
                onClick={() => void save(d.work_day, true)}>
                Quitar
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
