// An isolated replica set and a process-local Razorpay double. No real credentials or remote writes.
import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';
import mongoose from 'mongoose';
import { onNewServer } from './recovery.mjs';
import { withApi, seed } from '../server/src/recovery-fixtures.mjs';

const key = randomUUID(), hook = randomUUID();
const sign = (body, secret) => createHmac('sha256', secret).update(body).digest('hex');
const local = globalThis.fetch;
const payments = new Map();
let refunds = 0;
let origin;
globalThis.fetch = async (url, init) => {
  const parsed = new URL(url);
  if (parsed.hostname === '127.0.0.1') {
    origin = parsed.origin;
    return local(url, init);
  }
  assert.equal(parsed.origin, 'https://api.razorpay.com');
  const path = parsed.pathname.slice(4);
  const body = init.body && JSON.parse(init.body);
  if (path === 'orders') {
    const id = 'order_' + body.receipt;
    payments.set(id, { id: 'pay_' + body.receipt, order_id: id, amount: body.amount, currency: body.currency,
      status: 'captured', captured: true, amount_refunded: 0 });
    return Response.json({ ...body, id, status: 'created' });
  }
  const entity = [...payments.values()].find(p => path === 'payments/' + p.id ||
    path === 'payments/' + p.id + '/refund' || path === 'orders/' + p.order_id + '/payments');
  assert.ok(entity);
  if (path.endsWith('/refund')) {
    assert.equal(init.headers['X-Refund-Idempotency'], 'full-' + entity.order_id.slice(6));
    refunds++;
    entity.amount_refunded = body.amount;
    entity.status = 'refunded';
    return Response.json({ id: 'rfnd_DEMO', amount: body.amount, currency: 'INR', payment_id: entity.id, status: 'processed' });
  }
  return Response.json(path.startsWith('orders/') ? { items: [entity] } : entity);
};
async function webhook(entity, status = 204, valid = true) {
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity } } }, null, 2);
  const result = await local(origin + '/api/v1/payments/razorpay/webhook', {
    method: 'POST', headers: { 'Content-Type': 'application/json',
      'X-Razorpay-Signature': sign(body, valid ? hook : 'invalid') }, body
  });
  assert.equal(result.status, status, 'webhook ' + result.status);
}

await onNewServer(async (_db, uri) => {
  Object.assign(process.env, { VERCEL: '1', JWT_SECRET: randomUUID() + randomUUID(), MONGODB_URI: uri,
    DOTENV_CONFIG_PATH: 'no-payment-env-file', RAZORPAY_MODE: 'off', RAZORPAY_KEY_ID: 'rzp_test_fixture',
    RAZORPAY_KEY_SECRET: key, RAZORPAY_WEBHOOK_SECRET: hook });
  const { app } = await import('../server/src/index.js');
  await mongoose.connect(uri);
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  await withApi(app, async request => {
    let token, admin;
    const saved = await seed(async (...args) => {
      const result = await request(...args);
      if (args[0] === '/auth/register') token ||= result.token;
      if (args[0] === '/auth/login') admin = result.token;
      return result;
    }, mongoose.models);
    const { Offer, Order } = mongoose.models;
    const stock = async () => (await Offer.findById(saved.offerId)).batches[0].quantityAvailable;
    const path = '/orders/' + saved.order._id + '/payment';
    const post = (path, code = 200, data = {}, auth = token) => request(path, code, auth, 'POST', data);
    await post(path, 503);
    process.env.RAZORPAY_KEY_ID = 'rzp_live_fixture';
    process.env.RAZORPAY_MODE = 'test';
    await post(path, 503);
    process.env.RAZORPAY_KEY_ID = 'rzp_test_fixture';

    const checkout = await post(path, 200, { amount: 1 });
    assert.equal(checkout.amount, saved.order.totalPaise);

    const payment = payments.get(checkout.order_id);
    payment.status = 'created';
    payment.captured = false;
    assert.deepEqual(await post(path), checkout);
    const another = await request('/auth/register', 201, null, 'POST', {
      name: 'Other customer', email: 'other@example.invalid', password: randomUUID()
    });
    await post(path, 404, {}, another.token);
    await post(path, 403, {}, admin);
    const callback = { razorpay_order_id: checkout.order_id, razorpay_payment_id: payment.id,
      razorpay_signature: sign(checkout.order_id + '|' + payment.id, key) };
    await post(path + '/verify', 400, { ...callback, razorpay_signature: '0'.repeat(64) });
    await webhook(payment, 400, false);
    payment.status = 'captured';
    payment.captured = true;
    payment.currency = 'USD';
    await webhook(payment, 409);
    payment.currency = 'INR';
    payment.amount++;
    await webhook(payment, 409);
    payment.amount--;
    payment.status = 'failed';
    payment.captured = false;
    assert.equal((await post(path + '/sync')).payment.state, 'FAILED');
    assert.equal(await stock(), 5);
    payment.status = 'captured';
    payment.captured = true;
    await Promise.all([post(path + '/verify', 200, callback), webhook(payment)]);
    await webhook(payment);
    const paid = await request('/orders/' + saved.order._id, 200, token);
    assert.equal(paid.status, 'CONFIRMED');
    assert.equal(paid.splits[0].items[0].batchId, 'DEMO');
    assert.equal(await stock(), 3);
    await post('/admin' + path + '/refund', 403, { reason: 'Fixture' });
    const refund = await post('/admin' + path + '/refund', 200, { reason: 'Fixture' }, admin);
    assert.equal(refund.payment.state, 'REFUNDED');
    await post('/admin' + path + '/refund', 200, { reason: 'Fixture' }, admin);
    await webhook(payment);
    assert.equal(refunds, 1);
    assert.equal(await stock(), 5);
    const clone = await Order.create({ owner: saved.order.owner, checkoutKey: randomUUID(),
      splits: saved.order.splits, totalPaise: saved.order.totalPaise });
    const late = '/orders/' + clone.id;
    const second = await post(late + '/payment');
    await post(late + '/cancel', 200, { reason: 'Cancelled during test' });
    await webhook(payments.get(second.order_id));
    assert.equal((await Order.findById(clone.id)).payment.state, 'REFUND_REQUIRED');
    assert.equal(await stock(), 5);
    const shortage = await Order.create({ owner: saved.order.owner, checkoutKey: randomUUID(),
      splits: saved.order.splits, totalPaise: saved.order.totalPaise });
    const insufficient = await post('/orders/' + shortage.id + '/payment');
    await Offer.updateOne({ _id: saved.offerId }, { $set: { 'batches.0.quantityAvailable': 0 } });
    await webhook(payments.get(insufficient.order_id));
    assert.equal((await Order.findById(shortage.id)).payment.state, 'REFUND_REQUIRED');
    assert.equal(await stock(), 0);
    console.log('PASS checkout, signatures, failed attempt, concurrent capture, replay, allocation, refund and late capture');
  });
});
