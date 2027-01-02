import { inventoryAccess } from '@/modules/inventory/domain/access';
import { gunzipSync } from 'node:zlib';
import { PassThrough } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { z } from 'zod';
import { PDFDocument } from '@napi-rs/canvas';
import { preparePdfFonts, checkPdfText } from '@/lib/pdf-fonts';
import type { NextRequest } from 'next/server';
import { requireWebSession } from '@/services/auth/server-auth.service';
import { locationText } from '@/lib/ubicacion';
import {
  assetRow,
  auditorFields,
  csv,
  inventoryFields,
  retirementFields,
  type ReportAsset,
} from '@/app/admin/equipos/_inventory/report-fields';

export const preferredRegion = 'pdx1';

interface Report {
  title: 'Vigentes' | 'Bajas' | 'Historial';
  columns: string[];
  rows: string[][];
  format: 'Excel' | 'PDF' | 'CSV';
}
const titles = {
  Vigentes: 'Activos vigentes',
  Bajas: 'Bajas y reactivaciones',
  Historial: 'Historial de activos',
};
const fmt = (v: number) => v.toLocaleString('es-PE');
const stamp = () =>
  new Date().toLocaleDateString('es-PE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'America/Lima',
  });
const amount = (count: number, history: boolean) =>
  fmt(count) +
  ' ' +
  (history ? 'movimiento' : 'activo') +
  (count === 1 ? '' : 's');
