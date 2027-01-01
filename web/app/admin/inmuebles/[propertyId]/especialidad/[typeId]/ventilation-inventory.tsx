'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  Search,
  Fan,
  Wind,
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowUpWideNarrow,
} from 'lucide-react';
import { SearchableSelectField } from '@/components/ui/searchable-select-field';
import { mapTipoLabel } from '@/lib/equipment-labels';
import { formatUbicacion } from '@/lib/ubicacion';
import type { DBEquipo } from '@/services/admin/property-assets';
import s from './ventilation-inventory.module.css';

const icons: Record<string, typeof Fan> = {
  'JET FAN': Fan,
  AIRE: ArrowUpFromLine,
  INYECCION: ArrowDownToLine,
  MONOXIDO: Wind,
  PRESURIZADOR: ArrowUpWideNarrow,
};
const normalize = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const aliases: Record<string, string> = {
  'jetfan': 'JET FAN',
  'jet fans': 'JET FAN',
  'extraccion de aire': 'AIRE',
  'inyeccion de aire': 'INYECCION',
  'extraccion de monoxido': 'MONOXIDO',
  'presurizador de escaleras': 'PRESURIZADOR',
};
function asset(e: DBEquipo, kinds: Map<string, string>) {
  const d = e.equipment_detail;
  const field = (key: string) => String(d?.[key] ?? '').trim();
  const legacy = kinds.get(e.id_equipamento ?? '');
  const raw = normalize(field('tipo')).replace(/\s+/g, ' ');
  const kind = legacy || (Object.hasOwn(aliases, raw) && aliases[raw]) || raw.toUpperCase() || 'Sin clasificar';
  const level = formatUbicacion(e.ubicacion);
  const brand = field('marca_motor') || field('marca');
  const model = field('modelo_motor') || field('modelo');
  const code = e.codigo || 'Sin código';
  const label = mapTipoLabel(kind);
  return {
    id: e.id,
    typeId: e.id_equipamento,
    design: legacy ? field('tipo') : '',
    unit: field('numero_unidad'),
    drive: Array.isArray(d?.subcomponentes)
      ? String(d.subcomponentes.find(part => part?.tipo === 'vdf')?.marca ?? '')
      : '',
    code,
    kind,
    label,
    level,
    brand,
    model,
    zone: e.detalle_ubicacion,
    flow: field('capacidad_flujo'),
    power: [field('capacidad_motor'), field('unidad_motor')].filter(Boolean).join(' '),
    year: field('anio_operacion_motor') || field('anio_operacion') || field('ano_operacion'),
    text: normalize(
      [
        code,
        level,
        label,
        kind === 'JET FAN' ? 'jet fans jetfans' : '',
        kind === 'PRESURIZADOR' ? 'presurizadores presurizacion' : '',
        kind === 'INYECCION' ? 'inyectores' : '',
        kind === 'AIRE' || kind === 'MONOXIDO' ? 'extractores' : '',
        field('tipo'),
        brand,
        model,
        e.detalle_ubicacion,
      ].join(' '),
    ),
  };
}
type Asset = ReturnType<typeof asset>;
function height(level: string) {
  if (level === 'Azotea') return 1000;
  if (level === 'Semisótano') return -0.5;
  if (level.startsWith('Piso ')) return Number(level.slice(5));
  if (level.startsWith('Sótano ')) return -Number(level.slice(7));
  return 0;
}
function groups(rows: Asset[]) {
  const kinds = Array.from(new Set(rows.map(a => a.kind)));
  return kinds
    .map(k => ({
      key: k,
      label: mapTipoLabel(k),
      items: rows.filter(a => a.kind === k),
    }))
    .sort(
      (a, b) =>
        Number(a.key === 'Sin clasificar') -
          Number(b.key === 'Sin clasificar') || b.items.length - a.items.length,
    );
}
function total(n: number) {
  return n + (n === 1 ? ' activo' : ' activos');
}
function pager(
  rows: Asset[],
  page: number,
  set: (v: number) => void,
  size = 8,
) {
  const start = page * size;
  return (
    rows.length > size && (
      <footer className={s.pager}>
        <span>
          {start + 1}–{Math.min(start + size, rows.length)} de {rows.length}
        </span>
        <button
          aria-label="Anterior"
          disabled={!page}
          onClick={() => set(page - 1)}>
          <ChevronLeft size={16} />
        </button>
        <button
          aria-label="Siguiente"
          disabled={start + size >= rows.length}
          onClick={() => set(page + 1)}>
          <ChevronRight size={16} />
        </button>
      </footer>
    )
  );
}
function Sections({ rows, href }: { rows: Asset[]; href: string }) {
  const list = groups(rows);
  const [open, toggle] = useState(list[0].key);
  return (
    <section className={s.box}>
      <div className={s.line}>
        <span>Subrubro</span>
        <span>Niveles</span>
        <span>Activos</span>
      </div>
      {list.map(g => {
        const Icon = icons[g.key] || Wind;
        const active = g.key === open;
        return (
          <div key={g.key}>
            <button
              className={s.line}
              aria-expanded={active}
              onClick={() => toggle(active ? '' : g.key)}>
              <span>
                <ChevronRight size={15} />
                <Icon size={19} />
                {g.label}
              </span>
              <span>{new Set(g.items.map(a => a.level)).size}</span>
              <span>
                <i>
                  <b
                    style={{
                      width: (g.items.length / rows.length) * 100 + '%',
                    }}
                  />
                </i>
                {g.items.length}
              </span>
            </button>
            {active && (
              <div className={s.inset}>
                <Reader rows={g.items} href={href} />
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
function Reader({ rows, href }: { rows: Asset[]; href: string }) {
  const size = 6;
  const hasFlow = rows.some(row => row.flow);
  const hasReference = rows.some(row => row.zone);
  const third = hasFlow ? 'Caudal' : hasReference ? 'Referencia' : 'Marca';
  const [id, choose] = useState(rows[0].id);
  const [page, set] = useState(0);
  const current = rows.slice(page * size, (page + 1) * size);
  const a = current.find(x => x.id === id) || current[0];
  return (
    <div className={s.reader}>
      <div className={s.box}>
        <div className={s.pick}>
          <span>Activo</span>

          <span>Nivel</span>
          <span>{third}</span>
        </div>
        {current.map((x, index) => (
          <button
            className={s.pick}
            key={x.id}
            style={{ order: index * 2 }}
            aria-pressed={x.id === a.id}
            onClick={() => choose(x.id)}>
            <span>
              <strong>{x.code}</strong>
            </span>

            <span>{x.level}</span>
            <span>
              {(hasFlow ? x.flow : hasReference ? x.zone : x.brand) || '—'}
            </span>

            <ChevronRight size={15} />
          </button>
        ))}
        {pager(
          rows,
          page,
          p => {
            set(p);
            choose(rows[p * size].id);
          },
          size,
        )}
      </div>
      <aside
        className={s.box}
        key={a.id}
        aria-live="polite"
        style={{ order: current.indexOf(a) * 2 + 1 }}>
        <div className={s.title}>
          <h2>{a.code}</h2>
          <span>{a.level}</span>
        </div>
        {![
          a.unit,
          a.design,
          a.drive,
          a.zone,
          a.brand,
          a.model,
          a.flow,
          a.power,
          a.year,
        ].some(Boolean) && (
          <p className={s.noData}>Sin datos técnicos registrados</p>
        )}
        <dl>
          {[
            ['Unidad', a.unit],
            ['Diseño', a.design],
            ['Variador', a.drive],
            ['Referencia', a.zone],
            ['Marca', a.brand],
            ['Modelo', a.model],
            ['Caudal', a.flow],
            ['Potencia del motor', a.power],
            ['Año de operación', a.year],
          ].map(
            ([k, v]) =>
              v && (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ),
          )}
        </dl>
        <a
          href={href + a.typeId + '?equipmentId=' + a.id}
          target="_blank"
          rel="noopener">
          Ver ficha <ArrowUpRight size={16} />
        </a>
      </aside>
    </div>
  );
}
export default function VentilationInventory({
  kinds,
  equipos,
  name,
  propertyId,
}: {
  kinds: Map<string, string>;
  equipos: DBEquipo[];
  name: string;
  propertyId: string;
}) {
  const [q, search] = useState('');
  const [level, setLevel] = useState('');

  const all = equipos
    .map(e => asset(e, kinds))
    .sort((a, b) => a.code.localeCompare(b.code, 'es', { numeric: true }));
  const levels = Array.from(new Set(all.map(a => a.level))).sort(
    (a, b) => height(b) - height(a),
  );
  const query = normalize(q);
  const rows = all.filter(
    a => (!level || a.level === level) && a.text.includes(query),
  );
  const base = '/admin/inmuebles/' + propertyId;
  const href = base + '/especialidad/';
  return (
    <main className={s.root}>
      <nav>
        <Link href={base}>
          <ArrowLeft size={15} />
          {name}
        </Link>
        <ChevronRight size={13} />
        Climatización y HVAC
      </nav>
      <div className={s.caption}>
        <h1>Ventilación mecánica</h1>
        <span>
          {rows.length !== all.length
            ? rows.length + ' de ' + total(all.length)
            : total(all.length)}
        </span>
      </div>
      <div className={s.tools}>
        <label>
          <Search size={17} />
          <input
            type="search"
            aria-label="Buscar activos"
            placeholder="Buscar código, subrubro, marca o modelo"
            value={q}
            onChange={e => search(e.target.value)}
          />
        </label>
        <SearchableSelectField
          value={level}
          onChange={setLevel}
          ariaLabel="Nivel"
          placeholder="Todos los niveles"
          options={[
            { value: '', label: 'Todos los niveles' },
            ...levels.map(l => ({ value: l, label: l })),
          ]}
        />
      </div>
      {!rows.length ? (
        <div className={s.empty}>Sin activos para esta selección</div>
      ) : (
        <Sections
          key={JSON.stringify([query, level, rows.length, ...new Set(rows.map(row => row.kind))])}
          rows={rows}
          href={href}
        />
      )}
    </main>
  );
}
