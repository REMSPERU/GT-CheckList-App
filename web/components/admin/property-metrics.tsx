import { formatDate } from '@/utils/date';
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
        metrics?.basis === 'assets' ? 'Cobertura de activos' : 'Peso evaluado',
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
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
        {snapshot?.day && <span>Cierre del {formatDate(snapshot.day)} · </span>}
        {count && metrics ? (
          <span>
            {metrics.assessed_assets} de {count}{' '}
            {count === 1 ? 'activo evaluado' : 'activos evaluados'}{' '}
            <strong className="whitespace-nowrap text-slate-700">
              ({percent((100 * metrics.assessed_assets) / count)})
            </strong>
          </span>
        ) : (
          <span>
            {snapshot?.day ? 'Sin evaluación' : 'Pendiente del primer cierre'}
          </span>
        )}
        {snapshot?.pending && (
          <span className="font-semibold text-amber-900">Cierre pendiente</span>
        )}
        {snapshot &&
          snapshot.revision > 1 &&
          (compact || !snapshot.correction) && (
            <span className="ml-2 rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-900">
              Recalculado
            </span>
          )}
      </div>
    </section>
  );
}
