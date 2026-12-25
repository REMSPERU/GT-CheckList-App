import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { OperabilityRing, PropertySummary } from './property-summary';
import { percent } from './property-metrics';
import { formatDate } from '@/utils/date';

import type { AdminPropertyRow } from '@/types/admin';
import { StatusBadge } from '@/components/ui/status-badge';

import type { PropertyHvacOperability } from '@/services/admin/properties.service';

interface PropertiesGridProps {
  list: boolean;
  items: AdminPropertyRow[];
  isLoading: boolean;
  operability: Record<string, PropertyHvacOperability>;
}

export function PropertiesGrid({
  list,
  items,
  isLoading,
  operability,
}: PropertiesGridProps) {
  const [selected, setSelected] = useState<{
    id: string;
    down: boolean;
  } | null>(null);
  const current = items.find(p => p.id === selected?.id);
  if (isLoading) {
    return (
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-5">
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
      <div
        className={
          list
            ? 'divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white'
            : 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-5'
        }>
        {items.map(property => (
          <PropertyCard
            key={property.id}
            property={property}
            list={list}
            operability={operability[property.id]}
            open={down => setSelected({ id: property.id, down })}
          />
        ))}
      </div>
      {selected && current && (
        <PropertySummary
          key={current.id}
          property={current}
          downOnly={selected.down}
          onDismiss={() => setSelected(null)}
        />
      )}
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
  open,
  list,
}: {
  property: AdminPropertyRow;
  operability?: PropertyHvacOperability;
  open: (down: boolean) => void;
  list: boolean;
}) {
  const active = property.is_active !== false;
  const value = operability?.percent;
  const day = value != null ? operability?.snapshot?.day : undefined;
  const previousDay = day && operability?.snapshot?.previous ? day : null;
  const down = operability?.snapshot?.down_assets ?? 0;
  const address = property.address?.trim() || property.city;
  const image = property.image_url;
  const photoClass =
    'object-cover size-full scale-110 transition-transform duration-500 motion-safe:group-hover:scale-[1.14]';
  const badge = !active ? (
    <StatusBadge variant="inactive" />
  ) : down > 0 ? (
    <button
      type="button"
      onClick={() => open(true)}
      aria-label={
        down +
        (down === 1 ? ' inoperativo en ' : ' inoperativos en ') +
        property.name
      }
      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-white px-2.5 text-xs font-semibold text-red-800 shadow-sm hover:underline focus-visible:outline-2 focus-visible:outline-red-700">
      <span aria-hidden className="size-1.5 rounded-full bg-red-600" />
      {down} {down === 1 ? 'inoperativo' : 'inoperativos'}
    </button>
  ) : null;
  const metric = active && (
    <button
      type="button"
      aria-label={
        'Operatividad de ' +
        property.name +
        ', ' +
        (value == null ? 'sin evaluación' : percent(value)) +
        (day ? ', cierre del ' + formatDate(day) : '')
      }
      title={day ? 'Cierre del ' + formatDate(day) : undefined}
      onClick={() => open(false)}
      className={
        list
          ? 'min-h-10 px-1 font-semibold text-emerald-900 tabular-nums hover:underline'
          : 'relative rounded-full bg-white p-1.5 shadow-md transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
      }>
      {list ? percent(value) : <OperabilityRing value={value} />}
      {previousDay && (
        <time
          dateTime={previousDay}
          className={
            list
              ? 'block text-xs font-normal text-slate-600'
              : 'absolute top-full right-0 mt-1 whitespace-nowrap rounded-md bg-slate-950/80 px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums'
          }>
          {formatDate(previousDay)}
        </time>
      )}
    </button>
  );
  const href = '/admin/inmuebles/' + property.id;
  if (list)
    return (
      <article className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-slate-50">
        <Link href={href} className="min-w-0 flex-1 basis-44 hover:underline">
          <h3 className="text-sm font-semibold text-slate-900">
            {property.name}
          </h3>
          <span className="text-xs text-slate-600">{address}</span>
        </Link>
        {badge}
        {metric}
      </article>
    );
  return (
    <article className="relative isolate overflow-hidden rounded-xl bg-slate-800 shadow-sm ring-1 ring-black/10 transition-shadow hover:shadow-lg">
      <Link
        href={href}
        className="group relative flex aspect-[1.18] min-h-56 items-end overflow-hidden rounded-xl bg-gradient-to-br from-[#456659] to-[#162b38] p-5 text-white focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white">
        {image ? (
          isNextImageSafe(image) ? (
            <Image
              className={photoClass}
              src={image}
              alt=""
              fill
              sizes="(max-width:640px) 100vw, (max-width:1024px) 50vw, 33vw"
            />
          ) : (
            <img
              className={'absolute inset-0 ' + photoClass}
              src={image}
              alt=""
              loading="lazy"
            />
          )
        ) : (
          <Building2
            aria-hidden
            className="absolute top-1/4 right-4 size-3/5 stroke-1 text-white/15"
          />
        )}
        <span
          aria-hidden
          className="absolute inset-0 bg-gradient-to-t from-[#071729]/95 via-[#0a1c2f]/25 to-transparent"
        />
        <div
          className={
            previousDay
              ? 'relative min-w-0 pt-24 text-white'
              : 'relative min-w-0 pt-16 text-white'
          }>
          <h3 className="text-[1.35rem] leading-tight font-bold tracking-tight text-pretty wrap-anywhere drop-shadow-sm">
            {property.name}
          </h3>
          {address && (
            <p className="mt-1.5 text-sm leading-snug text-white/95">
              {address}
            </p>
          )}
        </div>
      </Link>
      {badge && <div className="absolute top-4 left-3">{badge}</div>}
      {active && <div className="absolute top-3 right-3">{metric}</div>}
    </article>
  );
}
