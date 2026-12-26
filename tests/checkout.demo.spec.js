const { test, expect } = require('@playwright/test');
const { randomUUID, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const mongoose = require('mongoose');
const { parse } = require('dotenv');
const { readFileSync } = require('node:fs');

test('demo checkout requires a new review after a supplier price changes', async ({ page }) => {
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
  const { User, Cart, Address, Product, Offer, Order } = mongoose.models;
  const email = 'review-' + randomUUID() + '@example.invalid';
  const productId = new mongoose.Types.ObjectId();
  const offerId = new mongoose.Types.ObjectId();
  const name = 'Demo review ' + productId.toString().slice(-8);
  const api = app.listen(4199, '127.0.0.1');
  try {
    await once(api, 'listening');
    await mongoose.connect(uri.href, { dbName: 'bloomguard_demo', serverSelectionTimeoutMS: 9000 });
    expect(mongoose.connection.name).toBe('bloomguard_demo');
    const supplier = await mongoose.model('Supplier').findById('201'.padStart(24, '0'));
    expect(supplier.name).toContain('Canopy Supply');
    await Product.create({ _id: productId, name, category: 'PHEROMONE_TRAP', outputUnit: 'traps', active: true });
    await Offer.create({
      _id: offerId, product: productId, supplier: supplier._id, active: true,
      unitsPerPack: 5, packLabel: '5 traps per pack', price: 450,
      batches: [{ batchId: 'DEMO-' + offerId, expiresAt: new Date(Date.now() + 30 * 86400000), quantityAvailable: 12 }]
    });
    const button = name => page.getByRole('button', { name, exact: true });
    const fill = (label, value) => page.getByLabel(label, { exact: true }).fill(value);
    await page.goto('/');
    await button('My account').click();
    await button('Create an account').click();
    await fill('Name', 'Fictional Review Buyer');
    await fill('Email', email);
    await fill('Password', randomBytes(20).toString('hex'));
    await button('Register').click();
    await expect(button('My orders')).toBeVisible({ timeout: 15000 });
    const { _id: owner } = await User.findOne({ email });
    const add = button('Add ' + name + ' from ' + supplier.name);
    await add.click();
    await add.click();
    await button('Basket 2').click();
    await page.getByRole('button', { name: /Continue to checkout/ }).click();
    await button('Add address').click();
    for (const [label, value] of Object.entries({
      'Recipient name': 'Fictional Buyer', Phone: '0000000000', 'Street address': 'Demo Lane',
      City: 'Example City', State: 'Example State', 'PIN code': '560001'
    })) await fill(label, value);
    await button('Save address').click();
    const create = button('Create unpaid order');
    await expect(create).toBeEnabled();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('₹900.00');
    await expect(dialog).toContainText('Delivery (1 shipment)');
    await expect(dialog).toContainText('₹997.50');
    const address = await Address.findOne({ owner });
    await Offer.updateOne({ _id: offerId }, { $set: { price: 500 } });
    await create.click();
    await expect(dialog.getByRole('alert')).toContainText('prices changed');
    await expect(create).toBeDisabled();
    expect(await Order.countDocuments({ owner })).toBe(0);
    expect((await Cart.findOne({ owner })).items[0].quantity).toBe(2);
    await button('Refresh basket').click();
    await expect(dialog.getByRole('status')).toContainText('Order total changed from ₹997.50 to ₹1,102.50');
    await expect(dialog.getByRole('radio')).toBeChecked();
    expect(await Order.countDocuments({ owner })).toBe(0);
    await create.click();
    await expect(dialog.getByRole('article')).toContainText('PENDING PAYMENT');
    const orders = await Order.find({ owner });
    expect(orders).toHaveLength(1);
    expect(orders[0].subtotalPaise).toBe(100000);
    expect(orders[0].deliveryPaise).toBe(5000);
    expect(orders[0].taxPaise).toBe(5250);
    expect(orders[0].totalPaise).toBe(110250);
    await expect(dialog.getByRole('article')).toContainText('₹1,102.50');
    expect(orders[0].status).toBe('PENDING_PAYMENT');
    expect(orders[0].address.line1).toBe(address.line1);
    expect(orders[0].splits[0].items[0].unitPricePaise).toBe(50000);
    expect((await Cart.findOne({ owner })).items).toHaveLength(0);
    expect((await Offer.findById(offerId)).batches[0].quantityAvailable).toBe(12);
  } finally {
    api.close();
    try {
      if (mongoose.connection.name === 'bloomguard_demo' && mongoose.connection.readyState === 1) {
        const buyer = await User.findOne({ email });
        if (buyer) {
          for (const model of [Order, Cart, Address]) {
            await model.deleteMany({ owner: buyer._id });
            expect(await model.countDocuments({ owner: buyer._id })).toBe(0);
          }
          await User.deleteOne({ _id: buyer._id, email });
        }
        await Offer.deleteOne({ _id: offerId, product: productId });
        await Product.deleteOne({ _id: productId, name });
        expect(await Offer.exists({ _id: offerId })).toBeNull();
        expect(await Product.exists({ _id: productId })).toBeNull();
        expect(await User.exists({ email })).toBeNull();
      }
    } finally { await mongoose.disconnect(); }
  }
});