function prepare({ columns, rows, title }: Report) {
  const history = title === 'Historial';
  const site = columns.indexOf('Inmueble');
  const kind = columns.indexOf(title === 'Vigentes' ? 'Tipo' : 'Movimiento');
  const code = columns.indexOf('Código');
  const sort = [site, kind, code].filter(i => i >= 0);
  const compare = new Intl.Collator('es', { numeric: true });
  if (!history && sort.length)
    rows.sort((a, b) => {
      for (const i of sort) {
        const result = compare.compare(a[i], b[i]);
        if (result) return result;
      }
      return 0;
    });
  const totals = new Map<string, number>();
  const stats = new Map<
    string,
    { site: string; kind: string; count: number }
  >();
  for (const row of rows) {
    const name = row[site] || 'Sin inmueble';
    const type = row[kind] || 'Sin especificar';
    totals.set(name, (totals.get(name) ?? 0) + 1);
    const id = JSON.stringify([name, type]);
    const entry = stats.get(id);
    if (entry) entry.count++;
    else stats.set(id, { site: name, kind: type, count: 1 });
  }
  const summary = Array.from(stats.values()).sort(
    (a, b) =>
      compare.compare(a.site, b.site) ||
      b.count - a.count ||
      compare.compare(a.kind, b.kind),
  );
  const headline =
    amount(rows.length, history) +
    (site >= 0
      ? '    ·    ' +
        fmt(totals.size) +
        (totals.size === 1 ? ' inmueble' : ' inmuebles')
      : '');
  return {
    history,
    site,
    kind,
    totals,
    summary,
    headline,
    name: titles[title],
  };
}
function pdf({ title, columns, rows, format }: Report) {
  const { history, site, totals, headline, name } = prepare({
    title,
    columns,
    rows,
    format,
  });
  const group = !history && site >= 0 && columns.length > 1;
  const indices = columns.map((_, i) => i).filter(i => !group || i !== site);
  preparePdfFonts();
  const doc = new PDFDocument({ title: name, author: 'GEMA' });
  const width = 842,
    height = 595,
    left = 29,
    right = width - left,
    area = right - left;
  const today = stamp();
  const weights: Record<string, number> = {
    Código: 116,
    Fecha: 82,
    'Hora (Lima)': 73,
    Inmueble: 162,
    Tipo: 154,
    Ubicación: 146,
    Detalle: 188,
    Estado: 104,
    Categoría: 130,
    Motivo: 145,
    'Fecha efectiva': 96,
    Observaciones: 160,
  };
  const sizes = indices.map(i => weights[columns[i]] || 112);
  const total = sizes.reduce((a, b) => a + b, 0);
  const widths = sizes.map(w => (area * w) / total);
  const x = widths.map(
    (_, i) => left + widths.slice(0, i).reduce((a, b) => a + b, 0),
  );
  let page = 0,
    y = 0;
  function start() {
    const ctx = doc.beginPage(width, height);
    if (!page) checkPdfText(ctx);
    ctx.fillStyle = '#007355';
    ctx.fillRect(left, 22, 4, 30);
    ctx.font = 'bold 16px GemaSans';
    ctx.fillStyle = '#192e43';
    ctx.fillText(name, left + 12, 35);
    ctx.fillStyle = '#506277';
    ctx.font = '10px GemaSans';
    ctx.fillText(headline, left + 12, 51);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#007355';
    ctx.font = 'bold 13px GemaSans';
    ctx.fillText('GEMA', right, 34);
    ctx.fillStyle = '#506277';
    ctx.font = '10px GemaSans';
    ctx.fillText(today, right, 51);
    ctx.fillText('Página ' + ++page, right, height - 14);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#dfe8e9';
    ctx.fillRect(left, height - 29, area, 0.7);
    ctx.fillStyle = '#ebf1f4';
    ctx.fillRect(left, 64, area, 23);
    ctx.font = 'bold 9px GemaSans';
    ctx.fillStyle = '#33465a';
    indices.forEach((j, i) =>
      ctx.fillText(columns[j], x[i] + 6, 79, widths[i] - 10),
    );
    y = 87;
    return ctx;
  }
  let ctx = start();
  function wrap(v: string, w: number) {
    const lines: string[] = [];
    let line = '';
    for (const token of (v.trim() || '—').split(/\s+/)) {
      const candidate = line ? line + ' ' + token : token;
      if (ctx.measureText(candidate).width <= w) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const c of token) {
        if (line && ctx.measureText(line + c).width > w) {
          lines.push(line);
          line = '';
        }
        line += c;
      }
    }
    return [...lines, line];
  }
  let current = '';
  for (const [index, row] of rows.entries()) {
    const building = row[site] || 'Sin inmueble';
    const cells = indices.map((j, i) => {
      ctx.font = columns[j] === 'Código' ? 'bold 9px GemaSans' : '9px GemaSans';
      return wrap(row[j], widths[i] - 13);
    });
    const lines = Math.max(...cells.map(c => c.length));
    let offset = 0;
    while (offset < lines) {
      const band = group && current !== building ? 24 : 0;
      if (y + band + Math.min(37, lines - offset) * 12 + 9 > height - 31) {
        doc.endPage();
        ctx = start();
        current = '';
      }
      if (group && building !== current) {
        current = building;
        ctx.fillStyle = '#e2f3eb';
        ctx.fillRect(left, y, area, 24);
        ctx.fillStyle = '#00583f';
        ctx.font = 'bold 10px GemaSans';
        ctx.fillText(building, left + 6, y + 16, area - 150);
        ctx.textAlign = 'right';
        ctx.font = '10px GemaSans';
        ctx.fillText(amount(totals.get(building)!, false), right - 8, y + 16);
        ctx.textAlign = 'left';
        y += 24;
      }
      const count = Math.min(
        Math.floor((height - 31 - y - 9) / 12),
        lines - offset,
      );
      const h = count * 12 + 9;
      if (index % 2) {
        ctx.fillStyle = '#f6f8fa';
        ctx.fillRect(left, y, area, h);
      }
      cells.forEach((cell, i) => {
        const code = columns[indices[i]] === 'Código';
        ctx.fillStyle = code ? '#153d39' : '#25384b';
        ctx.font = code ? 'bold 9px GemaSans' : '9px GemaSans';
        cell
          .slice(offset, offset + count)
          .forEach((v, k) => ctx.fillText(v, x[i] + 6, y + 14 + k * 12));
      });
      y += h;
      offset += count;
    }
  }
  doc.endPage();
  return doc.close();
}
async function excel(report: Report) {
  const { history, site, kind, summary, headline, name } = prepare(report);
  const { columns, rows } = report;
  const ExcelJS = (await import('exceljs')).default;
  const stream = new PassThrough();
  const bytes = buffer(stream);
  const book = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream,
    useStyles: true,
    useSharedStrings: true,
  });
  book.creator = 'GEMA';
  const today = stamp();
  function sheetFor(
    label: string,
    fields: string[],
    data: (string | number)[][],
    overview: boolean,
  ) {
    const sheet = book.addWorksheet(label, {
      views: [
        {
          state: 'frozen',
          ySplit: 4,
          xSplit: fields.length > 1 ? 1 : 0,
          showGridLines: false,
        },
      ],
      pageSetup: {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        printTitlesRow: '1:4',
      },
    });
    const widths = fields.map((f, j) => {
      const longest = data.reduce(
        (n, r) => Math.max(n, String(r[j]).length),
        0,
      );
      const min = overview ? (j === 0 ? 52 : 24) : f === 'Código' ? 23 : 15;
      return Math.max(
        fields.length === 1 ? 65 : 0,
        min,
        f.length + 7,
        Math.min(overview ? 62 : 45, Math.ceil(longest * 1.12) + 5),
      );
    });
    sheet.columns = widths.map(width => ({ width }));
    function fill(hex: string): import('exceljs').Fill {
      return {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF' + hex },
      };
    }
    function band(index: number, text: string, main: boolean) {
      if (fields.length > 1) sheet.mergeCells(index, 1, index, fields.length);
      const row = sheet.getRow(index);
      row.height = main ? 34 : 25;
      const cell = row.getCell(1);
      cell.value = text;
      cell.fill = fill(main ? 'FFFFFF' : 'EAF5F0');
      cell.font = {
        name: 'Calibri',
        size: main ? 16 : 11,
        bold: main,
        color: { argb: main ? 'FF133149' : 'FF005F47' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      row.commit();
    }
    band(
      1,
      'GEMA    /    ' + name + (overview ? '    ·    Resumen' : ''),
      true,
    );
    band(2, headline + '     ·     ' + today, false);
    sheet.getRow(3).height = 6;
    sheet.getRow(3).commit();
    const head = sheet.getRow(4);
    head.values = fields;
    head.height = 26;
    head.eachCell(cell => {
      cell.font = {
        name: 'Calibri',
        size: 11,
        bold: true,
        color: { argb: 'FFFFFFFF' },
      };
      cell.fill = fill('00664F');
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    });
    head.commit();
    sheet.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: data.length + 4, column: fields.length },
    };
    for (const [i, values] of data.entries()) {
      const line = sheet.addRow(values);
      let lines = 1;
      line.eachCell((cell, j) => {
        const value = String(cell.value ?? '');
        const key = fields[j - 1];
        const numeric = typeof cell.value === 'number';
        const date = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        const effective = value.match(
          /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/,
        );
        if (key === 'Fecha' && date) {
          cell.value = new Date(Date.UTC(+date[3], +date[2] - 1, +date[1]));
          cell.numFmt = 'dd/mm/yyyy';
        } else if (key === 'Fecha efectiva' && effective) {
          cell.value = new Date(
            Date.UTC(
              +effective[1],
              +effective[2] - 1,
              +effective[3],
              Number(effective[4] || 0),
              Number(effective[5] || 0),
            ),
          );
          cell.numFmt = effective[4] ? 'dd/mm/yyyy hh:mm' : 'dd/mm/yyyy';
        }
        if (numeric) cell.numFmt = '#,##0';
        const emphasis = numeric || key === 'Código';
        cell.font = {
          name: 'Calibri',
          size: 11,
          bold: emphasis,
          color: { argb: emphasis ? 'FF005A48' : 'FF263A50' },
        };
        cell.alignment = {
          vertical: 'middle',
          horizontal: numeric ? 'right' : 'left',
          wrapText: true,
          indent: 1,
        };
        if (i % 2) cell.fill = fill('F1F6F7');
        const approx = widths[j - 1] - 5;
        lines = Math.max(
          lines,
          value
            .split(/\r?\n/)
            .reduce((n, v) => n + Math.max(1, Math.ceil(v.length / approx)), 0),
        );
      });
      line.height = Math.min(405, 11 + 16 * lines);
      line.commit();
    }
    sheet.commit();
  }
  if ((site >= 0 || kind >= 0) && summary.length > 1) {
    const names = [
      ...(site >= 0 ? ['Inmueble'] : []),
      ...(kind >= 0 ? [columns[kind]] : []),
      history ? 'Movimientos' : 'Activos',
    ];
    sheetFor(
      'Resumen',
      names,
      summary.map(v => [
        ...(site >= 0 ? [v.site] : []),
        ...(kind >= 0 ? [v.kind] : []),
        v.count,
      ]),
      true,
    );
  }
  sheetFor(report.title, columns, rows, false);
  await book.commit();
  return bytes;
}

