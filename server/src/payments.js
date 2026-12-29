import mongoose from 'mongoose';
import { configured, gatewayId, razorpay, verifySignature } from './razorpay.js';
import { allocate, restoreAllocation } from './payment-stock.js';
import { fail, route } from './offers.js';

export { configured };
export const paymentSchema = new mongoose.Schema({
  gatewayOrderId: String, paymentId: String, refundId: String,
  state: { type: String, enum: ['OPEN', 'FAILED', 'AUTHORIZED', 'CAPTURED', 'REFUND_REQUIRED',
    'REFUND_PENDING', 'REFUNDED', 'REFUND_FAILED', 'REVIEW'] },
  amount: Number, refunded: Number, paidAt: Date, refundedAt: Date,
  reason: String, stockReview: Boolean, refundRequestedAt: Date,
  history: [{ _id: false, state: String, at: Date, source: String, actor: mongoose.Schema.Types.ObjectId }]
}, { _id: false });

function enabled() {
  if (!configured()) throw fail(503, 'Test payments are disabled.');
}
function checkAmount(order, entity) {
  if (order.currency !== 'INR' || !Number.isSafeInteger(order.totalPaise) || order.totalPaise < 100 ||
      entity.currency !== 'INR' || entity.amount !== order.totalPaise) {
    throw fail(409, 'Payment amount or currency does not match the saved order.');
  }
}
function record(order, state, source, actor) {
  order.payment.state = state;
  order.payment.history.push({ state, at: new Date(), source, actor });
}
async function owned(req) {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw fail(400, 'Invalid order ID.');
  const query = { _id: req.params.id };
  if (req.auth.role !== 'ADMIN') query.owner = req.auth.sub;
  const order = await mongoose.model('Order').findOne(query);
  if (!order) throw fail(404, 'Order not found.');
  return order;
}
function pending(order) {
  return order.status === 'PENDING_PAYMENT' && order.splits.length &&
    order.splits.every(split => split.status === 'PENDING_PAYMENT') && !order.payment?.paymentId;
}
async function start(order) {
  enabled();
  if (!pending(order)) throw fail(409, 'Only pending unpaid orders are payable.');

  checkAmount(order, { currency: 'INR', amount: order.totalPaise });
  await allocate(order);

  if (order.payment?.gatewayOrderId) {
    const latest = await reconcile(order, 'CUSTOMER', order.owner);
    if (!pending(latest) || latest.payment.state === 'AUTHORIZED') {
      throw fail(409, 'Payment has already been attempted. Check the refreshed status.');
    }
    return checkoutData(latest);
  }
  return createGatewayOrder(order);
}

async function createGatewayOrder(order) {
  const receipt = String(order._id);
  const remote = await razorpay('orders', { amount: order.totalPaise, currency: 'INR', receipt, partial_payment: false });
  checkAmount(order, remote);
  if (remote.receipt !== receipt || remote.status !== 'created') throw fail(502, 'Unexpected gateway order.');
  order.payment = { gatewayOrderId: gatewayId(remote.id, 'order'), amount: order.totalPaise };
  record(order, 'OPEN', 'CHECKOUT', order.owner);
  // Only a persisted reference may reach Checkout. Concurrent requests cannot replace it.
  const saved = await order.constructor.findOneAndUpdate({
    _id: order._id, owner: order.owner, status: 'PENDING_PAYMENT', __v: order.__v,
    'payment.gatewayOrderId': { $exists: false }
  }, { $set: { payment: order.payment.toObject() }, $inc: { __v: 1 } }, { returnDocument: 'after' });
  order = saved || await order.constructor.findById(order._id);
  if (!order || !pending(order) || !order.payment?.gatewayOrderId) throw fail(409, 'Reload your orders before paying.');
  return checkoutData(order);
}
function checkoutData(order) {
  return { key: process.env.RAZORPAY_KEY_ID, amount: order.totalPaise, currency: 'INR',
    order_id: order.payment.gatewayOrderId, receipt: String(order._id) };
}

function cancel(order, reason) {
  if (order.status === 'CANCELLED') return;
  order.status = 'CANCELLED';
  order.cancelledAt = new Date();
  order.cancellationReason = reason;
  for (const split of order.splits) split.status = 'CANCELLED';
}

