'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { AdminPropertyRow } from '@/types/admin';
import { getSupabaseClient } from '@/lib/supabase-browser';
import styles from './property-header.module.css';

function Summary({
  property,
  tab,
  total,
  systems,
  host,
}: {
  property: AdminPropertyRow;
  tab: string;
  total: number;
  systems: number;
  host: (node: HTMLDivElement | null) => void;
}) {
  const [responses, setResponses] = useState<number | null>(null);
  useEffect(() => {
    if (tab !== 'checklists') return;
    let active = true;
    const db = getSupabaseClient();
    void db
      .from('checklist_response')
      .select('id', { head: true, count: 'exact' })
      .eq('building_name', property.name)
      .then(({ count }) => {
        if (active) setResponses(count);
      });
    return () => {
      active = false;
    };
  }, [property.name, tab]);
  if (tab === 'operatividad') return <div ref={host} className={styles.ring} />;
  const figures =
    tab === 'info'
      ? [
          [property.floor, 'Pisos'],
          [property.basement, 'Sótanos'],
        ]
      : tab === 'checklists'
        ? [[responses, 'Checklists realizados']]
        : [
            [total, 'Activos'],
            [systems, 'Especialidades'],
          ];
  return (
    <div className={styles.figures}>
      {figures.map(([value, label]) => (
        <div key={String(label)}>
          <strong>{value?.toLocaleString('es-PE') ?? '—'}</strong>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

export function PropertyHeader({
  property,
  onPhoto,
  saving,
  tab,
  total,
  systems,
  host,
  changeTab,
}: {
  property: AdminPropertyRow;
  onPhoto: () => void;
  saving: boolean;
  tab: string;
  total: number;
  systems: number;
  host: (node: HTMLDivElement | null) => void;
  changeTab: (tab: string) => void;
}) {
  const tabs = [
    ['systems', 'Activos'],
    ['operatividad', 'Operatividad'],
    ['checklists', 'Checklists'],
    ['info', 'Información general'],
  ];
  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar}>
        <Link href="/admin/inmuebles">
          <ArrowLeft size={15} aria-hidden />
          Inmuebles
        </Link>
        <button type="button" disabled={saving} onClick={onPhoto}>
          {saving ? 'Procesando…' : 'Cambiar foto'}
        </button>
      </div>
      <div className={styles.card}>
        <header className={styles.hero}>
          <div className={styles.photo}>
            {property.image_url && <img alt="" src={property.image_url} />}
          </div>
          <div className={styles.caption}>
            <div className={styles.status}>
              <span>{property.code}</span>
              {property.is_active === false && (
                <strong>Inmueble dado de baja</strong>
              )}
            </div>
            <h1>
              {property.name === property.name.toUpperCase()
                ? property.name.toLocaleLowerCase('es-PE')
                : property.name}
            </h1>
            <p>{property.address}</p>
          </div>

          <div className={styles.metric}>
            <Summary
              property={property}
              tab={tab}
              total={total}
              systems={systems}
              host={host}
            />
          </div>
        </header>
        <nav className={styles.nav} aria-label="Secciones del inmueble">
          {tabs.map(([k, label]) => (
            <button
              type="button"
              key={k}
              aria-label={label}
              aria-pressed={tab === k}
              onClick={() => changeTab(k)}>
              {k === 'info' ? (
                <>
                  Info<span className={styles.longInfo}>rmación</span>
                  <span className={styles.infoSuffix}> general</span>
                </>
              ) : (
                label
              )}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
