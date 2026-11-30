import Image from 'next/image';
import Link from 'next/link';
import { Building2, MapPin } from 'lucide-react';

import type { AdminPropertyRow } from '@/types/admin';
import { StatusBadge } from '@/components/ui/status-badge';
import { OperabilityIndicator } from '@/components/admin/operability-indicator';
import type { PropertyHvacOperability } from '@/services/admin/properties.service';

interface PropertiesGridProps {
  items: AdminPropertyRow[];
  isLoading: boolean;
  operability: Record<string, PropertyHvacOperability>;
}

export function PropertiesGrid({
  items,
  isLoading,
  operability,
}: PropertiesGridProps) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-5 max-[640px]:grid-cols-1">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="animate-pulse rounded-2xl border border-slate-200 bg-white/70 shadow-xs">
            <div className="aspect-[16/10] rounded-t-2xl bg-slate-200" />
            <div className="grid gap-3 p-5">
              <div className="h-5 w-3/4 rounded-lg bg-slate-200" />
              <div className="h-4 w-1/2 rounded-lg bg-slate-100" />
              <div className="h-4 w-full rounded-lg bg-slate-100" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="grid min-h-[260px] place-items-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-5 py-10 text-center">
        <div>
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100/80 text-slate-400">
            <Building2 size={28} strokeWidth={1.5} />
          </div>
          <strong className="block text-lg text-slate-900">
            Sin inmuebles
          </strong>
          <p className="mb-0 mt-2 text-sm text-slate-500">
            No se encontraron inmuebles con los filtros actuales.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <p className="m-0 text-sm font-bold text-slate-500">
        {items.length} inmueble{items.length === 1 ? '' : 's'}
      </p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-5 max-[640px]:grid-cols-1">
        {items.map(item => (
          <PropertyCard
            key={item.id}
            property={item}
            operability={operability[item.id]}
          />
        ))}
      </div>
    </>
  );
}

const NEXT_IMAGE_ALLOWED_HOSTS = [
  'encrypted-tbn0.gstatic.com',
  'images.unsplash.com',
  'placehold.co',
  'static.wixstatic.com',
];

function isNextImageSafe(url: string): boolean {
  if (url.startsWith('/')) return true;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    return (
      host.endsWith('.supabase.co') || NEXT_IMAGE_ALLOWED_HOSTS.includes(host)
    );
  } catch {
    return false;
  }
}

function PropertyCard({
  property,
  operability,
}: {
  property: AdminPropertyRow;
  operability?: PropertyHvacOperability;
}) {
  const useNextImage = property.image_url
    ? isNextImageSafe(property.image_url)
    : false;

  return (
    <Link
      href={`/admin/inmuebles/${property.id}`}
      className={`group flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#d9e3de] bg-white text-inherit no-underline shadow-xs transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 ${
        property.is_active === false
          ? 'opacity-70 grayscale-[25%] hover:grayscale-0 hover:opacity-100'
          : ''
      }`}>
      {/* Image section */}
      <div className="relative aspect-[16/10] max-h-56 overflow-hidden bg-gradient-to-br from-slate-100 to-slate-200">
        {/* Status Badge */}
        {property.is_active === false ? (
          <StatusBadge
            variant="inactive"
            className="absolute left-3 top-3 z-10 shadow-sm backdrop-blur-sm"
          />
        ) : null}

        {property.image_url ? (
          useNextImage ? (
            <Image
              className="object-cover transition-transform duration-500 group-hover:scale-105"
              src={property.image_url}
              alt={property.name}
              fill
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            />
          ) : (
            <img
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              src={property.image_url}
              alt={property.name}
            />
          )
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-50 via-slate-100 to-emerald-50 text-slate-300">
            <Building2 size={48} strokeWidth={1.2} />
          </div>
        )}
      </div>

      {/* Content section */}
      <div className="relative -mt-8 flex flex-1 flex-col items-center gap-3 px-5 pb-4 text-center sm:px-6">
        <OperabilityIndicator
          percentage={operability?.percent ?? null}
          variant="ring"
        />
        <div className="grid gap-1">
          <h3 className="m-0 min-w-0 break-words text-pretty text-xl font-semibold leading-tight tracking-tight text-[#0b2d25] transition-colors group-hover:text-emerald-800">
            {property.name}
          </h3>
        </div>

        <div className="grid gap-1.5">
          {property.city ? (
            <div className="flex items-center justify-center gap-1.5 text-sm text-slate-600">
              <MapPin
                size={15}
                strokeWidth={1.5}
                className="shrink-0 text-slate-400"
              />
              <span className="font-semibold">{property.city}</span>
            </div>
          ) : null}
          {property.address ? (
            <p className="m-0 line-clamp-2 text-[0.82rem] leading-relaxed text-slate-500">
              {property.address}
            </p>
          ) : null}
        </div>
        {operability && operability.hvac_assets > 0 && (
          <p className="m-0 text-xs text-slate-600">
            {operability.assessed_assets} de {operability.hvac_assets} activos
            de climatización evaluados
          </p>
        )}
      </div>
    </Link>
  );
}
