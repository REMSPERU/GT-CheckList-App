'use client';
import { RequestStatus } from '@/components/ui/request-status';
import { useState, useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { FilterPicker } from '@/components/ui/filter-picker';
import { request, listSites } from './system-data';
import s from './studio.module.css';

import { type Data } from '@/modules/vrv/domain/types';
import { difference } from '@/modules/vrv/domain/systems';
import { Board } from './system-board';
const path = '/admin/equipos';
type Site = { id: string; name: string; code: string };
function siteTitle(name: string) {
  if (name !== name.toUpperCase()) return name;
  return name.replace(/\p{L}+/gu, (word, offset) => {
    if (/^(?:[IVX]+|[A-Z])$/.test(word)) return word;
    if (offset && /^(?:DE|DEL|LA|LOS|LAS|Y|EN)$/.test(word))
      return word.toLowerCase();
    return word[0] + word.slice(1).toLocaleLowerCase('es');
  });
}

export default function Studio() {
  const { user } = useAdminSession();
  const [fromSite, setFromSite] = useState(false);
  const [sites, setSites] = useState<Site[]>([]),
    [site, select] = useState(''),
    [data, set] = useState<Data>(),
    [err, error] = useState(''),
    [attempt, retry] = useState(0);
  useEffect(() => {
    if (!user) return;
    let live = true;
    listSites().then(({ data: rows, error: failure }) => {
      if (!live) return;
      if (failure || !rows?.length) {
        error(
          failure
            ? 'No se pudieron cargar los inmuebles.'
            : 'Sin inmuebles disponibles',
        );
        return;
      }
      const sites = rows as Site[];
      setSites(sites);
      const q = new URLSearchParams(window.location.search);
      setFromSite(q.get('origen') === 'inmueble');
      const preferred = q.get('propertyId') || '';
      if (sites.some(x => x.id === preferred)) select(preferred);
      else if (sites.length === 1) select(sites[0].id);
    });
    return () => {
      live = false;
    };
  }, [user, attempt]);
  useEffect(() => {
    if (!site) return;
    let live = true;
    request(site)
      .then(d => {
        if (live) set(d);
      })
      .catch(e => {
        if (live) error(e.message);
      });
    return () => {
      live = false;
    };
  }, [site, attempt]);
  return (
    <>
      <nav className={s.selector} aria-label="Inventario">
        <a
          href={
            fromSite && site
              ? '/admin/inmuebles/' + site
              : site
                ? path +
                  '?inmueble=' +
                  encodeURIComponent(sites.find(x => x.id === site)?.name ?? '')
                : path
          }>
          <ArrowLeft size={15} aria-hidden />{' '}
          {fromSite ? 'Activos del inmueble' : 'Activos'}
        </a>
        <span aria-hidden>/</span>
        <FilterPicker
          className={s.sitePicker}
          label="Inmueble"
          allLabel="Seleccionar inmueble"
          noun="inmueble"
          required
          disabled={!sites.length}
          value={site}
          options={sites.map(x => ({
            key: x.id,
            name: siteTitle(x.name),
            category: x.code || '',
          }))}
          onChange={id => {
            if (id === site) return;
            error('');
            set(undefined);
            select(id);
            window.history.replaceState(
              null,
              '',
              path +
                '/sistemas?propertyId=' +
                id +
                (fromSite ? '&origen=inmueble' : ''),
            );
          }}
        />
      </nav>
      {err ? (
        <div className={s.root}>
          <div className={s.notice} role="alert">
            {err}
            <button
              onClick={() => {
                error('');
                retry(n => n + 1);
              }}>
              Reintentar
            </button>
          </div>
        </div>
      ) : !site ? (
        <div className={s.root}>
          <h1>Sistemas VRV/VRF</h1>
          <p className={s.empty}>
            {sites.length ? (
              'Selecciona un inmueble para gestionar sus sistemas.'
            ) : (
              <RequestStatus centered>Cargando inmuebles…</RequestStatus>
            )}
          </p>
        </div>
      ) : !data ? (
        <RequestStatus centered>Cargando sistemas…</RequestStatus>
      ) : (
        <Board
          key={site}
          data={data}
          admin={user?.role === 'SUPERADMIN'}
          edit={user?.role === 'SUPERADMIN' || user?.role === 'SUPERVISOR'}
          refreshData={next =>
            set(current => (current?.site === next.site ? next : current))
          }
          save={async next => {
            set(await request(site, difference(data, next)));
          }}
        />
      )}
    </>
  );
}
