import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.PORT = '0';
const { server } = await import('./index.js');
const ids = [], products = [], suppliers = [];
try {
  await mongoose.connection.asPromise();
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function request(path, method = 'GET', token, body) {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  }
  assert.equal((await request('/cart')).status, 401);
  const stamp = crypto.randomUUID();
  const accounts = [];
  for (let i = 0; i < 2; i++) {
    const credentials = { name: 'Cart verification', email: `cart-check-${stamp}-${i}@example.invalid`, password: crypto.randomUUID() };
    const result = await request('/auth/register', 'POST', null, credentials);
    assert.equal(result.status, 201);
    ids.push(result.body.data.user.id);
    const login = await request('/auth/login', 'POST', null, credentials);
    assert.equal(login.status, 200);
    accounts.push(login.body.data.token);
  }
  const catalogue = await request('/products');
  assert.equal(catalogue.body.source, 'mongodb');
  const fixture = await mongoose.model('Product').create({ name: `Cart fixture ${crypto.randomUUID()}`, category: 'PHEROMONE_TRAP', supplier: 'Test', price: 10 });
  products.push(fixture._id);
  const supplierName = `Cart supplier ${crypto.randomUUID()}`;
  const supplier = await mongoose.model('Supplier').create({ name: supplierName, nameKey: supplierName.toLowerCase(), status: 'VERIFIED', authorisations: [{ title: 'Test', reference: 'Test', category: 'PHEROMONE_TRAP', status: 'APPROVED', expiresAt: new Date(Date.now() + 86400000) }] });
  suppliers.push(supplier._id);
  await mongoose.model('Product').updateOne({ _id: fixture._id }, { $set: { outputUnit: 'test units' } });
  await mongoose.model('Offer').create({ _id: fixture._id, product: fixture._id, supplier: supplier._id, price: 10, packLabel: 'Test pack', unitsPerPack: 10, active: true, batches: [{ batchId: 'TEST', expiresAt: new Date(Date.now() + 86400000 * 10), quantityAvailable: 10 }] });
  const id = fixture._id;
  assert.equal((await request(`/cart/items/${id}`, 'PUT', accounts[0], { quantity: 2 })).status, 200);
  assert.equal((await request('/cart', 'GET', accounts[0])).body.data[0].quantity, 2);
  assert.equal((await request('/cart', 'GET', accounts[1])).body.data.length, 0);
  assert.equal((await request(`/cart/items/${id}`, 'PUT', accounts[0], { quantity: -1 })).status, 400);
  assert.equal((await request('/admin/health', 'GET', accounts[0])).status, 403);
  await mongoose.disconnect();
  await mongoose.connect(process.env.MONGODB_URI);
  assert.equal((await request('/cart', 'GET', accounts[0])).body.data[0].quantity, 2);
  assert.equal((await request(`/cart/items/${id}`, 'PUT', accounts[0], { quantity: 0 })).status, 200);
  assert.equal((await request('/cart', 'GET', accounts[0])).body.data.length, 0);
  console.log('PASS: login, authentication, cart save/update/removal, account isolation, RBAC and persistence after reconnect.');
} finally {
  if (mongoose.connection.readyState === 1 && ids.length) {
    await mongoose.model('Cart').deleteMany({ owner: { $in: ids } });
    await mongoose.model('Offer').deleteMany({ product: { $in: products } });
    await mongoose.model('Product').deleteMany({ _id: { $in: products } });
    await mongoose.model('Supplier').deleteMany({ _id: { $in: suppliers } });
    await mongoose.model('User').deleteMany({ _id: { $in: ids } });
    console.log('Removed only temporary verification accounts and carts.');
  }
  await mongoose.disconnect();
  await new Promise(resolve => server.close(resolve));
}
