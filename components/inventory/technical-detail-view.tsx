import { memo, type ReactNode } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import type { TechnicalFieldConfig } from '@/types/inventory';

interface TechnicalDetailViewProps {
  fields: TechnicalFieldConfig[];
  data: Record<string, unknown> | null | undefined;
}

/**
 * Renders technical equipment details in a clean key-value grid.
 * Used in the read-only detail view.
 */
export const TechnicalDetailView = memo(function TechnicalDetailView({
  fields,
  data,
}: TechnicalDetailViewProps) {
  if (!data || Object.keys(data).length === 0) {
    return (
      <View style={styles.emptyWrap}>
        <Text style={styles.emptyText}>
          Sin especificaciones técnicas registradas.
        </Text>
      </View>
    );
  }

  const visibleSchemaFields = (fields ?? []).filter(field =>
    isFieldVisible(field, data, fields),
  );

  const sections = groupFieldsBySection(visibleSchemaFields);

  // Identificar llaves principales de la data que no están cubiertas por los campos del esquema
  const schemaTopLevelKeys = new Set(
    (fields ?? []).map(f => f.key.split('.')[0]),
  );

  const extraEntries = Object.entries(data).filter(([key, value]) => {
    if (key === 'origen_equipo_id') return false;
    if (schemaTopLevelKeys.has(key)) return false;
    if (value === null || value === undefined || value === '') return false;
    if (Array.isArray(value) && value.length === 0) return false;
    return true;
  });

  const hasSchemaContent = sections.length > 0;
  const hasExtraContent = extraEntries.length > 0;

  if (!hasSchemaContent && !hasExtraContent) {
    return (
      <View style={styles.emptyWrap}>
        <Text style={styles.emptyText}>
          Sin especificaciones técnicas registradas.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.sectionsWrap}>
      {/* Campos definidos en el Esquema */}
      {sections.map(section => (
        <View key={section.title} style={styles.sectionWrap}>
          {section.title !== DEFAULT_SECTION ? (
            <Text style={styles.sectionTitle}>{section.title}</Text>
          ) : null}
          <View style={styles.grid}>
            {renderFieldGrid(section.fields, data)}
          </View>
        </View>
      ))}

      {/* Información Adicional no Mapeada en el Esquema */}
      {hasExtraContent ? (
        <View style={styles.sectionWrap}>
          {hasSchemaContent ? (
            <Text style={styles.sectionTitle}>Información Adicional</Text>
          ) : null}
          <View style={styles.grid}>{renderExtraEntries(extraEntries)}</View>
        </View>
      ) : null}
    </View>
  );
});

const DEFAULT_SECTION = 'General';

function groupFieldsBySection(fields: TechnicalFieldConfig[]) {
  const sections: { title: string; fields: TechnicalFieldConfig[] }[] = [];

  fields.forEach(field => {
    const title = field.section ?? DEFAULT_SECTION;
    const section = sections.find(item => item.title === title);
    if (section) {
      section.fields.push(field);
    } else {
      sections.push({ title, fields: [field] });
    }
  });

  return sections;
}

function isFieldVisible(
  field: TechnicalFieldConfig,
  data: Record<string, unknown>,
  allFields: TechnicalFieldConfig[],
): boolean {
  const savedValue = getValueByPath(data, field.key);

  // Si el campo no tiene un valor guardado (nulo, indefinido o vacío), NO mostrar en la vista de detalle
  if (savedValue === null || savedValue === undefined || savedValue === '') {
    return false;
  }

  // Si es un booleano falso y no es obligatorio, ocultarlo en la vista de lectura
  if (field.type === 'boolean') {
    const parsed = parseBoolean(savedValue);
    if (!parsed && !field.required) {
      return false;
    }
  }

  // Si tiene condición visibleWhen
  if (field.visibleWhen) {
    const parentVal = getValueByPath(data, field.visibleWhen.key);
    if (parentVal !== field.visibleWhen.equals) {
      return false;
    }
  }

  // Si es un campo de control (ej. tiene_vdf) y algún campo controlado por él tiene datos guardados, ocultar este control
  const hasControlledFieldsWithData = allFields.some(other => {
    if (other.visibleWhen?.key === field.key) {
      const otherVal = getValueByPath(data, other.key);
      return otherVal !== null && otherVal !== undefined && otherVal !== '';
    }
    return false;
  });

  if (hasControlledFieldsWithData) {
    return false;
  }

  return true;
}

