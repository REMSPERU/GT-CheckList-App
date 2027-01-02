import { PropertyMap } from './property-map';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Link2, X } from 'lucide-react';
import type { PropertyInfo } from '@/app/api/admin/property-info/schema';
import {
  parseMapLink,
  mapHref,
  shortMapUrl,
  type MapPoint,
} from '@/modules/properties/domain/maps';
import { fetchWithAuth } from '@/services/auth/auth.service';
import { LoadingSpinner } from '@/components/ui/request-status';
import s from './property-information.module.css';

export function LocationFields({
  info,
  radius,
}: {
  info: PropertyInfo;
  radius: number | null;
}) {
  const [lat, setLat] = useState(String(info.coords?.[1] ?? ''));
  const [lon, setLon] = useState(String(info.coords?.[0] ?? ''));
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => active.current?.abort(), []);
  function reset() {
    active.current?.abort();
    active.current = null;
    setLink(null);
    setPending(false);
    setError('');
    input.current?.setCustomValidity('');
  }
  function apply(pin: MapPoint) {
    setLat(String(pin.lat));
    setLon(String(pin.lon));
  }
  async function change(raw: string) {
    reset();
    const value = raw.trim();
    if (!value) {
      setLat('');
      setLon('');
      return;
    }
    setLink(raw);
    const point = parseMapLink(value);
    if (point) {
      apply(point);
      return;
    }
    const fail = (message: string) => {
      setError(message);
      input.current?.setCustomValidity(message);
    };
    const short = shortMapUrl(value);
    const invalid =
      'Copia el enlace del marcador del inmueble o escribe las coordenadas.';
    if (!short) {
      fail(invalid);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    input.current?.setCustomValidity('Espera a que se lea el enlace.');
    try {
      const res = await fetchWithAuth('/api/admin/property-info?maps=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ link: short }),
        signal: controller.signal,
      });
      const pin = res.ok ? await res.json() : null;
      if (controller.signal.aborted) return;
      if (!pin) {
        fail(
          res.status === 422
            ? invalid
            : 'No se pudo leer el enlace. Inténtalo de nuevo.',
        );
        return;
      }
      apply(pin);
      input.current?.setCustomValidity('');
    } catch {
      if (!controller.signal.aborted)
        fail('No se pudo leer el enlace. Revisa tu conexión.');
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  const valid =
    lat !== '' &&
    lon !== '' &&
    Math.abs(Number(lat)) <= 90 &&
    Math.abs(Number(lon)) <= 180 &&
    (Number(lat) !== 0 || Number(lon) !== 0);
  const point = valid ? { lat: Number(lat), lon: Number(lon) } : null;
  const displayLink = link ?? (point ? mapHref(point.lat, point.lon) : '');
  return (
    <>
      <div className={s.wide}>
        <div className={s.mapHeading}>
          <label htmlFor="maps-input">Enlace de Google Maps</label>
          {valid && !pending && !error && (
            <a
              target="_blank"
              rel="noreferrer"
              href={mapHref(Number(lat), Number(lon))}>
              Ver punto <ArrowUpRight size={14} />
            </a>
          )}
        </div>
        <div className={s.mapInput} data-error={!!error}>
          <Link2 size={16} />
          <input
            id="maps-input"
            ref={input}
            type="text"
            inputMode="url"
            autoComplete="off"
            value={displayLink}
            onFocus={e => e.currentTarget.select()}
            onChange={e => void change(e.target.value)}
            placeholder="Pega el enlace del inmueble"
            aria-invalid={!!error}
            aria-describedby="map-feedback"
          />
          {pending && <LoadingSpinner />}
          {displayLink && (
            <button
              type="button"
              aria-label={
                error || pending ? 'Descartar enlace' : 'Quitar ubicación'
              }
              onClick={() => {
                if (error || pending) reset();
                else void change('');
                input.current?.focus();
              }}>
              <X size={15} />
            </button>
          )}
        </div>
        <span
          className={s.mapFeedback}
          id="map-feedback"
          role="status"
          data-error={!!error}>
          {error || (pending ? 'Leyendo enlace…' : '')}
        </span>
      </div>
      <div className={s.wide}>
        <PropertyMap
          point={point}
          onPick={value => {
            reset();
            apply(value);
          }}
        />
      </div>
      <label>
        Latitud
        <input
          type="number"
          min={-90}
          max={90}
          step="any"
          value={lat}
          name="lat"
          onChange={e => {
            reset();
            setLat(e.target.value);
          }}
        />
      </label>
      <label>
        Longitud
        <input
          type="number"
          min={-180}
          max={180}
          step="any"
          value={lon}
          name="lon"
          onChange={e => {
            reset();
            setLon(e.target.value);
          }}
        />
      </label>
      {!!radius &&
        (lat !== String(info.coords?.[1] ?? '') ||
          lon !== String(info.coords?.[0] ?? '')) && (
          <p className={s.visitHint} role="status">
            El nuevo punto se usará para verificar las visitas en un radio de{' '}
            {radius} m.
          </p>
        )}
    </>
  );
}
