import { hvacReport } from '@/lib/hvac-services';
import type { PropertyHvacOperability } from '@/services/admin/properties.service';

const number = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });
export function percent(value: number | null | undefined) {
  return value == null ? '—' : number.format(value) + ' %';
}

export function PropertyMetrics({
  metrics,
  compact = false,
}: {
  metrics?: PropertyHvacOperability;
  compact?: boolean;
}) {
  const snapshot = metrics?.snapshot;
  const service =
    compact && snapshot?.hvac
      ? hvacReport(snapshot.hvac, snapshot.units).score
      : null;
  const quality = metrics?.percent;
  const coverage = metrics?.coverage;
  const count = metrics?.hvac_assets ?? 0;
  const bars = [
    {
      label: 'Operatividad evaluada',
      value: quality,
      color:
        quality != null && quality < 75
          ? quality < 50
            ? 'bg-rose-600'
            : 'bg-amber-500'
          : 'bg-emerald-600',
    },
    {
      label:
        metrics?.basis === 'assets'
          ? 'Cobertura de activos'
          : 'Cobertura del peso',
      value: coverage,
      color: 'bg-sky-600',
    },
  ];
  return (
    <section
      aria-label="Indicadores del inmueble"
      className={
        'w-full rounded-xl border border-slate-200 bg-white text-left shadow-sm ' +
        (compact ? 'px-3 py-2.5' : 'px-5 py-4')
      }>
      <div className={'grid grid-cols-2 ' + (compact ? 'gap-4' : 'gap-6')}>
        {bars.map(b => (
          <div key={b.label} className="flex min-w-0 flex-col">
            <span
              className={
                (compact ? 'text-[11px]' : 'text-sm') +
                ' flex-1 font-semibold leading-snug text-slate-600'
              }>
              {b.label}
            </span>
            <strong
              className={
                (compact ? 'text-lg' : 'text-2xl') +
                ' mt-1 tabular-nums tracking-tight text-emerald-950'
              }>
              {percent(b.value)}
            </strong>
            <div
              aria-hidden
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className={'h-full rounded-full ' + b.color}
                style={{ width: Math.min(100, b.value ?? 0) + '%' }}
              />
            </div>
          </div>
        ))}
      </div>
      <p className="mb-0 mt-2 text-xs text-slate-500">
        {count
          ? metrics?.assessed_assets + ' de ' + count + ' activos evaluados'
          : 'Sin datos de evaluación'}
      </p>
      {service !== null && (
        <p className="mb-0 mt-1 text-xs font-semibold text-emerald-900">
          Disponibilidad HVAC · {percent(service)}
        </p>
      )}
    </section>
  );
}
