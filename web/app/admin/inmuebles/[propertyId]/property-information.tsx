'use client';

import { PropertyMap } from './property-map';
import { notifyAssignmentChange } from '@/hooks/auth/use-admin-session';
import { useState, useEffect, type ReactNode } from 'react';
import {
  ArrowUpRight,
  Archive,
  RotateCcw,
  Plus,
  List,
  Building2,
  MapPin,
  Phone,
  Mail,
  Pencil,
  ChevronRight,
  Users,
  BriefcaseBusiness,
  SquareDashed,
  MessageCircle,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AdminModal } from '@/components/ui/admin-modal';
import { LoadingPanel } from '@/components/ui/request-status';
import { fetchWithAuth } from '@/services/auth/auth.service';
import type { AdminPropertyRow } from '@/types/admin';
import Link from 'next/link';
import type { PropertyInfo as Sheet } from '@/app/api/admin/property-info/schema';
import type { Mutation } from '@/app/api/admin/property-info/directory';
import { AssignmentEditor, type Account } from './assignment-editor';
import { InfoEditor, type Target } from './info-editor';
import type { MultiSelectOption } from '@/components/ui/searchable-multi-select-field';
import type { RecordInfo } from '@/app/api/admin/property-info/schema';
import s from './property-information.module.css';

type Person = Sheet['people'][number];
type Props = {
  manage: boolean;
  property: AdminPropertyRow;
  edit: () => void;
  status: () => void;
};
const number = (value: number) =>
  value.toLocaleString('es-PE', { maximumFractionDigits: 2 });
