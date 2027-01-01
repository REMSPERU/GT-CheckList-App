import { equipmentQr } from '@/lib/equipment-qr';
import { memo } from 'react';
import Image from 'next/image';
import QRCode from 'react-qr-code';
import type { AdminEquipmentQrRow as Row } from '@/types/admin';
import type { QrConfigState } from '@/components/admin/qr/qr-types';
import { formatUbicacion } from '@/lib/ubicacion';
import s from './qr-designs.module.css';

export const fields = {
  code: 'Código del activo',
  type: 'Tipo de activo',
  floor: 'Ubicación',
  detail: 'Detalle de ubicación',
  guides: 'Guías de corte',
};
export type Fields = Record<keyof typeof fields, boolean>;
export interface Grid {
  cols: number;
  rows: number;
}
import { paper } from './paper';
const { width, height } = paper;
const unit = (mm: number) => (mm * 100) / width + 'cqw';

// Measure at a fixed scale so line breaks do not depend on browser zoom.
function wrap(
  ctx: CanvasRenderingContext2D | null,
  text: string,
  max: number,
  bold = false,
) {
  const lines: string[] = [];
  if (!text) return lines;
  if (ctx) ctx.font = (bold ? 'bold ' : '') + '100px Arial';
  const fits = (v: string) =>
    (ctx ? ctx.measureText(v).width / 100 : v.length * 0.65) <= max;
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const ch of word) {
      if (!fits(line + ch)) {
        lines.push(line);
        line = '';
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function planLabels(
  items: Row[],
  grid: Grid,
  options: Fields,
  logo: boolean,
) {
  const ctx =
    typeof document === 'undefined'
      ? null
      : document.createElement('canvas').getContext('2d');
  const w = width / grid.cols,
    h = height / grid.rows;
  const codeSize = Math.max(2.8, Math.min(4, w * 0.077));
  const textSize = Math.max(2.5, Math.min(3.3, w * 0.065));
  let maxText = 0;
  const labels = items.map(item => {
    const code = wrap(
      ctx,
      options.code ? item.codigo : '',
      (w - 3) / codeSize,
      true,
    );
    const place = [
      options.floor &&
        item.ubicacion?.trim() &&
        formatUbicacion(item.ubicacion),
      options.detail && item.detalle_ubicacion,
    ]
      .filter(Boolean)
      .join(' · ');
    const lines = [
      ...wrap(ctx, options.type ? item.equipmentName : '', (w - 3) / textSize),
      ...wrap(ctx, place, (w - 3) / textSize),
    ];
    maxText = Math.max(
      maxText,
      code.length * codeSize * paper.codeLine +
        lines.length * textSize * paper.textLine,
    );
    return { item, code, lines };
  });
  // Leave a four-module quiet zone even on the smallest QR (21 modules).
  const quiet = paper.quiet;
  const minimum = Math.max(
    18.25,
    ...items.map(
      a => Math.ceil(Math.sqrt(equipmentQr(a.id, a.codigo).length * 8 * (logo ? 4 : 2))) * 0.55,
    ),
  );
  const maxRows = Math.max(
    0,
    Math.floor(height / (minimum * quiet + maxText + 1.2)),
  );
  const maxCols = Math.floor(width / (minimum * quiet + 1.2));
  // Add breathing room inside the cut guides when the grid allows it.
  const edge = Math.max(
    minimum,
    Math.min(86, (w - 4) / quiet, (h - maxText - 6) / quiet),
  );
  const valid = grid.rows <= maxRows && grid.cols <= maxCols;
  return { labels, valid, maxRows, maxCols, edge, codeSize, textSize, grid };
}
type Plan = ReturnType<typeof planLabels>;
const SymbolQr = memo(function SymbolQr({
  value,
  logo,
}: {
  value: string;
  logo: boolean;
}) {
  return <QRCode value={value} level={logo ? 'H' : 'M'} />;
});
export function Sheet({
  plan,
  config,
  start,
  guides,
  focus,
  onPick,
}: {
  plan: Plan;
  config: QrConfigState;
  start: number;
  guides: boolean;
  focus?: string;
  onPick?: (a: Row) => void;
}) {
  const { grid, labels, edge, codeSize, textSize } = plan;
  return (
    <div
      className={s.sheet}
      data-guides={guides}
      style={{
        gridTemplateColumns: 'repeat(' + grid.cols + ', minmax(0,1fr))',
        gridTemplateRows: 'repeat(' + grid.rows + ', minmax(0,1fr))',
      }}>
      {labels
        .slice(start, start + grid.rows * grid.cols)
        .map(({ item, code, lines }) => {
          const content = (
            <>
              <span
                className={s.symbol}
                style={{
                  width: unit(edge),
                  height: unit(edge),
                  marginBlock: unit((edge * 4) / 21),
                }}>
                <SymbolQr value={equipmentQr(item.id, item.codigo)} logo={config.showLogo} />
                {config.showLogo && (
                  <span
                    className={s.brand}
                    style={{
                      width: config.logoSize === 'large' ? '24%' : '19%',
                      borderRadius: config.logoRadius === 'soft' ? '35%' : '8%',
                      fontSize: unit(
                        edge * (config.logoSize === 'large' ? 0.06 : 0.05),
                      ),
                    }}>
                    {config.logoDataUrl ? (
                      <Image
                        src={config.logoDataUrl}
                        alt=""
                        fill
                        unoptimized
                        style={{ objectFit: 'contain' }}
                      />
                    ) : (
                      'GEMA'
                    )}
                  </span>
                )}
              </span>
              {code.map((v, i) => (
                <strong key={i} style={{ fontSize: unit(codeSize) }}>
                  {v}
                </strong>
              ))}
              {lines.map((v, i) => (
                <span
                  key={i}
                  className={s.caption}
                  style={{ fontSize: unit(textSize) }}>
                  {v}
                </span>
              ))}
            </>
          );
          return onPick ? (
            <button
              key={item.id}
              aria-label={'Localizar ' + item.codigo}
              title={item.codigo}
              data-focus={item.id === focus}
              onClick={() => onPick(item)}>
              {content}
            </button>
          ) : (
            <div key={item.id}>{content}</div>
          );
        })}
    </div>
  );
}
