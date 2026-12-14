import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createReadStream,
  appendFileSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const MOBILE_INPUTS = [
  'app',
  'assets',
  'components',
  'config',
  'constants',
  'contexts',
  'hooks',
  'lib',
  'schemas',
  'services',
  'types',
  'utils',
  'android',
  'patches',
  '.easignore',
  '.gitignore',
  'app.config.js',
  'babel.config.js',
  'eas.json',
  'metro.config.js',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
];

const GOOGLE_API = 'https://androidpublisher.googleapis.com';
const APP = '/androidpublisher/v3/applications/pe.rems.gema';
const EDITS = APP + '/edits';
const IN_REVIEW = 'RELEASE_LIFECYCLE_STATE_IN_REVIEW';
const PUBLISHED = 'RELEASE_LIFECYCLE_STATE_PUBLISHED';

class InternalCandidateInReview extends Error {
  constructor(track, name, versionCode) {
    super(
      `El candidato ${versionCode} todavía no está disponible para los testers (${IN_REVIEW}).`,
    );
    this.track = track;
    this.releaseName = name;
    this.versionCode = versionCode;
  }
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

export function fingerprint(ref) {
  const inputs = git('ls-tree', '-z', ref, '--', ...MOBILE_INPUTS);
  return createHash('sha256').update(inputs).digest('hex').slice(0, 40);
}

export async function checkMigrations() {
  const { SUPABASE_MIGRATIONS_TOKEN: token, SUPABASE_PROJECT_REF: project } =
    process.env;
  if (!token || !/^[a-z0-9]{20}$/.test(project ?? '')) {
    throw new Error(
      'Faltan el token de lectura de migraciones o la referencia del proyecto de Supabase.',
    );
  }

  const required = JSON.parse(
    readFileSync(
      new URL('./android-required-migrations.json', import.meta.url),
      'utf8',
    ),
  );
  const tracked = new Set(
    git('ls-tree', '-r', '--name-only', 'HEAD', '--', 'supabase/migrations')
      .trim()
      .split('\n'),
  );
  const versions = required.map(file => {
    const path = `supabase/migrations/${file}`;
    const version = /^(\d{14})_.+\.sql$/.exec(file)?.[1];
    if (!version || !tracked.has(path))
      throw new Error(`Migración requerida inválida o ausente en Git: ${file}`);
    return version;
  });

  const url = `https://api.supabase.com/v1/projects/${project}/database/migrations`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(
      `No se pudo leer el historial de Supabase (HTTP ${response.status}).`,
    );
  }
  const history = await response.json();
  if (!Array.isArray(history))
    throw new Error('Supabase no devolvió un historial válido.');
  const applied = new Set(history.map(entry => entry.version));
  const missing = versions.filter(version => !applied.has(version));
  if (missing.length) {
    throw new Error(
      `Migraciones sin registro en Supabase de producción: ${missing.join(', ')}`,
    );
  }
  console.log(
    `Migraciones verificadas en Supabase de producción: ${versions.length}`,
  );
}

async function play(path, method = 'GET', body) {
  const { PLAY_ACCESS_TOKEN } = process.env;
  if (!PLAY_ACCESS_TOKEN)
    throw new Error('Falta la autenticación de Google Play.');

  const headers = { Authorization: `Bearer ${PLAY_ACCESS_TOKEN}` };
  const upload = typeof body === 'string';
  const options = {
    method,
    headers,
    signal: AbortSignal.timeout(upload ? 600_000 : 30_000),
  };
  if (upload) {
    headers['Content-Type'] = 'application/octet-stream';
    headers['Content-Length'] = String(statSync(body).size);
    options.body = createReadStream(body);
    options.duplex = 'half';
  } else if (body) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  const response = await fetch(GOOGLE_API + path, options);
  if (!response.ok) {
    throw new Error(
      `Google Play ${method} ${path} (${response.status}): ${await response.text()}`,
    );
  }

  return response.status === 204 ? undefined : response.json();
}

function releaseFor(track, name) {
  return track?.releases?.find(
    release =>
      release.status === 'completed' &&
      release.name === name &&
      release.versionCodes?.length === 1,
  );
}

async function releaseStatus(track, name, versionCode) {
  const { releases } = await play(`${APP}/tracks/${track}/releases`);
  return releases?.find(
    item =>
      item.releaseName === name &&
      item.activeArtifacts?.some(
        artifact => String(artifact.versionCode) === versionCode,
      ),
  )?.releaseLifecycleState;
}

