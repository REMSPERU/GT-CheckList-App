'use client';

import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  hasOperationalObservations,
  type OperationSummary,
} from '@/lib/operation-breakdown';
import { impactPercent, percent } from './property-metrics';
import styles from './operation-views.module.css';

type Group = OperationSummary['groups'][number];
const PAGE_SIZE = 6;
export function weightText(value: number) {
  return value > 0 && value < 0.005 ? '< 0.01 %' : percent(value);
}

export function Pager({
  page,
  total,
  size,
  label,
  onChange,
}: {
  page: number;
  total: number;
  size: number;
  label: string;
  onChange: (page: number) => void;
}) {
  if (total <= size) return null;
  return (
    <div className={styles.pager}>
      <span aria-live="polite">
        {page * size + 1}–{Math.min((page + 1) * size, total)} de {total}{' '}
        {label}
      </span>
      <button
        type="button"
        aria-label={'Página anterior de ' + label}
        disabled={page === 0}
        onClick={() => onChange(page - 1)}>
        <ChevronLeft size={17} />
      </button>
      <button
        type="button"
        aria-label={'Página siguiente de ' + label}
        disabled={(page + 1) * size >= total}
        onClick={() => onChange(page + 1)}>
        <ChevronRight size={17} />
      </button>
    </div>
  );
}

export function OperationRow({
  item,
  summary,
  expanded,
  onToggle,
  showImpact = false,
  children,
}: {
  item: Pick<Group, 'name' | 'score' | 'loss'>;
  summary: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  showImpact?: boolean;
  children: ReactNode;
}) {
  const panelId = useId();

  return (
    <div className={styles.entry} data-expanded={expanded}>
      <button
        type="button"
        className={styles.row}
        data-compact={!showImpact}
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}>
        <span className={styles.name}>
          <ChevronDown aria-hidden size={16} />
          <span>
            <b>{item.name}</b>
            <small>{summary}</small>
          </span>
        </span>
        <span className={styles.score}>
          <span className="sr-only">Operatividad </span>
          {item.score == null ? (
            <small>Sin evaluar</small>
          ) : (
            <>
              <span className={styles.track} aria-hidden>
                <span style={{ width: item.score + '%' }} />
              </span>
              <strong>{percent(item.score)}</strong>
            </>
          )}
        </span>
        {showImpact && (
          <span className={styles.impact} data-loss={!!item.loss}>
            <span>Impacto </span>
            {impactPercent(item.loss)}
          </span>
        )}
      </button>
      <div className={styles.categoryPanel} id={panelId} inert={!expanded}>
        <div className={styles.panelClip}>{children}</div>
      </div>
    </div>
  );
}

function EvaluationCount({
  item,
}: {
  item: Pick<Group, 'total' | 'assessed' | 'down'>;
}) {
  return (
    <>
      {item.total
        ? item.assessed + ' de ' + item.total + ' evaluados'
        : 'Sin peso'}
      {item.down > 0 && (
        <em>
          {' '}
          · {item.down} {item.down === 1 ? 'inoperativo' : 'inoperativos'}
        </em>
      )}
    </>
  );
}

type Category = OperationSummary['categories'][number];

type RowProps = {
  expanded: boolean;
  onToggle: () => void;
  onView: (key: string, reviewOnly: boolean) => void;
};

function BreakdownGroup({
  group,
  expanded,
  onToggle,
  onView,
  showCategory = false,
}: RowProps & { group: Group; showCategory?: boolean }) {
  const issues = group.items.filter(
    ({ unit, weight }) =>
      weight > 0 && (unit.state === 'down' || hasOperationalObservations(unit)),
  ).length;
  return (
    <OperationRow
      key={group.key}
      item={group}
      summary={
        <>
          {showCategory && <>{group.system || 'Sin categoría'} · </>}
          <EvaluationCount item={group} />
        </>
      }
      expanded={expanded}
      onToggle={onToggle}
      showImpact>
      <div className={styles.meta}>
        {group.total > 0 && (
          <details className={styles.weightDetails}>
            <summary>
              <ChevronDown size={14} aria-hidden /> Peso en el inmueble
            </summary>
            <dl className={styles.weightFacts}>
              <div>
                <dt>Asignado a la subcategoría</dt>
                <dd>{weightText(group.totalWeight)}</dd>
              </div>
              <div>
                <dt>De sus activos evaluados</dt>
                <dd>{weightText(group.weight)}</dd>
              </div>
            </dl>
          </details>
        )}
        <div className={styles.actions}>
          {issues > 0 && (
            <button
              className={styles.review}
              type="button"
              onClick={() => onView(group.key, true)}>
              {issues === 1
                ? 'Revisar 1 activo'
                : 'Revisar ' + issues + ' activos'}
            </button>
          )}
          <button
            className={styles.link}
            type="button"
            onClick={() => onView(group.key, false)}>
            Ver activos <ChevronRight size={15} aria-hidden />
          </button>
        </div>
      </div>
    </OperationRow>
  );
}