// Both browser verification and signed notifications converge here. No provider calls inside a retried transaction.
export async function applyPayment(entity, source, actor) {
  const gatewayOrderId = gatewayId(entity?.order_id, 'order');
  const id = gatewayId(entity.id, 'pay');
  return mongoose.connection.transaction(async session => {
    const order = await mongoose.model('Order').findOne({ 'payment.gatewayOrderId': gatewayOrderId }).session(session);
    if (!order) throw fail(404, 'Payment order not found.');
    const payment = order.payment;
    checkAmount(order, entity);
    if (payment.paymentId && payment.paymentId !== id) throw fail(409, 'Different payment already recorded.');
    const refunded = entity.amount_refunded ?? 0;
    if (!Number.isSafeInteger(refunded) || refunded < 0 || refunded > order.totalPaise) throw fail(409, 'Invalid refund amount.');
    if (payment.state === 'REFUNDED') return order;
    if (refunded || entity.status === 'refunded') {
      if (refunded < (payment.refunded || 0)) return order;
      const full = refunded === order.totalPaise && entity.status === 'refunded';
      const state = full ? 'REFUNDED' : 'REVIEW';
      if (payment.state === state && payment.refunded === refunded) return order;
      payment.paymentId = id;
      payment.refunded = refunded;
      if (full) {
        payment.refundedAt = new Date();
        if (order.status === 'CONFIRMED' && order.splits.every(s => s.status === 'CONFIRMED')) {
          payment.stockReview = await restoreAllocation(order, session);
        }
        if (['CONFIRMED', 'PENDING_PAYMENT'].includes(order.status)) cancel(order, 'Payment refunded.');
      }
      record(order, state, source, actor);
    } else if (payment.paymentId) {
      return order;
    } else if (entity.status === 'captured' && entity.captured === true) {
      const payable = pending(order);
      payment.paymentId = id;
      payment.paidAt = new Date();
      let reason = payable ? '' : 'Payment arrived after cancellation.';
      if (payable) {
        try { await allocate(order, session); }
        catch (error) {
          if (error.status !== 409) throw error;
          reason = 'Offer or stock changed before payment confirmation.';
        }
      }
      if (reason) {
        cancel(order, reason);
        record(order, 'REFUND_REQUIRED', source, actor);
      } else {
        order.status = 'CONFIRMED';
        for (const split of order.splits) split.status = 'CONFIRMED';
        record(order, 'CAPTURED', source, actor);
      }
    } else {
      const next = entity.status === 'failed' ? 'FAILED' : entity.status === 'authorized' ? 'AUTHORIZED' : null;
      if (!next || payment.state === next || (next === 'FAILED' && payment.state === 'AUTHORIZED' && source === 'WEBHOOK')) return order;
      record(order, next, source, actor);
    }
    await order.save({ session });
    return order;
  });
}

async function reconcile(order, source, actor) {
  enabled();
  const key = gatewayId(order.payment?.gatewayOrderId, 'order');
  const { items } = await razorpay('orders/' + key + '/payments');
  if (!Array.isArray(items)) throw fail(502, 'Payment status unavailable.');
  const payment = items.find(row => ['captured', 'refunded'].includes(row.status)) ||
    items.find(row => row.status === 'authorized') || items.find(row => row.status === 'failed');
  if (!payment) return mongoose.model('Order').findById(order._id);
  if (payment.order_id !== key) throw fail(409, 'Unexpected payment order.');
  const updated = await applyPayment(payment, source, actor);
  if (updated.payment.state === 'REFUND_PENDING' && updated.payment.refundId) {
    const refund = await razorpay('refunds/' + gatewayId(updated.payment.refundId, 'rfnd'));
    if (refund.payment_id !== payment.id || refund.id !== updated.payment.refundId) throw fail(409, 'Refund reference mismatch.');
    if (refund.status === 'failed') return markRefund(updated._id, refund.id, 'REFUND_FAILED');
  }
  return updated;
}

async function verify(order, body) {
  enabled();
  const key = gatewayId(order.payment?.gatewayOrderId, 'order');
  const paymentId = gatewayId(body?.razorpay_payment_id, 'pay');
  if (key !== body.razorpay_order_id) throw fail(400, 'Payment order mismatch.');
  verifySignature(key + '|' + paymentId, body.razorpay_signature, process.env.RAZORPAY_KEY_SECRET);
  const payment = await razorpay('payments/' + paymentId);
  if (payment.id !== paymentId || payment.order_id !== key) throw fail(409, 'Payment reference mismatch.');
  return applyPayment(payment, 'CHECKOUT', order.owner);
}

async function markRefund(id, refundId, state) {
  const updated = await mongoose.model('Order').findOneAndUpdate({
    _id: id, 'payment.state': 'REFUND_PENDING',
    $or: [{ 'payment.refundId': { $exists: false } }, { 'payment.refundId': refundId }]
  }, { $set: { 'payment.refundId': refundId, 'payment.state': state },
    $push: { 'payment.history': { state, source: 'RAZORPAY', at: new Date() } }, $inc: { __v: 1 } }, { returnDocument: 'after' });
  return updated || await mongoose.model('Order').findById(id);
}

