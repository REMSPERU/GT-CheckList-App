'use client';
import { useEffect, useRef, useState } from 'react';
import type { Map as LeafletMap, Marker } from 'leaflet';
import { Crosshair, Minus, Plus } from 'lucide-react';
import { LoadingSpinner } from '@/components/ui/request-status';
import type { MapPoint } from '@/modules/properties/domain/maps';
import 'leaflet/dist/leaflet.css';
import s from './property-map.module.css';

interface Props {
  point: MapPoint | null;
  onPick?: (point: MapPoint) => void;
}

export function PropertyMap({ point, onPick }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const latest = useRef({ point, onPick });
  const move = useRef<(next: MapPoint | null) => void>(null);
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>(
    'loading',
  );
  useEffect(() => {
    latest.current = { point, onPick };
  }, [point, onPick]);
  const lat = point?.lat,
    lon = point?.lon;
  useEffect(() => {
    move.current?.(lat == null || lon == null ? null : { lat, lon });
  }, [lat, lon]);
  useEffect(() => {
    const root = container.current;
    if (!root) return;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = () => {
      if (!disposed) setStatus('error');
    };
    void import('leaflet')
      .then(L => {
        if (disposed) return;
        const editing = !!latest.current.onPick;
        const view = L.map(root, {
          zoomControl: false,
          attributionControl: false,
          scrollWheelZoom: false,
          doubleClickZoom: !editing,
          minZoom: 2,
          maxZoom: 19,
          worldCopyJump: true,
          zoomAnimation: false,
          fadeAnimation: false,
          markerZoomAnimation: false,
        });
        map.current = view;
        const initial = latest.current.point;
        view.setView(
          initial ? [initial.lat, initial.lon] : [-12.09, -77.04],
          initial ? 17 : 11,
        );
        let loaded = false;
        const tiles = L.tileLayer(
          'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          { maxZoom: 19 },
        );
        timer = setTimeout(fail, 12000);
        tiles.on('tileload', () => {
          loaded = true;
          clearTimeout(timer);
          if (!disposed) setStatus('ready');
        });
        tiles.on('load', () => {
          if (!loaded) fail();
        });
        tiles.addTo(view);
        const pick = ({ lat, lng }: { lat: number; lng: number }) => {
          const next = L.latLng(lat, lng).wrap();
          latest.current.onPick?.({
            lat: Number(next.lat.toFixed(7)),
            lon: Number(next.lng.toFixed(7)),
          });
        };
        let marker: Marker | undefined;
        const sync = (next: MapPoint | null) => {
          if (!next) {
            marker?.remove();
            marker = undefined;
            return;
          }
          const pos = L.latLng(next.lat, next.lon);
          if (marker?.getLatLng().equals(pos)) return;
          if (!marker) {
            marker = L.marker(pos, {
              draggable: editing,
              keyboard: editing,
              title: editing ? 'Mover ubicación' : 'Ubicación del inmueble',
              icon: L.divIcon({
                className: s.pin,
                iconSize: [26, 26],
                iconAnchor: [13, 30],
              }),
            }).addTo(view);
            marker.on('dragend', () => {
              if (marker) pick(marker.getLatLng());
            });
          } else marker.setLatLng(pos);
          if (!view.getBounds().pad(-0.08).contains(pos))
            view.setView(pos, Math.max(16, view.getZoom()), { animate: false });
        };
        move.current = sync;
        sync(initial);
        if (editing) {
          view.on('click', e => pick(e.latlng));
          view.on('keydown', e => {
            if (e.originalEvent.key === 'Enter') {
              e.originalEvent.preventDefault();
              pick(view.getCenter());
            }
          });
        }
        observer = new ResizeObserver(() =>
          view.invalidateSize({ pan: false }),
        );
        observer.observe(root);
      })
      .catch(fail);
    return () => {
      disposed = true;
      clearTimeout(timer);
      observer?.disconnect();
      move.current = null;
      map.current?.remove();
      map.current = null;
    };
  }, [attempt]);
  return (
    <div className={s.frame} data-edit={!!onPick}>
      <div
        ref={container}
        className={s.canvas}
        role="region"
        aria-label={
          onPick ? 'Selecciona un punto del mapa' : 'Mapa del inmueble'
        }
      />
      <div className={s.tools}>
        <button
          type="button"
          aria-label="Acercar mapa"
          onClick={() => map.current?.zoomIn()}>
          <Plus size={17} />
        </button>
        <button
          type="button"
          aria-label="Alejar mapa"
          onClick={() => map.current?.zoomOut()}>
          <Minus size={17} />
        </button>
        {point && (
          <button
            type="button"
            aria-label="Centrar en el inmueble"
            title="Centrar en el inmueble"
            onClick={() => map.current?.setView([point.lat, point.lon], 17)}>
            <Crosshair size={16} />
          </button>
        )}
      </div>
      {status !== 'ready' && (
        <div className={s.state} role="status">
          {status === 'error' ? (
            <>
              No se pudo cargar el mapa.
              <button
                type="button"
                onClick={() => {
                  setStatus('loading');
                  retry(n => n + 1);
                }}>
                Reintentar
              </button>
            </>
          ) : (
            <>
              <LoadingSpinner />
              Cargando mapa…
            </>
          )}
        </div>
      )}
      <a
        className={s.credit}
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer">
        © OpenStreetMap
      </a>
    </div>
  );
}
