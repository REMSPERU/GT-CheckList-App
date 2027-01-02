import { resolveMapLink } from '@/services/admin/resolve-map-link';
import { suggestions } from './suggestions';
import { directory, updateDirectory } from './directory';
import { z } from 'zod';
import type { NextRequest } from 'next/server';
import { requireWebSession } from '@/services/auth/server-auth.service';
import { propertyInfoSchema, blank } from './schema';
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
const stale = () =>
  reply(
    {
      message:
        'Otra persona actualizó la ficha. Vuelve a abrirla antes de guardar.',
    },
    409,
  );
async function request(req: NextRequest) {
  const session = await requireWebSession(req).catch(() => null);
  if (!session) return reply(null, 403);
  const { supabase, user } = session;
  const manage = user.role === 'SUPERADMIN';
  if (
    !manage &&
    (!['AUDITOR', 'SUPERVISOR'].includes(user.role) || req.method !== 'GET')
  )
    return reply(null, 403);
  if (req.method === 'POST' && req.nextUrl.searchParams.has('maps')) {
    const body = z
      .object({ link: z.string().max(4096) })
      .safeParse(await req.json().catch(() => null));
    if (!body.success) return reply(null, 400);
    try {
      const point = await resolveMapLink(body.data.link, req.signal);
      return point ? reply(point) : reply(null, 422);
    } catch {
      return reply(null, 503);
    }
  }
  if (req.method === 'GET' && req.nextUrl.searchParams.has('suggestions')) {
    if (!manage) return reply(null, 403);
    const choices = await suggestions(supabase);
    return choices ? reply(choices) : reply(null, 503);
  }
  const id = z.uuid().safeParse(req.nextUrl.searchParams.get('id'));
  if (!id.success) return reply(null, 400);
  const property_id = id.data;
  const { data: properties, error } = await (
    manage ? supabase : session.userSupabase
  )
    .from('properties')
    .select('id,name')
    .order('name');
  if (error || !properties) return reply(null, 503);
  if (!properties.some(p => p.id === property_id)) return reply(null, 404);
  const options = (manage ? properties : [])
    .filter(p => p.id !== property_id)
    .map(p => ({ value: p.id, label: p.name }));
  const current = await supabase
    .from('properties')
    .select(
      'latitude,longitude,checklist_location_radius_m,property_information(revision,sheet)',
    )
    .eq('id', property_id)
    .single();
  if (current.error || !current.data) return reply(null, 503);
  const {
    latitude,
    longitude,
    checklist_location_radius_m: radius,
    property_information: details,
  } = current.data;
  // property_id es clave primaria. PostgREST devuelve la relación como objeto.
  const recordSchema = z.object({
    revision: z.number().int().positive(),
    sheet: z.record(z.string(), z.unknown()),
  });
  const parsedRecord = recordSchema.nullable().safeParse(details);
  if (!parsedRecord.success) return reply(null, 503);
  const record = parsedRecord.data;
  const coords =
    latitude === null || longitude === null ? null : [longitude, latitude];
  const loaded = propertyInfoSchema.safeParse({
    ...(record?.sheet ?? blank),
    coords,
  });
  if (!loaded.success)
    return reply({ message: 'Revisa los datos del inmueble.' }, 422);
  const sheet = loaded.data;
  const revision = record?.revision ?? 0;
  async function view(record: { sheet: typeof sheet; revision: number }) {
    const data = await directory(supabase, property_id, options);
    const territorial = record.sheet.people.find(
      p => p.role === 'Auditor',
    )?.name;
    return reply({
      sheet: { ...record.sheet, people: data.people },
      revision: record.revision,
      options,
      visitRadius: radius,
      accounts: manage ? data.accounts : [],
      territorial,
    });
  }
  if (req.method === 'GET') return view({ sheet, revision });
  if (req.method === 'POST') {
    const changed = await updateDirectory(
      supabase,
      property_id,
      user.id,
      await req.json().catch(() => null),
      options,
    );
    if (!changed)
      return reply(
        {
          message:
            'No se aplicó el cambio. Revisa la asignación o vuelve a abrir la ficha.',
        },
        409,
      );
    return view({ sheet, revision });
  }
  const payload = await req.json().catch(() => null);
  if (!payload || typeof payload !== 'object') return reply(null, 400);
  if (
    payload.revision !== revision ||
    JSON.stringify(payload.previousCoords) !== JSON.stringify(coords)
  )
    return stale();
  if (payload.sheet?.approximate || payload.sheet?.coords === undefined)
    return reply({ message: 'Verifica la ubicación del inmueble.' }, 422);
  const parsed = propertyInfoSchema.safeParse(payload.sheet);
  if (!parsed.success)
    return reply({ message: parsed.error.issues[0].message }, 422);
  const next = parsed.data;
  next.paths =
    JSON.stringify(next.coords) === JSON.stringify(sheet.coords)
      ? sheet.paths
      : [];
  next.address = sheet.address;
  if (next.end === 'Por validar' && sheet.end !== next.end)
    return reply(null, 422);
  next.people = sheet.people;
  if (radius > 0 && !next.coords)
    return reply(
      {
        message:
          'El inmueble tiene verificación de visitas. Indica un punto para conservarla.',
      },
      422,
    );
  const saved = await supabase.rpc('gema_save_property_info', {
    p_property: property_id,
    p_actor: user.id,
    p_revision: revision,
    p_previous: coords,
    p_sheet: next,
  });
  if (saved.error?.code === '22023')
    return reply({ message: 'Revisa las coordenadas del inmueble.' }, 422);
  if (saved.error) return reply(null, 503);
  if (saved.data === null) return stale();
  return view({ sheet: next, revision: saved.data });
}
export { request as GET, request as POST, request as PATCH };
