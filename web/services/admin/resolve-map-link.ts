import { parseMapLink, shortMapUrl } from '@/modules/properties/domain/maps';
/** Solo se consultan enlaces cortos de Maps. El destino se interpreta sin visitarlo. */
export async function resolveMapLink(
  raw: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
) {
  let current = shortMapUrl(raw);
  if (!current) return null;
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
  for (let i = 0; i < 3 && current; i++) {
    const res = await request(current, {
      redirect: 'manual',
      cache: 'no-store',
      signal: timeout,
      credentials: 'omit',
    });
    await res.body?.cancel();
    const next = res.headers.get('location');
    if (!next || res.status < 300 || res.status >= 400) return null;
    const pin = parseMapLink(next);
    if (pin) return pin;
    current = shortMapUrl(next);
  }
  return null;
}
