import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { config } from 'dotenv';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { reviewBasket } from '../../shared/order-review.mjs';

config({ path: new URL('../.env', import.meta.url) });
const database = 'bloomguard_demo';
const configured = process.env.DEMO_MONGODB_URI || process.env.MONGODB_URI;
if (!configured) throw new Error('Configure a demo MongoDB connection in server/.env.');
const uri = new URL(configured);
if (process.env.DEMO_MONGODB_URI && uri.pathname !== '/' + database) {
  throw new Error('DEMO_MONGODB_URI must explicitly select bloomguard_demo.');
}
uri.pathname = '/' + database;
process.env.MONGODB_URI = uri.href;
process.env.JWT_SECRET = randomBytes(48).toString('hex');
process.env.VERCEL = '1';
const { app } = await import('./index.js');
const { User, Address, Cart, Order, Offer } = mongoose.models;

test('BloomGuard demo customer and unpaid checkout', async t => {
  const credentials = [0, 1, 2].map(() => ({
    name: 'Fictional Integration Buyer',
    email: 'integration-' + randomUUID() + '@example.invalid',
    password: randomBytes(24).toString('base64url')
  }));
  const emails = credentials.map(user => user.email);
  const api = app.listen(0, '127.0.0.1');
  t.after(async () => {
    api.close();
    try {
      if (mongoose.connection.name !== database) return;
      const ids = await User.find({ email: { $in: emails } }).distinct('_id');
      const owner = { $in: ids };
      const categories = await mongoose.models.ProductCategory.find({ createdBy: owner }).distinct('_id');
      const products = await mongoose.models.Product.find({ category: { $in: categories }, name: credentials[2].email }).select('photo additionalPhotos');
      const photoIds = products.flatMap(p => [p.photo, ...(p.additionalPhotos || [])].filter(Boolean).map(row => row.id));
      await mongoose.models.ProductPhoto.deleteMany({ _id: { $in: photoIds } });
      await Offer.deleteMany({ product: { $in: products.map(p => p._id) } });
      await mongoose.models.Product.deleteMany({ _id: { $in: products.map(p => p._id) } });
      await mongoose.models.DocumentRequirement.deleteMany({ _id: { $in: categories }, updatedBy: owner });
      await mongoose.models.ProductCategory.deleteMany({ createdBy: owner });
      await mongoose.models.Attachment.deleteMany({ actor: owner });
      await mongoose.models.AuditLog.deleteMany({ actor: owner });
      await mongoose.models.Supplier.deleteMany({ reviewedBy: owner, name: { $in: [credentials[2].email, 'Files ' + credentials[2].email] } });
      for (const model of [Order, Cart, Address, mongoose.models.Incident]) {
        await model.deleteMany({ owner });
        assert.equal(await model.countDocuments({ owner }), 0);
      }
      await User.deleteMany({ _id: owner, email: { $in: emails } });
      assert.equal(await User.countDocuments({ email: { $in: emails } }), 0);
      t.diagnostic('Verified cleanup of this run’s users, addresses, carts and orders.');
    } finally {
      await mongoose.disconnect();
    }
  });
  await once(api, 'listening');
  await mongoose.connect(process.env.MONGODB_URI, { dbName: database, serverSelectionTimeoutMS: 10000 });
  assert.equal(mongoose.connection.name, database);
  const base = 'http://127.0.0.1:' + api.address().port + '/api/v1';
  async function request(path, status, token, method = 'GET', body, key) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (key) headers['Idempotency-Key'] = key;
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const payload = await response.json();
    assert.equal(response.status, status, method + ' ' + path + ' returned ' + response.status);
    return payload.data;
  }

  const [buyer, other] = credentials;
  await t.test('published demo content, supplier choices and missing advisory coverage', async () => {
    const products = await request('/products', 200);
    for (const id of ['101', '102', '103']) {
      const product = products.find(item => item._id === id.padStart(24, '0'));
      assert.ok(product?.name.startsWith('Demo'), 'Missing fictional product ' + id);
      assert.ok(product.offers.some(offer => offer.availablePacks >= offer.minOrderQuantity));
      if (id === '101') assert.ok(new Set(product.offers.map(offer => offer.supplierId)).size >= 2);
    }
    const content = await request('/content', 200);
    for (const id of ['401', '402']) {
      const record = content.find(item => item._id === id.padStart(24, '0'));
      assert.ok(record?.title.trim() && record.body.trim(), 'Missing demo learning record ' + id);
    }
    const rows = await request('/advisory/reference', 200);
    assert.ok(rows.every(row => row.crop?.trim() && row.pest?.trim() && row.environment?.trim()));
    const response = await fetch(base + '/advisory/recommend', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ crop: 'Fixture ' + randomUUID(), pest: 'Fictional pest', environment: 'Greenhouse', area: 1, unit: 'sq m' }),
      signal: AbortSignal.timeout(20000)
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.status, 'NO_MATCH');
    assert.deepEqual(result.recommendations, []);
  });
  const created = await request('/auth/register', 201, null, 'POST', { ...buyer, role: 'ADMIN' });
  const second = await request('/auth/register', 201, null, 'POST', other);
  const owner = created.user.id;
  await t.test('registration stores a customer with a hashed password and rejects duplicate email', async () => {
    assert.equal(created.user.role, 'CUSTOMER');
    assert.equal('passwordHash' in created.user, false);
    const row = await User.findById(owner).lean();
    assert.equal(row.role, 'CUSTOMER');
    assert.ok(await bcrypt.compare(buyer.password, row.passwordHash));
    await request('/auth/register', 409, null, 'POST', { ...buyer, email: buyer.email.toUpperCase() });
    assert.equal(await User.countDocuments({ email: buyer.email }), 1);
  });
  const { token } = await request('/auth/login', 200, null, 'POST', { email: buyer.email, password: buyer.password });
  await t.test('login, session verification, admin boundary and suspended user', async () => {
    await request('/auth/login', 401, null, 'POST', { ...buyer, password: randomUUID() });
    await request('/auth/me', 401);
    await request('/auth/me', 401, 'invalid.token');
    assert.equal((await request('/auth/me', 200, token)).user.id, owner);
    await request('/admin/health', 403, token);
    await User.updateOne({ _id: second.user.id }, { $set: { status: 'SUSPENDED' } });
    await request('/auth/me', 401, second.token);
    await request('/auth/login', 403, null, 'POST', other);
    await User.updateOne({ _id: second.user.id }, { $set: { status: 'ACTIVE' } });
  });
  const address = { name: buyer.name, phone: '0000000000', line1: 'Demo Road', line2: 'Test Unit B', city: 'Example City', state: 'Demo State', postalCode: '560001' };
  const saved = await request('/addresses', 201, token, 'POST', address);
  await t.test('private addresses and real MongoDB writes', async () => {
    assert.equal((await Address.findOne({ owner }).lean()).line2, address.line2);
    await request('/addresses', 400, token, 'POST', { ...address, postalCode: '123' });
    assert.equal(await Address.countDocuments({ owner }), 1);
    assert.equal((await request('/addresses', 200, second.token)).length, 0);
    await request('/addresses/' + saved._id, 404, second.token, 'PUT', address);
    await request('/addresses/' + saved._id, 404, second.token, 'DELETE');
  });
  const product = (await request('/products', 200)).find(row => row._id === '101'.padStart(24, '0'));
  assert.ok(product, 'Run the demo seed to load the fictional monitor kit.');
  const ids = ['3101', '3104'].map(value => value.padStart(24, '0'));
  const stock = () => Offer.find({ _id: { $in: ids } }).sort('_id').select('batches').lean();
  const initial = await stock();
  assert.equal(initial.length, 2);
  await t.test('basket rejects structured quantities and safely replaces the same offer', async () => {
    const path = '/cart/items/' + ids[0];
    await request(path, 400, token, 'PUT', { quantity: { $gt: 0 } });
    await request(path, 400, token, 'PUT', { quantity: [{ $set: { quantity: 99 } }] });
    await request(path, 200, token, 'PUT', { quantity: 1 });
    await request(path, 200, token, 'PUT', { quantity: 2 });
    const savedCart = await Cart.findOne({ owner }).lean();
    assert.equal(savedCart.items.length, 1);
    assert.equal(savedCart.items[0].quantity, 2);
    await request(path, 200, token, 'PUT', { quantity: 0 });
    assert.equal((await Cart.findOne({ owner })).items.length, 0);
  });
  for (const [index, id] of ids.entries()) {
    assert.ok(product.offers.some(offer => offer._id === id));
    await request('/cart/items/' + id, 200, token, 'PUT', { quantity: 2 - index });
  }
  const cart = await request('/cart', 200, token);
  assert.equal(cart.length, 2);
  assert.equal((await Cart.findOne({ owner })).items.length, 2);
  assert.equal((await request('/cart', 200, second.token)).length, 0);
  const { lines, subtotalPaise, deliveryPaise, taxPaise } = reviewBasket(cart);
  const body = { addressId: saved._id, review: lines, deliveryPaise, taxPaise, totalPaise: 1, subtotalPaise: 1 };
  const key = randomUUID();
  await t.test('stale prices and foreign addresses leave the basket and orders intact', async () => {
    await request('/orders', 404, second.token, 'POST', body, randomUUID());
    await request('/orders', 409, token, 'POST', { ...body, review: lines.map(line => ({ ...line, unitPricePaise: 1 })) }, key);
    await request('/orders', 409, token, 'POST', { ...body, taxPaise: 0 }, randomUUID());
    for (const fee of [0, 5000, '10000', undefined]) {
      await request('/orders', 409, token, 'POST', { ...body, deliveryPaise: fee }, randomUUID());
    }
    for (const change of [{ supplierId: lines[1].supplierId }, { quantity: 99 }, { packLabel: 'Different pack' }, { offerId: ids[1] }]) {
      const altered = [{ ...lines[0], ...change }, lines[1]];
      await request('/orders', 409, token, 'POST', { ...body, review: altered }, randomUUID());
    }
    assert.equal(await Order.countDocuments({ owner }), 0);
    assert.equal((await Cart.findOne({ owner })).items.length, 2);
  });
  const order = await request('/orders', 201, token, 'POST', body, key);
  await t.test('unpaid checkout persists two supplier groups, clears the cart and handles retries', async () => {
    const stored = await Order.findOne({ owner, _id: order._id }).lean();
    assert.equal(stored.status, 'PENDING_PAYMENT');
    assert.equal(stored.splits.length, 2);
    assert.equal(new Set(stored.splits.map(split => String(split.supplierId))).size, 2);
    assert.ok(stored.splits.every(split => split.status === 'PENDING_PAYMENT'));
    assert.equal(stored.subtotalPaise, subtotalPaise);
    assert.equal(stored.deliveryPaise, 10000);
    assert.equal(stored.taxPaise, taxPaise);
    assert.equal(stored.totalPaise, subtotalPaise + 10000 + taxPaise);
    for (const split of stored.splits) {
      assert.equal(split.deliveryPaise, 5000);
      assert.equal(split.totalPaise, split.subtotalPaise + 5000 + split.taxPaise);
    }
    const history = await request('/orders', 200, token);
    assert.equal(history[0].totalPaise, stored.totalPaise);
    assert.equal(stored.address.line2, address.line2);
    assert.equal((await Cart.findOne({ owner })).items.length, 0);
    assert.equal((await request('/orders', 201, token, 'POST', body, key))._id, order._id);
    assert.equal(await Order.countDocuments({ owner }), 1);
    await request('/orders/' + order._id, 404, second.token);
    await request('/orders/' + order._id + '/cancel', 404, second.token, 'POST', { reason: 'Fictional ownership check' });
    assert.equal((await Order.findById(order._id)).status, 'PENDING_PAYMENT');
    assert.equal((await request('/orders', 200, second.token)).length, 0);
    assert.deepEqual(await stock(), initial);
  });

  await t.test('private supplier documents and quality evidence', async reviewTest => {
    const admin = await request('/auth/register', 201, null, 'POST', credentials[2]);
    await User.updateOne({ _id: admin.user.id }, { $set: { role: 'ADMIN' } });
    await reviewTest.test('admin approval history includes retired sources but public references exclude them', async () => {
      const Rule = mongoose.model('AdvisoryRule');
      const key = 'history-' + randomUUID();
      const record = { key, crop: key, pest: 'Fictional reference', environment: 'Greenhouse', expert: 'Demo reviewer' };
      try {
        const [archived, draft] = await Rule.create([
          { ...record, revision: 1, source: 'Fixture archive', status: 'RETIRED' },
          { ...record, revision: 2, source: 'Fixture revision', status: 'DRAFT' }
        ]);
        await mongoose.model('AuditLog').create({ actor: admin.user.id, action: 'ADVISORY_RETIRED', after: archived.toObject() });
        const historyPath = '/admin/rules/' + draft.id + '/history';
        await request(historyPath, 403, token);
        const revisions = await request(historyPath, 200, admin.token);
        assert.deepEqual(revisions.map(row => row.revision), [2, 1]);
        assert.equal(revisions[1].source, 'Fixture archive');
        assert.equal(revisions[1].events[0].actor, admin.user.id);
        assert.equal(revisions[1].events[0].action, 'ADVISORY_RETIRED');
        const references = await request('/advisory/reference', 200);
        assert.ok(!references.some(row => row.crop === key));
      } finally {
        await Rule.deleteMany({ key, crop: key });
      }
    });
    const supplier = await request('/admin/suppliers', 201, admin.token, 'POST', { name: credentials[2].email });
    const path = '/admin/suppliers/' + supplier._id;
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const bytes = await pdf.save({ useObjectStreams: false });
    const upload = { name: 'fixture.pdf', type: 'application/pdf', base64: Buffer.from(bytes).toString('base64') };
    async function download(id, bearer, status) {
      const response = await fetch(base + '/attachments/' + id, {
        headers: bearer ? { Authorization: 'Bearer ' + bearer } : {}
      });
      assert.equal(response.status, status);
      if (status === 200) {
        assert.match(response.headers.get('cache-control'), /no-store/);
        assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
      }
    }
    const doc = { title: 'Demo', reference: 'Fixture', category: 'PREDATOR_MITE', expiresAt: '2035-01-01',
      status: 'PENDING', reviewNote: 'Fictional licence', upload };
    const review = { version: 0, status: 'PENDING', reviewNote: 'Fixture', authorisations: [doc] };
    const approval = { ...doc, status: 'APPROVED', upload: undefined };
    await request(path, 400, admin.token, 'PUT', { ...review, status: 'VERIFIED',
      authorisations: [{ ...approval, attachment: { id: new mongoose.Types.ObjectId() } }] });
    await request(path, 400, admin.token, 'PUT', { ...review, status: 'VERIFIED',
      authorisations: [{ ...approval, expiresAt: '2020-01-01', upload }] });
    const saved = await request(path, 200, admin.token, 'PUT', review);
    const original = saved.authorisations[0];
    await download(original.attachment.id, token, 404);
    await download(original.attachment.id, admin.token, 200);
    const retained = await request(path, 200, admin.token, 'PUT', {
      ...review, version: saved.__v, status: 'VERIFIED', authorisations: [{ ...original, status: 'APPROVED' }]
    });
    assert.equal(retained.authorisations[0].attachment.id, original.attachment.id);
    assert.equal(retained.status, 'VERIFIED');
    await request(path, 400, admin.token, 'PUT', { ...review, version: retained.__v,
      authorisations: [{ ...retained.authorisations[0], reference: 'New permit' }] });
    await request(path, 200, admin.token, 'PUT', {
      ...review, version: retained.__v, authorisations: [{ ...doc, _id: original._id }]
    });
    await download(original.attachment.id, admin.token, 404);

    await reviewTest.test('category requirements gate supplier verification and renewal', async () => {
      const { code } = await request('/admin/categories', 201, admin.token, 'POST', { name: 'Files ' + randomUUID().slice(0, 8) });
      const rules = '/admin/document-requirements/' + code;
      const policy = { version: -1, titles: ['Permit', 'Inspection'] };
      await request(rules, 403, token, 'PUT', policy);
      await request(rules, 400, admin.token, 'PUT', { version: -1, titles: ['Permit', ' permit '] });
      const savedRule = await request(rules, 200, admin.token, 'PUT', policy);
      await request(rules, 409, admin.token, 'PUT', policy);
      const company = await request('/admin/suppliers', 201, admin.token, 'POST', { name: 'Files ' + credentials[2].email });
      const endpoint = '/admin/suppliers/' + company._id;
      const permit = { ...doc, category: code, title: 'Permit', status: 'APPROVED' };
      const inspection = { ...permit, title: 'Inspection', reference: 'Second' };
      const submit = (expected, version, authorisations) => request(endpoint, expected, admin.token, 'PUT',
        { version, status: 'VERIFIED', reviewNote: 'Review', authorisations });
      await submit(400, 0, [permit]);
      await submit(400, 0, [permit, { ...inspection, expiresAt: '2020-01-01' }]);
      const approved = await submit(200, 0, [permit, inspection]);
      await request(rules, 200, admin.token, 'PUT', { version: savedRule.__v, titles: [...policy.titles, 'Renewal'] });
      const renewal = { ...permit, reference: 'Renewed' };
      await submit(400, approved.__v, [renewal, approved.authorisations[1]]);
      await submit(400, approved.__v, [renewal, approved.authorisations[1], { ...permit, title: 'Renewal', expiresAt: '2020-01-01' }]);
      await submit(200, approved.__v, [renewal, approved.authorisations[1], { ...permit, title: 'Renewal' }]);
    });

    await reviewTest.test('custom category, supplier eligibility and public product photo lifecycle', async () => {
      const name = 'Sticky traps ' + randomUUID().slice(0, 8);
      const resource = '/admin/categories';
      await request(resource, 403, token, 'POST', { name });
      const { code } = await request(resource, 201, admin.token, 'POST', { name });
      await request(resource, 409, admin.token, 'POST', { name: name.toUpperCase() });
      const registry = await request(resource, 200, admin.token);
      assert.equal(registry[code], name);
      const rename = resource + '/' + code;
      const label = 'Yellow cards ' + randomUUID().slice(0, 8);
      await request(rename, 403, token, 'PUT', { previous: name, name: label });
      const renamed = await request(rename, 200, admin.token, 'PUT', { previous: name, name: label });
      assert.equal(renamed.code, code);
      assert.equal((await request(resource, 200, admin.token))[code], label);
      await request(rename, 409, admin.token, 'PUT', { previous: name, name: 'Stale label' });
      await request(resource, 409, admin.token, 'POST', { name: label });
      const sharp = (await import('sharp')).default;
      const bytes = await sharp({ create: { width: 12, height: 8, channels: 3, background: 'yellow' } }).png().toBuffer();
      const photo = { name: 'trap.png', type: 'image/png', base64: bytes.toString('base64') };
      const input = { name: credentials[2].email, category: code, active: true, outputUnit: 'traps',
        targetPests: ['Fixture'], photoAlt: 'Yellow sticky trap' };
      await request('/admin/products', 400, admin.token, 'POST', { ...input, photo: upload });
      await request('/admin/products', 400, admin.token, 'POST', { ...input, category: 'NOT_REGISTERED' });
      const product = await request('/admin/products', 201, admin.token, 'POST', { ...input, photo });
      const edit = '/admin/products/' + product._id;
      const url = base + '/products/' + product._id + '/photos/';
      assert.ok(product.photo.id);
      assert.equal((await fetch(url + product.photo.id)).status, 404);
      await Offer.create({ product: product._id, supplier: supplier._id, price: 150, packLabel: 'Demo pack',
        unitsPerPack: 1, active: true, batches: [{ batchId: 'PHOTO', quantityAvailable: 5, expiresAt: new Date('2034-01-01') }] });
      const current = (await request('/admin/suppliers', 200, admin.token)).find(row => row._id === supplier._id);
      await request(path, 200, admin.token, 'PUT', { ...review, version: current.__v, status: 'VERIFIED',
        authorisations: [{ ...doc, category: code, status: 'APPROVED', upload }] });
      const catalogue = await request('/products?category=' + code, 200, null);
      assert.equal(catalogue[0].categoryName, label);
      assert.equal(catalogue[0].photo.alt, input.photoAlt);
      const image = await fetch(url + product.photo.id);
      assert.equal(image.status, 200);
      assert.equal(image.headers.get('content-type'), 'image/png');
      await image.arrayBuffer();
      const revised = await request(edit, 200, admin.token, 'PUT', { ...input, version: product.__v, photoAlt: 'Revised description' });
      assert.equal(revised.photo.id, product.photo.id);
      assert.equal(revised.photo.alt, 'Revised description');
      const galleryInput = { ...input, version: revised.__v, photos: [
        { upload: photo, alt: 'New cover' }, revised.photo
      ] };
      delete galleryInput.photoAlt;
      await request(edit, 400, admin.token, 'PUT', { ...galleryInput, photos: [revised.photo, revised.photo] });
      const album = await request(edit, 200, admin.token, 'PUT', galleryInput);
      assert.equal(album.additionalPhotos[0].id, revised.photo.id);
      assert.equal((await fetch(url + revised.photo.id)).status, 200);
      const ordered = await request(edit, 200, admin.token, 'PUT', { ...galleryInput, version: album.__v,
        photos: [revised.photo, album.photo] });
      assert.equal(ordered.photo.id, revised.photo.id);
      const single = await request(edit, 200, admin.token, 'PUT', { ...galleryInput, version: ordered.__v, photos: [ordered.photo] });
      assert.equal((await fetch(url + album.photo.id)).status, 404);
      const replacement = await request(edit, 200, admin.token, 'PUT', { ...input, version: single.__v, photo });
      assert.notEqual(product.photo.id, replacement.photo.id);
      assert.equal((await fetch(url + product.photo.id)).status, 404);
      const removed = await request(edit, 200, admin.token, 'PUT', { ...input, version: replacement.__v, removePhoto: true });
      assert.ok(!removed.photo);
      assert.equal((await fetch(url + replacement.photo.id)).status, 404);

      const close = rename + '/close';
      const retire = { action: 'retire', previous: label };
      await request(close, 403, token, 'POST', retire);
      await request(close, 400, admin.token, 'POST', retire);
      const destination = await request(resource, 201, admin.token, 'POST', { name: 'Cards ' + randomUUID().slice(0, 8) });
      const merge = { action: 'merge', previous: label, target: destination.code, destinationName: destination.name, count: 1 };
      assert.equal((await request(rename + '/usage', 200, admin.token)).count, 1);
      await request(close, 409, admin.token, 'POST', { ...merge, count: 0 });
      const snapshot = await Order.collection.insertOne({ owner: new mongoose.Types.ObjectId(created.user.id),
        checkoutKey: randomUUID(), splits: [{ items: [{ productId: product._id, category: code, name: input.name }] }] });
      try {
        const result = await request(close, 200, admin.token, 'POST', merge);
        assert.equal(result.moved, 1);
        assert.equal((await mongoose.models.Product.findById(product._id)).category, destination.code);
        assert.equal((await Order.collection.findOne({ _id: snapshot.insertedId })).splits[0].items[0].category, code);
        assert.equal(Object.hasOwn(await request(resource, 200, admin.token), code), false);
        assert.equal((await mongoose.models.Supplier.findById(supplier._id)).authorisations[0].category, code);
        assert.equal((await request('/products?category=' + destination.code, 200, null)).length, 0);
        await request(resource, 409, admin.token, 'POST', { name });
        const unused = await request(resource, 201, admin.token, 'POST', { name: 'Unused ' + randomUUID().slice(0, 8) });
        await request(resource + '/' + unused.code + '/close', 200, admin.token, 'POST', { action: 'retire', previous: unused.name });
        assert.equal(Object.hasOwn(await request(resource, 200, admin.token), unused.code), false);
      } finally {
        await Order.deleteOne({ _id: snapshot.insertedId });
      }
    });
    const itemId = new mongoose.Types.ObjectId();
    const order = await Order.collection.insertOne({
      owner: new mongoose.Types.ObjectId(created.user.id), checkoutKey: randomUUID(),
      splits: [{ _id: new mongoose.Types.ObjectId(), status: 'DELIVERED', deliveredAt: new Date(),
        items: [{ _id: itemId, category: 'PREDATOR_MITE', name: 'Fixture', quantity: 2, batchId: 'TEST' }] }]
    });
    const endpoint = '/orders/' + order.insertedId + '/incidents';
    const body = { itemId, type: 'DAMAGED_IN_TRANSIT', description: 'Fictional damaged container', upload };
    const fixture = { _id: order.insertedId, owner: created.user.id };
    await Order.updateOne(fixture, { $set: { 'splits.0.deliveredAt': new Date(Date.now() - 49 * 3600000) } });
    await request(endpoint, 409, token, 'POST', body);
    await Order.updateOne(fixture, { $set: { 'splits.0.deliveredAt': new Date() } });
    await request(endpoint, 400, token, 'POST', { ...body, upload: { ...upload, base64: 'AAAA' } });
    await request(endpoint, 400, token, 'POST', { ...body, condition: 'Cards torn' });
    await request(endpoint, 400, token, 'POST', { ...body, affectedPacks: 3 });
    const report = await request(endpoint, 201, token, 'POST', { ...body, condition: 'Seal broken', affectedPacks: 2 });
    assert.equal(report.condition, 'Seal broken');
    const history = await request(endpoint, 200, token);
    assert.equal(history[0].affectedPacks, 2);
    const queue = await request('/admin/incidents', 200, admin.token);
    assert.equal(queue.find(row => row._id === report._id)?.condition, 'Seal broken');
    await download(report.attachment.id, null, 401);
    await download(report.attachment.id, second.token, 404);
    await download(report.attachment.id, token, 200);
    await download(report.attachment.id, admin.token, 200);
  });
});
