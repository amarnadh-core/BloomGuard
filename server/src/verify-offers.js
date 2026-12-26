import assert from 'node:assert/strict';
import { reviewBasket } from '../../shared/order-review.mjs';
import mongoose from 'mongoose';
import { migrateOffers } from './migrate-offers.js';
process.env.PORT = '0';
const { server } = await import('./index.js');
const owners = [], suppliers = [], products = [], offers = [];
try {
  await mongoose.connection.asPromise();
  await Promise.all(['Offer', 'Order', 'AdvisoryRule'].map(name => mongoose.model(name).init()));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(path, token, method = 'GET', body, key) {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { http: response.status, ...(await response.json()) };
  }
  const tokens = [];
  for (let i = 0; i < 3; i++) {
    const r = await call('/auth/register', null, 'POST', { name: 'Offer test', email: `${crypto.randomUUID()}@example.invalid`, password: crypto.randomUUID() }); assert.equal(r.http, 201); owners.push(r.data.user.id); tokens.push(r.data.token);
  }
  await mongoose.model('User').updateOne({ _id: owners[0] }, { $set: { role: 'ADMIN' } });
  const [admin, customer, stranger] = tokens;
  for (let i = 0; i < 2; i++) {
    const name = `Offer test ${crypto.randomUUID()}`;
    const s = await mongoose.model('Supplier').create({ name, nameKey: name.toLowerCase(), status: 'VERIFIED', authorisations: [{ title: 'SOFTWARE TEST', reference: 'TEST', category: 'PHEROMONE_TRAP', status: 'APPROVED', expiresAt: new Date(Date.now() + 86400000) }] }); suppliers.push(s._id);
  }
  const input = { name: `Canonical ${crypto.randomUUID()}`, category: 'PHEROMONE_TRAP', targetPests: ['Test pest'], outputUnit: 'test units', active: true };
  let r = await call('/admin/products', admin, 'POST', input); assert.equal(r.http, 201); products.push(r.data._id); const product = r.data;
  assert.equal((await call('/admin/offers', customer)).http, 403);
  for (let i = 0; i < 2; i++) {
    const data = { product: product._id, supplier: String(suppliers[i]), price: i ? 21 : 10, packLabel: i ? '25 units' : '10 units', unitsPerPack: i ? 25 : 10, minOrderQuantity: i ? 2 : 1, minShelfLifeDays: 2, active: true };
    assert.equal((await call('/admin/offers', admin, 'POST', { ...data, unitsPerPack: null })).http, 409);
    r = await call('/admin/offers', admin, 'POST', data); assert.equal(r.http, 201); offers.push(r.data._id);
    r = await call(`/admin/offers/${r.data._id}/batches`, admin, 'POST', { version: 0, batchId: 'SAME-CODE-DIFFERENT-SUPPLIER', quantityAvailable: 1000, expiresAt: new Date(Date.now() + 86400000 * 20).toISOString() }); assert.equal(r.http, 201);
  }
  r = await call(`/products/${product._id}`); assert.equal(r.http, 200); assert.equal(r.data.offers.length, 2);
  assert.equal((await call('/products')).data.filter(p => p._id === product._id).length, 1);
  let search = await call(`/products?q=${encodeURIComponent(product.name)}&supplier=${suppliers[1]}&maxPrice=15`);
  assert.equal(search.data.length, 0, 'Supplier and price must match the same offer');
  search = await call(`/products?q=${encodeURIComponent(product.name)}&supplier=${suppliers[1]}&minPrice=20&maxPrice=25&inStock=true`);
  assert.equal(search.data.length, 1); assert.equal(search.data[0].offers.length, 1); assert.equal(search.data[0].offers[0]._id, offers[1]);
  assert.equal((await call('/products?minPrice=20&maxPrice=10')).http, 400);
  assert.equal((await call('/products?inStock=maybe')).http, 400);
  assert.equal((await call('/products/not-an-id')).http, 400);
  assert.equal((await call(`/products/${new mongoose.Types.ObjectId()}`)).http, 404);
  assert.equal((await call(`/cart/items/${offers[1]}`, customer, 'PUT', { quantity: 1 })).http, 409);
  const ruleInput = { crop: input.name, pest: 'Test pest', environment: 'Open field', product: product._id, outputUnitsPerSqM: 2, outputUnit: input.outputUnit, source: 'SOFTWARE TEST ONLY', expert: 'Fixture expert', explanation: 'Software fixture, not agronomic advice.' };
  r = await call('/admin/rules', admin, 'POST', ruleInput); assert.equal(r.http, 201);
  assert.equal((await call(`/admin/rules/${r.data._id}/activate`, admin, 'POST')).http, 200);
  r = await call('/advisory/recommend', null, 'POST', { crop: input.name, pest: 'Test pest', environment: 'Open field', area: 101, unit: 'sq m' });
  assert.equal(r.status, 'MATCH'); assert.equal(r.recommendations.length, 2);
  assert.equal(r.recommendations.find(o => o.offerId === offers[0]).quantity, 21);
  assert.equal(r.recommendations.find(o => o.offerId === offers[1]).quantity, 9);
  for (let i = 0; i < 2; i++) assert.equal((await call(`/cart/items/${offers[i]}`, customer, 'PUT', { quantity: i ? 9 : 21 })).http, 200);
  assert.equal((await call('/cart', stranger)).data.length, 0);
  assert.equal((await call('/cart', customer)).data.length, 2);
  const address = await call('/addresses', customer, 'POST', { name: 'Test', phone: '9000000000', line1: 'Test', city: 'Test', state: 'Test', postalCode: '560001' });
  const { lines, deliveryPaise, taxPaise } = reviewBasket((await call('/cart', customer)).data);
  const key = crypto.randomUUID();
  r = await call('/orders', customer, 'POST', { addressId: address.data._id, review: lines, deliveryPaise, taxPaise, price: 0, subtotalPaise: 1 }, key);
  assert.equal(r.http, 201); const order = r.data;
  assert.equal(order.status, 'PENDING_PAYMENT'); assert.equal(order.splits.length, 2); assert.equal(order.subtotalPaise, 39900);
  assert.ok(order.splits.every(s => s.supplierId && s.items.every(item => item.offerId && item.productId === product._id && item.unitsPerPack)));
  assert.equal((await call('/orders', customer, 'POST', { addressId: address.data._id }, key)).data._id, order._id);
  assert.equal((await call(`/orders/${order._id}`, stranger)).http, 404);
  const offer = await mongoose.model('Offer').findById(offers[0]);
  r = await call(`/admin/offers/${offers[0]}`, admin, 'PUT', { price: 12, packLabel: offer.packLabel, unitsPerPack: 10, minOrderQuantity: 1, minShelfLifeDays: 2, active: true, version: offer.__v }); assert.equal(r.http, 200);
  assert.equal((await call(`/orders/${order._id}`, customer)).data.subtotalPaise, 39900);
  assert.equal((await call(`/admin/offers/${offers[0]}`, admin, 'PUT', { price: 12, packLabel: offer.packLabel, unitsPerPack: 10, minOrderQuantity: 1, minShelfLifeDays: 2, active: true, version: offer.__v })).http, 409);
  await mongoose.model('Supplier').updateOne({ _id: suppliers[0] }, { $set: { status: 'SUSPENDED' } });
  assert.equal((await call(`/products/${product._id}`)).data.offers.length, 1);
  assert.equal((await call(`/cart/items/${offers[0]}`, customer, 'PUT', { quantity: 1 })).http, 409);
  const s = await mongoose.model('Supplier').findById(suppliers[1]);
  const legacy = await mongoose.model('Product').create({ name: `Legacy ${crypto.randomUUID()}`, category: 'PHEROMONE_TRAP', supplier: s.name, price: 50, packLabel: 'Legacy pack', batches: [{ batchId: 'LEGACY', expiresAt: new Date(Date.now() + 86400000 * 10), quantityAvailable: 17 }] }); products.push(legacy._id); offers.push(String(legacy._id));
  assert.equal((await migrateOffers([legacy._id])).created, 1); assert.equal((await migrateOffers([legacy._id])).created, 0);
  const migrated = await mongoose.model('Offer').findById(legacy._id);
  assert.equal(migrated.active, false); assert.equal(migrated.unitsPerPack, null); assert.equal(migrated.batches[0].quantityAvailable, 17);
  assert.equal((await mongoose.model('Product').findById(legacy._id)).batches[0].quantityAvailable, 17);
  await mongoose.model('Cart').updateOne({ owner: owners[1] }, { $set: { items: [{ product: legacy._id, quantity: 2 }] } });
  assert.equal((await call('/cart', customer)).data[0].unavailable, true);
  assert.equal((await call('/orders', customer, 'POST', { addressId: address.data._id }, crypto.randomUUID())).http, 409);
  assert.equal((await call(`/cart/items/${legacy._id}`, customer, 'PUT', { quantity: 0 })).http, 200);
  assert.equal((await call(`/products/${legacy._id}`)).http, 404, 'Inactive migrated offer must not leak into detail page');
  console.log('PASS: catalogue combined filters, invalid filter rejection and public detail visibility.');
  console.log('PASS: canonical products, two supplier offers, pack-specific dosage/MOQ, supplier gates, offer-owned batches, cart isolation, checkout snapshots and totals, retry idempotency, stale edits, unchanged payment state and repeatable stock-preserving legacy migration.');
} finally {
  if (mongoose.connection.readyState === 1) {
    for (const name of ['Order', 'Address', 'Cart']) await mongoose.model(name).deleteMany({ owner: { $in: owners } });
    await mongoose.model('AdvisoryRule').deleteMany({ product: { $in: products } });
    await mongoose.model('AuditLog').deleteMany({ actor: { $in: owners } });
    await mongoose.model('Offer').deleteMany({ _id: { $in: offers } });
    await mongoose.model('Product').deleteMany({ _id: { $in: products } });
    await mongoose.model('Supplier').deleteMany({ _id: { $in: suppliers } });
    await mongoose.model('User').deleteMany({ _id: { $in: owners } });
    console.log('Removed only temporary verification records.');
  }
  await mongoose.disconnect(); await new Promise(resolve => server.close(resolve));
}
