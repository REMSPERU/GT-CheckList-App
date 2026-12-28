import { redirect } from 'next/navigation';

export default async function AdminEquipmentEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ equipmentId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { equipmentId } = await params;
  const search = await searchParams;
  const query = new URLSearchParams({ editar: '1' });
  for (const key of ['back', 'returnTo', 'historial']) {
    const value = search[key];
    if (typeof value === 'string') query.set(key, value);
  }
  redirect('/admin/equipos/' + encodeURIComponent(equipmentId) + '?' + query);
}
