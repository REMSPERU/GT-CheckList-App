import Link from 'next/link';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { ChevronRight, ArrowUpRight } from 'lucide-react';
import { RequestStatus } from '@/components/ui/request-status';
import { systemReference } from '../sistemas/identity';
import { collect, type Scope, type Group } from './catalog';
import type { Asset } from './types';
import s from './global.module.css';

async function readGroups(scope: Scope, groups: Group[], signal: AbortSignal) {
  const site = groups[0].siteId;
  const { request } = await import('../sistemas/system-data');
  if (signal.aborted) return [];
  const [inventory, sheet] = await Promise.all([
    collect({ ...scope, groups }, signal),
    request(site, undefined, signal),
  ]);
  const assets = new Map(inventory.map(a => [a.id, a]));
  const batches = new Map<string, Asset[]>();
  const unassigned: Asset[] = [];
  for (const unit of sheet.units) {
    const row = assets.get(unit.id);
    if (!row) continue;
    assets.delete(unit.id);
    if (!unit.sys) {
      unassigned.push(row);
      continue;
    }
    const list = batches.get(unit.sys) ?? [];
    if (unit.out) list.unshift(row);
    else list.push(row);
    batches.set(unit.sys, list);
  }
  const rows = sheet.systems
    .map(({ id }) => ({
      id,
      label: systemReference(sheet.prefix, id),
      items: batches.get(id) ?? [],
    }))
    .filter(
      row =>
        row.items.length ||
        (!scope.q && !scope.missing.length && !scope.lookup),
    );
  if (unassigned.length)
    rows.push({ id: '', label: 'Unidades sin asignar', items: unassigned });
  if (assets.size)
    rows.push({
      id: '',
      label: 'Otros activos VRV/VRF',
      items: [...assets.values()],
    });
  if (rows.reduce((acc, r) => acc + r.items.length, 0) !== inventory.length)
    throw Error('El inventario cambió');
  return rows;
}

export function VrfGroups({
  scope,
  groups,
  check,
  render,
}: {
  scope: Scope;
  groups: Group[];
  check: (batch: Asset[], label: string) => ReactNode;
  render: (
    batch: Asset[],
    page: number,
    go: (page: number) => void,
  ) => ReactNode;
}) {
  const [rows, setRows] = useState<Awaited<
    ReturnType<typeof readGroups>
  > | null>();
  const [attempt, retry] = useState(0);
  const [active, expand] = useState('');
  const [page, go] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    readGroups(scope, groups, ctrl.signal).then(
      list => {
        if (!ctrl.signal.aborted) setRows(list);
      },
      () => {
        if (!ctrl.signal.aborted) setRows(null);
      },
    );
    return () => ctrl.abort();
  }, [groups, scope, attempt]);
  const site = groups[0].siteId;
  const manage = !!site && groups.every(group => group.siteId === site);
  const href = '/admin/equipos/sistemas?propertyId=' + site;
  if (rows === undefined)
    return <RequestStatus>Cargando sistemas…</RequestStatus>;
  if (!rows)
    return (
      <div role="alert" className={s.context}>
        No se pudieron cargar los sistemas.
        <button
          onClick={() => {
            setRows(undefined);
            retry(x => x + 1);
          }}>
          Reintentar
        </button>
      </div>
    );
  const count = rows.filter(r => r.id).length;
  return (
    <div className={s.vrf}>
      {(count > 0 || manage) && (
        <div className={s.vrfTop}>
          <span>
            {count
              ? count === 1
                ? '1 sistema'
                : count + ' sistemas'
              : 'Sin sistemas registrados'}
          </span>
          {manage && (
            <Link href={href}>
              Gestionar sistemas <ArrowUpRight size={14} />
            </Link>
          )}
        </div>
      )}
      {rows.map(({ id, label, items }, index) => {
        const open = active === label;
        return (
          <Fragment key={label}>
            {index === count && count > 0 && (
              <div className={s.vrfTop}>Fuera de los sistemas</div>
            )}
            <div className={s.vrfRow} data-system={!!id}>
              {check(items, label)}
              <button
                type="button"
                disabled={!items.length}
                aria-expanded={open}
                onClick={() => {
                  expand(open ? '' : label);
                  go(0);
                }}>
                <ChevronRight size={15} />
                <strong>{label}</strong>
                <span>
                  {items.length === 1 ? '1 activo' : items.length + ' activos'}
                </span>
              </button>
              {id && (
                <Link
                  href={
                    href + '&sistema=' + encodeURIComponent(id) + '&ficha=1'
                  }
                  aria-label={'Ver ficha de ' + label}>
                  Ver ficha <ArrowUpRight size={14} />
                </Link>
              )}
            </div>
            {open && (
              <div className={s.unitList}>{render(items, page, go)}</div>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