async function fullRefund(order, actor, reason) {
  enabled();
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 300) throw fail(400, 'Enter a short refund reason.');
  const id = gatewayId(order.payment?.paymentId, 'pay');
  if (order.payment.state === 'REFUNDED') return order;
  if (order.payment.state !== 'REFUND_PENDING') {
    if (!['CAPTURED', 'REFUND_REQUIRED'].includes(order.payment.state) ||
        !(order.status === 'CANCELLED' || (order.status === 'CONFIRMED' && order.splits.every(s => s.status === 'CONFIRMED')))) {
      throw fail(409, 'Only full refunds before packing or for late captures are supported.');
    }
    // Persist the fulfilment block before making an external request.
    order.payment.reason = reason.trim();
    order.payment.refundRequestedAt = new Date();
    record(order, 'REFUND_PENDING', 'ADMIN', actor);
    await order.save();
  }
  if (order.payment.refundId) return reconcile(order, 'ADMIN', actor);
  if (Date.now() - order.payment.refundRequestedAt.getTime() > 86400000) {
    throw fail(409, 'Check the original refund in Razorpay before taking further action.');
  }
  const refund = await razorpay('payments/' + id + '/refund',
    { amount: order.totalPaise, speed: 'normal', receipt: String(order._id) }, 'full-' + order._id);
  if (refund.payment_id !== id || refund.amount !== order.totalPaise || refund.currency !== 'INR') {
    throw fail(409, 'Check the refund in Razorpay before continuing.');
  }
  const updated = await markRefund(order._id, gatewayId(refund.id, 'rfnd'),
    refund.status === 'failed' ? 'REFUND_FAILED' : 'REFUND_PENDING');
  return refund.status === 'processed' ? reconcile(updated, 'ADMIN', actor) : updated;
}

export function installAdminPayments(app) {
  const path = '/api/v1/admin/orders/:id/payment';
  app.post(path + '/sync', route(async (req, res) => {
    res.json({ data: await reconcile(await owned(req), 'ADMIN', req.auth.sub) });
  }));
  app.post(path + '/refund', route(async (req, res) => {
    res.json({ data: await fullRefund(await owned(req), req.auth.sub, req.body?.reason) });
  }));
}

export function installPayments(app, Order) {
  const path = '/api/v1/orders/:id/payment';
  app.post(path, route(async (req, res) => res.json({ data: await start(await owned(req)) })));
  app.post(path + '/verify', route(async (req, res) => res.json({ data: await verify(await owned(req), req.body) })));
  app.post(path + '/sync', route(async (req, res) => res.json({ data: await reconcile(await owned(req), 'CUSTOMER', req.auth.sub) })));
  app.post('/api/v1/payments/razorpay/webhook', route(async (req, res) => {
    enabled();
    if (!Buffer.isBuffer(req.body)) throw fail(400, 'Raw JSON required.');
    verifySignature(req.body, req.get('X-Razorpay-Signature'), process.env.RAZORPAY_WEBHOOK_SECRET);
    let event;
    try { event = JSON.parse(req.body.toString('utf8')); }
    catch { throw fail(400, 'Invalid notification.'); }
    const entity = event?.payload?.payment?.entity;
    const refund = event?.payload?.refund?.entity;
    const types = ['payment.captured', 'order.paid', 'payment.failed', 'payment.authorized',
      'payment.refunded', 'refund.processed', 'refund.failed', 'refund.created'];
    if (!types.includes(event?.event)) return res.sendStatus(204);
    if (!refund && entity?.order_id) {
      const known = await Order.exists({ 'payment.gatewayOrderId': gatewayId(entity.order_id, 'order') });
      if (!known) return res.sendStatus(204);
    }
    const id = gatewayId(refund?.payment_id || entity?.id, 'pay');
    const payment = await razorpay('payments/' + id);
    if (payment.id !== id) throw fail(409, 'Unexpected payment reference.');
    const order = await Order.findOne({ 'payment.gatewayOrderId': gatewayId(payment.order_id, 'order') });
    if (!order) return res.sendStatus(204); // Another application may use the same test account.
    await applyPayment(payment, 'WEBHOOK');
    if (refund && event.event === 'refund.failed' && refund.amount === order.totalPaise &&
        (refund.id === order.payment.refundId || (!order.payment.refundId && refund.receipt === String(order._id)))) {
      await markRefund(order._id, refund.id, 'REFUND_FAILED');
    }
    res.sendStatus(204);
  }));
}
