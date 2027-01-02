import { z } from 'zod';
import type { NextRequest } from 'next/server';
import { requireSuperAdminSession } from '@/services/auth/server-auth.service';

const input = z.object({ property: z.uuid(), remove: z.uuid().nullable() });
async function handle(req: NextRequest) {
  const session = await requireSuperAdminSession(req).catch(() => null);
  if (!session) return Response.json(null, { status: 403 });
  const db = session.supabase;
  const user = z.uuid().safeParse(req.nextUrl.searchParams.get('user'));
  if (!user.success) return Response.json(null, { status: 400 });
  const query = () =>
    db
      .from('web_audit_assignments')
      .select('id,property_id')
      .eq('user_id', user.data);
  if (req.method === 'POST') {
    const body = input.safeParse(await req.json().catch(() => null));
    if (!body.success) return Response.json(null, { status: 400 });
    const { remove, property } = body.data;
    if (remove) {
      const result = await query()
        .eq('id', remove)
        .eq('property_id', property)
        .maybeSingle();
      if (!result.data) return Response.json(null, { status: 409 });
    } else {
      const result = await db
        .from('users')
        .select('id')
        .eq('id', user.data)
        .in('role', ['SUPERADMIN', 'SUPERVISOR'])
        .maybeSingle();
      if (!result.data) return Response.json(null, { status: 409 });
    }
    const { error } = await db.rpc('gema_change_property_member', {
      p_actor: session.user.id,
      p_property: property,
      p_role: 'AUDITOR',
      p_assignment: remove,
      p_user: remove ? null : user.data,
    });
    if (error) return Response.json(null, { status: 409 });
  }
  const { data, error } = await query();
  return Response.json(data, {
    status: error ? 503 : 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
export { handle as GET, handle as POST };
