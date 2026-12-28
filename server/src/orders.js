import mongoose from 'mongoose';
import { installPayments, paymentSchema, configured } from './payments.js';
import { resolveOffer, isEligibleOffer, availablePacks } from './offers.js';
import { installCustomerOperations } from './operations.js';
import { matchesReview, shipmentTotals, orderTotals, demoTax } from '../../shared/order-review.mjs';

const addressFields = {
  name: { type: String, required: true, maxlength: 100 }, phone: { type: String, required: true },
  line1: { type: String, required: true, maxlength: 200 }, line2: { type: String, maxlength: 200, default: '' },
  city: { type: String, required: true, maxlength: 100 }, state: { type: String, required: true, maxlength: 100 },
  postalCode: { type: String, required: true }, country: { type: String, default: 'India', enum: ['India'] }
};
const Address = mongoose.model('Address', new mongoose.Schema({ owner: { type: mongoose.Schema.Types.ObjectId, required: true, index: true }, ...addressFields }, { timestamps: true }));
const Order = mongoose.model('Order', new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  checkoutKey: { type: String, required: true },
  payment: paymentSchema,
  status: { type: String, default: 'PENDING_PAYMENT', enum: ['PENDING_PAYMENT', 'CANCELLED', 'CONFIRMED', 'PROCESSING', 'PARTIALLY_SHIPPED', 'SHIPPED', 'DELIVERED'] },
  cancelledAt: Date, cancellationReason: String,
  address: new mongoose.Schema(addressFields, { _id: false }),
  currency: { type: String, default: 'INR' }, subtotalPaise: Number, deliveryPaise: Number, deliveryTaxPaise: Number, taxPercent: Number, taxPaise: Number, totalPaise: Number,
  splits: [{ supplierId: mongoose.Schema.Types.ObjectId, supplier: String, status: { type: String, default: 'PENDING_PAYMENT', enum: ['PENDING_PAYMENT', 'CANCELLED', 'CONFIRMED', 'PACKED', 'SHIPPED', 'DELIVERED'] }, subtotalPaise: Number, deliveryPaise: Number, deliveryTaxPaise: Number, taxPercent: Number, taxPaise: Number, totalPaise: Number,
    carrier: String, trackingNumber: String, shippedAt: Date, deliveredAt: Date,
    items: [{ offerId: mongoose.Schema.Types.ObjectId, unitsPerPack: Number, outputUnit: String, productId: mongoose.Schema.Types.ObjectId, name: String, category: String, batchId: String, allocations: [{ _id: false, batch: mongoose.Schema.Types.ObjectId, code: String, quantity: Number }], packLabel: String, quantity: Number, unitPricePaise: Number, taxPaise: Number, totalPaise: Number }] }]
}, { timestamps: true, optimisticConcurrency: true }));
Order.schema.index({ owner: 1, checkoutKey: 1 }, { unique: true });
for (const key of ['gatewayOrderId', 'paymentId', 'refundId']) {
  Order.schema.index({ ['payment.' + key]: 1 }, { unique: true, sparse: true });
}

function fail(status, message) { return Object.assign(new Error(message), { status }); }
function readAddress(body) {
  const data = {};
  for (const key of Object.keys(addressFields)) {
    if (body?.[key] !== undefined && typeof body[key] !== 'string') throw fail(400, 'Address fields must be text.');
    data[key] = body?.[key]?.trim() || (key === 'country' ? 'India' : '');
  }
  if (!data.name || !data.line1 || !data.city || !data.state || !/^\d{6}$/.test(data.postalCode) || !/^\+?[0-9 ()-]{10,20}$/.test(data.phone) || data.country !== 'India') throw fail(400, 'Enter a complete Indian address, valid phone number and six-digit PIN code.');
  return data;
}

