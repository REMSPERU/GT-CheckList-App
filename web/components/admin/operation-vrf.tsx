import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { type VrfSystemResult } from '@/lib/vrf-operation';
import { percent, impactPercent } from './property-metrics';
import { Pager } from './operation-pager';
import s from './operation-vrf.module.css';

type Systems = VrfSystemResult[];

export function SystemList({
  systems,
  focus,
  render,
}: {
  systems: Systems;
  focus?: number;
  render: (v: VrfSystemResult) => ReactNode;
}) {
  const first =
    systems.find(v => v.number === focus && !!focus) ??
    systems.find(v => v.score != null);
  const [open, setOpen] = useState(first?.id);
  const size = 6;
  const [page, go] = useState(
    first ? Math.floor(systems.indexOf(first) / size) : 0,
  );
  const visible = systems.slice(page * size, (page + 1) * size);
  return (
    <div className={s.list}>
      {visible.map(v => {
        const expanded = v.id === open;
        return (
          <div className={s.item} key={v.id} data-open={expanded}>
            <button
              type="button"
              className={s.heading}
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? undefined : v.id)}>
              <ChevronDown size={15} aria-hidden />
              <span>
                <b>{v.name}</b>
                <small className={s.summary}>
                  {v.counts}
                  {!expanded &&
                    (v.blocked ? (
                      <span className={s.attention} data-down>
                        Condensador inoperativo
                      </span>
                    ) : v.issues > 0 ? (
                      <span className={s.attention}>
                        {v.issues} por revisar
                      </span>
                    ) : null)}
                </small>
              </span>
              {v.score == null ? (
                <small>Sin evaluar</small>
              ) : (
                <strong data-down={v.score === 0}>{percent(v.score)}</strong>
              )}
            </button>
            {expanded && (
              <div className={s.contents}>
                {v.blocked && (
                  <p>
                    Condensador principal inoperativo. El sistema queda al 0 %.
                  </p>
                )}
                {v.assessed > 0 && v.assessed < v.rows.length && (
                  <small>
                    {v.assessed} de {v.rows.length} unidades evaluadas
                  </small>
                )}
                {render(v)}
              </div>
            )}
          </div>
        );
      })}
      <Pager
        size={size}
        total={systems.length}
        label="sistemas"
        page={page}
        onChange={go}
      />
    </div>
  );
}

export function SystemImpact({
  systems,
  view,
}: {
  systems: Systems;
  view: (num: number) => void;
}) {
  const [page, go] = useState(0);
  const assessed = systems.filter(v => v.score != null && v.number);
  if (!assessed.length) return null;
  return (
    <div className={s.impact}>
      <div>
        <span>Sistema</span>
        <span>Evaluados</span>
        <span>Operatividad</span>
        <span>Impacto</span>
      </div>
      {assessed.slice(page * 6, page * 6 + 6).map(v => (
        <button type="button" key={v.id} onClick={() => view(v.number!)}>
          <span>
            {v.name}
            <ChevronRight size={13} />
          </span>
          <span>
            {v.assessed} de {v.rows.length}
          </span>
          <strong>{percent(v.score)}</strong>
          <span>{impactPercent(v.loss)}</span>
        </button>
      ))}
      <Pager
        size={6}
        total={assessed.length}
        label="sistemas evaluados"
        page={page}
        onChange={go}
      />
    </div>
  );
}
