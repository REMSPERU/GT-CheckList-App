import * as SQLite from 'expo-sqlite';

export const dbPromise = SQLite.openDatabaseAsync('offline_maintenance.db');

const SQLITE_BUSY_MAX_RETRIES = 5;
const SQLITE_BUSY_BASE_DELAY_MS = 120;
const DB_LOCK_WAIT_LOG_MS = 1000;
const DB_LOCK_HOLD_LOG_MS = 2000;

interface WithLockOptions {
  maxRetries?: number;
}

function isSqliteBusyError(error: unknown) {
  if (!error) return false;
  const message = String((error as { message?: string }).message || error)
    .toLowerCase()
    .trim();

  return (
    message.includes('database is locked') ||
    message.includes('database busy') ||
    message.includes('sqlstate 5')
  );
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Simple mutex to prevent concurrent transactions
let transactionLock: Promise<void> = Promise.resolve();
let activeLockLabel: string | null = null;
let activeLockStartedAt = 0;
let lockSequence = 0;
let queuedLockCount = 0;

function getCallerLabel() {
  const stack = new Error().stack;
  const callerLine = stack?.split('\n').find(line => {
    const trimmed = line.trim();
    return (
      trimmed !== 'Error' &&
      !trimmed.includes('withLock') &&
      !trimmed.includes('getCallerLabel')
    );
  });

  return callerLine?.trim() || 'unknown-db-operation';
}

async function runLocked<T>(
  fn: () => Promise<T>,
  label: string,
  requestId: number,
): Promise<T> {
  const previousLock = transactionLock;
  const requestedAt = Date.now();
  const queuedBehind = activeLockLabel;
  queuedLockCount += 1;
  let resolve: () => void;
  transactionLock = new Promise(r => {
    resolve = r;
  });

  try {
    await previousLock;
    queuedLockCount -= 1;

    const waitedMs = Date.now() - requestedAt;
    activeLockLabel = label;
    activeLockStartedAt = Date.now();

    if (__DEV__ && waitedMs >= DB_LOCK_WAIT_LOG_MS) {
      console.log('[DB-LOCK] waited', {
        requestId,
        label,
        waitedMs,
        queuedBehind,
        queuedLockCount,
      });
    }

    return await fn();
  } finally {
    const heldMs = Date.now() - activeLockStartedAt;
    if (__DEV__ && heldMs >= DB_LOCK_HOLD_LOG_MS) {
      console.log('[DB-LOCK] released', {
        requestId,
        label,
        heldMs,
        queuedLockCount,
      });
    }
    activeLockLabel = null;
    activeLockStartedAt = 0;
    resolve!();
  }
}

export const withLock = async <T>(
  fn: () => Promise<T>,
  label = getCallerLabel(),
  options: WithLockOptions = {},
): Promise<T> => {
  const requestId = ++lockSequence;
  const maxRetries = options.maxRetries ?? SQLITE_BUSY_MAX_RETRIES;

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await runLocked(fn, label, requestId);
    } catch (error) {
      const shouldRetry = isSqliteBusyError(error) && attempt < maxRetries;

      if (!shouldRetry) {
        throw error;
      }

      const delay = SQLITE_BUSY_BASE_DELAY_MS * (attempt + 1);
      if (__DEV__) {
        console.warn(
          `[DB] SQLITE_BUSY retry ${attempt + 1}/${maxRetries} in ${delay}ms`,
          {
            requestId,
            label,
            activeLockLabel,
            queuedLockCount,
          },
        );
      }
      await sleep(delay);
    }
  }
};

let initializationPromise: Promise<void> | null = null;

