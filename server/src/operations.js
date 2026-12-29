import mongoose from 'mongoose';
import { canReport, claimHours } from '../../shared/claim-window.mjs';
import { qualityDetails } from '../../shared/quality.mjs';
import { attachmentInfo, parseFiles, prepareFile, storeFile } from './attachments.js';

const Incident = mongoose.model('Incident', new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  order: { type: mongoose.Schema.Types.ObjectId, required: true }, splitId: mongoose.Schema.Types.ObjectId,
  itemId: { type: mongoose.Schema.Types.ObjectId, required: true }, productName: String, batchId: String, category: String,
  type: { type: String, enum: ['ARRIVED_DEAD', 'DEFECTIVE_LURE_OR_TRAP', 'DAMAGED_IN_TRANSIT', 'EXPIRED_ON_ARRIVAL'], required: true },
  description: String, evidenceReference: String, attachment: attachmentInfo,
  condition: String, affectedPacks: Number,
  status: { type: String, enum: ['OPEN', 'UNDER_REVIEW', 'RESOLVED'], default: 'OPEN' },
  resolution: String, outcome: { type: String, enum: ['NONE', 'REPLACEMENT_RECOMMENDED', 'REFUND_RECOMMENDED', 'REJECTED'], default: 'NONE' },
  reviewedBy: mongoose.Schema.Types.ObjectId, resolvedAt: Date
}, { timestamps: true, optimisticConcurrency: true }));
Incident.schema.index({ order: 1, itemId: 1 }, { unique: true });
const fail = (status, message) => Object.assign(new Error(message), { status });
const route = fn => async (req, res, next) => {
  try { await fn(req, res); } catch (err) {
    if (err.status || err.name === 'VersionError') return res.status(err.status || 409).json({ error: { message: err.status ? err.message : 'Record changed. Refresh before retrying.' } });
    if (err.code === 11000) return res.status(409).json({ error: { message: 'A quality report already exists for this order item.' } });
    next(err);
  }
};
function validId(id) { if (!mongoose.isValidObjectId(id)) throw fail(400, 'Invalid record ID.'); }
function text(value, label, max = 2000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw fail(400, `${label} is required (maximum ${max} characters).`);
  return value.trim();
}
async function audit(session, actor, action, before, after) {
  await mongoose.model('AuditLog').create([{ actor, action, before, after }], { session });
}
export function incidentTypes(category) {
  return ['DAMAGED_IN_TRANSIT', 'EXPIRED_ON_ARRIVAL', ...(['PREDATOR_MITE', 'TRICHOGRAMMA_CARD'].includes(category) ? ['ARRIVED_DEAD'] : category === 'PHEROMONE_TRAP' ? ['DEFECTIVE_LURE_OR_TRAP'] : [])];
}
export function installCustomerOperations(app) {
  // Installed after the customer auth and ownership middleware on /orders.
  app.post('/api/v1/orders/:id/cancel', route(async (req, res) => {
    validId(req.params.id); const reason = text(req.body?.reason, 'Cancellation reason', 500);
    let result;
    await mongoose.connection.transaction(async session => {
      const order = await mongoose.model('Order').findOne({ _id: req.params.id, owner: req.auth.sub }).session(session);
      if (!order) throw fail(404, 'Order not found.');
      if (order.status === 'CANCELLED') { result = order; return; }
      if (order.payment?.state === 'AUTHORIZED' || order.payment?.paymentId) throw fail(409, 'Payment is under review. Check its status before cancelling.');
      if (order.status !== 'PENDING_PAYMENT' || order.splits.some(split => split.status !== 'PENDING_PAYMENT')) throw fail(409, 'Only unpaid pending orders can be cancelled here.');
      const before = order.toObject();
      order.status = 'CANCELLED'; order.cancelledAt = new Date(); order.cancellationReason = reason;
      for (const split of order.splits) split.status = 'CANCELLED';
      await order.save({ session }); result = order;
      await audit(session, req.auth.sub, 'ORDER_CANCELLED', before, order.toObject());
    });
    res.json({ data: result });
  }));
  app.get('/api/v1/orders/:id/incidents', route(async (req, res) => {
    validId(req.params.id);
    if (!await mongoose.model('Order').exists({ _id: req.params.id, owner: req.auth.sub })) throw fail(404, 'Order not found.');
    res.json({ data: await Incident.find({ order: req.params.id, owner: req.auth.sub }).sort({ createdAt: -1 }) });
  }));
  app.post('/api/v1/orders/:id/incidents', parseFiles, route(async (req, res) => {
    validId(req.params.id); validId(req.body?.itemId);
    const description = text(req.body?.description, 'Description');
    const evidenceReference = req.body?.evidenceReference || '';
    if (typeof evidenceReference !== 'string' || evidenceReference.length > 1000) throw fail(400, 'Evidence reference must be text up to 1000 characters.');
    let result;
    await mongoose.connection.transaction(async session => {
      const order = await mongoose.model('Order').findOne({ _id: req.params.id, owner: req.auth.sub }).session(session);
      if (!order) throw fail(404, 'Order not found.');
      const split = order.splits.find(split => split.items.id(req.body.itemId));
      const item = split?.items.id(req.body.itemId);
      if (!item) throw fail(404, 'Order item not found.');
      if (split.status !== 'DELIVERED') throw fail(409, 'Quality reports are available after this shipment is delivered.');
      if (!split.deliveredAt) throw fail(409, 'Delivery time is missing. Contact support about this shipment.');
      if (!canReport(split.deliveredAt)) throw fail(409, `Reports must be filed within ${claimHours} hours of delivery. Contact support for help.`);
      if (!item.batchId) throw fail(409, 'This item has no allocated batch. Contact support for traceability review.');
      if (!incidentTypes(item.category).includes(req.body.type)) throw fail(400, 'Report type does not apply to this product category.');
      let details;
      try {
        details = qualityDetails(item.category, req.body.condition, req.body.affectedPacks, item.quantity);
      } catch (error) {
        throw fail(400, error.message);
      }
      const file = await prepareFile(req.body.upload);
      const attachment = await storeFile(file, 'incident', req.auth.sub, session);
      [result] = await Incident.create([{ owner: req.auth.sub, order: order._id, splitId: split._id, itemId: item._id, productName: item.name, batchId: item.batchId, category: item.category, type: req.body.type, description, evidenceReference, attachment, ...details }], { session });
      await audit(session, req.auth.sub, 'QUALITY_REPORTED', null, result.toObject());
    });
    res.status(201).json({ data: result });
  }));
}
export function installAdminOperations(app) {
  // Installed under the existing ADMIN-only middleware.
  app.put('/api/v1/admin/orders/:id/splits/:split', route(async (req, res) => {
    validId(req.params.id); validId(req.params.split);
    const b = req.body || {};
    if (!Number.isInteger(b.version) || !['PACKED', 'SHIPPED', 'DELIVERED'].includes(b.status)) throw fail(400, 'Order version and valid shipment status required.');
    let result;
    await mongoose.connection.transaction(async session => {
      const order = await mongoose.model('Order').findById(req.params.id).session(session);
      if (!order) throw fail(404, 'Order not found.');
      if (order.__v !== b.version) throw fail(409, 'Order changed. Refresh before retrying.');
      if (order.payment && order.payment.state !== 'CAPTURED') throw fail(409, 'Payment or refund review blocks fulfilment.');
      if (['PENDING_PAYMENT', 'CANCELLED'].includes(order.status)) throw fail(409, 'Payment confirmation is required before fulfilment.');
      const split = order.splits.id(req.params.split);
      if (!split) throw fail(404, 'Shipment not found.');
      const next = { CONFIRMED: 'PACKED', PACKED: 'SHIPPED', SHIPPED: 'DELIVERED' };
      if (next[split.status] !== b.status) throw fail(409, 'Shipment must progress from CONFIRMED to PACKED to SHIPPED to DELIVERED.');
      if (!split.items.length || split.items.some(item => !item.batchId)) throw fail(409, 'All shipment items require allocated batches before fulfilment.');
      const before = order.toObject();
      if (b.status === 'SHIPPED') {
        split.carrier = text(b.carrier, 'Carrier', 100); split.trackingNumber = text(b.trackingNumber, 'Tracking number', 200); split.shippedAt = new Date();
      }
      if (b.status === 'DELIVERED') split.deliveredAt = new Date();
      split.status = b.status;
      const statuses = order.splits.map(split => split.status);
      order.status = statuses.every(s => s === 'DELIVERED') ? 'DELIVERED' : statuses.every(s => ['SHIPPED', 'DELIVERED'].includes(s)) ? 'SHIPPED' : statuses.some(s => ['SHIPPED', 'DELIVERED'].includes(s)) ? 'PARTIALLY_SHIPPED' : 'PROCESSING';
      await order.save({ session }); result = order;
      await audit(session, req.auth.sub, 'SHIPMENT_UPDATED', before, order.toObject());
    });
    res.json({ data: result });
  }));
  app.get('/api/v1/admin/incidents', route(async (_req, res) => res.json({ data: await Incident.find().sort({ createdAt: -1 }).limit(100) })));
  app.put('/api/v1/admin/incidents/:id', route(async (req, res) => {
    validId(req.params.id); const b = req.body || {};
    if (!Number.isInteger(b.version) || !['UNDER_REVIEW', 'RESOLVED'].includes(b.status)) throw fail(400, 'Version and review status required.');
    const resolution = text(b.resolution, 'Review note');
    const outcomes = ['REPLACEMENT_RECOMMENDED', 'REFUND_RECOMMENDED', 'REJECTED'];
    if (b.status === 'RESOLVED' && !outcomes.includes(b.outcome)) throw fail(400, 'Select a resolution outcome.');
    let result;
    await mongoose.connection.transaction(async session => {
      const incident = await Incident.findById(req.params.id).session(session);
      if (!incident) throw fail(404, 'Quality report not found.');
      if (incident.__v !== b.version || incident.status === 'RESOLVED') throw fail(409, 'Report changed or is already resolved. Refresh before retrying.');
      const before = incident.toObject();
      incident.status = b.status; incident.resolution = resolution; incident.reviewedBy = req.auth.sub;
      incident.outcome = b.status === 'RESOLVED' ? b.outcome : 'NONE';
      if (b.status === 'RESOLVED') incident.resolvedAt = new Date();
      await incident.save({ session }); result = incident;
      await audit(session, req.auth.sub, 'QUALITY_REVIEWED', before, incident.toObject());
    });
    res.json({ data: result });
  }));
}
