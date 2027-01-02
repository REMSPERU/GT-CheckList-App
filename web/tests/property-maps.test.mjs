import test from 'node:test';
import assert from 'node:assert/strict';
import { createJiti } from 'jiti';
import { fileURLToPath } from 'node:url';
const load = createJiti(import.meta.url, {
  alias: { '@': fileURLToPath(new URL('../', import.meta.url)) },
});
const { mapHref, parseMapLink, shortMapUrl } = load(
  '../modules/properties/domain/maps',
);
const { resolveMapLink } = load('../services/admin/resolve-map-link');
const root = 'https://www.google.com/maps/';
const exact = { lat: -12.01, lon: -77.02 };
test('Maps usa el marcador en vez del centro y respeta latitud y longitud', () => {
  for (const link of [
    'https://maps.google.com/?q=-12.01%2C%20-77.02',
    root + 'place/Edificio/@-12,-77,16z/data=!4m6!3d-12.01!4d-77.02!16sXYZ',
    root + 'dir/?api=1&destination=-12.01,-77.02',
    mapHref(exact.lat, exact.lon),
    root + 'place/-12.01,-77.02',
  ])
    assert.deepEqual(parseMapLink(link), exact);
  assert.equal(parseMapLink(root + '@-12,-77,18z'), null);
});
test('Maps descarta otros dominios, direcciones sin punto y valores inválidos', () => {
  for (const link of [
    root + '?q=93,1',
    root + '?q=0,0',
    root + '?ll=-12,-77',
    root + '?center=-12,-77',
    root + '?q=0,181',
    root + 'place/Edificio/@-12,-77,14z',
    root + 'dir/A/B/@-12,-77,15z',
    root + 'dir/A/B/data=!3d-12.01!4d-77.02',
    root + 'place/%xx',
    'https://google.com.example/maps/?q=2,1',
    'https://example.org/?q=1,2',
    'texto',
  ])
    assert.equal(parseMapLink(link), null);
});
test('el enlace corto se resuelve sin reenviar parámetros ni seguir destinos externos', async () => {
  const short = 'https://maps.app.goo.gl/abc123';
  const signal = new AbortController().signal;
  assert.equal(shortMapUrl(short + '?g_st=123'), short);
  assert.equal(
    shortMapUrl('https://goo.gl/maps/ABC123'),
    'https://goo.gl/maps/ABC123',
  );
  for (const target of [mapHref(-12.01, -77.02), 'https://example.org/']) {
    let calls = 0;
    const point = await resolveMapLink(short, signal, async (url, init) => {
      calls++;
      assert.equal(url, short);
      assert.equal(init.redirect, 'manual');
      return Response.redirect(target);
    });
    assert.equal(calls, 1);
    assert.deepEqual(point, target.includes('google') ? exact : null);
  }
});