function renderFieldGrid(
  fields: TechnicalFieldConfig[],
  data: Record<string, unknown>,
) {
  const elements: ReactNode[] = [];
  let currentPair: TechnicalFieldConfig[] = [];

  const flushPair = () => {
    if (currentPair.length === 2) {
      elements.push(
        <View
          key={`${currentPair[0].key}-${currentPair[1].key}`}
          style={styles.row}>
          {renderScalarCell(currentPair[0], data)}
          {renderScalarCell(currentPair[1], data)}
        </View>,
      );
    } else if (currentPair.length === 1) {
      elements.push(
        <View key={currentPair[0].key} style={styles.row}>
          {renderScalarCell(currentPair[0], data)}
        </View>,
      );
    }
    currentPair = [];
  };

  fields.forEach(field => {
    if (field.type === 'collection') {
      flushPair();
      elements.push(renderCollectionCard(field, data));
    } else {
      currentPair.push(field);
      if (currentPair.length === 2) {
        flushPair();
      }
    }
  });

  flushPair();
  return elements;
}

function renderScalarCell(
  field: TechnicalFieldConfig,
  data: Record<string, unknown>,
) {
  return (
    <View key={field.key} style={styles.cell}>
      <Text style={styles.label}>{field.label}</Text>
      <Text style={styles.value}>
        {formatFieldValue(getValueByPath(data, field.key), field, data)}
      </Text>
    </View>
  );
}

function renderCollectionCard(
  field: TechnicalFieldConfig,
  data: Record<string, unknown>,
) {
  return (
    <View key={field.key} style={styles.collectionCard}>
      <Text style={styles.collectionTitle}>{field.label}</Text>
      {renderCollection(data[field.key], field)}
    </View>
  );
}

