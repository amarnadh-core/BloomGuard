import assert from 'node:assert/strict';
import { reviewBasket } from '../../shared/order-review.mjs';
import mongoose from 'mongoose';
process.env.PORT = '0';
const { server } = await import('./index.js');
const owners = [], products = [], suppliers = [];
try {
  await mongoose.connection.asPromise();
  await mongoose.model('Order').init();
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(path, token, method = 'GET', body, key) {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, ...(await response.json()) };
  }
  const tokens = [];
  for (let i = 0; i < 2; i++) {
    const r = await call('/auth/register', null, 'POST', { name: 'Order test', email: `${crypto.randomUUID()}@example.invalid`, password: crypto.randomUUID() });
    assert.equal(r.status, 201); owners.push(r.data.user.id); tokens.push(r.data.token);
  }
  const addressData = { name: 'Test recipient', phone: '9000000000', line1: 'Test street', city: 'Test city', state: 'Test state', postalCode: '560001' };
  const address = await call('/addresses', tokens[0], 'POST', addressData);
  assert.equal(address.status, 201);
  assert.equal((await call('/addresses', tokens[1])).data.length, 0);
  assert.equal((await call(`/addresses/${address.data._id}`, tokens[1], 'PUT', addressData)).status, 404);
  assert.equal((await call('/addresses', tokens[0], 'POST', { ...addressData, postalCode: 'abc' })).status, 400);
  const supplierNames = [`Test A ${crypto.randomUUID()}`, `Test B ${crypto.randomUUID()}`];
  for (const name of supplierNames) {
    const supplier = await mongoose.model('Supplier').create({ name, nameKey: name.toLowerCase(), status: 'VERIFIED', authorisations: [{ title: 'Test', reference: 'Test', category: 'PHEROMONE_TRAP', status: 'APPROVED', expiresAt: new Date(Date.now() + 86400000) }] });
    suppliers.push(supplier._id);
  }
  for (let i = 0; i < 3; i++) {
    const product = await mongoose.model('Product').create({ name: `Verification ${crypto.randomUUID()}`, category: 'PHEROMONE_TRAP', price: 10.25 + i, supplier: supplierNames[i < 2 ? 0 : 1], batches: [{ batchId: crypto.randomUUID(), expiresAt: new Date(Date.now() + 86400000 * 30), quantityAvailable: 10 }] });
    products.push(product._id);
    await mongoose.model('Product').updateOne({ _id: product._id }, { $set: { outputUnit: 'test units' } });
    const supplier = await mongoose.model('Supplier').findOne({ name: supplierNames[i < 2 ? 0 : 1] });
    await mongoose.model('Offer').create({ _id: product._id, product: product._id, supplier: supplier._id, price: product.price, packLabel: 'Test pack', unitsPerPack: 10, active: true, batches: product.batches });
    assert.equal((await call(`/cart/items/${product._id}`, tokens[0], 'PUT', { quantity: 2 })).status, 200);
  }
  const { lines, deliveryPaise, taxPaise } = reviewBasket((await call('/cart', tokens[0])).data);
  const key = crypto.randomUUID();
  const order = await call('/orders', tokens[0], 'POST', { addressId: address.data._id, review: lines, deliveryPaise, taxPaise, subtotalPaise: 1 }, key);
  assert.equal(order.status, 201); assert.equal(order.data.splits.length, 2);
  assert.equal(order.data.subtotalPaise, 6750);
  assert.equal(order.data.deliveryPaise, 10000);
  assert.equal(order.data.totalPaise, 17588);
  assert.equal(order.data.status, 'PENDING_PAYMENT');
  assert.equal((await call('/cart', tokens[0])).data.length, 0);
  assert.equal((await call('/orders', tokens[0], 'POST', { addressId: address.data._id }, key)).data._id, order.data._id);
  assert.equal((await call(`/orders/${order.data._id}`, tokens[1])).status, 404);
  assert.equal((await call('/orders', tokens[1])).data.length, 0);
  assert.equal((await call('/orders', tokens[0], 'POST', { addressId: address.data._id }, crypto.randomUUID())).status, 409);
  await call(`/addresses/${address.data._id}`, tokens[0], 'PUT', { ...addressData, line1: 'Changed street' });
  assert.equal((await call(`/orders/${order.data._id}`, tokens[0])).data.address.line1, 'Test street');
  await call(`/cart/items/${products[0]}`, tokens[0], 'PUT', { quantity: 1 });
  await mongoose.model('Offer').updateOne({ _id: products[0] }, { $set: { 'batches.0.expiresAt': new Date(0) } });
  assert.equal((await call('/orders', tokens[0], 'POST', { addressId: address.data._id }, crypto.randomUUID())).status, 409);
  assert.equal((await call('/cart', tokens[0])).data.length, 1);
  assert.equal((await call('/orders')).status, 401);
  await mongoose.disconnect(); await mongoose.connect(process.env.MONGODB_URI);
  assert.equal((await call('/orders', tokens[0])).data.length, 1);
  console.log('PASS: addresses, ownership, validation, supplier splitting, server totals, cart clearing, retry idempotency, address snapshots, expired-stock rejection and persisted order history.');
} finally {
  if (mongoose.connection.readyState === 1) {
    for (const name of ['Order', 'Address', 'Cart']) await mongoose.model(name).deleteMany({ owner: { $in: owners } });
    await mongoose.model('User').deleteMany({ _id: { $in: owners } });
    await mongoose.model('Supplier').deleteMany({ _id: { $in: suppliers } });
    await mongoose.model('Offer').deleteMany({ product: { $in: products } });
    await mongoose.model('Product').deleteMany({ _id: { $in: products } });
    console.log('Removed only temporary verification records.');
  }
  await mongoose.disconnect(); await new Promise(resolve => server.close(resolve));
}
