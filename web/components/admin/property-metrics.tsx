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
  const total = metrics?.hvac_assets ?? 0;
  const assessed = metrics?.assessed_assets ?? 0;
  const pending = total - assessed;
  const partial = assessed > 0 && pending > 0;
  const showWeight = !compact && metrics?.basis === 'weight';
  const bars = [
    {
      label: 'Operatividad',
      value: quality,
      color:
        quality != null && quality < 75
          ? quality < 50
            ? 'bg-rose-600'
            : 'bg-amber-500'
          : 'bg-emerald-600',
    },
    {
      label: 'Activos evaluados',
      value: total > 0 ? (100 * assessed) / total : null,
      color: 'bg-sky-600',
    },
  ];

  return (
    <section
      aria-label="Indicadores del inmueble"
      className={
        'w-full rounded-xl border border-slate-200 bg-white text-left shadow-sm ' +
        (compact ? 'px-3 py-3' : 'px-5 py-4')
      }>
      <div
        className={
          compact ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-2 gap-4 sm:gap-6'
        }>
        {bars.map(b => (
          <div key={b.label} className="flex min-w-0 flex-col">
            <span
              className={
                (compact ? 'text-xs' : 'text-sm') +
                ' flex-1 font-semibold leading-snug text-slate-600'
              }>
              {b.label}
            </span>
            <strong
              className={
                (compact ? 'text-xl' : 'text-2xl') +
                ' mt-1 tabular-nums tracking-tight text-emerald-950'
              }>
              {percent(b.value)}
            </strong>
            <div
              aria-hidden
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className={'h-full rounded-full ' + b.color}
                style={{
                  width: Math.min(100, Math.max(0, b.value ?? 0)) + '%',
                }}
              />
            </div>
          </div>
        ))}
      </div>
      {total > 0 && (
        <div
          className={
            'mt-3 flex min-h-6 flex-wrap items-center text-xs tabular-nums ' +
            (compact ? 'justify-between gap-1.5' : 'gap-x-3 gap-y-1')
          }>
          {partial ? (
            <span className="rounded-md bg-amber-50 px-1.5 py-1 text-[11px] font-semibold text-amber-900">
              Evaluación parcial
            </span>
          ) : (
            <span className="font-medium text-slate-600">
              {assessed ? 'Evaluación completa' : 'Sin evaluación'}
            </span>
          )}
          <span className="font-semibold text-slate-700">
            {assessed} de {total}
            {!compact && (total === 1 ? ' activo' : ' activos')}
          </span>
        </div>
      )}
      {showWeight && assessed === 0 && metrics.coverage != null && (
        <p className="mt-2 text-sm text-slate-600">
          Peso evaluado {percent(metrics.coverage)}
        </p>
      )}
      {showWeight && assessed > 0 && metrics.coverage != null && (
        <p className="mt-2 text-sm text-slate-600">
          <span className="sr-only">Peso evaluado. </span>
          {assessed === 1
            ? 'El activo evaluado representa'
            : 'Los ' + assessed + ' activos evaluados representan'}{' '}
          el{' '}
          <strong className="text-emerald-950">
            {percent(metrics.coverage)}
          </strong>{' '}
          del peso del inmueble.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
        {pending > 0 && (
          <span>
            {pending} {pending === 1 ? 'pendiente' : 'pendientes'}
          </span>
        )}
        {snapshot?.day ? (
          <span>
            {pending > 0 && '· '}Cierre del {formatDate(snapshot.day)}
          </span>
        ) : (
          !total && <span>Pendiente del primer cierre</span>
        )}
        {snapshot?.pending && (
          <span className="font-semibold text-amber-900">Cierre pendiente</span>
        )}
        {!compact &&
          snapshot &&
          snapshot.revision > 1 &&
          !snapshot.correction && (
            <span className="rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-900">
              Recalculado
            </span>
          )}
      </div>
    </section>
  );
}
