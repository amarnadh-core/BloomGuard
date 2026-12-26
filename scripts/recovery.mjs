// Local, fictional data only. No source or destination URI is accepted.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdtemp, rm, stat, copyFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { performance } from 'node:perf_hooks';
import mongoose from 'mongoose';
import { seed, smoke, withApi } from '../server/src/recovery-fixtures.mjs';

const exec = promisify(execFile);
const dbName = 'recovery_fixture';
const seconds = start => +((performance.now() - start) / 1000).toFixed(2);
const tools = ['mongodump', 'mongorestore'];
const require = createRequire(import.meta.url);

async function runTool(command, args) {
  // Do not pass API secrets or connection settings into the backup tools.
  const env = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'LANG']
    .filter(key => process.env[key]).map(key => [key, process.env[key]]));
  const result = await exec(command, args, { timeout: 90000, windowsHide: true, env });
  return result.stdout.trim().split(/\r?\n/)[0];
}

export async function onNewServer(fn) {
  const { MongoMemoryReplSet } = require('mongodb-memory-server-core');
  const replica = await MongoMemoryReplSet.create({
    binary: { systemBinary: process.env.MONGOMS_SYSTEM_BINARY },
    replSet: { count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger' }
  });
  try {
    const url = new URL(replica.getUri(dbName));
    assert.equal(url.hostname, '127.0.0.1');
    assert.equal(url.pathname, '/' + dbName);
    assert.ok(url.port && !url.username && !url.password);
    const uri = 'mongodb://127.0.0.1:' + url.port + '/' + dbName + '?directConnection=true';
    const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 6000 });
    try {
      await client.connect();
      const db = client.db(dbName);
      assert.deepEqual(await db.listCollections().toArray(), [], 'Destination must start empty');
      return await fn(db, uri);
    } finally {
      await client.close();
      await mongoose.disconnect();
    }
  } finally {
    await replica.stop();
  }
}

// Compare ordered raw BSON (including private fields and binary data) and the full index definitions.
async function inventory(db) {
  const result = {};
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map(row => row.name).sort();
  for (const name of names) {
    const collection = db.collection(name);
    const indexes = (await collection.indexes()).sort((a, b) => a.name.localeCompare(b.name));
    const hash = createHash('sha256');
    let count = 0;
    for await (const raw of collection.find({}, { raw: true }).sort({ _id: 1 })) {
      assert.ok(Buffer.isBuffer(raw));
      hash.update(raw);
      count++;
    }
    result[name] = { count, indexes, digest: hash.digest('hex') };
  }
  return result;
}

async function checksum(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function verify(path, expected) {
  assert.equal(await checksum(path), expected, 'Archive integrity check failed');
}

async function rehearse(dir) {
  const archive = join(dir, 'fixture.archive.gz');
  const report = { startedUtc: new Date().toISOString() };
  for (const tool of tools) report[tool] = await runTool(tool, ['--version']);
  process.env.VERCEL = '1';
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  process.env.DOTENV_CONFIG_PATH = join(dir, 'no-env-file');
  const { app, expected, fixture, digest, sourceId } = await onNewServer(async (db, uri) => {
    const sourceId = (await db.admin().command({ hello: 1 })).topologyVersion.processId.toHexString();
    process.env.MONGODB_URI = uri;
    const { app } = await import('../server/src/index.js');
    await mongoose.connect(uri);
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    const fixture = await withApi(app, request => seed(request, mongoose.models));
    await mongoose.disconnect(); // Close all application writers before the dump.
    const expected = await inventory(db);
    for (const model of Object.values(mongoose.models)) {
      assert.ok(expected[model.collection.name]?.count, 'Missing fixture: ' + model.modelName);
    }
    report.mongodb = (await db.command({ buildInfo: 1 })).version;
    report.snapshotUtc = new Date().toISOString();
    const started = performance.now();
    await runTool('mongodump', ['--uri=' + uri, '--gzip', '--archive=' + archive]);
    report.backupSeconds = seconds(started);
    report.bytes = (await stat(archive)).size;
    assert.ok(report.bytes > 0);
    const digest = await checksum(archive);
    const marker = randomUUID();
    await db.collection('after_snapshot').insertOne({ _id: marker });
    assert.ok(await db.collection('after_snapshot').findOne({ _id: marker }));
    return { app, expected, fixture, digest, sourceId };
  });
  console.log('Source stopped. Testing corruption rejection before restore.');
  const bad = join(dir, 'damaged.archive.gz');
  await copyFile(archive, bad);
  await appendFile(bad, 'intentional damage');
  await assert.rejects(verify(bad, digest), /Archive integrity check failed/);
  report.restoreStartedUtc = new Date().toISOString();
  const start = performance.now();
  await onNewServer(async (db, uri) => {
    const destinationId = (await db.admin().command({ hello: 1 })).topologyVersion.processId.toHexString();
    assert.notEqual(destinationId, sourceId, 'Restore must use a different MongoDB process');
    process.env.MONGODB_URI = uri;
    await verify(archive, digest);
    const importing = performance.now();
    await runTool('mongorestore', ['--uri=' + uri, '--gzip', '--archive=' + archive,
      '--nsInclude=' + dbName + '.*', '--stopOnError']);
    report.importSeconds = seconds(importing);
    // Validate before Mongoose can automatically repair any missing collections or indexes.
    const recovered = await inventory(db);
    assert.equal(recovered.after_snapshot, undefined);
    assert.deepEqual(recovered, expected, 'Restored BSON or index definitions differ');
    report.collections = Object.keys(expected).length;
    report.documents = Object.values(expected).reduce((n, row) => n + row.count, 0);
    report.indexes = Object.values(expected).reduce((n, row) => n + row.indexes.length, 0);
    report.recordsByCollection = Object.fromEntries(Object.entries(expected).map(([name, row]) => [name, row.count]));
    await mongoose.connect(uri);
    assert.equal(mongoose.connection.name, dbName);
    assert.equal(mongoose.connection.port, Number(new URL(uri).port));
    assert.equal(mongoose.connection.host, '127.0.0.1');
    await withApi(app, request => smoke(request, mongoose.models, fixture));
    report.recoverySeconds = seconds(start);
    report.verifiedUtc = new Date().toISOString();
  });
  return report;
}

async function main() {
  if (process.argv.length !== 2 || !process.env.MONGOMS_SYSTEM_BINARY) {
    throw new Error('Set MONGOMS_SYSTEM_BINARY to a local mongod executable. No other arguments accepted.');
  }
  await access(process.env.MONGOMS_SYSTEM_BINARY);
  const dir = await mkdtemp(join(tmpdir(), 'bg-recovery-'));
  let report;
  try {
    report = await rehearse(dir);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
  console.log('PASS: both databases stopped and temporary archives removed.');
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main().catch(error => {
  console.error(error.name, error.message.split('\n')[0].slice(0, 200));
  process.exitCode = 1;
});
