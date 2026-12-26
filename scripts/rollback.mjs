// Exercise the first release with approval history and its immediate predecessor.
// Use trusted local Git snapshots and the installed dependencies only.
import assert from 'node:assert/strict';
import { execFile, fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import { chromium } from 'playwright';
import { onNewServer } from './recovery.mjs';
import { seed, smoke, withApi } from '../server/src/recovery-fixtures.mjs';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const apiHost = 'http://127.0.0.1:4281';
const webHost = 'http://127.0.0.1:3281';
const origin = '127.0.0.1';
const sha = async (...args) => (await exec('git', args, { cwd: root })).stdout.trim();

async function build(dir, ref) {
  assert.match(ref, /^[a-f0-9]{40}$/);
  const archive = join(dir, ref + '.tar');
  const stage = join(dir, ref);
  await mkdir(stage);
  await exec('git', ['archive', '--output=' + archive, ref, 'server/src', 'server/package.json',
    'shared', 'web', 'package.json', 'package-lock.json'], { cwd: root });
  await exec('tar', ['-xf', archive, '-C', stage]);
  const web = join(stage, 'web');
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', NODE_ENV: 'production',
    NEXT_PUBLIC_API_URL: apiHost, VERCEL: '0', DOTENV_CONFIG_PATH: join(dir, 'empty') };
  delete env.MONGODB_URI;
  delete env.DEMO_MONGODB_URI;
  delete env.JWT_SECRET;
  await exec(process.execPath, [require.resolve('next/dist/bin/next'), 'build', '--webpack'],
    { cwd: web, timeout: 150000, env, maxBuffer: 2000000 });
  console.log('Built', ref.slice(0, 7));
  return { web, ref, entry: pathToFileURL(join(stage, 'server/src/index.js')).href };
}

async function bind(listener, port) {
  const server = createServer(listener).listen(port, origin);
  await once(server, 'listening');
  return server;
}

async function close(server) {
  if (!server) return;
  const done = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await done;
}

async function inspect(browser, isNew, credentials) {
  for (const account of credentials) {
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    try {
      await page.route('**/*', route => {
        const host = new URL(route.request().url()).origin;
        return [apiHost, webHost].includes(host) ? route.continue() : route.abort();
      });
      console.log('Inspecting', account.admin ? 'admin' : 'customer');
      await page.goto(webHost, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'My account', exact: true }).click();
      await page.locator('input[name=email]').fill(account.email);
      await page.locator('input[name=password]').fill(account.password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      if (account.admin) {
        await page.getByRole('link', { name: 'Admin dashboard' }).waitFor();
        await page.goto(webHost + '/admin/advisory');
        await page.locator('article').first().waitFor();
        const history = page.getByRole('button', { name: 'View approval history' });
        assert.equal(await history.count(), isNew ? 1 : 0);
        if (isNew) {
          await history.click();
          await page.locator('.approval-history time').first().waitFor();
        }
      } else {
        await page.getByRole('button', { name: 'My orders', exact: true }).click();
        await page.getByText(/PENDING PAYMENT/i).first().waitFor();
      }
    } finally { await page.context().close(); }
  }
}

