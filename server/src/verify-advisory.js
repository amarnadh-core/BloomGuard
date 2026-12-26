import assert from 'node:assert/strict';
import mongoose from 'mongoose';
// Never publish verification records to Atlas or any shared demo.
const testUri = URL.parse(process.env.ADVISORY_TEST_URI || '');
if (!testUri || testUri.protocol !== 'mongodb:' || testUri.hostname !== '127.0.0.1' ||
    testUri.pathname !== '/bloomguard_verify' || testUri.username || testUri.password ||
    [...testUri.searchParams.keys()].some(key => !['replicaSet', 'directConnection'].includes(key))) {
  throw new Error('Use a local MongoDB replica set at 127.0.0.1 with a dedicated bloomguard_verify database.');
}
process.env.MONGODB_URI = testUri.href;
process.env.JWT_SECRET = crypto.randomUUID() + crypto.randomUUID();
process.env.VERCEL = '0';
process.env.PORT = '0';
const { server } = await import('./index.js');
const owners = [], suppliers = [], products = [];
try {
  await mongoose.connection.asPromise(); await mongoose.model('AdvisoryRule').init();
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(path, token, method = 'GET', body) {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { http: response.status, ...(await response.json()) };
  }
  const tokens = [];
  async function referencesForFixture() {
    const response = await call('/advisory/reference');
    assert.equal(response.http, 200);
    return response.data.filter(row => row.crop === name);
  }
  for (let i = 0; i < 2; i++) {
    const r = await call('/auth/register', null, 'POST', { name: 'Rule test', email: `${crypto.randomUUID()}@example.invalid`, password: crypto.randomUUID() });
    owners.push(r.data.user.id); tokens.push(r.data.token);
  }
  await mongoose.model('User').updateOne({ _id: owners[0] }, { $set: { role: 'ADMIN' } });
  const name = `Advisory fixture ${crypto.randomUUID()}`;
  const supplier = await mongoose.model('Supplier').create({ name, nameKey: name.toLowerCase(), status: 'VERIFIED', authorisations: [{ title: 'Test', reference: 'Test', category: 'PHEROMONE_TRAP', status: 'APPROVED', expiresAt: new Date(Date.now() + 86400000) }] }); suppliers.push(supplier._id);
  const product = await mongoose.model('Product').create({ name, supplier: name, supplierId: supplier._id, category: 'PHEROMONE_TRAP', outputUnit: 'test units', active: true, price: 10 }); products.push(product._id);
  await mongoose.model('Offer').create({ _id: product._id, product: product._id, supplier: supplier._id, price: 10, packLabel: 'Test pack', unitsPerPack: 10, active: true });
  const input = { crop: name, pest: 'Fixture pest', environment: 'Open field', product: String(product._id), outputUnitsPerSqM: 2, unitsPerPack: 10, outputUnit: 'test units', source: 'SOFTWARE TEST ONLY', expert: 'Test fixture reviewer', explanation: 'Software verification; not agronomic advice.' };
  const query = { crop: name, pest: input.pest, environment: input.environment, area: 101, unit: 'sq m' };
  assert.equal((await call('/admin/rules', tokens[1])).http, 403);
  assert.equal((await call('/advisory/recommend', null, 'POST', query)).status, 'NO_MATCH');
  assert.equal((await call('/admin/rules', tokens[0], 'POST', { ...input, outputUnitsPerSqM: 0 })).http, 400);
  const draft = await call('/admin/rules', tokens[0], 'POST', input); assert.equal(draft.http, 201);
  assert.equal((await call('/advisory/recommend', null, 'POST', query)).status, 'NO_MATCH');
  assert.equal((await call(`/admin/rules/${draft.data._id}/activate`, tokens[0], 'POST')).http, 200);
  let r = await call('/advisory/recommend', null, 'POST', query);
  assert.equal(r.status, 'MATCH'); assert.equal(r.recommendations[0].quantity, 21);
  r = await call('/advisory/recommend', null, 'POST', { ...query, area: 0.01, unit: 'hectare' }); assert.equal(r.recommendations[0].quantity, 20);
  r = await call('/advisory/recommend', null, 'POST', { ...query, area: 1, unit: 'acre' }); assert.equal(r.recommendations[0].quantity, 810);
  assert.equal((await call('/advisory/recommend', null, 'POST', { ...query, unit: 'unknown' })).http, 400);
  assert.equal((await call('/advisory/recommend', null, 'POST', { ...query, environment: 'Greenhouse' })).status, 'NO_MATCH');
  const revision = { ...input, source: 'SOFTWARE TEST ONLY v2', expert: 'Second fixture reviewer', outputUnitsPerSqM: 4 };
  const next = await call('/admin/rules', tokens[0], 'POST', revision);
  assert.equal(next.http, 201);
  assert.equal(next.data.revision, 2);
  assert.equal((await call('/advisory/recommend', null, 'POST', query)).recommendations[0].quantity, 21);
  assert.equal((await call(`/admin/rules/${next.data._id}/activate`, tokens[1], 'POST')).http, 403);
  assert.equal((await referencesForFixture()).length, 1);
  console.log('Revision 2 draft left revision 1 visible. Customer activation blocked.');
  assert.equal((await call(`/admin/rules/${next.data._id}/activate`, tokens[0], 'POST')).http, 200);
  assert.equal(await mongoose.model('AdvisoryRule').countDocuments({ product: product._id, status: 'ACTIVE' }), 1);
  assert.equal((await call('/advisory/recommend', null, 'POST', query)).recommendations[0].quantity, 41);

  const history = '/admin/rules/' + next.data._id + '/history';
  const replaced = (await call(history, tokens[0])).data;
  assert.deepEqual(replaced.map(row => row.status), ['ACTIVE', 'RETIRED']);
  assert.equal((await referencesForFixture()).length, 1);
  console.log('Activation replaced revision 1. Exactly one reference remains active.');
  await mongoose.model('Supplier').updateOne({ _id: supplier._id }, { $set: { status: 'SUSPENDED' } });
  assert.equal((await call('/advisory/recommend', null, 'POST', query)).status, 'NO_MATCH');
  await mongoose.model('Supplier').updateOne({ _id: supplier._id }, { $set: { status: 'VERIFIED' } });
  assert.equal((await call('/advisory/recommend', null, 'POST', query)).status, 'MATCH');
  assert.equal((await call(`/admin/rules/${next.data._id}/retire`, tokens[0], 'POST')).http, 200);
  assert.deepEqual(await referencesForFixture(), []);
  assert.equal((await call(`/admin/rules/${draft.data._id}/activate`, tokens[0], 'POST')).http, 409);
  assert.equal((await call(`/admin/rules/${next.data._id}/retire`, tokens[0], 'POST')).http, 409);
  console.log('Retired with eligible supplier. No public reference or duplicate retirement.');
  assert.equal((await call('/advisory/recommend', null, 'POST', query)).status, 'NO_MATCH');

  assert.equal((await call(history, tokens[1])).http, 403);
  assert.equal((await call(history, null)).http, 401);
  const revisions = (await call(history, tokens[0])).data;
  assert.deepEqual((await call('/admin/rules/' + draft.data._id + '/history', tokens[0])).data, revisions);
  assert.deepEqual(revisions.map(row => row.revision), [2, 1]);
  for (const row of revisions) {
    const expected = row.revision === 2 ? revision : input;
    assert.equal(row.source, expected.source);
    assert.equal(row.expert, expected.expert);
    assert.equal(String(row.approvedBy), owners[0]);
    assert.ok(row.approvedAt);
    assert.ok(row.events.every(event => event.actor === owners[0] && Number.isFinite(Date.parse(event.at))));
    assert.equal(row.status, 'RETIRED');
    assert.deepEqual(row.events.map(event => event.action), ['ADVISORY_DRAFT_CREATED', 'ADVISORY_ACTIVE', 'ADVISORY_RETIRED']);
  }
  assert.equal(await mongoose.model('AuditLog').countDocuments({ actor: owners[0] }), 6);
  console.log('PASS: draft exclusion, approval, exact environment matching, unit conversion, pack rounding, revision replacement, retirement, supplier gate, validation and audit trail.');
} finally {
  if (mongoose.connection.readyState === 1) {
    await mongoose.model('AdvisoryRule').deleteMany({ product: { $in: products } });
    await mongoose.model('AuditLog').deleteMany({ actor: { $in: owners } });
    await mongoose.model('Offer').deleteMany({ product: { $in: products } });
    await mongoose.model('Product').deleteMany({ _id: { $in: products } });
    await mongoose.model('Supplier').deleteMany({ _id: { $in: suppliers } });
    await mongoose.model('User').deleteMany({ _id: { $in: owners } });
    console.log('Removed only temporary verification records.');
  }
  await mongoose.disconnect(); await new Promise(resolve => server.close(resolve));
}
