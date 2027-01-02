import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { contact } from './schema';
const member = z.object({
  action: z.literal('assignment'),
  role: z.enum(['AUDITOR', 'TECNICO']),
  assignment: z.uuid().nullable(),
  userId: z.uuid().nullable(),
});
const change = z.object({
  action: z.literal('contact'),
  id: z.uuid().optional(),
  revision: z.number().int().positive().optional(),
  remove: z.boolean(),
  entry: contact.optional(),
});
const mutation = z.discriminatedUnion('action', [member, change]);
export type Mutation = z.infer<typeof mutation>;
type Option = { value: string; label: string };
export async function directory(
  db: SupabaseClient,
  id: string,
  properties: Option[],
) {
  const [contacts, users] = await Promise.all([
    db
      .from('property_contacts')
      .select('id,revision,details,property_ids')
      .contains('property_ids', [id])
      .order('id'),
    db
      .from('users')
      .select(
        'id,first_name,last_name,email,role,web_audit_assignments!web_audit_assignments_user_id_fkey(id,property_id),user_properties!user_properties_user_id_fkey(id,property_id,expires_at,assigned_at)',
      )
      .in('role', ['AUDITOR', 'TECNICO', 'SUPERADMIN', 'SUPERVISOR'])
      .eq('is_active', true)
      .is('archived_at', null)
      .order('first_name'),
  ]);
  if (contacts.error || users.error) throw Error('directory');
  const linked = (ids: string[]) =>
    properties
      .filter(o => ids.includes(o.value))
      .map(o => ({ id: o.value, name: o.label }));
  const people = contacts.data.map(c =>
    contact.parse({
      ...c.details,
      contactId: c.id,
      version: c.revision,
      shared: linked(c.property_ids),
    }),
  );
  const accounts = users.data
    .filter(u => !/@(gema\.test|example\.com)$/i.test(u.email))
    .map(u => {
      const secondary = u.role === 'SUPERADMIN' || u.role === 'SUPERVISOR';
      const current = secondary
        ? u.web_audit_assignments
        : u.user_properties.filter(
            a =>
              (!a.expires_at || Date.parse(a.expires_at + 'Z') > Date.now()) &&
              (!a.assigned_at || Date.parse(a.assigned_at + 'Z') <= Date.now()),
          );
      const here = current.find(a => a.property_id === id);
      const name =
        [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email;
      if (here)
        people.push(
          contact.parse({
            name,
            assignment: here.id,
            role: u.role === 'TECNICO' ? 'Técnico' : 'Auditor',
            group: 'Equipo GEMA',
            shared: linked(current.map(a => a.property_id)),
          }),
        );
      return {
        id: u.id,
        role: secondary ? 'AUDITOR' : u.role,
        label: name,
        email: u.email,
        assigned: current.some(a => a.property_id === id),
      };
    });
  return { people, accounts };
}
export async function updateDirectory(
  db: SupabaseClient,
  id: string,
  actor: string,
  payload: unknown,
  properties: Option[],
) {
  const input = mutation.safeParse(payload);
  if (!input.success) return false;
  const m = input.data;
  if (m.action === 'assignment') {
    const { error } = await db.rpc('gema_change_property_member', {
      p_actor: actor,
      p_property: id,
      p_user: m.userId,
      p_role: m.role,
      p_assignment: m.assignment,
    });
    return !error;
  }
  const table = () => db.from('property_contacts');
  const stamp = { updated_by: actor, updated_at: new Date().toISOString() };
  const entry = m.entry;
  let ids = [id];
  if (m.remove) {
    if (!m.id || !m.revision) return false;
    const { data } = await table()
      .select('property_ids')
      .eq('id', m.id)
      .eq('revision', m.revision)
      .contains('property_ids', [id])
      .maybeSingle();
    if (!data) return false;
    ids = data.property_ids.filter((other: string) => other !== id);
  } else {
    if (!entry || entry.group === 'Equipo GEMA') return false;
    // Editing a shared contact must never implicitly drop its other sites.
    if (m.id && !entry.shared) return false;
    for (const other of entry.shared ?? []) {
      if (ids.includes(other.id) || !properties.some(p => p.value === other.id))
        return false;
      ids.push(other.id);
    }
  }
  const details = entry && {
    group: entry.group,
    fields: entry.fields,
    name: entry.name,
    role: entry.role,
    email: entry.email,
    phone: entry.phone,
    direct: entry.direct,
  };
  if (!m.id)
    return (
      !m.revision &&
      !m.remove &&
      !(await table().insert({ ...stamp, property_ids: ids, details })).error
    );
  if (!m.revision) return false;
  const write = ids.length
    ? table().update({
        ...stamp,
        property_ids: ids,
        ...(!m.remove ? { details } : {}),
        revision: m.revision + 1,
      })
    : table().delete();
  const result = await write
    .eq('id', m.id)
    .eq('revision', m.revision)
    .contains('property_ids', [id])
    .select('id')
    .maybeSingle();
  return !!result.data && !result.error;
}
