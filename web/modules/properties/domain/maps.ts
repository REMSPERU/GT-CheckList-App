export type MapPoint = { lat: number; lon: number };
const googleHosts = [
  'google.com',
  'google.com.pe',
  'google.es',
  'google.cl',
  'google.com.co',
  'google.com.mx',
];
function mapsUrl(raw: string) {
  try {
    const url = new URL(raw.trim());
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      raw.length > 4096
    )
      return null;
    return url;
  } catch {
    return null;
  }
}
export function shortMapUrl(raw: string) {
  const url = mapsUrl(raw);
  if (!url) return null;
  if (
    (url.hostname === 'maps.app.goo.gl' &&
      /^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) ||
    (url.hostname === 'goo.gl' &&
      /^\/maps\/[A-Za-z0-9_-]+\/?$/.test(url.pathname))
  )
    return url.origin + url.pathname;
  return null;
}
function point(lat: string, lon: string): MapPoint | null {
  const y = Number(lat),
    x = Number(lon);
  return Math.abs(x) <= 180 && Math.abs(y) <= 90 && (x !== 0 || y !== 0)
    ? { lat: y, lon: x }
    : null;
}
export function parseMapLink(raw: string): MapPoint | null {
  const url = mapsUrl(raw);
  if (
    !url ||
    !googleHosts.some(
      domain =>
        url.hostname === 'maps.' + domain ||
        ((url.hostname === domain || url.hostname === 'www.' + domain) &&
          /^\/maps(\/|$)/.test(url.pathname)),
    )
  )
    return null;
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  const params = url.searchParams;
  const pair =
    /^(?:loc:)?\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)(?:\s*\([^)]*\))?$/i;
  // En una ruta el único marcador con coordenadas podría ser el origen.
  if (path.includes('/dir/') || params.has('destination')) {
    const destination = params.get('destination')?.trim().match(pair);
    return destination ? point(destination[1], destination[2]) : null;
  }
  for (const key of ['query', 'q']) {
    const value = params.get(key)?.trim().match(pair);
    if (value) return point(value[1], value[2]);
  }
  const markers = [
    ...(path + '!' + (params.get('data') ?? '')).matchAll(
      /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)(?=!|\/|$)/g,
    ),
  ];
  if (markers.length === 1) return point(markers[0][1], markers[0][2]);
  if (markers.length > 1) return null;
  const place = path
    .match(/\/(?:place|search)\/([^/]+)/)?.[1]
    ?.replaceAll('+', ' ')
    .trim()
    .match(pair);
  if (place) return point(place[1], place[2]);
  // @, ll y center indican el centro visible, no un marcador.
  return null;
}
export function mapHref(lat: number, lon: number) {
  return (
    'https://www.google.com/maps/search/?api=1&query=' +
    encodeURIComponent(lat + ',' + lon)
  );
}
