import assert from 'node:assert/strict';
import mongoose from 'mongoose';
process.env.PORT = '0';
const { server } = await import('./index.js');
const owners = [], records = [];
try {
  await mongoose.connection.asPromise();
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(path, token, method = 'GET', body) {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { http: response.status, ...(await response.json()) };
  }
  const tokens = [];
  for (let i = 0; i < 2; i++) {
    const result = await call('/auth/register', null, 'POST', { name: 'Content test', email: `${crypto.randomUUID()}@example.invalid`, password: crypto.randomUUID() });
    owners.push(result.data.user.id); tokens.push(result.data.token);
  }
  await mongoose.model('User').updateOne({ _id: owners[0] }, { $set: { role: 'ADMIN' } });
  assert.equal((await call('/admin/content')).http, 401);
  assert.equal((await call('/admin/content', tokens[1])).http, 403);
  assert.equal((await call('/admin/orders', tokens[1])).http, 403);
  assert.equal((await call('/admin/orders', tokens[0])).http, 200);
  const data = { title: `Test ${crypto.randomUUID()}`, kind: 'FAQ', body: 'Temporary plain text content.', source: 'Software test', status: 'DRAFT' };
  let result = await call('/admin/content', tokens[0], 'POST', data);
  assert.equal(result.http, 201); records.push(result.data._id);
  const id = result.data._id;
  assert.ok(!(await call('/content')).data.some(record => record._id === id));
  result = await call(`/admin/content/${id}`, tokens[0], 'PUT', { ...data, status: 'PUBLISHED', version: 0 });
  assert.equal(result.http, 200); assert.equal(result.data.__v, 1);
  assert.ok((await call('/content')).data.some(record => record._id === id));
  assert.equal((await call(`/admin/content/${id}`, tokens[0], 'PUT', { ...data, version: 0 })).http, 409);
  assert.equal((await call('/admin/content', tokens[0], 'POST', { ...data, body: '' })).http, 400);
  result = await call(`/admin/content/${id}`, tokens[0], 'PUT', { ...data, version: 1 });
  assert.equal(result.http, 200);
  assert.ok(!(await call('/content')).data.some(record => record._id === id));
  assert.equal(await mongoose.model('AuditLog').countDocuments({ actor: owners[0] }), 3);
  console.log('PASS: admin content/order permissions, draft privacy, publishing, unpublishing, stale-edit rejection, validation and audit records.');
} finally {
  if (mongoose.connection.readyState === 1) {
    await mongoose.model('Content').deleteMany({ _id: { $in: records } });
    await mongoose.model('AuditLog').deleteMany({ actor: { $in: owners } });
    await mongoose.model('User').deleteMany({ _id: { $in: owners } });
    console.log('Removed only temporary verification records.');
  }
  await mongoose.disconnect(); await new Promise(resolve => server.close(resolve));
}
