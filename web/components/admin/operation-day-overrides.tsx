'use client';
import { useEffect, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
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
        const { data, error } = await getSupabaseClient()
          .from('operation_day_overrides')
          .select('work_day,is_working_day')
          .eq('property_id', propertyId)
          .order('work_day', { ascending: false });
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
      const source = getSupabaseClient().from('operation_day_overrides');
      const row = { work_day: date, is_working_day: working };
      const query = remove
        ? source.delete().eq('property_id', propertyId).eq('work_day', date)
        : source.upsert(
            { ...row, property_id: propertyId },
            { onConflict: 'property_id,work_day' },
          );
      const { error } = await query.select('work_day').single();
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
            <select
              aria-label="Tipo de día"
              value={working ? 'yes' : 'no'}
              onChange={e => setWorking(e.target.value === 'yes')}>
              <option value="no">No laborable</option>
              <option value="yes">Laborable</option>
            </select>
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