export async function initDatabase() {
  if (initializationPromise) {
    return initializationPromise;
  }

  initializationPromise = (async () => {
    const db = await dbPromise;
    await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 8000;
        PRAGMA synchronous = NORMAL;
        
        -- Mirror Tables (Read-Only Offline)
        CREATE TABLE IF NOT EXISTS local_equipos (
          id TEXT PRIMARY KEY,
          checklist_parent_id TEXT,
          checklist_excluded_question_ids TEXT,
          id_property TEXT,
          id_equipamento TEXT,
          codigo TEXT,
          ubicacion TEXT,
          detalle_ubicacion TEXT,
          estatus TEXT,
          equipment_detail TEXT, -- JSON string
          config INTEGER,
          last_synced_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_properties (
          id TEXT PRIMARY KEY,
          name TEXT,
          code TEXT,
          address TEXT,
          city TEXT,
          image_url TEXT,
          floor INTEGER,
          basement INTEGER,
          latitude REAL,
          longitude REAL,
          checklist_location_radius_m INTEGER
        );
        
        CREATE TABLE IF NOT EXISTS local_users (
          id TEXT PRIMARY KEY,
          username TEXT,
          email TEXT,
          first_name TEXT,
          last_name TEXT,
          role TEXT
        );

        CREATE TABLE IF NOT EXISTS pending_qr_reports (
          id TEXT PRIMARY KEY, reporter TEXT NOT NULL, asset TEXT NOT NULL,
          reported_at TEXT NOT NULL, UNIQUE(reporter, asset)
        );

        CREATE TABLE IF NOT EXISTS app_session (
          user_id TEXT PRIMARY KEY,
          access_token TEXT,
          refresh_token TEXT,
          user_metadata TEXT, -- JSON string
          expires_at INTEGER,
          last_active TEXT
        );


        CREATE TABLE IF NOT EXISTS local_equipamentos (
          id TEXT PRIMARY KEY,
          nombre TEXT,
          abreviatura TEXT,
          frecuencia TEXT,
          id_sistema TEXT
        );

        CREATE TABLE IF NOT EXISTS local_sistemas (
          id TEXT PRIMARY KEY,
          nombre TEXT,
          activo INTEGER
        );

        CREATE TABLE IF NOT EXISTS local_preguntas_equipamento (
          id TEXT PRIMARY KEY,
          equipamento_id TEXT,
          pregunta TEXT,
          orden INTEGER,
          activa INTEGER,
          ponderado REAL,
          created_at TEXT,
          updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_checklist_review_cache (
          user_id TEXT NOT NULL,
          scope TEXT NOT NULL,
          response_id TEXT NOT NULL,
          response_json TEXT,
          PRIMARY KEY (user_id, scope, response_id)
        );

        CREATE TABLE IF NOT EXISTS local_extraordinary_checklists (
          id TEXT PRIMARY KEY,
          asset_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          start_date TEXT NOT NULL,
          end_date TEXT NOT NULL,
          reason TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS local_provider_equipment_findings (
          id TEXT PRIMARY KEY,
          asset_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          note TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS local_provider_findings_lookup
          ON local_provider_equipment_findings (user_id, asset_id);

        CREATE TABLE IF NOT EXISTS local_checklist_property_templates (
          id TEXT PRIMARY KEY,
          property_id TEXT NOT NULL,
          equipamento_id TEXT NOT NULL,
          version INTEGER NOT NULL,
          questions TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE (property_id, equipamento_id)
        );

        CREATE TABLE IF NOT EXISTS local_checklist_workday_config (
          id TEXT PRIMARY KEY,
          work_days TEXT NOT NULL,
          updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_checklist_workday_exceptions (
          id TEXT PRIMARY KEY,
          exception_date TEXT NOT NULL UNIQUE,
          description TEXT,
          is_working_day INTEGER NOT NULL,
          updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_checklist_schedules (
          id TEXT PRIMARY KEY,
          equipo_id TEXT,
          property_id TEXT NOT NULL,
          equipamento_id TEXT NOT NULL,
          frequency TEXT NOT NULL,
          occurrences_per_day INTEGER NOT NULL DEFAULT 1,
          window_start TEXT NOT NULL,
          window_end TEXT NOT NULL,
          timezone TEXT NOT NULL DEFAULT 'America/Lima',
          start_date TEXT NOT NULL,
          end_date TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          execution_range_days INTEGER NOT NULL DEFAULT 1,
          work_days TEXT,
          created_at TEXT,
          updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_instrumentos (
          id TEXT PRIMARY KEY,
          instrumento TEXT,
          marca TEXT,
          modelo TEXT,
          serie TEXT,
          equipamento TEXT
        );

        CREATE TABLE IF NOT EXISTS local_equipamentos_property (
          id_equipamentos TEXT,
          id_property TEXT,
          PRIMARY KEY (id_equipamentos, id_property)
        );

        CREATE TABLE IF NOT EXISTS local_user_properties (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          property_id TEXT,
          property_role TEXT,
          expires_at TEXT,
          assigned_at TEXT,
          updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_audit_questions (
          id TEXT PRIMARY KEY,
          question_text TEXT,
          section_id TEXT,
          section_name TEXT,
          section_order_index INTEGER,
          equipment_name TEXT,
          is_active INTEGER,
          updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_scheduled_maintenances (
          id TEXT PRIMARY KEY,
          dia_programado TEXT,
          tipo_mantenimiento TEXT,
          observations TEXT,
          id_equipo TEXT,
          estatus TEXT,
          codigo TEXT,
          id_sesion TEXT,
          assigned_technicians TEXT, -- JSON string of user IDs
          last_synced_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_sesion_mantenimiento (
          id TEXT PRIMARY KEY,
          nombre TEXT,
          descripcion TEXT,
          fecha_programada TEXT,
          estatus TEXT,
          id_property TEXT,
          created_by TEXT,
          created_at TEXT,
          last_synced_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_user_sesion_mantenimiento (
          id_user TEXT,
          id_sesion TEXT,
          PRIMARY KEY (id_user, id_sesion)
        );

        CREATE TABLE IF NOT EXISTS local_marca (
          id TEXT PRIMARY KEY,
          nombre TEXT
        );

        CREATE TABLE IF NOT EXISTS local_equipos_marcas (
          id_equipamento TEXT,
          id_marca TEXT,
          PRIMARY KEY (id_equipamento, id_marca)
        );

        -- Offline Work (Write-Sync)
        CREATE TABLE IF NOT EXISTS offline_maintenance_response (
          local_id INTEGER PRIMARY KEY AUTOINCREMENT,
          id_mantenimiento TEXT, -- Can be null for adhoc
          user_created TEXT,
          detail_maintenance TEXT, -- JSON string
          status TEXT DEFAULT 'pending', -- pending, syncing, synced, error
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          synced_at TEXT
        );

        CREATE TABLE IF NOT EXISTS offline_photos (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          maintenance_local_id INTEGER,
          local_uri TEXT,
          type TEXT, -- pre, post, observation
          category TEXT, -- visual, thermo
          observation_key TEXT, -- for item observations
          status TEXT DEFAULT 'pending',
          remote_url TEXT,
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(maintenance_local_id) REFERENCES offline_maintenance_response(local_id)
        );

        CREATE TABLE IF NOT EXISTS offline_panel_configurations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          panel_id TEXT,
          configuration_data TEXT, -- JSON string
          status TEXT DEFAULT 'pending', -- pending, syncing, synced, error
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          synced_at TEXT
        );

        CREATE TABLE IF NOT EXISTS offline_equipos (
          local_id INTEGER PRIMARY KEY AUTOINCREMENT,
          id_equipo TEXT NOT NULL,
          action TEXT NOT NULL,
          id_property TEXT NOT NULL,
          id_equipamento TEXT NOT NULL,
          codigo TEXT NOT NULL,
          ubicacion TEXT,
          detalle_ubicacion TEXT,
          estatus TEXT,
          equipment_detail TEXT,
          config INTEGER,
          status TEXT DEFAULT 'pending',
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          synced_at TEXT
        );

        CREATE TABLE IF NOT EXISTS offline_grounding_well_checklist (
          local_id INTEGER PRIMARY KEY AUTOINCREMENT,
          panel_id TEXT,
          maintenance_id TEXT, -- Can be null for adhoc
          user_created TEXT,
          checklist_data TEXT, -- JSON string
          status TEXT DEFAULT 'pending', -- pending, syncing, synced, error
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          synced_at TEXT
        );

        CREATE TABLE IF NOT EXISTS offline_grounding_well_photos (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          checklist_local_id INTEGER,
          item_key TEXT, -- e.g., 'lidStatus', 'hasSignage', 'connectorsOk', 'hasAccess'
          local_uri TEXT,
          status TEXT DEFAULT 'pending', -- pending, syncing, synced, error
          remote_url TEXT,
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(checklist_local_id) REFERENCES offline_grounding_well_checklist(local_id)
        );

        -- Session-level photos (offline queue for sync)
        CREATE TABLE IF NOT EXISTS offline_sesion_fotos (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          id_sesion TEXT NOT NULL,
          local_uri TEXT NOT NULL,
          tipo TEXT DEFAULT 'inicio',
          created_by TEXT,
          status TEXT DEFAULT 'pending',
          remote_url TEXT,
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );

        -- Session-level photos (mirror from Supabase)
        CREATE TABLE IF NOT EXISTS local_sesion_fotos (
          id TEXT PRIMARY KEY,
          id_sesion TEXT NOT NULL,
          foto_url TEXT NOT NULL,
          tipo TEXT DEFAULT 'inicio',
          created_by TEXT,
          created_at TEXT
        );

        CREATE TABLE IF NOT EXISTS offline_audit_sessions (
          local_id INTEGER PRIMARY KEY AUTOINCREMENT,
          client_submission_id TEXT NOT NULL UNIQUE,
          property_id TEXT NOT NULL,
          auditor_id TEXT NOT NULL,
          created_by TEXT,
          scheduled_for TEXT NOT NULL,
          status TEXT NOT NULL,
          started_at TEXT,
          submitted_at TEXT,
          audit_payload TEXT,
          summary TEXT,
          sync_status TEXT DEFAULT 'pending',
          error_message TEXT,
          upload_total_photos INTEGER DEFAULT 0,
          upload_completed_photos INTEGER DEFAULT 0,
          upload_progress_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          synced_at TEXT
        );

        CREATE TABLE IF NOT EXISTS local_checklist_rooms (
          viewer TEXT NOT NULL, id TEXT NOT NULL, property_id TEXT NOT NULL,
          room TEXT NOT NULL, PRIMARY KEY(viewer,id)
        );
        CREATE INDEX IF NOT EXISTS local_room_lookup ON local_checklist_rooms(viewer,property_id);
        CREATE TABLE IF NOT EXISTS checklist_camera_drafts (
          scope TEXT PRIMARY KEY, snapshot TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS offline_checklist_responses (
          local_id INTEGER PRIMARY KEY AUTOINCREMENT,
          client_submission_id TEXT NOT NULL UNIQUE,
          building_id TEXT NOT NULL,
          equipamento_id TEXT NOT NULL,
          equipo_id TEXT NOT NULL,
          frequency TEXT NOT NULL,
          period_start TEXT NOT NULL,
          period_end TEXT NOT NULL,
          user_created TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          status TEXT DEFAULT 'pending', -- pending, syncing, synced, error, conflict
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          synced_at TEXT
        );
        CREATE TABLE IF NOT EXISTS checklist_remote_progress (
          viewer TEXT NOT NULL, client_submission_id TEXT NOT NULL,
          equipo_id TEXT NOT NULL, frequency TEXT NOT NULL, period_start TEXT NOT NULL,
          PRIMARY KEY(viewer, client_submission_id)
        );
        CREATE INDEX IF NOT EXISTS checklist_remote_progress_period
          ON checklist_remote_progress(viewer, period_start, equipo_id);
        DROP VIEW IF EXISTS checklist_progress;
        CREATE VIEW checklist_progress AS
          WITH session AS (SELECT user_id FROM app_session ORDER BY last_active DESC LIMIT 1)
          SELECT r.equipo_id, e.id_property AS building_id, e.id_equipamento AS equipamento_id,
            r.frequency, r.period_start, 'synced' AS status
          FROM checklist_remote_progress r JOIN session ON session.user_id = r.viewer
          JOIN local_equipos e ON e.id = r.equipo_id
          UNION ALL
          SELECT l.equipo_id, l.building_id, l.equipamento_id, l.frequency, l.period_start, l.status
          FROM offline_checklist_responses l JOIN session ON session.user_id = l.user_created
          WHERE l.status <> 'withdrawn' AND l.frequency <> 'ENTORNO' AND NOT EXISTS (
            SELECT 1 FROM checklist_remote_progress r
            WHERE r.viewer = session.user_id AND r.client_submission_id = l.client_submission_id
          );
        DROP INDEX IF EXISTS offline_extraordinary_assignment_uq;
        CREATE UNIQUE INDEX IF NOT EXISTS offline_active_extraordinary_assignment_uq
          ON offline_checklist_responses (
            json_extract(payload_json, '$.extraordinary_assignment_id')
          )
          WHERE frequency = 'EXTRAORDINARIA' AND status <> 'withdrawn' AND json_valid(payload_json);

        CREATE TABLE IF NOT EXISTS offline_checklist_photos (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          checklist_local_id INTEGER NOT NULL,
          question_id TEXT,
          kind TEXT NOT NULL, -- general, question
          local_uri TEXT NOT NULL,
          status TEXT DEFAULT 'pending', -- pending, syncing, synced, error
          remote_bucket TEXT,
          remote_path TEXT,
          remote_public_url TEXT,
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(checklist_local_id) REFERENCES offline_checklist_responses(local_id)
        );

        -- Performance indexes for frequent offline-first queries
        CREATE INDEX IF NOT EXISTS idx_local_equipos_property ON local_equipos(id_property);
        CREATE INDEX IF NOT EXISTS idx_local_equipos_equipamento ON local_equipos(id_equipamento);
        CREATE INDEX IF NOT EXISTS idx_local_equipos_codigo ON local_equipos(codigo);
        CREATE INDEX IF NOT EXISTS idx_local_equipos_qr_code ON local_equipos(UPPER(TRIM(codigo)));
        CREATE INDEX IF NOT EXISTS idx_local_equipos_ubicacion ON local_equipos(ubicacion);
        CREATE INDEX IF NOT EXISTS idx_local_equipos_estatus ON local_equipos(estatus);

        CREATE INDEX IF NOT EXISTS idx_local_sched_equipo ON local_scheduled_maintenances(id_equipo);
        CREATE INDEX IF NOT EXISTS idx_local_sched_status ON local_scheduled_maintenances(estatus);
        CREATE INDEX IF NOT EXISTS idx_local_sched_date ON local_scheduled_maintenances(dia_programado);

        CREATE INDEX IF NOT EXISTS idx_local_session_property ON local_sesion_mantenimiento(id_property);
        CREATE INDEX IF NOT EXISTS idx_local_session_date ON local_sesion_mantenimiento(fecha_programada);

        CREATE INDEX IF NOT EXISTS idx_local_user_session_session ON local_user_sesion_mantenimiento(id_sesion);
        CREATE INDEX IF NOT EXISTS idx_local_user_session_user ON local_user_sesion_mantenimiento(id_user);

        CREATE INDEX IF NOT EXISTS idx_local_instrumentos_equipamento ON local_instrumentos(equipamento);
        CREATE INDEX IF NOT EXISTS idx_local_equipamentos_property_property ON local_equipamentos_property(id_property);
        CREATE INDEX IF NOT EXISTS idx_local_preguntas_equipamento_equipamento ON local_preguntas_equipamento(equipamento_id);
        CREATE INDEX IF NOT EXISTS idx_local_preguntas_equipamento_activa ON local_preguntas_equipamento(activa);
        CREATE INDEX IF NOT EXISTS idx_local_checklist_workday_exceptions_date ON local_checklist_workday_exceptions(exception_date);
        CREATE INDEX IF NOT EXISTS idx_local_checklist_schedules_scope ON local_checklist_schedules(property_id, equipamento_id, is_active);
        CREATE INDEX IF NOT EXISTS idx_local_user_properties_user ON local_user_properties(user_id);
        CREATE INDEX IF NOT EXISTS idx_local_user_properties_property ON local_user_properties(property_id);
        CREATE INDEX IF NOT EXISTS idx_offline_maint_status ON offline_maintenance_response(status);
        CREATE INDEX IF NOT EXISTS idx_offline_maint_created ON offline_maintenance_response(created_at);
        CREATE INDEX IF NOT EXISTS idx_offline_photo_maint_status ON offline_photos(maintenance_local_id, status);

        CREATE INDEX IF NOT EXISTS idx_offline_panel_status ON offline_panel_configurations(status);
        CREATE INDEX IF NOT EXISTS idx_offline_panel_panel_status ON offline_panel_configurations(panel_id, status);

        CREATE INDEX IF NOT EXISTS idx_offline_equipos_status ON offline_equipos(status);
        CREATE INDEX IF NOT EXISTS idx_offline_equipos_id_property ON offline_equipos(id_property);

        CREATE INDEX IF NOT EXISTS idx_offline_audit_sync_status ON offline_audit_sessions(sync_status);
        CREATE INDEX IF NOT EXISTS idx_offline_audit_property_date ON offline_audit_sessions(property_id, scheduled_for);

        CREATE INDEX IF NOT EXISTS idx_offline_checklist_status ON offline_checklist_responses(status);
        CREATE INDEX IF NOT EXISTS idx_offline_checklist_scope_period ON offline_checklist_responses(building_id, equipamento_id, frequency, period_start);
        CREATE INDEX IF NOT EXISTS idx_offline_checklist_equipo_period ON offline_checklist_responses(equipo_id, frequency, period_start);
        CREATE INDEX IF NOT EXISTS idx_offline_checklist_photo_status ON offline_checklist_photos(checklist_local_id, status);

        CREATE INDEX IF NOT EXISTS idx_offline_gw_status ON offline_grounding_well_checklist(status);
        CREATE INDEX IF NOT EXISTS idx_offline_gw_maint ON offline_grounding_well_checklist(maintenance_id);
        CREATE INDEX IF NOT EXISTS idx_offline_gw_photo_checklist_status ON offline_grounding_well_photos(checklist_local_id, status);

        CREATE INDEX IF NOT EXISTS idx_offline_session_photo_session_status ON offline_sesion_fotos(id_sesion, status);
        CREATE INDEX IF NOT EXISTS idx_local_session_photo_session_date ON local_sesion_fotos(id_sesion, created_at);
      `);

    // === MIGRATIONS ===
    // These run every time but only affect existing DBs that need changes

    // Migration v1.1: Add role column to local_users (for users updating from older versions)
    try {
      await db.execAsync(`ALTER TABLE local_users ADD COLUMN role TEXT;`);
      console.log('Migration: Added role column to local_users');
    } catch {
      // Column already exists - this is expected for new installs or already-migrated DBs
    }

    // Migration v1.2: Add detalle_ubicacion column to local_equipos
    try {
      await db.execAsync(
        `ALTER TABLE local_equipos ADD COLUMN detalle_ubicacion TEXT;`,
      );
      console.log('Migration: Added detalle_ubicacion column to local_equipos');
    } catch {
      // Column already exists - this is expected for new installs or already-migrated DBs
    }

    // Migration v1.3: Add protocol column to offline_maintenance_response
    try {
      await db.execAsync(
        `ALTER TABLE offline_maintenance_response ADD COLUMN protocol TEXT;`,
      );
      console.log(
        'Migration: Added protocol column to offline_maintenance_response',
      );
    } catch {
      // Column already exists
    }

    // Migration v1.4: Add id_sesion column to local_scheduled_maintenances
    try {
      await db.execAsync(
        `ALTER TABLE local_scheduled_maintenances ADD COLUMN id_sesion TEXT;`,
      );
      console.log(
        'Migration: Added id_sesion column to local_scheduled_maintenances',
      );
    } catch {
      // Column already exists (new installs or already-migrated DBs)
    }

    try {
      await db.execAsync(
        'CREATE INDEX IF NOT EXISTS idx_local_sched_session ON local_scheduled_maintenances(id_sesion);',
      );
    } catch {
      // Index already exists
    }

    // Migration v1.4b: Add assigned_technicians column to scheduled maintenances
    try {
      await db.execAsync(
        `ALTER TABLE local_scheduled_maintenances ADD COLUMN assigned_technicians TEXT;`,
      );
      console.log(
        'Migration: Added assigned_technicians column to local_scheduled_maintenances',
      );
    } catch {
      // Column already exists (new installs or already-migrated DBs)
    }

    // Migration v1.5: Add frecuencia column to local_equipamentos
    try {
      await db.execAsync(
        `ALTER TABLE local_equipamentos ADD COLUMN frecuencia TEXT;`,
      );
      console.log('Migration: Added frecuencia column to local_equipamentos');
    } catch {
      // Column already exists
    }

    // Migration v1.5b: Add systems catalog support to checklist equipment types
    try {
      await db.execAsync(
        `ALTER TABLE local_equipamentos ADD COLUMN id_sistema TEXT;`,
      );
      console.log('Migration: Added id_sistema column to local_equipamentos');
    } catch {
      // Column already exists
    }

    try {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS local_sistemas (
          id TEXT PRIMARY KEY,
          nombre TEXT,
          activo INTEGER
        );
      `);
    } catch {
      // Table already exists
    }

    try {
      await db.execAsync(
        `ALTER TABLE local_sistemas ADD COLUMN activo INTEGER;`,
      );
      console.log('Migration: Added activo column to local_sistemas');
    } catch {
      // Column already exists
    }

    try {
      await db.execAsync(
        'CREATE INDEX IF NOT EXISTS idx_local_equipamentos_sistema ON local_equipamentos(id_sistema);',
      );
    } catch {
      // Index already exists
    }

    try {
      await db.execAsync(
        'CREATE INDEX IF NOT EXISTS idx_local_sistemas_activo ON local_sistemas(activo);',
      );
    } catch {
      // Index already exists
    }

    // Migration v1.6: Ensure local_preguntas_equipamento exists for checklist
    try {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS local_preguntas_equipamento (
          id TEXT PRIMARY KEY,
          equipamento_id TEXT,
          pregunta TEXT,
          orden INTEGER,
          activa INTEGER,
          ponderado REAL,
          created_at TEXT,
          updated_at TEXT
        );
      `);
    } catch {
      // Table already exists
    }

    try {
      await db.execAsync(
        `ALTER TABLE local_preguntas_equipamento ADD COLUMN ponderado REAL;`,
      );
      console.log(
        'Migration: Added ponderado column to local_preguntas_equipamento',
      );
    } catch {
      // Column already exists
    }

    // Migration v1.7: Add image_url column to local_properties
    try {
      await db.execAsync(
        `ALTER TABLE local_properties ADD COLUMN image_url TEXT;`,
      );
      console.log('Migration: Added image_url column to local_properties');
    } catch {
      // Column already exists
    }

    // Migration v1.8: Add audit question section metadata
    try {
      await db.execAsync(
        `ALTER TABLE local_audit_questions ADD COLUMN section_id TEXT;`,
      );
      console.log('Migration: Added section_id to local_audit_questions');
    } catch {
      // Column already exists
    }

    try {
      await db.execAsync(
        `ALTER TABLE local_audit_questions ADD COLUMN section_name TEXT;`,
      );
      console.log('Migration: Added section_name to local_audit_questions');
    } catch {
      // Column already exists
    }

    try {
      await db.execAsync(
        `ALTER TABLE local_audit_questions ADD COLUMN section_order_index INTEGER;`,
      );
      console.log(
        'Migration: Added section_order_index to local_audit_questions',
      );
    } catch {
      // Column already exists
    }

    try {
      await db.execAsync(
        'CREATE INDEX IF NOT EXISTS idx_local_audit_questions_section_order ON local_audit_questions(is_active, section_order_index);',
      );
    } catch {
      // Index already exists
    }

    // Migration v1.9: Add equipment_name to local_audit_questions
    try {
      await db.execAsync(
        `ALTER TABLE local_audit_questions ADD COLUMN equipment_name TEXT;`,
      );
      console.log('Migration: Added equipment_name to local_audit_questions');
    } catch {
      // Column already exists
    }

    try {
      await db.execAsync(
        'CREATE INDEX IF NOT EXISTS idx_local_audit_questions_system_equipment_order ON local_audit_questions(is_active, section_order_index, section_name, equipment_name);',
      );
    } catch {
      // Index already exists
    }

    // Migration v1.10: Add audit upload progress columns
    try {
      await db.execAsync(
        `ALTER TABLE offline_audit_sessions ADD COLUMN upload_total_photos INTEGER DEFAULT 0;`,
      );
      console.log(
        'Migration: Added upload_total_photos to offline_audit_sessions',
      );
    } catch {
      // Column already exists
    }

    try {
      await db.execAsync(
        `ALTER TABLE offline_audit_sessions ADD COLUMN upload_completed_photos INTEGER DEFAULT 0;`,
      );
      console.log(
        'Migration: Added upload_completed_photos to offline_audit_sessions',
      );
    } catch {
      // Column already exists
    }

    try {
      await db.execAsync(
        `ALTER TABLE offline_audit_sessions ADD COLUMN upload_progress_message TEXT;`,
      );
      console.log(
        'Migration: Added upload_progress_message to offline_audit_sessions',
      );
    } catch {
      // Column already exists
    }

    // Migration v1.11: Add floor and basement columns to local_properties
    try {
      await db.execAsync(
        `ALTER TABLE local_properties ADD COLUMN floor INTEGER;`,
      );
      console.log('Migration: Added floor column to local_properties');
    } catch {
      // Column already exists
    }

    try {
      await db.execAsync(
        `ALTER TABLE local_properties ADD COLUMN basement INTEGER;`,
      );
      console.log('Migration: Added basement column to local_properties');
    } catch {
      // Column already exists
    }

    const equipoColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(local_equipos)',
    );
    if (!equipoColumns.some(column => column.name === 'checklist_excluded_question_ids')) {
      await db.execAsync(
        'ALTER TABLE local_equipos ADD COLUMN checklist_excluded_question_ids TEXT',
      );
    }
    if (!equipoColumns.some(column => column.name === 'checklist_parent_id')) {
      await db.execAsync(
        'ALTER TABLE local_equipos ADD COLUMN checklist_parent_id TEXT',
      );
    }
    await db.execAsync(
      'CREATE INDEX IF NOT EXISTS idx_local_checklist_parent ON local_equipos(checklist_parent_id)',
    );

    const propertyColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(local_properties)',
    );
    if (!propertyColumns.some(column => column.name === 'latitude')) {
      await db.execAsync('ALTER TABLE local_properties ADD COLUMN latitude REAL');
    }
    if (!propertyColumns.some(column => column.name === 'longitude')) {
      await db.execAsync('ALTER TABLE local_properties ADD COLUMN longitude REAL');
    }

    if (!propertyColumns.some(column => column.name === 'checklist_location_radius_m')) {
      await db.execAsync(
        'ALTER TABLE local_properties ADD COLUMN checklist_location_radius_m INTEGER',
      );
    }

    // Migration v1.12: Add offline_equipos table and indexes for offline inventory writes
    try {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS offline_equipos (
          local_id INTEGER PRIMARY KEY AUTOINCREMENT,
          id_equipo TEXT NOT NULL,
          action TEXT NOT NULL,
          id_property TEXT NOT NULL,
          id_equipamento TEXT NOT NULL,
          codigo TEXT NOT NULL,
          ubicacion TEXT,
          detalle_ubicacion TEXT,
          estatus TEXT,
          equipment_detail TEXT,
          config INTEGER,
          status TEXT DEFAULT 'pending',
          error_message TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          synced_at TEXT
        );
      `);
      console.log('Migration: Created offline_equipos table');
    } catch (error) {
      // Table already exists
    }

    try {
      await db.execAsync(`
        CREATE INDEX IF NOT EXISTS idx_offline_equipos_status ON offline_equipos(status);
        CREATE INDEX IF NOT EXISTS idx_offline_equipos_id_property ON offline_equipos(id_property);
      `);
      console.log('Migration: Created indexes for offline_equipos');
    } catch (error) {
      // Indexes already exist
    }

    // Migration v1.13: Add local_marca and local_equipos_marcas tables
    try {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS local_marca (
          id TEXT PRIMARY KEY,
          nombre TEXT
        );
        CREATE TABLE IF NOT EXISTS local_equipos_marcas (
          id_equipamento TEXT,
          id_marca TEXT,
          PRIMARY KEY (id_equipamento, id_marca)
        );
      `);
      console.log(
        'Migration: Created local_marca and local_equipos_marcas tables',
      );
    } catch (error) {
      console.error('Migration failed to create brands tables:', error);
    }

    // Migration v1.14: Add work_days column to local_checklist_schedules
    try {
      await db.execAsync(
        `ALTER TABLE local_checklist_schedules ADD COLUMN work_days TEXT;`,
      );
      console.log('Migration: Added work_days to local_checklist_schedules');
    } catch {
      // Column already exists
    }

    console.log('Database initialized');
  })().catch(error => {
    initializationPromise = null;
    throw error;
  });

  return initializationPromise;
}

export async function ensureInitialized() {
  if (!initializationPromise) {
    await initDatabase();
  }
  await initializationPromise;
}
