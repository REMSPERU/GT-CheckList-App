import type {
  EquipamentoResponse,
  SistemaChecklistResponse,
} from '@/types/api';
import { getChecklistLocalDate } from '@/utils/checklist-local-date';
import { dbPromise, ensureInitialized } from './connection';

interface ChecklistTarget {
  rootId: string;
  rootType: string;
  rootName: string;
  abbreviation: string;
  frequency: string | null;
  systemId: string | null;
  systemName: string | null;
  systemActive: number | null;
  id: string;
  typeId: string;
  name: string;
  scheduledFrequency: string | null;
}

/** Each row points to a real checklist and to the physical equipment that opens it. */
export async function getChecklistTargets(
  propertyId: string,
  rootType?: string,
) {
  await ensureInitialized();
  const db = await dbPromise;
  const today = getChecklistLocalDate();
  return db.getAllAsync<ChecklistTarget>(
    `SELECT root.id AS rootId, t.id AS rootType, t.nombre AS rootName,
      t.abreviatura AS abbreviation, t.frecuencia AS frequency,
      s.id AS systemId, s.nombre AS systemName, s.activo AS systemActive,
      COALESCE(child.id, root.id) AS id, target.id AS typeId, target.nombre AS name,
      (SELECT cs.frequency FROM local_checklist_schedules cs
        WHERE cs.property_id = root.id_property AND cs.equipamento_id = target.id
          AND cs.is_active = 1 AND cs.start_date <= ?
          AND (cs.end_date IS NULL OR cs.end_date >= ?)
        ORDER BY cs.updated_at DESC LIMIT 1) AS scheduledFrequency
    FROM local_equipos root
    JOIN local_equipamentos t ON t.id = root.id_equipamento
    LEFT JOIN local_sistemas s ON s.id = t.id_sistema
    LEFT JOIN local_equipos child ON child.checklist_parent_id = root.id
      AND child.id_property = root.id_property
      AND UPPER(COALESCE(child.estatus, '')) <> 'INACTIVO'
      AND EXISTS (SELECT 1 FROM local_equipamentos c WHERE c.id = child.id_equipamento)
    JOIN local_equipamentos target ON target.id = COALESCE(child.id_equipamento, t.id)
    WHERE root.id_property = ? AND root.checklist_parent_id IS NULL
      AND UPPER(COALESCE(root.estatus, '')) <> 'INACTIVO'
      ${rootType ? 'AND t.id = ?' : ''}
    ORDER BY s.nombre, t.nombre, target.nombre, root.id, child.id`,
    [today, today, propertyId, ...(rootType ? [rootType] : [])],
  );
}

export function checklistCategory(name: string) {
  return /^splits?$/i.test(name.trim()) ? 'Split' : name;
}

export function componentName(name: string) {
  return name.replace(/^splits?\s*[·/]\s*/i, '');
}

/** Count each physical asset once, even with several scheduled children. */
export async function getChecklistSystemsByProperty(
  propertyId: string,
  scheduledOnly = false,
): Promise<SistemaChecklistResponse[]> {
  const targets = await getChecklistTargets(propertyId);
  const systems = new Map<string, SistemaChecklistResponse>();
  const categories = new Map<string, EquipamentoResponse>();
  const counted = new Set<string>();
  for (const row of targets) {
    if (scheduledOnly && !row.scheduledFrequency) continue;
    const systemId = row.systemId || 'sin-sistema';
    let system = systems.get(systemId);
    if (!system) {
      system = {
        id: systemId,
        nombre: row.systemName || 'SIN SISTEMA',
        activo: row.systemActive !== 0,
        equipamentos: [],
        equipos_count: 0,
      };
      systems.set(systemId, system);
    }
    let category = categories.get(row.rootType);
    if (!category) {
      category = {
        id: row.rootType,
        nombre: checklistCategory(row.rootName),
        abreviatura: row.abbreviation || '',
        frecuencia: row.frequency,
        id_sistema: row.systemId,
        equipos_count: 0,
        scheduleTargets: [],
      };
      categories.set(row.rootType, category);
      system.equipamentos.push(category);
    }
    if (!counted.has(row.rootId)) {
      counted.add(row.rootId);
      category.equipos_count = (category.equipos_count ?? 0) + 1;
      system.equipos_count++;
    }
    if (!category.scheduleTargets?.some(item => item.id === row.typeId)) {
      category.scheduleTargets?.push({
        id: row.typeId,
        nombre:
          row.id === row.rootId
            ? 'Sin subcomponentes'
            : componentName(row.name),
        frecuencia: row.scheduledFrequency,
      });
    }
  }
  return Array.from(systems.values());
}
