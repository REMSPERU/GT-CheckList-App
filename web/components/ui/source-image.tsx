import type { ComponentProps } from 'react';

/** Fotos externas y evidencias con medidas desconocidas o URL firmada.
 * El navegador carga la fuente original sin enviarla al optimizador de Next.
 */
export function SourceImage({
  alt,
  ...props
}: ComponentProps<'img'> & { alt: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- conservar la URL firmada y las dimensiones originales
  return <img alt={alt} {...props} />;
}