export function installOrders(app, requireAuth, requireRole) {
  for (const path of ['/api/v1/addresses', '/api/v1/orders']) app.use(path, requireAuth, requireRole('CUSTOMER'), (_req, res, next) => {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: { message: 'Order storage is temporarily unavailable.' } });
    next();
  });
  const route = fn => async (req, res, next) => { try { await fn(req, res); } catch (error) { if (error.status || error.name === 'ValidationError') return res.status(error.status || 400).json({ error: { message: error.message } }); next(error); } };
  installCustomerOperations(app);
  installPayments(app, Order);
  app.get('/api/v1/addresses', route(async (req, res) => res.json({ data: await Address.find({ owner: req.auth.sub }).sort({ createdAt: -1 }) })));
  app.post('/api/v1/addresses', route(async (req, res) => res.status(201).json({ data: await Address.create({ ...readAddress(req.body), owner: req.auth.sub }) })));
  app.put('/api/v1/addresses/:id', route(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid address ID.');
    const data = await Address.findOneAndUpdate(
      { _id: req.params.id, owner: req.auth.sub },
      { $set: readAddress(req.body) },
      { returnDocument: 'after', runValidators: true }
    );
    if (!data) throw fail(404, 'Address not found.'); res.json({ data });
  }));
  app.delete('/api/v1/addresses/:id', route(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid address ID.');
    const data = await Address.findOneAndDelete({ _id: req.params.id, owner: req.auth.sub });
    if (!data) throw fail(404, 'Address not found.'); res.json({ ok: true });
  }));
  app.get('/api/v1/orders', route(async (req, res) => res.json({ paymentsEnabled: configured(), data: await Order.find({ owner: req.auth.sub }).sort({ createdAt: -1 }).limit(100) })));
  app.get('/api/v1/orders/:id', route(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid order ID.');
    const data = await Order.findOne({ _id: req.params.id, owner: req.auth.sub });
    if (!data) throw fail(404, 'Order not found.'); res.json({ data });
  }));
  app.post('/api/v1/orders', route(async (req, res) => {
    const checkoutKey = req.get('Idempotency-Key');
    if (!checkoutKey || !/^[\w-]{16,100}$/.test(checkoutKey) || !mongoose.isValidObjectId(req.body?.addressId)) throw fail(400, 'A valid address and checkout key are required.');
    let result;
    try {
      await mongoose.connection.transaction(async session => {
        const existing = await Order.findOne({ owner: req.auth.sub, checkoutKey }).session(session);
        if (existing) { result = existing; return; }
        const address = await Address.findOne({ _id: req.body.addressId, owner: req.auth.sub }).session(session).lean();
        if (!address) throw fail(404, 'Address not found.');
        const cart = await mongoose.model('Cart').findOne({ owner: req.auth.sub }).session(session);
        if (!cart?.items.length) throw fail(409, 'Your cart is empty.');
        const groups = new Map();
        for (const item of cart.items) {
          const { offer, product, supplier } = await resolveOffer(item.offer || item.product, session);
          if (!isEligibleOffer(offer, product, supplier) || !Number.isSafeInteger(item.quantity) || item.quantity < offer.minOrderQuantity || item.quantity > 999) throw fail(409, 'A cart offer is unavailable or below its minimum order quantity. Please review your cart.');
          if (availablePacks(offer) < item.quantity) throw fail(409, `Insufficient unexpired stock for ${product.name} from ${supplier.name}.`);
          const unitPricePaise = Math.round(offer.price * 100);
          const totalPaise = unitPricePaise * item.quantity;
          if (!Number.isSafeInteger(totalPaise)) throw fail(409, 'Invalid product price.');
          const supplierKey = String(supplier._id);
          if (!groups.has(supplierKey)) groups.set(supplierKey, { supplierId: supplier._id, supplier: supplier.name, subtotalPaise: 0, items: [] });
          const split = groups.get(supplierKey);
          split.items.push({ offerId: offer._id, unitsPerPack: offer.unitsPerPack, outputUnit: product.outputUnit, productId: product._id, name: product.name, category: product.category, packLabel: offer.packLabel, quantity: item.quantity, unitPricePaise, totalPaise, taxPaise: demoTax(totalPaise) });

        }
        const splits = [...groups.values()];
        for (const split of splits) Object.assign(split, shipmentTotals(split.items));
        const totals = orderTotals(splits);
        if (!Number.isSafeInteger(totals.totalPaise)) throw fail(409, 'Order amount exceeds the supported range.');

        if (req.body.deliveryPaise !== totals.deliveryPaise || req.body.taxPaise !== totals.taxPaise || !matchesReview(req.body.review, splits)) {
          throw fail(409, 'Your basket, supplier, delivery fee, tax or prices changed. Refresh your basket and review it again.');
        }

        if (configured() && totals.totalPaise < 100) throw fail(409, 'Razorpay requires at least ₹1.');
        const snapshot = Object.fromEntries(Object.keys(addressFields).map(key => [key, address[key]]));
        [result] = await Order.create([{ owner: req.auth.sub, checkoutKey, address: snapshot, splits, ...totals }], { session });
        cart.items = []; await cart.save({ session });
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      result = await Order.findOne({ owner: req.auth.sub, checkoutKey });
      if (!result) throw error;
    }
    res.status(201).json({ data: result });
  }));
}
