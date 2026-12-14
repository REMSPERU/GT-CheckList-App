import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  checkMigrations,
  fingerprint,
  release,
  releaseProduction,
} from './google-play-release.mjs';

const app = '/androidpublisher/v3/applications/pe.rems.gema';
const edit = app + '/edits/mock-edit';
const candidate = 'GEMA ' + fingerprint('HEAD');

test('Producción requiere el AAB exacto y disponible en Pruebas internas', async t => {
  const originalFetch = globalThis.fetch;
  const originalToken = process.env.PLAY_ACCESS_TOKEN;
  process.env.PLAY_ACCESS_TOKEN = 'mock-token';

  const calls = [];
  let name = candidate;
  let lifecycle = 'RELEASE_LIFECYCLE_STATE_IN_REVIEW';
  let accepted = false;
  let commitError = null;
  const manualFlags = [];
  globalThis.fetch = async (url, options) => {
    const { pathname } = new URL(url);
    calls.push([options.method, pathname]);
    if (pathname === app + '/edits') return Response.json({ id: 'mock-edit' });
    if (pathname === edit + '/tracks') {
      return Response.json({
        tracks: [
          {
            track: 'qa',
            releases: [{ name, status: 'completed', versionCodes: ['100'] }],
          },
          {
            track: 'production',
            releases: accepted
              ? [{ name, status: 'completed', versionCodes: ['100'] }]
              : [],
          },
        ],
      });
    }
    if (
      pathname === app + '/tracks/qa/releases' ||
      pathname === app + '/tracks/production/releases'
    ) {
      return Response.json({
        releases: [
          {
            releaseName: name,
            activeArtifacts: [{ versionCode: 100 }],
            releaseLifecycleState: lifecycle,
          },
        ],
      });
    }
    if (pathname === edit + '/tracks/production') {
      assert.equal(options.method, 'PUT');
      assert.deepEqual(JSON.parse(options.body).releases, [
        { name: candidate, status: 'completed', versionCodes: ['100'] },
      ]);
      return Response.json({});
    }
    if (pathname === edit + ':commit') {
      const manual = new URL(url).searchParams.get('changesNotSentForReview');
      manualFlags.push(manual);
      if (commitError && manual === 'false') {
        return Response.json(
          { error: { message: commitError } },
          { status: 400 },
        );
      }
      accepted = true;
      return Response.json({});
    }
    assert.equal(pathname, edit);
    assert.equal(options.method, 'DELETE');
    return new Response(null, { status: 204 });
  };

  try {
    await assert.rejects(
      release('production'),
      /no está disponible para los testers/,
    );
    assert.equal(
      calls.some(([method]) => method === 'PUT'),
      false,
    );

    name = 'GEMA OTA ' + fingerprint('HEAD');
    await assert.rejects(release('production'), /no está activo/);
    assert.equal(
      calls.some(([method]) => method === 'PUT'),
      false,
    );

    name = candidate;
    lifecycle = 'RELEASE_LIFECYCLE_STATE_NOT_SENT_FOR_REVIEW';
    await assert.rejects(
      releaseProduction({
        sleep: () => assert.fail('Este estado exige intervención'),
      }),
      /no está disponible para los testers/,
    );

    lifecycle = 'RELEASE_LIFECYCLE_STATE_IN_REVIEW';
    let waits = 0;
    await releaseProduction({
      sleep: async () => {
        assert.equal(
          calls.some(([method]) => method === 'PUT'),
          false,
        );
        waits++;
        lifecycle = 'RELEASE_LIFECYCLE_STATE_PUBLISHED';
      },
    });
    assert.equal(waits, 1);

    lifecycle = 'RELEASE_LIFECYCLE_STATE_IN_REVIEW';
    await release('production');
    assert.equal(calls.filter(([method]) => method === 'PUT').length, 1);

    lifecycle = 'RELEASE_LIFECYCLE_STATE_NOT_APPROVED';
    await assert.rejects(
      release('production'),
      /requiere revisar el envío anterior/,
    );
    assert.equal(calls.filter(([method]) => method === 'PUT').length, 1);
    assert.equal(
      calls.some(([, path]) => path.startsWith('/upload')),
      false,
    );
    assert.deepEqual(manualFlags, ['false']);

    accepted = false;
    lifecycle = 'RELEASE_LIFECYCLE_STATE_PUBLISHED';
    commitError = 'Invalid version code';
    await assert.rejects(release('production'), /Invalid version code/);
    assert.deepEqual(manualFlags, ['false', 'false']);
    assert.deepEqual(calls.at(-1), ['DELETE', edit]);

    const warnings = t.mock.method(console, 'warn', () => {});
    commitError =
      'Changes cannot be sent for review automatically. Please set the query parameter changesNotSentForReview to true.';
    await release('production');
    assert.equal(warnings.mock.callCount(), 1);
    assert.match(
      warnings.mock.calls[0].arguments[0],
      /falta enviar a revisión/,
    );
    assert.deepEqual(manualFlags, ['false', 'false', 'false', 'true']);
    assert.deepEqual(calls.slice(-3), [
      ['PUT', edit + '/tracks/production'],
      ['POST', edit + ':commit'],
      ['POST', edit + ':commit'],
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.PLAY_ACCESS_TOKEN;
    else process.env.PLAY_ACCESS_TOKEN = originalToken;
  }
});

test('Supabase exige todas las migraciones móviles declaradas', async () => {
  const previousFetch = globalThis.fetch;
  const previousToken = process.env.SUPABASE_MIGRATIONS_TOKEN;
  const previousProject = process.env.SUPABASE_PROJECT_REF;
  const required = JSON.parse(
    readFileSync(
      new URL('./android-required-migrations.json', import.meta.url),
      'utf8',
    ),
  ).map(file => ({ version: file.slice(0, 14) }));
  let response = Response.json(required);
  process.env.SUPABASE_MIGRATIONS_TOKEN = 'mock-token';
  process.env.SUPABASE_PROJECT_REF = 'abcdefghijklmnopqrst';
  globalThis.fetch = async (url, options) => {
    assert.equal(
      url,
      'https://api.supabase.com/v1/projects/abcdefghijklmnopqrst/database/migrations',
    );
    assert.equal(options.headers.Authorization, 'Bearer mock-token');
    return response;
  };
  try {
    await checkMigrations();
    response = Response.json(required.slice(1));
    await assert.rejects(checkMigrations(), new RegExp(required[0].version));
    response = new Response(null, { status: 403 });
    await assert.rejects(checkMigrations(), /HTTP 403/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousToken === undefined)
      delete process.env.SUPABASE_MIGRATIONS_TOKEN;
    else process.env.SUPABASE_MIGRATIONS_TOKEN = previousToken;
    if (previousProject === undefined) delete process.env.SUPABASE_PROJECT_REF;
    else process.env.SUPABASE_PROJECT_REF = previousProject;
  }
});