const uuid = z.string().regex(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
const auditorRequest = z.strictObject({
  title: z.enum(['Vigentes', 'Bajas']),
  format: z.enum(['Excel', 'PDF', 'CSV']),
  count: z.number().int().positive(),
  columns: z.array(z.string()).min(1).max(8),
  selection: z.union([
    z.strictObject({ ids: z.array(uuid).min(1) }),
    z.strictObject({
      groups: z
        .array(z.strictObject({ site: uuid, kind: uuid.nullable() }))
        .min(1),
      q: z.string().max(500),
      missing: z
        .array(z.enum(['Sin ubicación', 'Sin marca', 'Sin modelo']))
        .max(3),
    }),
  ]),
});

const cache = { 'Cache-Control': 'private, no-store' };
const fail = (status: number) => new Response(null, { status, headers: cache });

export async function POST(req: NextRequest) {
  const session = await requireWebSession(req).catch(() => null);
  if (!session || !inventoryAccess(session.user.role).allowed)
    return fail(403);
  let report: Report;
  try {
    report =
      req.headers.get('content-type') === 'application/gzip'
        ? JSON.parse(
            gunzipSync(new Uint8Array(await req.arrayBuffer()), {
              maxOutputLength: 48 * 1024 * 1024,
            }).toString('utf8'),
          )
        : await req.json();
    if (!report) throw Error();
  } catch {
    return fail(400);
  }
  let sites: Set<string> | undefined;
  if (inventoryAccess(session.user.role).limited) {
    if (report.title === 'Historial') return fail(403);
    const input = auditorRequest.safeParse(report);
    if (!input.success) return fail(400);
    const { title, format, columns, count, selection } = input.data;
    const allowed = auditorFields(title);
    if (
      columns.some(c => !allowed.includes(c)) ||
      new Set(columns).size !== columns.length ||
      (title === 'Bajas' && !('ids' in selection))
    )
      return fail(400);

    const { data, error } = await session.supabase
      .rpc('gema_auditor_inventory_export', {
        p_actor: session.user.id,
        p_title: title,
        selection,
      })
      .abortSignal(req.signal);
    if (error?.code === '42501') return fail(403);
    if (error || !Array.isArray(data)) return fail(503);
    if (data.length !== count) return fail(409);
    const assets: ReportAsset[] = data;
    sites = new Set(assets.map(a => a.siteId));
    const fields = title === 'Bajas' ? retirementFields : inventoryFields;
    const indices = columns.map(c => fields.indexOf(c));
    const rows = assets.map(a => {
      const cells = assetRow(
        { ...a, loc: locationText(a.floor, a.detail) },
        title,
      );
      return indices.map(i => cells[i]);
    });
    report = { title, format, columns, rows };
  }
  const { title, columns, rows, format } = report;
  if (
    (session.user.role === 'SUPERADMIN' &&
      !['Excel', 'PDF'].includes(format)) ||
    !['Vigentes', 'Bajas', 'Historial'].includes(title) ||
    !Array.isArray(columns) ||
    !Array.isArray(rows) ||
    columns.some(c => typeof c !== 'string') ||
    !columns.length ||
    columns.length > 20 ||
    !rows.length ||
    rows.some(
      r =>
        !Array.isArray(r) ||
        r.length !== columns.length ||
        r.some(v => typeof v !== 'string'),
    )
  )
    return fail(400);
  const file =
    format === 'CSV'
      ? csv([columns, ...rows])
      : new Blob(
          [
            new Uint8Array(
              format === 'PDF' ? pdf(report) : await excel(report),
            ),
          ],
          {
            type:
              format === 'PDF'
                ? 'application/pdf'
                : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          },
        );

  // Un informe grande puede tardar. Confirmar de nuevo las asignaciones al entregarlo.
  if (sites) {
    const { data, error } = await session.userSupabase
      .rpc('list_equipment_active_properties')
      .abortSignal(req.signal);
    if (error || !Array.isArray(data)) return fail(503);
    const current = new Set(data.map(p => p.id));
    for (const site of sites) if (!current.has(site)) return fail(403);
  }
  return new Response(file, {
    headers: {
      ...cache,
      'Content-Disposition': 'attachment',
    },
  });
}
