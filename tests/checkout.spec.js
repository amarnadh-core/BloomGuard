const { test, expect } = require('@playwright/test');

// Each browser context gets its own fictional supplier offers and basket.
async function mockShop(page, { payments = false, extra = [], changedPrice = false, refreshFailure = false, shortage = false } = {}) {
  const offers = [
    { _id: 'a', supplier: 'Meadow', price: 450, unitsPerPack: 5 },
    { _id: 'b', supplier: 'Canopy', price: 790, unitsPerPack: 10 }
  ].map(offer => ({
    ...offer, supplierId: offer._id, availablePacks: 60, minOrderQuantity: 1,
    packLabel: `${offer.unitsPerPack} traps per pack`
  }));
  const product = {
    _id: 'kit', name: 'Demo Kit', targetPests: ['Demo pest'],
    category: 'PHEROMONE_TRAP', outputUnit: 'traps', offers
  };
  const session = { token: 'fictional-session', user: { name: 'Test Buyer', role: 'CUSTOMER' } };
  const basket = new Map();
  const orders = [];
  const addresses = [];
  const submissions = [];

  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== 'http://127.0.0.1:3199') return route.abort();
    if (!url.pathname.startsWith('/api/v1/')) return route.continue();
    const path = url.pathname.slice('/api/v1'.length);
    const send = data => route.fulfill({ json: { data } });
    if (path === '/products') return send([product, ...extra.map(row => ({ ...product, ...row }))]);
    if (path === '/advisory/reference') return send([]);
    if (path === '/auth/login') return send(session);
    if (req.headers().authorization !== 'Bearer ' + session.token) return route.fulfill({ status: 401, json: {} });
    if (path === '/auth/me') return send({ user: session.user });
    if (path === '/cart') {
      if (refreshFailure && submissions.length) {
        refreshFailure = false;
        return route.fulfill({ status: 503, json: { error: { message: 'Basket temporarily unavailable.' } } });
      }
      return send([...basket.values()]);
    }
    if (path.startsWith('/cart/items/') && req.method() === 'PUT') {
      const offer = offers.find(item => item._id === path.split('/').pop());
      const item = { ...offer, name: product.name, quantity: req.postDataJSON().quantity };
      basket.set(offer._id, item);
      return send(item);
    }
    if (path === '/addresses' && req.method() === 'POST') {
      addresses.push({ ...req.postDataJSON(), _id: 'fictional-address' });
      return send(addresses[0]);
    }
    if (path === '/addresses') return send(addresses);
    if (path === '/orders' && req.method() === 'POST') {
      submissions.push({ ...req.postDataJSON(), key: req.headers()['idempotency-key'] });
      if (shortage) {
        basket.get('a').availablePacks = 1;
        return route.fulfill({ status: 409, json: { error: { message: 'Insufficient stock.' } } });
      }
      if (changedPrice && submissions.length === 1) {
        basket.get('a').price = 500;
        return route.fulfill({ status: 409, json: { error: { message: 'Prices changed. Review your basket again.' } } });
      }
      const splits = [...basket.values()].map(item => ({
        _id: item._id, supplier: item.supplier, status: 'PENDING_PAYMENT',
        items: [{ ...item, totalPaise: item.quantity * item.price * 100 }],
        deliveryPaise: 5000, taxPaise: (item.quantity * item.price + 50) * 5,
        totalPaise: (item.quantity * item.price + 50) * 105,
        subtotalPaise: item.quantity * item.price * 100
      }));
      orders.push({ _id: 'test-order', createdAt: new Date().toISOString(), address: addresses[0],
        status: 'PENDING_PAYMENT', splits, deliveryPaise: 10000, deliveryTaxPaise: 500, taxPercent: 5,
        taxPaise: splits.reduce((sum, split) => sum + split.taxPaise, 0), totalPaise: splits.reduce((sum, split) => sum + split.totalPaise, 0),
        subtotalPaise: splits.reduce((sum, split) => sum + split.subtotalPaise, 0) });
      basket.clear();
      return send(orders[0]);
    }
    if (payments && path === '/orders') return route.fulfill({ json: { paymentsEnabled: true, data: orders } });
    if (payments && path === '/orders/test-order/payment') {
      return send({ key: 'rzp_test_demo', order_id: 'order_demo', receipt: 'test-order', amount: orders[0].totalPaise, currency: 'INR' });
    }
    if (payments && path === '/orders/test-order/payment/verify') {
      expect(req.postDataJSON().razorpay_payment_id).toBe('pay_demo');
      orders[0].status = 'CONFIRMED';
      orders[0].payment = { state: 'CAPTURED', gatewayOrderId: 'order_demo', paymentId: 'pay_demo', amount: orders[0].totalPaise };
      orders[0].splits.forEach(split => { split.status = 'CONFIRMED'; });
      return send(orders[0]);
    }
    if (payments && path === '/orders/test-order/payment/sync') return send(orders[0]);
    if (path === '/orders' && orders.length) {
      const prior = { ...orders[0], _id: 'historic', deliveryPaise: undefined, taxPaise: undefined, totalPaise: undefined,
        splits: orders[0].splits.map(split => ({ ...split, deliveryPaise: undefined, taxPaise: undefined, totalPaise: undefined })) };
      return send([...orders, prior]);
    }
    if (path === '/orders') return send(orders);
    if (path === '/orders/test-order/incidents' || path === '/orders/historic/incidents') return send([]);
    return route.fulfill({ status: 404, json: { error: { message: 'Unexpected test request' } } });
  });
  return submissions;
}

