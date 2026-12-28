import { headers } from '../_inventory/export-panel';
import type { QrConfigState } from '@/components/admin/qr/qr-types';
import type { planLabels } from './label-sheet';

async function png(url: string) {
  const image = new Image();
  if (!url.startsWith('data:image/')) throw Error();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error();
  const scale = 256 / Math.max(image.width, image.height);
  const w = image.width * scale,
    h = image.height * scale;
  ctx.drawImage(image, (256 - w) / 2, (256 - h) / 2, w, h);
  return canvas.toDataURL('image/png').split(',')[1];
}
export async function saveLabels(
  plan: ReturnType<typeof planLabels>,
  config: QrConfigState,
  guides: boolean,
  sheet: number | null,
  lot: number | null,
) {
  const { grid, edge, codeSize, textSize } = plan;
  const perPage = grid.rows * grid.cols;
  const selected =
    sheet === null
      ? plan.labels
      : plan.labels.slice(sheet * perPage, (sheet + 1) * perPage);
  const labels = selected.map(({ item, code, lines }) => ({
    id: item.id,
    value: item.codigo,
    code,
    lines,
  }));
  const image =
    config.showLogo && config.logoDataUrl
      ? await png(config.logoDataUrl)
      : null;
  const response = await fetch('/api/admin/activos/qr', {
    method: 'POST',
    headers: { ...(await headers()), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grid,
      labels,
      edge,
      codeSize,
      textSize,
      guides,
      image,
      logo: config.showLogo ? config.logoSize : 'none',
      soft: config.logoRadius === 'soft',
    }),
  });
  if (
    !response.ok ||
    !response.headers.get('content-type')?.includes('application/pdf')
  )
    throw Error();
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.download =
    'GEMA - QR' +
    (lot === null ? '' : ' - Lote ' + (lot + 1)) +
    (sheet === null ? '' : ' - Hoja ' + (sheet + 1)) +
    '.pdf';
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
