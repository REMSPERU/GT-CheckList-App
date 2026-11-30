import Image from 'next/image';
import { MapPin } from 'lucide-react';
// Foto de demostración de Sean Pollock, bajo la licencia de Unsplash.
import building from './building-demo.webp';

import {
  OperabilityIndicator,
  OperabilityPhotoLine,
  type IndicatorVariant,
} from '@/components/admin/operability-indicator';

export function OperabilityDemoCard({
  percentage,
  variant,
}: {
  percentage: number;
  variant: IndicatorVariant;
}) {
  const circular = variant === 'ring';
  const title = (
    <div className={circular ? 'text-center' : 'flex-1 px-5 py-4 sm:px-6'}>
      <h3 className="m-0 text-xl font-semibold tracking-tight text-[#0b2d25]">
        Edificio de demostración
      </h3>
      <p
        className={`mt-1 flex items-center gap-1.5 text-sm text-slate-600 ${circular ? 'justify-center' : ''}`}>
        <MapPin size={14} aria-hidden="true" className="shrink-0" />
        <span>Av. Principal 120</span>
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
        {variant === 'bar' && <OperabilityPhotoLine percentage={percentage} />}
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
