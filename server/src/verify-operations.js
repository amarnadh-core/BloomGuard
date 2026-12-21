import assert from 'node:assert/strict';
import mongoose from 'mongoose';
process.env.PORT = '0';
const { server } = await import('./index.js');
const owners = [], orders = [];
try {
  await mongoose.connection.asPromise(); await mongoose.model('Incident').init();
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(path, token, method = 'GET', body) {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { http: response.status, ...(await response.json()) };
  }
  const tokens = [];
  for (let i = 0; i < 3; i++) {
    const result = await call('/auth/register', null, 'POST', { name: 'Operations fixture', email: `${crypto.randomUUID()}@example.invalid`, password: crypto.randomUUID() });
    assert.equal(result.http, 201); owners.push(result.data.user.id); tokens.push(result.data.token);
  }
  await mongoose.model('User').updateOne({ _id: owners[2] }, { $set: { role: 'ADMIN' } });
  const [customer, stranger, admin] = tokens;
  async function fixture(status, allocated = true) {
    const result = await mongoose.model('Order').create({ owner: owners[0], checkoutKey: crypto.randomUUID(), status, address: { name: 'Test recipient', phone: '9000000000', line1: 'Test street', city: 'Test city', state: 'Test state', postalCode: '560001' }, subtotalPaise: 2000, splits: ['PHEROMONE_TRAP', 'PREDATOR_MITE'].map((category, i) => ({ supplier: `SOFTWARE TEST ${i}`, status, subtotalPaise: 1000, items: [{ productId: new mongoose.Types.ObjectId(), name: `SOFTWARE TEST ${category}`, category, batchId: allocated ? `TEST-BATCH-${i}` : undefined, quantity: 1, unitPricePaise: 1000, totalPaise: 1000 }] })) });
    orders.push(result._id); return result.toObject();
  }
  const pending = await fixture('PENDING_PAYMENT', false);
  assert.equal((await call(`/orders/${pending._id}/cancel`, stranger, 'POST', { reason: 'Test' })).http, 404);
  assert.equal((await call(`/orders/${pending._id}/cancel`, null, 'POST', { reason: 'Test' })).http, 401);
  assert.equal((await call(`/admin/orders/${pending._id}/splits/${pending.splits[0]._id}`, admin, 'PUT', { version: pending.__v, status: 'PACKED' })).http, 409);
  const cancelled = await call(`/orders/${pending._id}/cancel`, customer, 'POST', { reason: 'Test cancellation' });
  assert.equal(cancelled.data.status, 'CANCELLED'); assert.ok(cancelled.data.splits.every(s => s.status === 'CANCELLED'));
  assert.equal((await call(`/orders/${pending._id}/cancel`, customer, 'POST', { reason: 'Retry' })).http, 200);
  assert.equal(await mongoose.model('AuditLog').countDocuments({ actor: owners[0], action: 'ORDER_CANCELLED' }), 1);
  let confirmed = await fixture('CONFIRMED');
  const id = confirmed._id, split0 = confirmed.splits[0]._id, split1 = confirmed.splits[1]._id;
  const mutate = (split, status, extra = {}, token = admin) => call(`/admin/orders/${id}/splits/${split}`, token, 'PUT', { version: confirmed.__v, status, ...extra });
  assert.equal((await mutate(split0, 'PACKED', {}, customer)).http, 403);
  assert.equal((await call(`/orders/${id}/cancel`, customer, 'POST', { reason: 'Test' })).http, 409);
  assert.equal((await mutate(split0, 'DELIVERED')).http, 409);
  assert.equal((await call(`/orders/${id}/incidents`, customer, 'POST', { itemId: confirmed.splits[0].items[0]._id, type: 'DAMAGED_IN_TRANSIT', description: 'Test report' })).http, 409);
  let r = await mutate(split0, 'PACKED'); assert.equal(r.http, 200); confirmed = r.data;
  assert.equal((await mutate(split0, 'SHIPPED')).http, 400);
  r = await mutate(split0, 'SHIPPED', { carrier: 'Test carrier', trackingNumber: 'TEST123' }); assert.equal(r.http, 200); confirmed = r.data; assert.equal(confirmed.status, 'PARTIALLY_SHIPPED');
  r = await mutate(split0, 'DELIVERED'); assert.equal(r.http, 200); confirmed = r.data;
  for (const status of ['PACKED', 'SHIPPED', 'DELIVERED']) {
    r = await mutate(split1, status, status === 'SHIPPED' ? { carrier: 'Test carrier', trackingNumber: 'TEST456' } : {}); assert.equal(r.http, 200); confirmed = r.data;
  }
  assert.equal(confirmed.status, 'DELIVERED'); assert.ok(confirmed.splits.every(s => s.deliveredAt));
  const report = { itemId: confirmed.splits[0].items[0]._id, type: 'ARRIVED_DEAD', description: 'Software test description', batchId: 'FORGED' };
  assert.equal((await call(`/orders/${id}/incidents`, customer, 'POST', report)).http, 400);
  assert.equal((await call(`/orders/${id}/incidents`, stranger, 'POST', report)).http, 404);
  r = await call(`/orders/${id}/incidents`, customer, 'POST', { ...report, type: 'DEFECTIVE_LURE_OR_TRAP' }); assert.equal(r.http, 201);
  const incident = r.data; assert.equal(incident.batchId, 'TEST-BATCH-0');
  assert.equal((await call(`/orders/${id}/incidents`, customer, 'POST', { ...report, type: 'DAMAGED_IN_TRANSIT' })).http, 409);
  assert.equal((await call(`/orders/${id}/incidents`, stranger)).http, 404);
  assert.equal((await call('/admin/incidents', customer)).http, 403);
  r = await call(`/admin/incidents/${incident._id}`, admin, 'PUT', { version: 0, status: 'UNDER_REVIEW', resolution: 'Checking evidence' }); assert.equal(r.http, 200);
  assert.equal((await call(`/admin/incidents/${incident._id}`, admin, 'PUT', { version: 0, status: 'RESOLVED', outcome: 'REJECTED', resolution: 'Stale update' })).http, 409);
  r = await call(`/admin/incidents/${incident._id}`, admin, 'PUT', { version: r.data.__v, status: 'RESOLVED', outcome: 'REPLACEMENT_RECOMMENDED', resolution: 'Test resolution' }); assert.equal(r.http, 200);
  assert.equal((await call(`/orders/${id}/incidents`, customer)).data[0].status, 'RESOLVED');
  const live = await call(`/orders/${id}/incidents`, customer, 'POST', { ...report, itemId: confirmed.splits[1].items[0]._id }); assert.equal(live.http, 201);
  const unallocated = await fixture('CONFIRMED', false);
  assert.equal((await call(`/admin/orders/${unallocated._id}/splits/${unallocated.splits[0]._id}`, admin, 'PUT', { version: unallocated.__v, status: 'PACKED' })).http, 409);
  console.log('PASS: cancellation and retry, ownership/RBAC, unpaid and unallocated fulfilment gates, shipment transitions and tracking, split aggregation, delivered-only/category-specific complaints, batch snapshots, duplicate prevention, review concurrency and customer resolution visibility.');
} finally {
  if (mongoose.connection.readyState === 1) {
    await mongoose.model('Incident').deleteMany({ owner: { $in: owners } });
    await mongoose.model('Order').deleteMany({ _id: { $in: orders } });
    await mongoose.model('AuditLog').deleteMany({ actor: { $in: owners } });
    await mongoose.model('User').deleteMany({ _id: { $in: owners } });
    console.log('Removed only temporary verification records.');
  }
  await mongoose.disconnect(); await new Promise(resolve => server.close(resolve));
}