test('a newly listed category filters the shop and the card displays the product photo', async ({ page }) => {
  const sharp = require('sharp');
  const image = await sharp({ create: { width: 40, height: 25, channels: 3, background: 'yellow' } }).png().toBuffer();
  await mockShop(page, { extra: [{ _id: 'sticky', name: 'Yellow card', category: 'STICKY_TRAPS',
    categoryName: 'Sticky traps', photo: { id: 'card', alt: 'Yellow card on a stake' } }] });
  await page.route('**/api/v1/products/sticky/photos/card', route => route.fulfill({ contentType: 'image/png', body: image }));
  await page.goto('/');
  const tab = page.getByRole('button', { name: /Sticky traps/ });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: 'View Demo Kit', exact: true })).toHaveCount(0);
  const photo = page.getByAltText('Yellow card on a stake');
  await photo.scrollIntoViewIfNeeded();
  await expect.poll(() => photo.evaluate(img => img.naturalWidth)).toBe(40);
});

async function openReview(page, payments = false) {
  const button = name => page.getByRole('button', { name, exact: true });
  await page.goto('/');
  await button('My account').click();
  await page.getByLabel('Email', { exact: true }).fill('buyer@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('fictional-test-only');
  await button('Sign in').click();
  await expect(button('My orders')).toBeVisible();
  const add = button('Add Demo Kit from Meadow');
  await add.click();
  await add.click();
  await page.getByRole('combobox', { name: 'Supplier offer' }).selectOption('b');
  await button('Add Demo Kit from Canopy').click();
  await button('Basket 3').click();
  await expect(page.getByRole('heading', { name: '2 line items' })).toBeVisible();
  await page.getByRole('button', { name: /Continue to checkout/ }).click();
  const create = button(payments ? 'Save order and review payment' : 'Create unpaid order');
  await expect(create).toBeDisabled();
  await button('Add address').click();
  const address = {
    'Recipient name': 'Test Buyer', Phone: '0000000000', 'Street address': 'Demo Lane',
    'Address line 2 (optional)': 'Test Unit B', City: 'Test City', State: 'Test State', 'PIN code': '123'
  };
  for (const [label, value] of Object.entries(address)) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await button('Save address').click();
  await expect(create).toBeDisabled();
  await page.getByLabel('PIN code').fill('560001');
  await button('Save address').click();
  await expect(create).toBeEnabled();
  const dialog = page.getByRole('dialog');
  for (const amount of ['₹900.00', '₹790.00', '₹1,690.00', '₹997.50', '₹882.00', '₹89.50', '₹100.00', '₹1,879.50']) await expect(dialog).toContainText(amount);
  return { create, dialog };
}

test('Razorpay history explains refund steps and cancelled unpaid orders', async ({ page }) => {
  await mockShop(page, { payments: true });
  const base = { status: 'CANCELLED', splits: [], createdAt: new Date().toISOString(), totalPaise: 31395,
    subtotalPaise: 24900, deliveryPaise: 5000, deliveryTaxPaise: 250, taxPaise: 1495, taxPercent: 5 };
  const at = base.createdAt;
  await page.route('**/api/v1/orders', route => route.fulfill({ json: { paymentsEnabled: true, data: [
    { ...base, _id: 'dismissed', payment: { state: 'OPEN', gatewayOrderId: 'order_closed' } },
    { ...base, _id: 'returned', payment: { state: 'REFUNDED', paymentId: 'pay_example', amount: 31395,
      refundId: 'rfnd_test', refunded: 31395, history: [
        { state: 'REFUND_PENDING', source: 'ADMIN', at }, { state: 'REFUND_PENDING', source: 'RAZORPAY', at },
        { state: 'REFUNDED', source: 'WEBHOOK', at }
      ] } }
  ] } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'My account', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('buyer@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('fictional-test-only');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'My orders', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Order cancelled. No payment confirmed.');
  await expect(dialog).not.toContainText('Payment pending');
  await expect(dialog.getByRole('button', { name: /with Razorpay/ })).toHaveCount(0);
  await dialog.getByText('Payment history').click();
  await expect(dialog.getByText(/Refund requested/)).toBeVisible();
  await expect(dialog.getByText(/Razorpay accepted the refund request/)).toBeVisible();
  await expect(dialog).toContainText('Refunded ₹313.95');
});

test('Razorpay dismissal and retry reuse one saved order and restore the dialog', async ({ page }) => {
  const submissions = await mockShop(page, { payments: true });
  await page.route('https://checkout.razorpay.com/v1/checkout.js', route => route.fulfill({
    contentType: 'application/javascript', body: `
      window.Razorpay = class {
        constructor(options) { this.options = options; }
        on() {}
        open() {
          if (document.querySelector('dialog[open]')) throw Error('Checkout is covered');
          if (this.options.amount !== 187950) throw Error('Unexpected amount');
          if (!window.dismissed) { window.dismissed = true; this.options.modal.ondismiss(); }
          else this.options.handler({ razorpay_order_id: this.options.order_id, razorpay_payment_id: 'pay_demo', razorpay_signature: 'fictional' });
        }
      };`
  }));
  const { create, dialog } = await openReview(page, true);
  await create.click();
  const pay = dialog.getByRole('button', { name: /with Razorpay/ });
  await pay.click();
  await expect(dialog).toContainText('Checkout closed');
  await pay.click();
  await expect(dialog).toContainText('Payment received');
  await expect(pay).toHaveCount(0);
  expect(submissions).toHaveLength(1);
});

test('signed-in customer reviews two suppliers and creates one unpaid order', async ({ page }) => {
  const submissions = await mockShop(page);
  const { create, dialog } = await openReview(page);
  await create.click();
  await expect(dialog.getByRole('article').first()).toContainText('PENDING PAYMENT');
  expect(submissions).toHaveLength(1);
  expect(submissions[0].deliveryPaise).toBe(10000);
  expect(submissions[0].taxPaise).toBe(8950);
  expect(submissions[0].key).toBeTruthy();
  expect(submissions[0].addressId).toBe('fictional-address');
  expect(submissions[0].review).toEqual(expect.arrayContaining([
    { offerId: 'a', supplierId: 'a', quantity: 2, unitPricePaise: 45000, packLabel: '5 traps per pack' },
    { offerId: 'b', supplierId: 'b', quantity: 1, unitPricePaise: 79000, packLabel: '10 traps per pack' }
  ]));
  await page.reload();
  await page.getByRole('button', { name: 'My orders' }).click();
  await expect(page.getByRole('button', { name: 'Basket 0' })).toBeVisible();
  const legacy = dialog.getByRole('article').filter({ hasText: 'Order historic' });
  await expect(legacy).toContainText('Delivery fee was not recorded');
  await expect(legacy).not.toContainText('₹1,879.50');
  const history = dialog.getByRole('article').filter({ hasText: 'Order test-order' });
  await expect(history).toHaveCount(1);
  await expect(history).toContainText('Test Unit B');
  await expect(history).toContainText('5 traps per pack × 2');
  await expect(history).toContainText('10 traps per pack × 1');
  await expect(history).toContainText('₹1,690.00');
  await expect(history).toContainText('Delivery (2 shipments)');
  await expect(history).toContainText('₹1,879.50');
});

test('a price conflict keeps checkout open and the basket intact', async ({ page }) => {
  const submissions = await mockShop(page, { changedPrice: true });
  const { create, dialog } = await openReview(page);
  await create.click();
  await expect(dialog.getByRole('alert')).toContainText('Prices changed');
  await expect(dialog.getByRole('article')).toHaveCount(0);
  expect(submissions).toHaveLength(1);
  await expect(create).toBeDisabled();
  await dialog.getByRole('button', { name: 'Refresh basket' }).click();
  await expect(dialog).toContainText('₹1,879.50');
  await expect(dialog).toContainText('₹1,984.50');
  await expect(dialog.getByRole('radio')).toBeChecked();
  expect(submissions).toHaveLength(1);
  await create.click();
  await expect(dialog.getByRole('article').first()).toContainText('₹1,984.50');
  expect(submissions).toHaveLength(2);
  expect(submissions[1].review.find(line => line.offerId === 'a').unitPricePaise).toBe(50000);
  expect(submissions[1].addressId).toBe(submissions[0].addressId);
});

test('a failed refresh can be retried without resubmitting the order', async ({ page }) => {
  const submissions = await mockShop(page, { changedPrice: true, refreshFailure: true });
  const { create, dialog } = await openReview(page);
  await create.click();
  const retry = dialog.getByRole('button', { name: 'Refresh basket' });
  await retry.click();
  await expect(dialog.getByRole('alert')).toContainText('temporarily unavailable');
  await expect(create).toBeDisabled();
  await retry.click();
  await expect(dialog.getByRole('status')).toContainText('₹1,879.50');
  await expect(create).toBeEnabled();
  expect(submissions).toHaveLength(1);
});

test('a refresh with insufficient stock keeps checkout blocked', async ({ page }) => {
  const submissions = await mockShop(page, { shortage: true });
  const { create, dialog } = await openReview(page);
  await create.click();
  await dialog.getByRole('button', { name: 'Refresh basket' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Review your basket');
  await expect(create).toBeDisabled();
  expect(submissions).toHaveLength(1);
});
