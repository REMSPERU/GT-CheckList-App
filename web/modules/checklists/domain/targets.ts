import { normalizeSearchText as normalize } from '@/utils/search';
import {
  groupBy,
  origin,
  schedulable,
  status,
  type ScheduleTarget as Target,
} from './scheduling';

export type ScheduleSubset = 'all' | 'new' | 'existing' | 'general' | 'missing';
interface TargetFilter {
  templates: boolean;
  bySite: boolean;
  today: string;
  scope: ReadonlySet<string>;
  search: string;
  category: string;
  filter: string;
  onlyCommon: boolean;
  subset: ScheduleSubset;
  categoryOf: (row: Target) => string;
  selectedGroups: number;
}

export function scheduleTargets(
  all: Target[],
  {
    templates,
    bySite,
    today,
    scope,
    search,
    category,
    filter,
    onlyCommon,
    subset,
    categoryOf,
    selectedGroups,
  }: TargetFilter,
) {
  const keyOf = (t: Target) => (bySite ? t.property_id : t.equipamento_id);
  const exists = (t: Target) =>
    templates ? t.template === 'property' : Boolean(t.rule);
  const available = (t: Target) =>
    templates ? t.assets > 0 || exists(t) : schedulable(t) || exists(t);
  const labelOf = (t: Target) => (templates ? origin(t) : status(t, today));
  const matches = normalize(search);
  const scoped = all.filter(t => !scope.size || scope.has(keyOf(t)));
  const categories = new Set(scoped.map(categoryOf));
  const statuses = new Set<string>(scoped.map(labelOf));
  if (category) categories.add(category);
  if (filter) statuses.add(filter);
  const filtered = scoped.filter(
    t =>
      (!category || category === categoryOf(t)) &&
      (!filter || filter === labelOf(t)) &&
      (!matches ||
        normalize(
          [
            bySite ? t.type_name : t.property_name,
            categoryOf(t),
            templates ? origin(t) : t.rule?.frequency,
          ].join(' '),
        ).includes(matches)),
  );
  const commonIds = onlyCommon
    ? new Set(
        groupBy(filtered, !bySite, templates)
          .filter(g => g.rows.filter(available).length === selectedGroups)
          .map(g => g.id),
      )
    : null;
  const eligible = commonIds
    ? filtered.filter(t =>
        commonIds.has(bySite ? t.equipamento_id : t.property_id),
      )
    : filtered;
  const newCount = eligible.filter(t => available(t) && !exists(t)).length;
  const existingCount = eligible.filter(exists).length;
  const displayed = eligible.filter(t => {
    if (subset === 'all') return true;
    if (subset === 'general' || subset === 'missing')
      return t.template === subset;
    return available(t) && (subset === 'existing') === exists(t);
  });
  const counters: { id: typeof subset; name: string; count: number }[] =
    templates
      ? [
          { id: 'all', name: 'Todas', count: eligible.length },
          {
            id: 'general',
            name: 'General',
            count: eligible.filter(t => t.template === 'general').length,
          },
          { id: 'existing', name: 'Personalizadas', count: existingCount },
          {
            id: 'missing',
            name: 'Sin plantilla',
            count: eligible.filter(t => t.template === 'missing').length,
          },
          ...(subset === 'new'
            ? [{ id: 'new' as const, name: 'Por crear', count: newCount }]
            : []),
        ]
      : [
          { id: 'all', name: 'Todas', count: newCount + existingCount },
          { id: 'new', name: 'Sin programar', count: newCount },
          { id: 'existing', name: 'Programadas', count: existingCount },
        ];
  const groups = groupBy(displayed, !bySite, templates);
  const targets = groups.flatMap(g => g.rows.filter(available));

  return {
    keyOf,
    exists,
    available,
    labelOf,
    groups,
    targets,
    categories,
    statuses,
    counters,
    displayed,
  };
}