function editPen(name: string, action: () => void) {
  return (
    <button
      type="button"
      className={s.pen}
      title={'Editar ' + name}
      aria-label={'Editar ' + name}
      onClick={action}>
      <Pencil size={15} />
    </button>
  );
}
function Panel({
  icon: Icon,
  title,
  children,
  extra,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <section className={s.panel}>
      <header>
        <Icon size={17} />
        <h3>{title}</h3>
        {extra}
      </header>
      {children}
    </section>
  );
}
function Location({
  action,
  info,
  property,
}: {
  info: Sheet;
  action: ReactNode;
  property: AdminPropertyRow;
}) {
  const address =
    property.address && property.address.toUpperCase() !== 'LIMA'
      ? property.address
      : info.address;
  const query = info.coords
    ? info.coords[1] + ',' + info.coords[0]
    : address &&
      [address, info.district, property.city, 'Perú']
        .filter(Boolean)
        .join(', ');
  const maps =
    query &&
    'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent(query);
  return (
    <Panel
      title="Ubicación"
      icon={MapPin}
      extra={
        <>
          {maps && (
            <a href={maps} target="_blank" rel="noreferrer">
              Cómo llegar <ArrowUpRight size={14} />
            </a>
          )}
          {action}
        </>
      }>
      {info.coords && (
        <div className={s.map}>
          <PropertyMap point={{ lat: info.coords[1], lon: info.coords[0] }} />
        </div>
      )}
      <div className={s.address}>
        <strong>
          {[
            info.district,
            property.city?.toUpperCase() === 'LIMA' ? 'Lima' : property.city,
          ]
            .filter(Boolean)
            .join(', ')}
        </strong>
        <p>{address || 'Dirección pendiente de registro'}</p>
      </div>
      <Extra fields={info.additional.location} />
    </Panel>
  );
}
function Areas({ info, action }: { info: Sheet; action: ReactNode }) {
  const [total, used, common] = info.areas;
  const delta =
    total === null || used === null || common === null
      ? null
      : Math.round(total * 100) -
        Math.round(used * 100) -
        Math.round(common * 100);
  if (
    total === null ||
    total <= 0 ||
    used === null ||
    common === null ||
    delta !== 0
  ) {
    const area = (v: number | null) => (v === null ? '—' : number(v) + ' m²');
    return (
      <Panel icon={SquareDashed} title="Superficies" extra={action}>
        <Facts
          rows={[
            ['Construida', area(total)],
            ['Ocupada', area(used)],
            ['Común', area(common)],
          ]}
        />
        {!!delta && (
          <p className={s.notice}>
            Ocupada + común · {number(Math.abs(delta) / 100)} m²{' '}
            {delta > 0 ? 'menos' : 'más'} que el área construida
          </p>
        )}
        <Extra fields={info.additional.areas} />
      </Panel>
    );
  }
  return (
    <Panel icon={SquareDashed} title="Superficies" extra={action}>
      <div className={s.surface}>
        <div>
          <strong>{number(total)} m²</strong>
          <small>Área construida</small>
        </div>
        <div className={s.bar}>
          <i style={{ width: (used / total) * 100 + '%' }} />
        </div>
        <div className={s.legend}>
          {[used, common].map((a, i) => (
            <div key={i}>
              <small>
                <i />
                {i ? 'Común' : 'Ocupada'} · {number((a / total) * 100)} %
              </small>
              <b>{number(a)} m²</b>
            </div>
          ))}
        </div>
      </div>
      <Extra fields={info.additional.areas} />
    </Panel>
  );
}
function extraRows(
  fields?: { label: string; value: string }[],
): [string, string][] {
  return (fields ?? []).map(f => [f.label, f.value]);
}
function Extra({ fields }: { fields?: { label: string; value: string }[] }) {
  return fields?.length ? <Facts rows={extraRows(fields)} /> : null;
}
function Facts({ rows }: { rows: (false | [string, ReactNode])[] }) {
  return (
    <dl className={s.facts}>
      {rows
        .filter(row => row !== false)
        .map(([name, val]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{val ?? '—'}</dd>
          </div>
        ))}
    </dl>
  );
}
function Contacts({
  manage,
  assign,
  territorial,
  people,
  note,
  noteFields,
  show,
}: {
  manage: boolean;
  people: Person[];
  note: string;
  noteFields: Sheet['additional']['note'];
  assign: (index: number) => void;
  territorial?: string;
  show: (target: Target) => void;
}) {
  const pen = manage ? editPen : () => null;
  const [person, open] = useState<Person>();
  return (
    <Panel
      title="Directorio"
      icon={Users}
      extra={
        manage && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => show({ kind: 'person' })}>
            <Plus size={14} />
            Contacto
          </Button>
        )
      }>
      {['Administración', 'Supervisión', 'Equipo GEMA'].map(group => (
        <div key={group} className={s.team}>
          <h4>
            {group}
            {manage && group === 'Equipo GEMA' && (
              <button className={s.addMember} onClick={() => assign(-1)}>
                <Plus size={14} />
                Asignar
              </button>
            )}
            {group === 'Supervisión' &&
              pen('observación', () => show({ kind: 'note' }))}
          </h4>
          {group === 'Equipo GEMA' &&
            territorial &&
            !people.some(p => p.assignment && p.role === 'Auditor') && (
              <p className={s.coverage}>
                Auditor territorial · {territorial}{' '}
                <small>Sin cuenta vinculada</small>
              </p>
            )}
          {group === 'Supervisión' && <Extra fields={noteFields} />}
          {group === 'Supervisión' && note && (
            <p className={s.coverage}>{note}</p>
          )}
          {!people.some(p => p.group === group) &&
            !(group === 'Supervisión' && (note || noteFields?.length)) && (
              <p className={s.missing}>
                {group === 'Supervisión'
                  ? 'Sin información'
                  : 'Sin contactos registrados'}
              </p>
            )}
          {people
            .map((p, index) => ({ p, index }))
            .filter(({ p }) => p.group === group)
            .sort(
              (a, b) =>
                Number(b.p.role === 'Auditor') - Number(a.p.role === 'Auditor'),
            )
            .map(({ p, index }) => (
              <div key={index} className={s.row}>
                <div className={s.identity}>
                  <span className={s.avatar}>
                    {p.name
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map(n => n[0])
                      .join('')
                      .toUpperCase()}
                  </span>
                  <span>
                    <b>{p.name}</b>
                    <small>{p.role}</small>
                  </span>
                </div>
                {(p.direct || !!p.fields?.length) && (
                  <button
                    className={s.more}
                    aria-label={'Ver datos de ' + p.name}
                    title="Ver datos del contacto"
                    onClick={() => open(p)}>
                    <ChevronRight size={16} />
                  </button>
                )}
                {p.assignment
                  ? pen('asignación de ' + p.name, () => assign(index))
                  : pen(p.name, () => show({ kind: 'person', index }))}
                {(p.phone || p.email) && (
                  <div className={s.links}>
                    {p.phone && (
                      <a
                        aria-label={'Llamar a ' + p.name}
                        href={'tel:+51' + p.phone}>
                        <Phone size={14} />
                        {String(p.phone).replace(
                          /(\d{3})(\d{3})(\d{3})/,
                          '$1 $2 $3',
                        )}
                      </a>
                    )}
                    {p.phone && (
                      <a
                        aria-label={'WhatsApp de ' + p.name}
                        href={'https://wa.me/51' + p.phone}
                        target="_blank"
                        rel="noreferrer">
                        <MessageCircle size={14} />
                        WhatsApp
                      </a>
                    )}
                    {p.email && (
                      <a
                        aria-label={'Correo de ' + p.name}
                        href={'mailto:' + p.email}>
                        <Mail size={14} />
                        {p.email}
                      </a>
                    )}
                  </div>
                )}
                {!!p.shared?.length && (
                  <div className={s.shared}>
                    <small>También atiende</small>
                    {p.shared.map(other => (
                      <Link
                        key={other.id}
                        href={'/admin/inmuebles/' + other.id + '?tab=info'}>
                        {other.name}
                        <ChevronRight size={13} />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
        </div>
      ))}
      <AdminModal
        appearance="editor"
        open={!!person}
        onClose={() => open(undefined)}
        maxWidthClassName="max-w-[450px]"
        title={person?.name ?? ''}
        eyebrow={person?.group}>
        {person && (
          <div className={s.methods}>
            <b>{person.role}</b>
            <Extra fields={person.fields} />
            {person.email && (
              <a href={'mailto:' + person.email}>
                <Mail />
                {person.email}
              </a>
            )}
            {person.phone && (
              <>
                <a href={'tel:+51' + person.phone}>
                  <Phone /> {person.phone}
                </a>
                <a
                  href={'https://wa.me/51' + person.phone}
                  target="_blank"
                  rel="noreferrer">
                  <MessageCircle />
                  WhatsApp
                </a>
              </>
            )}
            {person.direct && (
              <div className={s.lines}>
                <strong>Teléfonos fijos</strong>
                {person.direct
                  .trim()
                  .split(/\s+/)
                  .map(line => (
                    <a key={line} href={'tel:+511' + line}>
                      <Phone size={14} />
                      {line.slice(0, 3)} {line.slice(3)}
                    </a>
                  ))}
              </div>
            )}
          </div>
        )}
      </AdminModal>
    </Panel>
  );
}
function Preview({
  manage,
  assign,
  territorial,
  info,
  property,
  edit,
  status,
  show,
}: Props & {
  info: Sheet;
  assign: (index: number) => void;
  territorial?: string;
  show: (target: Target) => void;
}) {
  const pen = manage ? editPen : () => null;
  const people = info.people;
  const sparse =
    !info.category &&
    !info.classification &&
    !info.owner &&
    !info.leed &&
    info.areas.every(a => a === null);
  const building = (
    <Panel
      icon={Building2}
      title="Características"
      extra={pen('características', () => show({ kind: 'building' }))}>
      <Facts
        rows={[
          !sparse && ['Categoría', info.category],
          !sparse && ['Clase', info.classification],
          !sparse && ['Certificación', info.leed || null],
          !sparse && ['Propiedad', info.owner],
          ['Pisos', property.floor],
          ['Sótanos', property.basement],
          ...extraRows(info.additional.building),
        ]}
      />
    </Panel>
  );
  const service = (
    <Panel
      icon={BriefcaseBusiness}
      title="Operación"
      extra={
        <>
          <span className={s.state} data-active={property.is_active}>
            {property.is_active ? 'Activo' : 'Inactivo'}
          </span>
          {pen('operación', () => show({ kind: 'operation' }))}
        </>
      }>
      <Facts
        rows={[
          ['Empresa', info.company],
          (!sparse || info.services.length > 0) && [
            'Servicio',
            info.services.join(', ') || null,
          ],
          ['Inicio de operaciones', info.start],
          !!info.end &&
            info.end !== 'Por validar' && ['Cese de operaciones', info.end],
          ['Código GEMA', property.code],
          (!sparse || info.sap !== null) && ['Código SAP', info.sap],
          (!sparse || !!info.zone || info.quadrant !== null) && [
            'Zona y cuadrante',
            [info.zone, info.quadrant]
              .filter(x => x !== null && x !== '')
              .join(' · ') || null,
          ],
          ...extraRows(info.additional.operation),
        ]}
      />
    </Panel>
  );
  return (
    <div className={s.root}>
      <div className={s.toolbar}>
        <Button size="sm" variant="outline" onClick={edit}>
          <Pencil size={14} />
          Editar inmueble
        </Button>
        {manage && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => show({ kind: 'section' })}>
            <Plus size={15} />
            Nueva sección
          </Button>
        )}
      </div>
      <div className={s.content}>
        <div className={s.overview}>
          <div className={s.stack}>
            {building}
            {service}
          </div>
          <div className={s.stack}>
            <Location
              action={pen('ubicación', () => show({ kind: 'location' }))}
              info={info}
              property={property}
            />
            <Areas
              info={info}
              action={pen('superficies', () => show({ kind: 'areas' }))}
            />
          </div>
          <div id="directorio" className={s.bottom}>
            <Contacts
              manage={manage}
              assign={assign}
              territorial={territorial}
              people={people}
              note={info.note}
              noteFields={info.additional.note}
              show={show}
            />
          </div>
          {info.sections.map((section, index) => (
            <div key={index} className={s.additional}>
              <Panel
                icon={List}
                title={section.title}
                extra={pen(section.title, () =>
                  show({ kind: 'section', index }),
                )}>
                <Facts rows={section.fields.map(f => [f.label, f.value])} />
              </Panel>
            </div>
          ))}
        </div>
      </div>
      {manage && (
        <footer>
          <Button
            size="sm"
            variant="outline"
            className={
              property.is_active === false ? s.reactivate : s.deactivate
            }
            onClick={status}>
            {property.is_active === false ? (
              <>
                <RotateCcw size={15} />
                Reactivar inmueble
              </>
            ) : (
              <>
                <Archive size={15} />
                Dar de baja
              </>
            )}
          </Button>
        </footer>
      )}
    </div>
  );
}
export default function PropertyInformation(props: Props) {
  const [info, set] = useState<
    RecordInfo & {
      options: MultiSelectOption[];
      visitRadius: number | null;
      accounts: Account[];
      territorial?: string;
    }
  >();
  const [target, show] = useState<Target>();
  const [member, assign] = useState<number>();
  async function save(sheet: Sheet, change?: Mutation) {
    if (!info) throw Error('Reabre la ficha.');
    const response = await fetchWithAuth(
      '/api/admin/property-info?id=' + encodeURIComponent(props.property.id),
      {
        method: change ? 'POST' : 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          change ?? {
            previousCoords: info.sheet.coords,
            revision: info.revision,
            sheet: { ...sheet, paths: [], people: [] },
          },
        ),
      },
    ).catch(() => null);
    const result = await response?.json().catch(() => null);
    if (!response?.ok || !result?.sheet)
      throw Error(result?.message || 'No se pudo guardar. Inténtalo de nuevo.');
    set({ ...info, ...result });
    if (change?.action === 'assignment') notifyAssignmentChange();
  }
  const [failed, fail] = useState(false);
  const [retry, again] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    void (async () => {
      try {
        const result = await fetchWithAuth(
          '/api/admin/property-info?id=' +
            encodeURIComponent(props.property.id),
          {
            signal: ctrl.signal,
          },
        );
        if (!result.ok) throw Error();
        const sheet = await result.json();
        if (!ctrl.signal.aborted) set(sheet);
      } catch {
        if (!ctrl.signal.aborted) fail(true);
      }
    })();
    return () => ctrl.abort();
  }, [retry, props.property.id]);
  if (failed)
    return (
      <div role="alert">
        No se pudo cargar la ficha del inmueble.{' '}
        <Button
          onClick={() => {
            fail(false);
            again(retry + 1);
          }}>
          Reintentar
        </Button>
      </div>
    );
  if (!info) return <LoadingPanel>Cargando ficha del inmueble…</LoadingPanel>;
  return (
    <>
      <Preview
        {...props}
        assign={assign}
        territorial={info.territorial}
        info={info.sheet}
        show={show}
      />
      {member !== undefined && (
        <AssignmentEditor
          current={info.sheet.people[member]}
          accounts={info.accounts}
          property={props.property.name}
          close={() => assign(undefined)}
          save={change => save(info.sheet, change)}
        />
      )}
      {target && (
        <InfoEditor
          visitRadius={info.visitRadius}
          target={target}
          info={info.sheet}
          options={info.options}
          close={() => show(undefined)}
          save={save}
        />
      )}
    </>
  );
}
