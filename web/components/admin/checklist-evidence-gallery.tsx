'use client';

import { SourceImage } from '@/components/ui/source-image';

import { RequestStatus } from '@/components/ui/request-status';
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Expand,
  ExternalLink,
  X,
} from 'lucide-react';
import v from './checklist-evidence-gallery.module.css';

export interface EvidencePhoto {
  url: string | null;
  label: string;
  caption?: string;
}

interface EvidenceProps {
  photos: EvidencePhoto[];
  index: number;
  setIndex: (index: number) => void;
  open: (index: number) => void;
}

interface PhotoFrame {
  src: string;
  previous?: string;
  failed?: boolean;
}

function EvidenceImage({
  photo,
  expand,
}: {
  photo: EvidencePhoto;
  expand?: { label: string; open: () => void };
}) {
  const [frame, setFrame] = useState<PhotoFrame>();
  const src = photo.url;
  const loading = !!src && frame?.src !== src;
  const missing = !src || (!loading && frame?.failed);
  // Keep the decoded image in place until its replacement can cover it.
  const previous = loading
    ? frame?.failed
      ? undefined
      : frame?.src
    : frame?.previous;
  function settle(event: SyntheticEvent<HTMLImageElement>) {
    // Rapid navigation can finish a request after its slide has been removed.
    if (!src || !event.currentTarget.isConnected) return;
    const failed = event.type === 'error';
    const reduce = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    setFrame({
      src,
      failed,
      previous: failed || reduce ? undefined : previous,
    });
  }
  const picture = (
    <span className={v.picture} aria-busy={loading}>
      {missing ? (
        <span role="status">Foto no disponible</span>
      ) : (
        [previous, src].map(
          url =>
            url && (
              <SourceImage
                key={url}
                src={url}
                alt={url === src ? photo.label : ''}
                aria-hidden={url !== src}
                data-loading={url === src && loading}
                data-blend={url === src && !!previous && !loading}
                onLoad={url === src && loading ? settle : undefined}
                onError={url === src ? settle : undefined}
                onAnimationEnd={() =>
                  setFrame(last => (last?.src === url ? { src: url } : last))
                }
              />
            ),
        )
      )}
      {loading && (
        <RequestStatus className={v.loading}>Cargando foto…</RequestStatus>
      )}
    </span>
  );
  if (!expand) return picture;
  return (
    <button
      className={v.image}
      type="button"
      aria-label={
        missing
          ? 'Foto no disponible'
          : loading
            ? 'Cargando foto'
            : expand.label
      }
      disabled={!!missing || loading}
      onClick={expand.open}>
      {picture}
      {!missing && !loading && (
        <span aria-hidden>
          <Expand size={17} />
        </span>
      )}
    </button>
  );
}

export function EvidencePanel({
  photos,
  index,
  setIndex,
  open,
}: EvidenceProps) {
  const current = photos[index];
  const many = photos.length > 1;
  const label = 'Ampliar foto ' + (index + 1) + ' de ' + photos.length;
  function move(step: number) {
    setIndex((index + step + photos.length) % photos.length);
  }
  return (
    <section
      className={v.evidencePanel}
      aria-label="Evidencia fotográfica"
      onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        move(event.key === 'ArrowRight' ? 1 : -1);
      }}>
      <EvidenceImage
        photo={current}
        expand={{ label, open: () => open(index) }}
      />
      <div className={v.caption}>
        <div aria-live="polite">
          <small>
            Foto {index + 1} de {photos.length}
          </small>
          <h2 title={current.label}>{current.caption ?? current.label}</h2>
        </div>
        {many && (
          <div className={v.arrows}>
            <button
              type="button"
              aria-label="Foto anterior"
              onClick={() => move(-1)}>
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              aria-label="Foto siguiente"
              onClick={() => move(1)}>
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>
      {many && (
        <div className={v.thumbs}>
          {photos.map((photo, i) => (
            <button
              key={i}
              type="button"
              aria-label={'Mostrar foto ' + (i + 1) + ' · ' + photo.label}
              aria-pressed={index === i}
              onClick={() => setIndex(i)}>
              <Thumbnail photo={photo} />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function Thumbnail({ photo }: { photo: EvidencePhoto }) {
  const [failed, setFailed] = useState(false);
  if (!photo.url || failed) return <span>Foto no disponible</span>;
  return (
    <SourceImage
      src={photo.url}
      alt={photo.label}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

export function PhotoViewer({
  photos,
  index,
  onSelect,
}: {
  photos: EvidencePhoto[];
  index: number;
  onSelect: (index: number | null) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const photo = photos[index];
  useEffect(() => {
    const modal = ref.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);
  function closeViewer() {
    const modal = ref.current;
    if (
      !modal ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      onSelect(null);
      return;
    }
    if (modal.dataset.closing) return;
    modal.dataset.closing = 'true';
    const fade = modal.animate(
      [{ opacity: 1 }, { opacity: 0, transform: 'scale(.99)' }],
      { duration: 140, easing: 'ease-out', fill: 'forwards' },
    );
    fade.onfinish = () => onSelect(null);
  }
  return (
    <dialog
      ref={ref}
      className={v.viewer}
      aria-label="Fotos del checklist"
      onCancel={e => {
        e.preventDefault();
        closeViewer();
      }}
      onClick={event => {
        if (event.target === event.currentTarget) closeViewer();
      }}
      onKeyDown={event => {
        if (event.key === 'ArrowRight' && index < photos.length - 1)
          onSelect(index + 1);
        if (event.key === 'ArrowLeft' && index > 0) onSelect(index - 1);
      }}>
      <div>
        <header>
          <span aria-live="polite">
            {index + 1} de {photos.length}
          </span>
          {photo.url && (
            <a href={photo.url} target="_blank" rel="noreferrer">
              Abrir original <ExternalLink size={14} aria-hidden />
            </a>
          )}
          <button type="button" aria-label="Cerrar foto" onClick={closeViewer}>
            <X size={20} />
          </button>
        </header>
        <div className={v.fullImage}>
          <EvidenceImage photo={photo} />
        </div>
        <footer>
          {photos.length > 1 && (
            <button
              type="button"
              aria-label="Foto anterior"
              disabled={index === 0}
              onClick={() => onSelect(index - 1)}>
              <ChevronLeft size={20} />
            </button>
          )}
          <span>{photo.label}</span>
          {photos.length > 1 && (
            <button
              type="button"
              aria-label="Foto siguiente"
              disabled={index === photos.length - 1}
              onClick={() => onSelect(index + 1)}>
              <ChevronRight size={20} />
            </button>
          )}
        </footer>
      </div>
    </dialog>
  );
}
