import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import sharp from 'sharp';
import { reviewBasket } from '../../shared/order-review.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const buyer = { name: 'Fictional buyer', email: 'buyer@example.invalid', password: randomUUID() };
const manager = { name: 'Fictional manager', email: 'admin@example.invalid', password: randomUUID() };

// Only the isolated rehearsal imports this fixture. All API traffic stays on loopback.
export async function withApi(app, fn) {
  const api = app.listen(0, '127.0.0.1');
  try {
    await once(api, 'listening');
    const origin = 'http://127.0.0.1:' + api.address().port + '/api/v1';
    async function request(path, status, token, method = 'GET', body, key) {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      if (key) headers['Idempotency-Key'] = key;
      const result = await fetch(origin + path, { headers, method, body: JSON.stringify(body),
        redirect: 'error', signal: AbortSignal.timeout(12000) });
      assert.equal(result.status, status, method + ' ' + path + ' returned ' + result.status);
      if (status >= 400) return;
      if (result.headers.get('content-type')?.includes('application/json')) return (await result.json()).data;
      return digest(new Uint8Array(await result.arrayBuffer()));
    }
    return await fn(request);
  } finally {
    await new Promise(resolve => api.close(resolve));
  }
}

export async function seed(request, models) {
  const post = (path, data, token) => request(path, 201, token, 'POST', data);
  const customer = await post('/auth/register', buyer);
  const staff = await post('/auth/register', manager);
  await models.User.updateOne({ _id: staff.user.id }, { $set: { role: 'ADMIN' } });
  const admin = (await request('/auth/login', 200, null, 'POST', manager)).token;
  const { code } = await post('/admin/categories', { name: 'Recovery tools' }, admin);
  const photo = async colour => ({
    name: 'sample.png', type: 'image/png',
    base64: (await sharp({ create: { width: 64, height: 64, channels: 3, background: colour } }).png().toBuffer()).toString('base64')
  });
  const supplier = await post('/admin/suppliers', { name: 'Recovery fixture' }, admin);
  const verified = await request('/admin/suppliers/' + supplier._id, 200, admin, 'PUT', {
    version: supplier.__v, status: 'VERIFIED', reviewNote: 'Fictional supplier',
    authorisations: [{ title: 'Demo only', reference: 'DEMO-01', category: code, status: 'APPROVED',
      reviewNote: 'Synthetic evidence only', expiresAt: '2035-01-01', upload: await photo('navy') }]
  });
  const file = verified.authorisations[0].attachment;
  const product = await post('/admin/products', {
    name: 'Demo inspection tool', category: code, active: true, outputUnit: 'tools', targetPests: [],
    photoAlt: 'Gold fixture image', photo: await photo('gold')
  }, admin);
  const offer = await models.Offer.create({ product: product._id, supplier: supplier._id,
    price: 150, packLabel: 'Fixture pack', unitsPerPack: 1, active: true,
    batches: [{ batchId: 'DEMO', quantityAvailable: 5, expiresAt: new Date('2035-01-01') }] });
  await models.Content.create({ title: 'Recovery drill', kind: 'FAQ', body: 'Fictional content', status: 'PUBLISHED' });
  await models.AdvisoryRule.create({ key: randomUUID(), product: product._id, revision: 1, status: 'DRAFT',
    source: 'Recovery fixture only', expert: 'Fictional reviewer' });
  const saved = await post('/addresses', { name: buyer.name, phone: '0000000000', line1: 'Fictional Street',
    city: 'Example City', state: 'Demo State', postalCode: '560001' }, customer.token);
  await request('/cart/items/' + offer.id, 200, customer.token, 'PUT', { quantity: 2 });
  const { lines, deliveryPaise, taxPaise } = reviewBasket(await request('/cart', 200, customer.token));
  const body = { addressId: saved._id, review: lines, deliveryPaise, taxPaise };
  const key = randomUUID();
  const order = await request('/orders', 201, customer.token, 'POST', body, key);
  assert.equal(order.status, 'PENDING_PAYMENT');
  assert.equal(order.totalPaise, 36750);
  // Independent historical fixture. Never change the unpaid checkout to a paid state.
  const historical = new models.Order({ owner: customer.user.id, checkoutKey: randomUUID(),
    status: 'DELIVERED', address: order.address, splits: order.splits.map(({ _id, ...row }) => ({
      ...row, status: 'DELIVERED', deliveredAt: new Date(),
      items: row.items.map(({ _id, ...item }) => ({ ...item, batchId: 'DEMO' }))
    })) });
  await historical.save();
  const report = await post('/orders/' + historical.id + '/incidents', {
    itemId: historical.splits[0].items[0].id, type: 'DAMAGED_IN_TRANSIT',
    description: 'Fictional packaging damage', upload: await photo('green')
  }, customer.token);
  const image = '/products/' + product._id + '/photos/' + product.photo.id;
  const imageHash = await request(image, 200);
  return { product, image, imageHash, order, key, body, file, report, offerId: offer.id };
}

export async function smoke(request, models, saved) {
  const { token } = await request('/auth/login', 200, null, 'POST', buyer);
  const admin = (await request('/auth/login', 200, null, 'POST', manager)).token;
  await request('/admin/health', 200, admin);
  await request('/admin/health', 403, token);
  const orders = await request('/orders', 200, token);
  const pending = orders.find(row => row._id === saved.order._id);
  assert.equal(pending.status, 'PENDING_PAYMENT');
  assert.equal(pending.totalPaise, saved.order.totalPaise);
  assert.equal((await request('/products/' + saved.product._id, 200)).photo.alt, saved.product.photo.alt);
  assert.equal(await request(saved.image, 200), saved.imageHash);
  const document = '/attachments/' + saved.file.id;
  const evidence = '/attachments/' + saved.report.attachment.id;
  await request(document, 401);
  await request(document, 404, token);
  assert.equal(await request(document, 200, admin), saved.file.sha256);
  await request(evidence, 401);
  assert.equal(await request(evidence, 200, token), saved.report.attachment.sha256);
  assert.equal(await request(evidence, 200, admin), saved.report.attachment.sha256);
  const retry = await request('/orders', 201, token, 'POST', saved.body, saved.key);
  assert.equal(retry._id, pending._id);
  assert.equal(await models.Order.countDocuments(), 2);
  assert.equal((await models.Offer.findById(saved.offerId)).batches[0].quantityAvailable, 5);
  await request('/cart/items/' + saved.offerId, 200, token, 'PUT', { quantity: 1 });
  assert.equal((await request('/cart', 200, token))[0].quantity, 1);
}
