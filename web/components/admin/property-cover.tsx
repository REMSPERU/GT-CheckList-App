import Image from 'next/image';
import { useRef } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import s from './property-cover.module.css';
export function PropertyCover({
  src,
  disabled,
  choose,
  remove,
}: {
  src: string | null;
  disabled: boolean;
  choose: (file: File) => void;
  remove: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  function select(image?: File) {
    if (!disabled && image?.type.startsWith('image/')) choose(image);
  }
  return (
    <div
      className={s.cover}
      data-empty={!src}
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        e.preventDefault();
        select(e.dataTransfer.files[0]);
      }}>
      {src && (
        <div className={s.preview}>
          <Image
            fill
            unoptimized
            src={src}
            alt="Portada"
            className="object-cover"
          />
        </div>
      )}
      <div className={s.photoActions}>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => file.current?.click()}>
          <Camera size={15} />
          {src ? 'Cambiar foto' : 'Añadir foto'}
        </Button>
        {src && (
          <button
            type="button"
            className={s.removePhoto}
            aria-label="Quitar foto"
            disabled={disabled}
            onClick={remove}>
            <Trash2 size={15} />
            Quitar
          </button>
        )}
      </div>
      <input
        type="file"
        hidden
        accept="image/*"
        ref={file}
        onChange={e => {
          select(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
