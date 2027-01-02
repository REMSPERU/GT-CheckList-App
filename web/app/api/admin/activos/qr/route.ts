import { inventoryAccess } from '@/modules/inventory/domain/access';
import { equipmentQr, permanentQrEnabled } from '@/lib/equipment-qr';
import { PDFDocument, loadImage, type SKRSContext2D } from '@napi-rs/canvas';
import { preparePdfFonts, checkPdfText } from '@/lib/pdf-fonts';
import type { NextRequest } from 'next/server';
import qrcode from 'qrcode-generator';
import { z } from 'zod';
import { requireWebSession } from '@/services/auth/server-auth.service';
import { paper } from '@/app/admin/equipos/qr/paper';

export const runtime = 'nodejs';

const line = z.string().max(250);
const schema = z.object({
  grid: z.object({ cols: z.int().min(1).max(6), rows: z.int().min(1).max(10) }),
  labels: z
    .array(
      z.object({
        id: z.guid(),
        value: z.string().min(1).max(150),
        code: z.array(line).max(16),
        lines: z.array(line).max(60),
      }),
    )
    .min(1)
    .max(100),
  edge: z.number().min(18).max(86),
  codeSize: z.number().min(2.5).max(4),
  textSize: z.number().min(2.5).max(3.4),
  guides: z.boolean(),
  logo: z.enum(['none', 'normal', 'large']),
  soft: z.boolean(),
  image: z.string().max(500000).nullable(),
});
type RequestData = z.infer<typeof schema>;

async function render({
  grid,
  labels,
  edge,
  codeSize,
  textSize,
  guides,
  logo,
  soft,
  image,
}: RequestData) {
  preparePdfFonts();
  const doc = new PDFDocument({ title: 'Etiquetas QR', author: 'GEMA' });
  const scale = 72 / 25.4;
  const w = paper.width / grid.cols,
    h = paper.height / grid.rows;
  const perPage = grid.cols * grid.rows;
  const logoSize = edge * (logo === 'large' ? 0.24 : 0.19);
  let bitmap;
  if (image && logo !== 'none') {
    const data = Buffer.from(image, 'base64');
    if (
      data.length < 24 ||
      data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      data.readUInt32BE(16) > 256 ||
      data.readUInt32BE(20) > 256
    )
      throw Error();
    bitmap = await loadImage(data);
  }
  for (let start = 0; start < labels.length; start += perPage) {
    // The native PDF context also exposes drawImage, absent from the narrower beginPage type.
    const ctx = doc.beginPage(210 * scale, 297 * scale) as SKRSContext2D;
    if (!start) checkPdfText(ctx);
    ctx.scale(scale, scale);
    ctx.translate(10, 10);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [i, entry] of labels.slice(start, start + perPage).entries()) {
      const x = (i % grid.cols) * w,
        y = Math.floor(i / grid.cols) * h,
        center = x + w / 2;
      const lineCode = codeSize * paper.codeLine,
        lineText = textSize * paper.textLine;
      const block =
        entry.code.length * lineCode + entry.lines.length * lineText;
      if (edge * paper.quiet + block > h || edge * paper.quiet > w)
        throw Error();
      const top = y + (h - block - edge) / 2,
        left = center - edge / 2;
      if (guides) {
        ctx.save();
        ctx.lineWidth = 0.15;
        ctx.strokeStyle = '#a0acb0';
        ctx.setLineDash([0.8, 0.65]);
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
      }
      const symbol = qrcode(0, logo === 'none' ? 'M' : 'H');
      symbol.addData(
        equipmentQr(entry.id, entry.value),
        permanentQrEnabled ? 'Alphanumeric' : 'Byte',
      );
      symbol.make();
      const count = symbol.getModuleCount(),
        step = edge / count;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      // One vector path per QR keeps the printed edges sharp at any resolution.
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; ) {
          if (!symbol.isDark(r, c)) {
            c++;
            continue;
          }
          const from = c;
          while (c < count && symbol.isDark(r, c)) c++;
          ctx.rect(left + from * step, top + r * step, (c - from) * step, step);
        }
      }
      ctx.fill();
      if (logo !== 'none') {
        const lx = center - logoSize / 2,
          ly = top + (edge - logoSize) / 2;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(
          lx,
          ly,
          logoSize,
          logoSize,
          logoSize * (soft ? 0.35 : 0.08),
        );
        ctx.clip();
        ctx.fillStyle = 'white';
        ctx.fillRect(lx, ly, logoSize, logoSize);
        if (bitmap) ctx.drawImage(bitmap, lx, ly, logoSize, logoSize);
        else {
          ctx.font = 'bold ' + logoSize * 0.25 + 'px GemaSans';
          ctx.fillStyle = '#00634e';
          ctx.fillText('GEMA', center, top + edge / 2, logoSize * 0.95);
        }
        ctx.restore();
      }
      let cursor = y + (h + edge * paper.quiet - block) / 2;
      ctx.fillStyle = '#111';
      ctx.font = 'bold ' + codeSize + 'px GemaSans';
      for (const text of entry.code) {
        ctx.fillText(text, center, cursor + lineCode / 2, w - 2);
        cursor += lineCode;
      }
      ctx.font = textSize + 'px GemaSans';
      for (const text of entry.lines) {
        ctx.fillText(text, center, cursor + lineText / 2, w - 2);
        cursor += lineText;
      }
    }
    doc.endPage();
  }
  return doc.close();
}
export async function POST(req: NextRequest) {
  const session = await requireWebSession(req).catch(() => null);
  if (!session || !inventoryAccess(session.user.role).allowed)
    return new Response(null, { status: 403 });
  if (Number(req.headers.get('content-length')) > 1200000)
    return new Response(null, { status: 413 });
  const result = schema.safeParse(await req.json().catch(() => null));
  if (!result.success) return new Response(null, { status: 400 });
  try {
    const file = await render(result.data);
    if (inventoryAccess(session.user.role).limited) {
      const { labels } = result.data;
      const ids = labels.map(label => label.id);
      if (ids.some(id => !id)) return new Response(null, { status: 400 });
      const { data, error } = await session.supabase
        .rpc('gema_auditor_inventory_export', {
          p_actor: session.user.id,
          p_title: 'Vigentes',
          selection: { ids },
        })
        .abortSignal(req.signal);
      if (error?.code === '42501') return new Response(null, { status: 403 });
      if (error || !Array.isArray(data))
        return new Response(null, { status: 503 });
      const codes = new Map(data.map(asset => [asset.id, asset.code]));
      if (
        labels.some(label => codes.get(label.id)?.trim() !== label.value.trim())
      )
        return new Response(null, { status: 403 });
    }
    return new Response(new Blob([new Uint8Array(file)]).stream(), {
      headers: {
        'Content-Type': 'application/pdf',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'attachment; filename="GEMA-QR.pdf"',
      },
    });
  } catch {
    return new Response(null, { status: 422 });
  }
}