async function walkthrough(db, uri, builds) {

  const browser = await chromium.launch({ channel: process.env.DRILL_BROWSER || 'msedge' });
  process.env.MONGODB_URI = uri;
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  process.env.VERCEL = '1';
  process.env.WEB_ORIGIN = webHost;
  process.env.DOTENV_CONFIG_PATH = join(builds[0].web, 'no-env-file');
  const credentials = [];
  let saved;
  try {
    for (const [step, release] of builds.entries()) {
      const started = performance.now();
      const isNew = step !== 1;
      process.env.VERCEL = '1'; // Import Express without its default listener.
      const { app } = await import(release.entry);
      process.env.VERCEL = '0'; // Next runs on local HTTP only.
      process.env.NEXT_PUBLIC_API_URL = apiHost;
      await mongoose.connect(uri);
      assert.equal(mongoose.connection.host, origin);
      assert.equal(mongoose.connection.name, db.databaseName);
      const models = mongoose.models;
      if (!step) {
        await Promise.all(Object.values(models).map(model => model.init()));
        saved = await withApi(app, request => seed((path, status, token, method, body, key) => {
          if (path === '/auth/register') credentials.push({ ...body, admin: credentials.length === 1 });
          return request(path, status, token, method, body, key);
        }, models));
        const draft = await models.AdvisoryRule.findOneAndUpdate({product: saved.product._id}, { $set: { key: 'drill', crop: 'Test',
          pest: 'Fixture', environment: 'Open field', expert: 'Fixture reviewer', source: 'Local drill' } }, { returnDocument: 'after' });
        assert.ok(draft);
        await models.AuditLog.create({ actor: (await models.User.findOne({ role: 'ADMIN' }))._id,
          action: 'ADVISORY_DRAFT_CREATED', after: draft.toObject() });
      }
      const site = fork(fileURLToPath(import.meta.url), [], {
        env: { ...process.env, DRILL_WEB_DIR: release.web, MONGODB_URI: '', JWT_SECRET: '' }
      });
      let api;
      try {
        const [status] = await Promise.race([
          once(site, 'message'),
          once(site, 'exit').then(() => { throw Error('Web process exited during startup'); })
        ]);
        assert.equal(status, 'ready');
        api = await bind(app, 4281);

        await withApi(app, request => smoke(request, models, saved));
        await inspect(browser, isNew, credentials);
        console.log(['CURRENT', 'ROLLBACK', 'FORWARD'][step], release.ref.slice(0, 7),
          'signed-in UI and API checks passed', ((performance.now() - started) / 1000).toFixed(2), 's');
      } finally {
        if (site.exitCode === null && !site.signalCode) {
          const exited = once(site, 'exit');
          site.kill();
          await exited;
        }
        await close(api);

        await mongoose.disconnect();
        mongoose.deleteModel(/.+/);
      }
    }
  } finally { await browser.close(); }
}

async function main() {
  if (process.argv.length !== 2 || !process.env.MONGOMS_SYSTEM_BINARY) throw Error('Local MongoDB binary required. No arguments accepted.');
  const current = await sha('rev-parse', 'origin/main');
  const feature = await sha('log', '-1', '--format=%H', '--diff-filter=A', current, '--', 'web/app/admin/advisory/ApprovalHistory.js');
  assert.match(feature, /^[0-9a-f]{40}$/);
  const previous = await sha('rev-parse', feature + '^');
  assert.equal(await sha('diff', '--name-only', current, previous, '--', 'package-lock.json', 'server/package.json', 'web/package.json'), '');
  const dir = await mkdtemp(join(root, '.local-rollback-'));
  try {
    const latest = await build(dir, current);
    const prior = await build(dir, previous);
    // Load fresh model modules when returning to the current API after deleting the old models.
    const forward = join(dir, 'forward');
    await cp(join(dir, current, 'server'), join(forward, 'server'), { recursive: true });
    await cp(join(dir, current, 'shared'), join(forward, 'shared'), { recursive: true });
    const restored = { ...latest, entry: pathToFileURL(join(forward, 'server/src/index.js')).href };
    await onNewServer((db, uri) => walkthrough(db, uri, [latest, prior, restored]));
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  console.log('PASS: isolated rollback, roll-forward and cleanup.');
}
async function serveWeb() {
  const site = require('next')({ dir: process.env.DRILL_WEB_DIR, dev: false, hostname: origin, port: 3281 });
  await site.prepare();
  await bind(site.getRequestHandler(), 3281);
  process.send('ready');
}

if (process.send && process.env.DRILL_WEB_DIR) serveWeb();
else main().then(() => process.exit(0)).catch(error => {
  console.error(error.name, error.message.split('\n').slice(0, 3).join(' ').slice(0, 212));
  process.exit(1);
});
