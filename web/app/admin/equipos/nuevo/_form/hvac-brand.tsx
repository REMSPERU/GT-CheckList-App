'use client';
import { useEffect, useState } from 'react';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import { RequestStatus } from '@/components/ui/request-status';
import s from './form.module.css';

// Common sheet, individual edits and group edits share one request per session user.
let cache:
  | { owner: string; until: number; request: Promise<string[]> }
  | undefined;
function load(owner: string) {
  if (cache?.owner === owner && cache.until > Date.now()) return cache.request;
  const request = (async () => {
    const { data, error } = await getSupabaseClient()
      .rpc('gema_hvac_brands')
      .abortSignal(AbortSignal.timeout(15000));
    if (error || !Array.isArray(data) || !data.length)
      throw Error('Catálogo no disponible');
    return data as string[];
  })();
  cache = { owner, until: Date.now() + 120000, request };
  request.catch(() => {
    if (cache?.request === request) cache = undefined;
  });
  return request;
}

const retries = new Set<() => void>();

export function HvacBrand({
  label = 'Marca',
  value,
  onChange,
  mixed,
  limit = 200,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  mixed?: boolean;
  limit?: number;
}) {
  const { user } = useAdminSession();
  const owner = user?.id;
  const [result, setResult] = useState<{
    owner: string;
    names: string[] | null;
  }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    const reload = () => {
      setResult(undefined);
      retry(n => n + 1);
    };
    retries.add(reload);
    load(owner).then(
      names => {
        if (active) setResult({ owner, names });
      },
      () => {
        if (active) setResult({ owner, names: null });
      },
    );
    return () => {
      active = false;
      retries.delete(reload);
    };
  }, [owner, attempt]);
  const names = result?.owner === owner ? result?.names : undefined;
  const options = (names ?? []).map(name => ({ key: name, name }));
  if (value && !names?.includes(value))
    options.unshift({ key: value, name: value });
  return (
    <>
      <FilterPicker
        className={s.fieldPicker}
        label={label}
        noun="marca"
        allowCustom
        value={value}
        options={options}
        maxLength={limit}
        allLabel={mixed ? 'Varios valores' : 'Elegir o escribir'}
        emptyLabel={
          names === undefined ? 'Cargando marcas…' : 'Escribe una marca'
        }
        onChange={onChange}
      />
      {names === undefined && (
        <RequestStatus>Consultando marcas…</RequestStatus>
      )}
      {names === null && (
        <small role="alert">
          No se cargaron las marcas. Puedes escribir una o{' '}
          <button
            type="button"
            className={s.link}
            onClick={() => {
              retries.forEach(reload => reload());
            }}>
            reintentar
          </button>
          .
        </small>
      )}
    </>
  );
}
