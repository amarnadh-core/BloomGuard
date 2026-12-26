import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { PDFDocument } from 'pdf-lib';
process.env.PORT = '0';
const { server } = await import('./index.js');
const owners = [], products = [], suppliers = [];
try {
  await mongoose.connection.asPromise(); await mongoose.model('Supplier').init();
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(path, token, method = 'GET', body) {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, ...(await response.json()) };
  }
  const tokens = [];
  for (let i = 0; i < 2; i++) {
    const r = await call('/auth/register', null, 'POST', { name: 'Supplier test', email: `${crypto.randomUUID()}@example.invalid`, password: crypto.randomUUID() });
    owners.push(r.data.user.id); tokens.push(r.data.token);
  }
  await mongoose.model('User').updateOne({ _id: owners[0] }, { $set: { role: 'ADMIN' } });
  assert.equal((await call('/admin/suppliers', tokens[1])).status, 403);
  const name = `Supplier ${crypto.randomUUID()}`;
  let r = await call('/admin/suppliers', tokens[0], 'POST', { name });
  assert.equal(r.status, 201); const id = r.data._id; suppliers.push(id);
  const input = { name: `Product ${crypto.randomUUID()}`, supplier: name, category: 'PHEROMONE_TRAP', price: 10, packLabel: '1 trap', minShelfLifeDays: 0, targetPests: [], outputUnit: 'test units', active: true };
  r = await call('/admin/products', tokens[0], 'POST', input); assert.equal(r.status, 201); products.push(r.data._id);
  const offerInput = { product: r.data._id, supplier: id, price: 10, packLabel: 'Test pack', unitsPerPack: 1, minOrderQuantity: 1, minShelfLifeDays: 0, active: true };
  assert.equal((await call('/admin/offers', tokens[0], 'POST', offerInput)).status, 409);
  assert.equal((await call(`/admin/suppliers/${id}`, tokens[0], 'PUT', { version: 0, status: 'VERIFIED', reviewNote: 'No docs', authorisations: [] })).status, 400);
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const upload = { name: 'demo.pdf', type: 'application/pdf',
    base64: Buffer.from(await pdf.save({ useObjectStreams: false })).toString('base64') };
  const review = { version: 0, status: 'VERIFIED', reviewNote: 'Fixture reviewed', authorisations: [{ title: 'Test permit', upload, reference: 'test-only', category: 'PHEROMONE_TRAP', status: 'APPROVED', expiresAt: new Date(Date.now() + 86400000).toISOString(), reviewNote: 'Fixture approved' }] };
  r = await call(`/admin/suppliers/${id}`, tokens[0], 'PUT', review); assert.equal(r.status, 200);
  assert.equal((await call(`/admin/suppliers/${id}`, tokens[0], 'PUT', review)).status, 409);
  r = await call('/admin/offers', tokens[0], 'POST', offerInput); assert.equal(r.status, 201);
  assert.ok((await call('/products')).data.some(product => product._id === products[0]));
  const other = await mongoose.model('Product').create({ name: `Category fixture ${crypto.randomUUID()}`, category: 'PREDATOR_MITE', outputUnit: 'mites', active: true }); products.push(other._id);
  assert.equal((await call('/admin/offers', tokens[0], 'POST', { ...offerInput, product: String(other._id) })).status, 409);
  await call(`/admin/suppliers/${id}`, tokens[0], 'PUT', { ...review, version: 1, status: 'SUSPENDED' });
  assert.ok(!(await call('/products')).data.some(product => product._id === products[0]));
  const { checkSupplier } = await import('./suppliers.js');
  await assert.rejects(checkSupplier({ supplier: name, category: 'PHEROMONE_TRAP' }));
  await mongoose.model('Supplier').updateOne({ _id: id }, { $set: { status: 'VERIFIED', 'authorisations.0.expiresAt': new Date(0) } });
  assert.ok(!(await call('/products')).data.some(product => product._id === products[0]));
  assert.equal(await mongoose.model('AuditLog').countDocuments({ actor: owners[0] }), 5);
  console.log('PASS: admin isolation, pending supplier block, authorisation requirements, category matching, stale review rejection, publication, suspension, expiry and audit records.');
} finally {
  if (mongoose.connection.readyState === 1) {
    await mongoose.model('Attachment').deleteMany({ actor: { $in: owners } });
    await mongoose.model('AuditLog').deleteMany({ actor: { $in: owners } });
    await mongoose.model('Offer').deleteMany({ product: { $in: products } });
    await mongoose.model('Product').deleteMany({ _id: { $in: products } });
    await mongoose.model('Supplier').deleteMany({ _id: { $in: suppliers } });
    await mongoose.model('User').deleteMany({ _id: { $in: owners } });
    console.log('Removed only temporary verification records.');
  }
  await mongoose.disconnect(); await new Promise(resolve => server.close(resolve));
}