function renderCollection(value: unknown, field: TechnicalFieldConfig) {
  const items = Array.isArray(value) ? value : [];

  if (items.length === 0) {
    return <Text style={styles.emptyCollectionText}>Sin registros.</Text>;
  }

  return items.map((item, index) => {
    const itemData = isRecord(item) ? item : {};
    return (
      <View key={`${field.key}-${index}`} style={styles.collectionItem}>
        <Text style={styles.collectionIndex}>#{index + 1}</Text>
        <View style={styles.collectionGrid}>
          {(field.fields ?? []).map(child => (
            <View key={child.key} style={styles.collectionCell}>
              <Text style={styles.label}>{child.label}</Text>
              <Text style={styles.value}>
                {formatFieldValue(
                  getValueByPath(itemData, child.key),
                  child,
                  itemData,
                )}
              </Text>
            </View>
          ))}
        </View>
      </View>
    );
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatDetailLabel(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, letter => letter.toUpperCase());
}

function formatPrimitiveValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Sí' : 'No';
  return String(val);
}

function renderExtraEntries(entries: [string, unknown][]) {
  const primitives: [string, unknown][] = [];
  const complex: [string, unknown][] = [];

  entries.forEach(([key, val]) => {
    if (isRecord(val) || Array.isArray(val)) {
      complex.push([key, val]);
    } else {
      primitives.push([key, val]);
    }
  });

  const elements = [];

  for (let i = 0; i < primitives.length; i += 2) {
    const item1 = primitives[i];
    const item2 = primitives[i + 1];

    elements.push(
      <View key={item1[0]} style={styles.row}>
        <View style={styles.cell}>
          <Text style={styles.label}>{formatDetailLabel(item1[0])}</Text>
          <Text style={styles.value}>{formatPrimitiveValue(item1[1])}</Text>
        </View>
        {item2 ? (
          <View key={item2[0]} style={styles.cell}>
            <Text style={styles.label}>{formatDetailLabel(item2[0])}</Text>
            <Text style={styles.value}>{formatPrimitiveValue(item2[1])}</Text>
          </View>
        ) : null}
      </View>,
    );
  }

  complex.forEach(([key, val]) => {
    elements.push(
      <DynamicEntryRenderer
        key={key}
        label={formatDetailLabel(key)}
        value={val}
      />,
    );
  });

  return elements;
}

function DynamicEntryRenderer({
  label,
  value,
}: {
  label: string;
  value: unknown;
}) {
  if (Array.isArray(value)) {
    return (
      <View style={styles.collectionCard}>
        <Text style={styles.collectionTitle}>{label}</Text>
        {value.map((item, index) => (
          <View key={index} style={styles.collectionItem}>
            <Text style={styles.collectionIndex}>#{index + 1}</Text>
            {isRecord(item) ? (
              <View style={styles.collectionGrid}>
                {Object.entries(item).map(([k, v]) => (
                  <View key={k} style={styles.collectionCell}>
                    <Text style={styles.label}>{formatDetailLabel(k)}</Text>
                    <Text style={styles.value}>{formatPrimitiveValue(v)}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.value}>{formatPrimitiveValue(item)}</Text>
            )}
          </View>
        ))}
      </View>
    );
  }

  if (isRecord(value)) {
    return (
      <View style={styles.collectionCard}>
        <Text style={styles.collectionTitle}>{label}</Text>
        <View style={styles.collectionGrid}>
          {Object.entries(value).map(([k, v]) => (
            <View key={k} style={styles.collectionCell}>
              <Text style={styles.label}>{formatDetailLabel(k)}</Text>
              <Text style={styles.value}>{formatPrimitiveValue(v)}</Text>
            </View>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.row}>
      <View style={styles.cell}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.value}>{formatPrimitiveValue(value)}</Text>
      </View>
    </View>
  );
}

function parseBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const norm = value.trim().toLowerCase();
    if (norm === 'no' || norm === 'false' || norm === '0') return false;
    if (norm === 'sí' || norm === 'si' || norm === 'true' || norm === '1')
      return true;
  }
  return !!value;
}

function getValueByPath(data: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((current, key) => {
    if (!isRecord(current)) return undefined;
    let val = current[key];
    if (val === undefined) {
      if (key === 'anio_operacion') {
        val = current['ano_operacion'];
      } else if (key === 'ano_operacion') {
        val = current['anio_operacion'];
      }
    }
    return val;
  }, data);
}

function formatFieldValue(
  value: unknown,
  field: TechnicalFieldConfig,
  data: Record<string, unknown>,
): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }

  if (field.type === 'boolean') {
    return parseBoolean(value) ? 'Sí' : 'No';
  }

  const strVal = String(value);
  const dynamicSuffix = field.suffixFrom
    ? getValueByPath(data, field.suffixFrom)
    : null;
  const suffix = field.suffix ?? dynamicSuffix;

  if (suffix && strVal !== '—') {
    return `${strVal} ${String(suffix)}`;
  }

  return strVal;
}

const styles = StyleSheet.create({
  grid: {
    gap: 2,
  },
  sectionsWrap: {
    gap: 14,
  },
  sectionWrap: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
  },
  row: {
    flexDirection: 'row',
    gap: 2,
  },
  cell: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 4,
  },
  cellPlaceholder: {
    flex: 1,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  value: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  emptyText: {
    fontSize: 14,
    color: '#94A3B8',
    textAlign: 'center',
  },
  collectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 12,
    gap: 10,
  },
  collectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
  },
  emptyCollectionText: {
    fontSize: 13,
    color: '#94A3B8',
  },
  collectionItem: {
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 10,
  },
  collectionIndex: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0891B2',
  },
  collectionGrid: {
    gap: 6,
  },
  collectionCell: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    gap: 4,
  },
});
