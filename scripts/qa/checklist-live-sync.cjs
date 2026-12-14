// Isolated integration test. The runner creates a fresh local Supabase stack.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');
const ts = require('typescript');
const { createClient } = require('@supabase/supabase-js');

const env = Object.fromEntries(readFileSync(process.argv[2], 'utf8')
  .split(/\r?\n/).filter(line => line.includes('=')).map(line => {
    const index = line.indexOf('=');
    return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, '')];
  }));
for (const url of [env.API_URL, env.DB_URL]) {
  assert(['127.0.0.1', 'localhost'].includes(new URL(url).hostname));
}

function loadSource(path, imports) {
  const js = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const result = {};
  new Function('require', 'exports', js)(name => {
    assert(Object.hasOwn(imports, name), 'Missing adapter ' + name);
    return imports[name];
  }, result);
  return result;
}

function installFixture() {
  const migration = readFileSync('supabase/migrations/20261211180000_gema_sync_revisions.sql', 'utf8');
  // Exercise the shipped trigger migration on a clean DB. Only checklist_response
  // needs business columns for this progress test.
  const sources = [...migration.matchAll(/array\[([^\]]+)\]/g)]
    .flatMap(match => [...match[1].matchAll(/'([a-z_]+)'/g)].map(table => table[1]));
  assert(sources.includes('checklist_response'));
  const sql = sources.map(name => name === 'checklist_response'
    ? `create table public.checklist_response(client_submission_id uuid primary key,
        equipo_id uuid not null, frequency text not null, period_start date not null);`
    : `create table public.${name}(id uuid primary key);`).join('\n');
  execFileSync('psql', [env.DB_URL, '-Xq', '-v', 'ON_ERROR_STOP=1'], {
    input: sql + migration + `
      alter table public.checklist_response enable row level security;
      grant select, insert, delete on public.checklist_response to authenticated;
      create policy qa_access on public.checklist_response to authenticated using (true) with check (true);
      notify pgrst, 'reload schema';`,
  });
}

async function until(check, description) {
  const deadline = Date.now() + 25000;
  while (!check()) {
    assert(Date.now() < deadline, 'Timed out: ' + description);
    await delay(20);
  }
}

async function main() {
  installFixture();
  const client = key => createClient(env.API_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const admin = client(env.SERVICE_ROLE_KEY || env.SECRET_KEY);
  const writer = client(env.ANON_KEY || env.PUBLISHABLE_KEY);
  const reader = client(env.ANON_KEY || env.PUBLISHABLE_KEY);
  const credentials = { email: 'tester@example.test', password: randomUUID() };
  const created = await admin.auth.admin.createUser({ ...credentials, email_confirm: true });
  assert.ifError(created.error);
  for (const session of [writer, reader]) {
    assert.ifError((await session.auth.signInWithPassword(credentials)).error);
  }

  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`create table checklist_remote_progress(viewer, client_submission_id, equipo_id, frequency, period_start);
    create table offline_checklist_responses(user_created, status, client_submission_id, frequency);`);
  sqlite.prepare("insert into offline_checklist_responses values (?, 'synced', 'room-1', 'ENTORNO')").run(created.data.user.id);
  const db = {
    runAsync: async (sql, ...args) => sqlite.prepare(sql).run(...args.flat()),
    withTransactionAsync: async fn => {
      sqlite.exec('begin');
      try { await fn(); sqlite.exec('commit'); }
      catch (error) { sqlite.exec('rollback'); throw error; }
    },
  };
  const appState = { currentState: 'active', addEventListener: () => ({ remove() {} }) };
  let socketEvents = 0;
  const monitored = new Proxy(reader, {
    get(target, prop) {
      if (prop !== 'channel') return Reflect.get(target, prop);
      return name => {
        const channel = target.channel(name);
        channel.on('system', {}, ({ status, message }) => console.log('Subscription:', status, message));
        const on = channel.on.bind(channel);
        channel.on = (type, filter, callback) => on(type, filter, (...args) => {
          if (type === 'postgres_changes') socketEvents++;
          return callback(...args);
        });
        return channel;
      };
    },
  });
  const imports = { '@/lib/supabase': { supabase: monitored }, 'react-native': { AppState: appState },
    './connection': { dbPromise: Promise.resolve(db), withLock: async fn => fn() } };
  const { startLiveSync, readSyncRevisions } = loadSource('services/live-sync.ts', imports);
  const { syncChecklistProgress } = loadSource('services/db/checklist-progress.ts', imports);
  let revision;
  let checks = 0;
  const stop = startLiveSync(async () => {
    const latest = await readSyncRevisions();
    assert(latest, 'Revision markers unavailable');
    if (revision !== latest.checklist) {
      await syncChecklistProgress(created.data.user.id);
      revision = latest.checklist;
    }
    checks++;
  }, () => { revision = undefined; });
  const row = { client_submission_id: randomUUID(), equipo_id: randomUUID(), frequency: 'DIARIA', period_start: '2026-12-11' };
  const count = () => sqlite.prepare('select count(*) as n from checklist_remote_progress').get().n;
  try {
    await until(() => checks && reader.getChannels()[0]?.state === 'joined', 'initial sync and subscription');
    // Let the initial SUBSCRIBED check settle before measuring.
    await delay(500);
    const samples = [];
    for (let i = 0; i < 6; i++) {
      const insert = i % 2 === 0;
      const started = performance.now();
      const result = insert ? await writer.from('checklist_response').insert(row)
        : await writer.from('checklist_response').delete().eq('client_submission_id', row.client_submission_id);
      assert.ifError(result.error);
      await until(() => count() === Number(insert), 'changed response in SQLite');
      const ms = Math.round(performance.now() - started);
      samples.push(ms);
      console.log('Realtime ' + (insert ? 'insert' : 'delete') + ': ' + ms + ' ms');
    }

    assert.equal(sqlite.prepare("select status from offline_checklist_responses where client_submission_id='room-1'").get().status, 'synced');
    console.log('Revision events received:', socketEvents);
    assert(socketEvents > 0, 'No revision events received');
    assert(samples.slice(1).every(ms => ms < 8000), 'Warm channel failed to deliver changes before polling');

    // Drop events on the reader without stopping its foreground HTTP checks.
    await reader.realtime.disconnect();
    const started = performance.now();
    assert.ifError((await writer.from('checklist_response').insert(row)).error);
    await until(() => count() === 1, 'recovery without manual sync');
    console.log('Recovery after socket disconnect: ' + Math.round(performance.now() - started) + ' ms');
  } finally {
    stop();
    await reader.removeAllChannels();
    await writer.removeAllChannels();
    sqlite.close();
  }
}
main().then(() => process.exit(0), err => { console.error(err.message); process.exit(1); });
