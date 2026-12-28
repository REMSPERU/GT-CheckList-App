import { GlobalFonts } from '@napi-rs/canvas';
import { join } from 'node:path';

const family = 'GemaSans';
let ready = false;

/** Carga las dos variantes de Liberation Sans incluidas en pdfjs-dist.
 * El servidor de producción puede no tener fuentes del sistema.
 */
export function preparePdfFonts() {
  if (ready) return;
  const directory = join(
    process.cwd(),
    'node_modules/pdfjs-dist/standard_fonts',
  );
  for (const weight of ['Regular', 'Bold']) {
    const path = join(directory, 'LiberationSans-' + weight + '.ttf');
    if (!GlobalFonts.registerFromPath(path, family)) {
      throw new Error('No se pudo cargar la fuente del PDF.');
    }
  }
  ready = true;
}

/** Evita entregar un documento sin texto si falla el motor de fuentes. */
export function checkPdfText(ctx: {
  font: string;
  measureText(text: string): { width: number };
}) {
  for (const style of ['10px GemaSans', 'bold 10px GemaSans']) {
    ctx.font = style;
    if (!(ctx.measureText('Código · Ubicación').width > 0)) {
      throw new Error('No se pudo preparar el texto del PDF.');
    }
  }
}