const sorting = {
  impact: 'Mayor impacto',
  low: 'Menor operatividad',
  high: 'Mayor operatividad',
};
type Order = keyof typeof sorting;
function compareRows(order: Order) {
  return (a: Group | Category, b: Group | Category) => {
    if (a.score == null || b.score == null)
      return (
        Number(a.score == null) - Number(b.score == null) ||
        a.name.localeCompare(b.name, 'es')
      );
    const difference =
      order === 'impact'
        ? (b.loss ?? 0) - (a.loss ?? 0)
        : order === 'low'
          ? a.score - b.score
          : b.score - a.score;
    return difference || a.name.localeCompare(b.name, 'es');
  };
}
function BreakdownCategory({
  category,
  expanded,
  onToggle,
  onView,
  order,
}: RowProps & { category: Category; order: Order }) {
  const [open, setOpen] = useState('');
  return (
    <OperationRow
      item={category}
      summary={<EvaluationCount item={category} />}
      expanded={expanded}
      onToggle={onToggle}
      showImpact>
      <div className={styles.subcategories}>
        {[...category.subcategories].sort(compareRows(order)).map(group => (
          <BreakdownGroup
            key={group.key}
            group={group}
            expanded={open === group.key}
            onToggle={() => setOpen(open === group.key ? '' : group.key)}
            onView={onView}
          />
        ))}
      </div>
    </OperationRow>
  );
}

export function OperationBreakdown({
  categories,
  onView,
}: {
  categories: Category[];
  onView: (key: string, reviewOnly: boolean) => void;
}) {
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState('');
  const [includeMissing, setIncludeMissing] = useState(false);
  const [flat, setFlat] = useState(false);
  const [order, setOrder] = useState<Order>('impact');
  const data: (Category | Group)[] = flat
    ? categories.flatMap(c => c.subcategories)
    : categories;
  const assessed = data.filter(item => item.assessed > 0);
  const eligible = data.filter(item => item.total > 0).length;
  const canFilterMissing = assessed.length > 0 && assessed.length < data.length;
  const visible = [
    ...(canFilterMissing && !includeMissing ? assessed : data),
  ].sort(compareRows(order));
  const title = flat
    ? 'Operatividad por subcategoría'
    : 'Operatividad por categoría';
  const size = flat ? 10 : PAGE_SIZE;
  return (
    <section className={styles.breakdown} aria-label={title}>
      <div className={styles.breakdownTitle}>
        <h2>
          {title}
          {assessed.length < eligible && (
            <small className={styles.scopeNote}>
              {assessed.length} de {eligible} con evaluación
            </small>
          )}
        </h2>
        <div
          role="group"
          aria-label="Agrupar operatividad"
          className={styles.scope}>
          {['Categorías', 'Subcategorías'].map((name, i) => (
            <button
              type="button"
              key={name}
              aria-pressed={flat === (i === 1)}
              onClick={() => {
                setFlat(i === 1);
                setPage(0);
                setOpen('');
              }}>
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.categoryTable}>
        <div className={styles.reportTools}>
          <label>
            Ordenar por
            <select
              aria-label="Ordenar por"
              value={order}
              onChange={e => {
                setOrder(e.target.value as Order);
                setPage(0);
                setOpen('');
              }}>
              {Object.entries(sorting).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {canFilterMissing && (
            <label className={styles.missing}>
              <input
                type="checkbox"
                checked={includeMissing}
                onChange={event => {
                  setIncludeMissing(event.target.checked);
                  setPage(0);
                }}
              />
              Incluir sin evaluación
            </label>
          )}
        </div>
        <div className={styles.columns} aria-hidden>
          <span>{flat ? 'Subcategoría' : 'Categoría'}</span>
          <span>Operatividad</span>
          <span>Impacto</span>
        </div>
        {visible.slice(page * size, (page + 1) * size).map(item => {
          const key = 'subcategories' in item ? item.name : item.key;
          const props = {
            expanded: open === key,
            onToggle: () => setOpen(open === key ? '' : key),
            onView,
          };
          return 'subcategories' in item ? (
            <BreakdownCategory
              key={key}
              category={item}
              order={order}
              {...props}
            />
          ) : (
            <BreakdownGroup key={key} group={item} showCategory {...props} />
          );
        })}
        <Pager
          page={page}
          size={size}
          total={visible.length}
          label={flat ? 'subcategorías' : 'categorías'}
          onChange={setPage}
        />
      </div>
    </section>
  );
}
