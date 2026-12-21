import assert from 'node:assert/strict';
import mongoose from 'mongoose';
process.env.PORT = '0';
const { server } = await import('./index.js');
const owners = [], products = [], suppliers = [];
try {
  await mongoose.connection.asPromise();
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(path, token, method = 'GET', body) {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, ...(await response.json()) };
  }
  const tokens = [];
  for (let i = 0; i < 2; i++) {
    const r = await call('/auth/register', null, 'POST', { name: 'Admin verification', email: `${crypto.randomUUID()}@example.invalid`, password: crypto.randomUUID(), role: 'ADMIN' });
    assert.equal(r.status, 201); assert.equal(r.data.user.role, 'CUSTOMER');
    owners.push(r.data.user.id); tokens.push(r.data.token);
  }
  await mongoose.model('User').updateOne({ _id: owners[0] }, { $set: { role: 'ADMIN' } });
  assert.equal((await call('/admin/products')).status, 401);
  assert.equal((await call('/admin/products', tokens[1])).status, 403);
  const supplierName = `Verification supplier ${crypto.randomUUID()}`;
  const supplier = await mongoose.model('Supplier').create({ name: supplierName, nameKey: supplierName.toLowerCase(), status: 'VERIFIED', authorisations: [{ title: 'Test', reference: 'Test', category: 'PHEROMONE_TRAP', status: 'APPROVED', expiresAt: new Date(Date.now() + 86400000) }] });
  suppliers.push(supplier._id);
  const input = { name: `Admin fixture ${crypto.randomUUID()}`, supplier: supplierName, packLabel: '1 pack', category: 'PHEROMONE_TRAP', price: 10.25, minShelfLifeDays: 2, targetPests: ['Verification pest'], outputUnit: 'test units', active: false };
  let r = await call('/admin/products', tokens[0], 'POST', input);
  assert.equal(r.status, 201); products.push(r.data._id);
  const id = r.data._id;
  r = await call(`/admin/products/${id}`, tokens[0], 'PUT', { ...input, active: true, version: 0 });
  assert.equal(r.status, 200); assert.equal(r.data.__v, 1);
  assert.equal((await call(`/admin/products/${id}`, tokens[0], 'PUT', { ...input, version: 0 })).status, 409);
  assert.equal((await call(`/admin/products/${id}`, tokens[0], 'PUT', { ...input, outputUnit: 5, version: 1 })).status, 400);
  await mongoose.model('Offer').create({ _id: id, product: id, supplier: supplier._id, price: 10.25, packLabel: 'Test pack', unitsPerPack: 10, active: true });
  r = await call(`/admin/offers/${id}/batches`, tokens[0], 'POST', { version: 0, batchId: 'TEST-001', quantityAvailable: 5, expiresAt: new Date(Date.now() + 86400000 * 10).toISOString() });
  assert.equal(r.status, 201); assert.equal(r.data.__v, 1);
  const batch = r.data.batches[0];
  assert.equal((await call(`/admin/offers/${id}/batches`, tokens[0], 'POST', { version: 1, ...batch })).status, 400);
  r = await call(`/admin/offers/${id}/batches/${batch._id}`, tokens[0], 'PUT', { version: 1, ...batch, quantityAvailable: 9 });
  assert.equal(r.status, 200); assert.equal(r.data.batches[0].quantityAvailable, 9);
  const audit = await mongoose.model('AuditLog').find({ actor: owners[0] });
  assert.equal(audit.length, 4); assert.equal(audit[1].before.active, false); assert.equal(audit[1].after.active, true);
  await mongoose.model('User').updateOne({ _id: owners[0] }, { $set: { role: 'CUSTOMER' } });
  assert.equal((await call('/admin/products', tokens[0])).status, 403);
  console.log('PASS: customer/admin isolation, self-promotion rejection, product and batch edits, stale-version conflict, validation, atomic audit records and immediate role revocation.');
} finally {
  if (mongoose.connection.readyState === 1) {
    await mongoose.model('AuditLog').deleteMany({ actor: { $in: owners } });
    await mongoose.model('Supplier').deleteMany({ _id: { $in: suppliers } });
    await mongoose.model('Offer').deleteMany({ product: { $in: products } });
    await mongoose.model('Product').deleteMany({ _id: { $in: products } });
    await mongoose.model('User').deleteMany({ _id: { $in: owners } });
    console.log('Removed only temporary verification records.');
  }
  await mongoose.disconnect(); await new Promise(resolve => server.close(resolve));
}
