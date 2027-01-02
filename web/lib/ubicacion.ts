export interface UbicacionOption {
  value: string;
  label: string;
}

const SPECIAL_LOCATION_OPTIONS: UbicacionOption[] = [
  { value: 'AZOTEA', label: 'Azotea' },
  { value: 'SEMISOTANO', label: 'Semisótano' },
  { value: 'MEZANINE', label: 'Mezanine' },
];

const FLOOR_LOCATION_OPTIONS = Array.from({ length: 32 }, (_, index) => ({
  value: String(index + 1),
  label: `Piso ${index + 1}`,
}));

const BASEMENT_LOCATION_OPTIONS = Array.from({ length: 15 }, (_, index) => ({
  value: `-S${index + 1}`,
  label: `Sótano ${index + 1}`,
}));

export const UBICACION_OPTIONS: UbicacionOption[] = [
  ...SPECIAL_LOCATION_OPTIONS,
  ...FLOOR_LOCATION_OPTIONS,
  ...BASEMENT_LOCATION_OPTIONS,
];

/** Formats the canonical location code for display. */
export function formatUbicacion(ubicacion: string | null | undefined): string {
  if (!ubicacion?.trim()) return 'Sin ubicación';

  const normalized = ubicacion.trim().toUpperCase();
  if (normalized === 'AZOTEA') return 'Azotea';
  if (normalized === 'SEMISOTANO') return 'Semisótano';
  if (normalized === 'MEZANINE') return 'Mezanine';

  const basement = normalized.match(/^-S(\d+)$/);
  if (basement) return `Sótano ${basement[1]}`;

  if (/^[1-9]\d*$/.test(normalized)) return `Piso ${normalized}`;

  return ubicacion.trim();
}

export function locationText(floor: string | null, detail: string | null) {
  const place = floor?.trim()
    ? formatUbicacion(floor.trim().replace(/^P(\d+)$/i, '$1'))
    : '';
  const zone = detail?.trim();
  if (
    zone &&
    place &&
    (zone.toUpperCase() === floor?.trim().toUpperCase() ||
      zone.toUpperCase() === place.toUpperCase())
  )
    return place;
  return [place, zone].filter(Boolean).join(' · ');
}

const locationCollator = new Intl.Collator('es', {
  numeric: true,
  sensitivity: 'base',
});

function floorRank(raw: string | null) {
  const value = raw
    ?.trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  if (!value) return null;
  const basement = value.match(/^-?S(?:OTANO)?\s*(\d+)$/);
  if (basement) return -Number(basement[1]);
  if (value === 'SEMISOTANO') return -0.5;
  if (value === 'MEZANINE') return 1.5;
  if (value === 'AZOTEA') return Number.MAX_SAFE_INTEGER;
  const floor = value.match(/^(?:P(?:ISO)?\s*)?(\d+)$/);
  return floor ? Number(floor[1]) : null;
}

type LocationRow = {
  ubicacion: string | null;
  detalle_ubicacion: string | null;
  codigo: string | null;
};

/** Sigue el recorrido físico. Los niveles desconocidos quedan al final en ambos sentidos. */
export function compareAssetLocation(
  a: LocationRow,
  b: LocationRow,
  descending = false,
) {
  const left = floorRank(a.ubicacion),
    right = floorRank(b.ubicacion);
  if ((left === null) !== (right === null)) return left === null ? 1 : -1;
  const diff =
    left === null || right === null
      ? locationCollator.compare(a.ubicacion ?? '', b.ubicacion ?? '')
      : left - right;
  const area = (x: LocationRow) =>
    locationText(x.ubicacion, x.detalle_ubicacion) ===
    locationText(x.ubicacion, null)
      ? ''
      : (x.detalle_ubicacion?.trim() ?? '');
  return (
    (descending ? -1 : 1) *
    (diff ||
      locationCollator.compare(area(a), area(b)) ||
      locationCollator.compare(a.codigo ?? '', b.codigo ?? ''))
  );
}
