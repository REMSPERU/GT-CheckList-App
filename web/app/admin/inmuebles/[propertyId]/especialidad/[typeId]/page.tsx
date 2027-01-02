import { redirect } from 'next/navigation';

export default async function SpecialtyPage({
  params,
  searchParams,
}: {
  params: Promise<{ propertyId: string; typeId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { propertyId, typeId } = await params;
  const search = await searchParams;
  const query = new URLSearchParams({ tipo: typeId });
  if (typeof search.equipmentId === 'string')
    query.set('ficha', search.equipmentId);
  for (const key of ['historial', 'editar'])
    if (search[key] === '1') query.set(key, '1');
  redirect('/admin/inmuebles/' + encodeURIComponent(propertyId) + '?' + query);
}
