import Image from 'next/image';
import { MapPin } from 'lucide-react';
// Foto de demostración de Sean Pollock, bajo la licencia de Unsplash.
import building from './building-demo.webp';

type IndicatorVariant = 'bar' | 'segments' | 'ring';

export function OperabilityDemoCard({
  percentage,
  variant,
}: {
  percentage: number;
  variant: IndicatorVariant;
}) {
  const circular = variant === 'ring';
  const tone = getOperabilityTone(percentage);
  const title = (
    <div className={circular ? 'text-center' : 'flex-1 px-5 py-4 sm:px-6'}>
      <h3 className="m-0 text-xl font-semibold tracking-tight text-[#0b2d25]">
        Edificio de demostración
      </h3>
      <p
        className={`mt-1 flex items-center gap-1.5 text-sm text-slate-600 ${circular ? 'justify-center' : ''}`}>
        <MapPin size={14} aria-hidden="true" /> Lima
      </p>
    </div>
  );

  return (
    <article className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#d9e3de] bg-white">
      <div
        className={`relative overflow-hidden bg-[#edf3ef] ${circular ? 'aspect-[16/10] max-h-56' : 'aspect-[2.15] max-h-48'}`}>
        <Image
          src={building}
          alt=""
          fill
          sizes="(max-width: 767px) 100vw, (max-width: 1088px) 50vw, 500px"
          className="object-cover object-[50%_45%]"
        />
        {variant === 'bar' && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-1.5 bg-[#e0e9e3]">
            <div
              className="h-full"
              style={{ width: `${percentage}%`, backgroundColor: tone?.fill }}
            />
          </div>
        )}
      </div>
      {circular ? (
        <div className="relative -mt-8 flex flex-1 flex-col items-center gap-3 px-5 pb-4 sm:px-6">
          <OperabilityIndicator percentage={percentage} variant={variant} />
          {title}
        </div>
      ) : (
        <>
          {title}
          <OperabilityIndicator percentage={percentage} variant={variant} />
        </>
      )}
    </article>
  );
}

const OPERABILITY_COLORS = [
  { minimum: 75, fill: '#27825f', text: '#0b513c' },
  { minimum: 50, fill: '#d6a315', text: '#745400' },
  { minimum: 1, fill: '#dc792f', text: '#8b3f15' },
  { minimum: 0, fill: '#ffffff', text: '#475569' },
] as const;

function getOperabilityTone(percentage: number | null) {
  return percentage === null
    ? undefined
    : OPERABILITY_COLORS.find(({ minimum }) => percentage >= minimum);
}

const SEGMENT_COUNT = 10;

function OperabilityIndicator({
  percentage,
  variant,
}: {
  percentage: number | null;
  variant: IndicatorVariant;
}) {
  const label = 'Operatividad';
  const tone = getOperabilityTone(percentage);
  const value = percentage === null ? 'Sin datos' : `${percentage}%`;

  if (variant === 'ring') {
    return (
      <div className="grid justify-items-center gap-1 text-center">
        <div className="relative isolate grid size-16 place-items-center overflow-hidden rounded-full border-4 border-white bg-white shadow-[0_3px_10px_#16392e20]">
          {percentage !== null && (
            <div
              aria-hidden="true"
              className="absolute inset-0 -z-10 rounded-full"
              style={{
                background: `conic-gradient(${tone?.fill} ${percentage}%, #d2e0d6 0)`,
                maskImage:
                  'radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 4px))',
              }}
            />
          )}
          <strong
            className={`${percentage === null ? 'max-w-[5ch] text-[0.68rem] leading-tight' : 'text-base leading-none'} font-semibold tabular-nums`}
            style={{ color: tone?.text ?? '#475569' }}>
            {value}
          </strong>
        </div>
        <span className="text-xs font-medium text-[#345548]">{label}</span>
      </div>
    );
  }

  return (
    <div
      className={`grid gap-3 border-t border-[#e3ebe6] px-5 py-3.5 sm:px-6 ${variant === 'segments' ? 'bg-[#f7faf8]' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="text-sm font-semibold text-[#345548]">{label}</span>
        {percentage === null ? (
          <span className="text-sm text-slate-600">{value}</span>
        ) : (
          <strong
            className="inline-flex items-center gap-2 rounded-md border border-[#dce6df] px-2.5 py-1 text-base leading-none font-semibold tracking-tight tabular-nums"
            style={{
              color: tone?.text,
              backgroundColor: tone
                ? `color-mix(in srgb, ${tone.fill} 12%, white)`
                : undefined,
            }}>
            {percentage === 0 && (
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full border border-slate-400 bg-white"
              />
            )}
            {value}
          </strong>
        )}
      </div>
      {variant === 'segments' && percentage !== null && (
        <div aria-hidden="true" className="grid grid-cols-10 gap-1.5">
          {Array.from({ length: SEGMENT_COUNT }, (_, index) => {
            const fill = Math.max(
              0,
              Math.min(100, percentage * SEGMENT_COUNT - index * 100),
            );
            return (
              <div
                key={index}
                className="h-2 overflow-hidden rounded-sm bg-[#dce5df]">
                <div
                  className="h-full"
                  style={{ width: `${fill}%`, backgroundColor: tone?.fill }}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
