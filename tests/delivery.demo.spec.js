const { test, expect } = require('@playwright/test');
const { randomUUID, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const mongoose = require('mongoose');
const { parse } = require('dotenv');
const { readFileSync } = require('node:fs');

test('fictional delivery across two suppliers and review of a customer report', async ({ page, browser }) => {
  const { allocateDemo } = await import('./demo-allocation.mjs');
  const settings = process.env.DEMO_MONGODB_URI ? {} : parse(readFileSync('server/.env'));
  const demo = process.env.DEMO_MONGODB_URI || settings.DEMO_MONGODB_URI;
  const uri = new URL(demo || settings.MONGODB_URI);
  if (demo && uri.pathname !== '/bloomguard_demo') throw Error('Use bloomguard_demo only.');
  uri.pathname = '/bloomguard_demo';
  process.env.MONGODB_URI = uri.href;
  process.env.VERCEL = '1';
  process.env.WEB_ORIGIN = 'http://127.0.0.1:3199';
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  const { app } = await import('../server/src/index.js');
  const { User, Order, Offer, Product, Supplier, Incident, AuditLog, Cart, Address } = mongoose.models;
  const key = 'fixture-' + randomUUID();
  const emails = [0, 1].map(i => key + '-' + i + '@example.invalid');
  const ids = () => new mongoose.Types.ObjectId();
  const suppliers = [ids(), ids()];
  const products = [ids(), ids()];
  const offers = [ids(), ids()];

  const admin = await browser.newPage({ baseURL: 'http://127.0.0.1:3199' });
  const api = app.listen(4199, '127.0.0.1');
  try {
    await once(api, 'listening');
    await mongoose.connect(uri.href, { dbName: 'bloomguard_demo', serverSelectionTimeoutMS: 9000 });
    expect(mongoose.connection.name).toBe('bloomguard_demo');

    const apiRoot = 'http://127.0.0.1:4199/api/v1';
    async function account(index, client) {
      const credentials = { email: emails[index], password: randomBytes(24).toString('hex') };
      const register = await client.request.post(apiRoot + '/auth/register', {
        data: { ...credentials, name: 'Fictional Delivery Tester' }
      });
      expect(register.status()).toBe(201);
      const { user } = (await register.json()).data;
      if (index === 1) await User.updateOne({ _id: user.id, email: credentials.email }, { $set: { role: 'ADMIN' } });
      const login = await client.request.post(apiRoot + '/auth/login', { data: credentials });
      expect(login.status()).toBe(200);
      const { token } = (await login.json()).data;
      await client.addInitScript(value => localStorage.setItem('nectar-token', value), token);
      return { id: user.id, headers: { Authorization: 'Bearer ' + token } };
    }
    const buyer = await account(0, page);
    const reviewer = await account(1, admin);
    const days = n => new Date(Date.now() + 86400000 * n);
    const category = 'PHEROMONE_TRAP';
    const splits = [];
    for (const i of [0, 1]) {
      const name = key + '-' + i;
      await Supplier.create({ _id: suppliers[i], name, nameKey: name, status: 'VERIFIED',
        authorisations: [{ category, status: 'APPROVED', expiresAt: days(90) }] });
      await Product.create({ _id: products[i], name, category, outputUnit: 'traps', active: true });
      await Offer.create({ _id: offers[i], supplier: suppliers[i], product: products[i],
        price: 100, packLabel: 'Demo pack', unitsPerPack: 1, active: true, minShelfLifeDays: 5,
        batches: [
          { batchId: 'expired', expiresAt: days(-1), quantityAvailable: 10 },
          { batchId: 'short', expiresAt: days(2), quantityAvailable: 10 },
          { batchId: 'later', expiresAt: days(50), quantityAvailable: i ? 0 : 5 },
          { batchId: 'demo-' + i, expiresAt: days(20), quantityAvailable: i ? 1 : 4 }
        ] });
      splits.push({ supplierId: suppliers[i], supplier: name, status: 'CONFIRMED', subtotalPaise: 20000,
        items: [{ offerId: offers[i], productId: products[i], name, category, quantity: 2,
          packLabel: 'Demo pack', unitsPerPack: 1, unitPricePaise: 10000, totalPaise: 20000 }] });
    }
    const snapshot = { owner: buyer.id, subtotalPaise: 40000,
      address: { name: 'Fictional Buyer', phone: '0000000000', line1: 'Test Lane',
        city: 'Example City', state: 'Demo State', postalCode: '560001' } };
    const pending = await Order.create({ ...snapshot, checkoutKey: key + '-pending',
      splits: splits.map(split => ({ ...split, status: 'PENDING_PAYMENT' })) });
    const fixture = { owner: buyer.id, offers: offers.map(String), key };
    await expect(allocateDemo({ ...fixture, key: pending.checkoutKey, orderId: pending.id })).rejects.toThrow('Confirmed fixture');
    const blocked = await admin.request.put(apiRoot + '/admin/orders/' + pending.id + '/splits/' + pending.splits[0].id,
      { headers: reviewer.headers, data: { version: 0, status: 'PACKED' } });
    expect(blocked.status()).toBe(409);
    expect((await Order.findById(pending.id)).status).toBe('PENDING_PAYMENT');

    // A separate fictional fixture starts confirmed. No checkout or payment status is overwritten.
    const order = await Order.create({ ...snapshot, checkoutKey: key, status: 'CONFIRMED', splits });
    const allocate = () => allocateDemo({ ...fixture, orderId: order.id });
    const stock = async id => (await Offer.findById(id)).batches.map(batch => batch.quantityAvailable);
    await expect(allocate()).rejects.toThrow('No eligible batch');
    expect(await stock(offers[0])).toEqual([10, 10, 5, 4]);
    expect((await Order.findById(order.id)).splits[0].items[0].batchId).toBeFalsy();
    await Offer.updateOne({ _id: offers[1] }, { $set: { 'batches.3.quantityAvailable': 3 } });
    await Promise.all([allocate(), allocate()]);
    const allocated = await allocate();
    expect(allocated.splits.map(split => split.items[0].batchId)).toEqual(['demo-0', 'demo-1']);
    expect(await stock(offers[0])).toEqual([10, 10, 5, 2]);
    expect(await stock(offers[1])).toEqual([10, 10, 0, 1]);

    await admin.goto('/admin/orders');
    const card = admin.getByRole('article').filter({ hasText: 'Order ' + order.id });
    async function advance(i, status) {
      const form = card.locator('form').filter({ hasText: splits[i].supplier });
      if (status === 'SHIPPED') {
        await form.locator('[name=carrier]').fill('Fictional courier');
        await form.locator('[name=trackingNumber]').fill('TEST-' + i);
      }
      await form.getByRole('button', { name: 'Mark ' + status }).click();
      await expect(card.getByRole('heading', { name: splits[i].supplier + ' · ' + status, exact: true })).toBeVisible();
    }
    const history = async () => {
      await page.goto('/');
      await page.getByRole('button', { name: 'My orders', exact: true }).click();
    };
    for (const i of [0, 1]) {
      await advance(i, 'PACKED');
      await advance(i, 'SHIPPED');
      await history();
      await expect(page.getByText('Carrier: Fictional courier · Tracking: TEST-' + i, { exact: true })).toBeVisible();
      if (!i) {
        await expect(page.locator('textarea[name=description]')).toHaveCount(0);
        await expect(card).toContainText('PARTIALLY_SHIPPED');
      }
      await advance(i, 'DELIVERED');
      if (!i) {
        await history();
        await expect(page.getByText(/Report by/)).toBeVisible();
        await expect(page.getByText('1 of 2 shipments delivered')).toBeVisible();
        await expect(page.getByRole('combobox', { name: 'Delivered item' }).locator('option')).toHaveCount(1);
      }
    }
    await expect(card.getByText(/^DELIVERED ·/)).toBeVisible();
    await history();
    const items = page.getByRole('combobox', { name: 'Delivered item' });
    await expect(page.getByText('2 of 2 shipments delivered')).toBeVisible();
    await items.selectOption({ index: 1 });
    await page.locator('[name=condition]').selectOption({ index: 1 });
    await page.locator('[name=affectedPacks]').fill('1');
    await page.locator('textarea[name=description]').fill(key);
    await page.getByRole('button', { name: 'Submit quality report' }).click();
    await expect(page.getByText(key, { exact: true })).toBeVisible();
    await expect(items.locator('option')).toHaveCount(1);
    await expect(items.locator('option')).toContainText(['demo-0']);
    await admin.getByRole('button', { name: 'Refresh reports', exact: true }).click();
    const report = admin.getByRole('article').filter({ has: admin.getByText(key, { exact: true }) });
    await expect(report).toContainText('Batch demo-1');
    await expect(report).toContainText('Affected packs: 1');
    await report.locator('[name=resolution]').fill('Checking delivery details');
    await report.getByRole('button', { name: 'Save review' }).click();
    await expect(report).toContainText('UNDER_REVIEW');
    await history();
    await expect(page.getByText(/Review: Checking delivery details/)).toBeVisible();
    await report.locator('[name=status]').selectOption('RESOLVED');
    await report.locator('[name=resolution]').fill('Test review complete');
    await report.getByRole('button', { name: 'Save review' }).click();
    await expect(report).toContainText('RESOLVED');
    await history();
    await expect(page.getByText(/Review: Test review complete/)).toBeVisible();
    await expect(page.getByText(/No replacement order has been created/)).toBeVisible();
  } finally {
    api.close();
    try {
      if (mongoose.connection.name === 'bloomguard_demo' && mongoose.connection.readyState === 1) {
        const owner = { $in: await User.find({ email: { $in: emails } }).distinct('_id') };
        await AuditLog.deleteMany({ actor: owner });
        for (const model of [Incident, Order, Address, Cart]) {
          await model.deleteMany({ owner });
          expect(await model.countDocuments({ owner })).toBe(0);
        }
        await Offer.deleteMany({ _id: { $in: offers } });
        await Product.deleteMany({ _id: { $in: products } });
        await Supplier.deleteMany({ _id: { $in: suppliers } });
        await User.deleteMany({ _id: owner, email: { $in: emails } });
        for (const [model, list] of [[Offer, offers], [Product, products], [Supplier, suppliers], [User, owner.$in]]) {
          expect(await model.countDocuments({ _id: { $in: list } })).toBe(0);
        }
      }
    } finally { await admin.close(); await mongoose.disconnect(); }
  }
});