export async function release(mode, bundle, expectedVersionCode) {
  const isInternal = mode === 'internal' || mode === 'internal-ota';
  const prefix = mode === 'internal-ota' ? 'GEMA OTA' : 'GEMA';
  const name = `${prefix} ${fingerprint('HEAD')}`;
  const { id } = await play(EDITS, 'POST', {});
  const edit = `${EDITS}/${encodeURIComponent(id)}`;
  let committed = false;

  try {
    const { tracks } = await play(`${edit}/tracks`);
    const internal = tracks.find(track =>
      ['qa', 'internal'].includes(track.track),
    );
    const production = tracks.find(track => track.track === 'production');
    if (!internal)
      throw new Error('No se encontró el canal de Pruebas internas de GEMA.');

    const target = isInternal ? internal : production;
    if (!target)
      throw new Error('No se encontró el canal de Producción de GEMA.');
    const existing = releaseFor(target, name);
    if (existing) {
      const state = await releaseStatus(
        target.track,
        name,
        existing.versionCodes[0],
      );
      if (
        !state ||
        [
          'RELEASE_LIFECYCLE_STATE_DRAFT',
          'RELEASE_LIFECYCLE_STATE_NOT_SENT_FOR_REVIEW',
          'RELEASE_LIFECYCLE_STATE_NOT_APPROVED',
        ].includes(state)
      ) {
        throw new Error(
          `Play Console requiere revisar el envío anterior: ${state ?? 'estado desconocido'}.`,
        );
      }
      console.log(
        `${name} (${existing.versionCodes[0]}) ya está registrada en ${target.track}.`,
      );
      return;
    }

    let versionCode;
    if (isInternal) {
      const result = await play(
        `/upload${edit}/bundles?uploadType=media`,
        'POST',
        bundle,
      );
      versionCode = String(result.versionCode);
    } else {
      versionCode = releaseFor(internal, name)?.versionCodes[0];
      if (!versionCode) {
        throw new Error(
          `El AAB de ${name} no está activo en Pruebas internas. Publica y valida ese código en dev antes de promoverlo.`,
        );
      }
      if (expectedVersionCode && versionCode !== expectedVersionCode) {
        throw new Error(
          `El candidato interno cambió de ${expectedVersionCode} a ${versionCode} mientras se esperaba su publicación.`,
        );
      }
      const candidateState = await releaseStatus(
        internal.track,
        name,
        versionCode,
      );
      if (candidateState === IN_REVIEW) {
        throw new InternalCandidateInReview(internal.track, name, versionCode);
      }
      if (candidateState !== PUBLISHED) {
        throw new Error(
          `El candidato ${versionCode} todavía no está disponible para los testers (${candidateState ?? 'estado desconocido'}).`,
        );
      }
      if (production.releases?.some(item => item.status !== 'completed')) {
        throw new Error(
          'Hay una versión en borrador o con despliegue parcial en Producción.',
        );
      }
      if (
        production.releases?.some(item =>
          item.versionCodes?.some(code => Number(code) >= Number(versionCode)),
        )
      ) {
        throw new Error(
          `El versionCode ${versionCode} debe ser mayor que los publicados en Producción.`,
        );
      }
    }
    if (!/^\d+$/.test(versionCode))
      throw new Error('Google Play no devolvió un versionCode válido.');

    await play(`${edit}/tracks/${target.track}`, 'PUT', {
      track: target.track,
      releases: [{ name, status: 'completed', versionCodes: [versionCode] }],
    });
    let outcome = `enviado a ${target.track}`;
    try {
      await play(`${edit}:commit?changesNotSentForReview=false`, 'POST');
    } catch (error) {
      // Tras un rechazo Play puede exigir el envío desde la consola. Conserva
      // la misma edición y el mismo AAB únicamente ante esa respuesta.
      if (
        !(error instanceof Error) ||
        !error.message.includes(' (400):') ||
        !error.message.includes('changesNotSentForReview to true')
      ) {
        throw error;
      }
      await play(`${edit}:commit?changesNotSentForReview=true`, 'POST');
      outcome = `guardado en ${target.track}, falta enviar a revisión desde Play Console`;
      console.warn(`::warning::${name} (${versionCode}) ${outcome}.`);
    }
    committed = true;

    const summary = `${name} · versionCode ${versionCode} · commit ${git('rev-parse', 'HEAD').trim()} · ${outcome}\n`;
    console.log(summary.trim());
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  } finally {
    if (!committed) {
      await play(edit, 'DELETE').catch(() =>
        console.warn('No se pudo cerrar la edición de Google Play.'),
      );
    }
  }
}

export async function releaseProduction({
  waitMs = 45 * 60_000,
  intervalMs = 60_000,
  sleep = delay,
} = {}) {
  try {
    await release('production');
  } catch (error) {
    if (!(error instanceof InternalCandidateInReview)) throw error;

    const deadline = Date.now() + waitMs;
    let state = IN_REVIEW;
    console.log(
      `Esperando a que Google Play publique el candidato interno ${error.versionCode}.`,
    );
    while (state === IN_REVIEW && Date.now() < deadline) {
      await sleep(Math.min(intervalMs, Math.max(0, deadline - Date.now())));
      state = await releaseStatus(
        error.track,
        error.releaseName,
        error.versionCode,
      );
    }

    if (state !== PUBLISHED) {
      throw new Error(
        `El candidato interno ${error.versionCode} sigue sin estar disponible (${state ?? 'estado desconocido'}).`,
      );
    }

    await release('production', undefined, error.versionCode);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [command, previous] = process.argv.slice(2);
  if (command === 'changed') {
    const changed =
      !previous ||
      /^0+$/.test(previous) ||
      fingerprint(previous) !== fingerprint('HEAD');
    appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
  } else if (command === 'migrations') {
    await checkMigrations();
  } else if (command === 'production') {
    await releaseProduction();
  } else if (command === 'internal' || command === 'internal-ota') {
    if (!previous) throw new Error('Falta la ruta del AAB.');
    await release(command, previous);
  } else {
    throw new Error(
      'Comando desconocido. Usa changed, migrations, internal, internal-ota o production.',
    );
  }
}
