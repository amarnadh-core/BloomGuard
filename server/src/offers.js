import mongoose from 'mongoose';
import { categoryList, sendPhoto } from './product-library.js';
import { Supplier, eligible } from './suppliers.js';
import { parseFilters, filterCatalogue } from '../../shared/catalogue.mjs';

export const Offer = mongoose.model('Offer', new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, immutable: true, index: true },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true, immutable: true, index: true },
  legacyProductId: { type: mongoose.Schema.Types.ObjectId, immutable: true },
  price: { type: Number, min: 0, required: true }, packLabel: { type: String, required: true, maxlength: 200 },
  unitsPerPack: { type: Number, default: null }, minOrderQuantity: { type: Number, default: 1 },
  minShelfLifeDays: { type: Number, default: 0 }, active: { type: Boolean, default: false },
  batches: [{ batchId: String, expiresAt: Date, quantityAvailable: Number }]
}, { timestamps: true, optimisticConcurrency: true }));
Offer.schema.index({ legacyProductId: 1 }, { unique: true, sparse: true });
export const fail = (status, message) => Object.assign(new Error(message), { status });
export const route = fn => async (req, res, next) => { try { await fn(req, res); } catch (err) { if (err.status || err.name === 'VersionError') return res.status(err.status || 409).json({ error: { message: err.status ? err.message : 'Record changed. Reload before saving.' } }); next(err); } };
export function availablePacks(offer, now = Date.now()) {
  const cutoff = now + offer.minShelfLifeDays * 86400000;
  return (offer.batches || []).filter(batch => new Date(batch.expiresAt).getTime() > cutoff).reduce((sum, batch) => sum + batch.quantityAvailable, 0);
}
export function isEligibleOffer(offer, product, supplier) {
  return !!(offer.active && product?.active && product.outputUnit && Number.isFinite(offer.unitsPerPack) && offer.unitsPerPack > 0 && eligible(supplier, product.category));
}
export async function resolveOffer(id, session) {
  const offer = await Offer.findById(id).session(session || null).lean();
  if (!offer) throw fail(409, 'Offer no longer exists. Remove it from your cart.');
  const product = await mongoose.model('Product').findById(offer.product).session(session || null).lean();
  const supplier = await Supplier.findById(offer.supplier).session(session || null).lean();
  return { offer, product, supplier };
}
export function publicOffer(offer, supplier) {
  return { _id: offer._id, supplierId: supplier._id, supplier: supplier.name, price: offer.price, packLabel: offer.packLabel, unitsPerPack: offer.unitsPerPack, minOrderQuantity: offer.minOrderQuantity, minShelfLifeDays: offer.minShelfLifeDays, availablePacks: availablePacks(offer), batches: offer.batches };
}
export async function catalogue(productId, registry) {
  const query = { active: true }; if (productId) query._id = productId;
  const products = await mongoose.model('Product').find(query).select('name category photo additionalPhotos targetPests outputUnit active').lean();
  const names = registry || await categoryList();
  const offers = await Offer.find({ active: true, product: { $in: products.map(p => p._id) } }).lean();
  const suppliers = await Supplier.find({ _id: { $in: offers.map(o => o.supplier) } }).lean();
  return products.map(product => ({ ...product, categoryName: names[product.category], offers: offers.filter(offer => String(offer.product) === String(product._id)).flatMap(offer => {
    const supplier = suppliers.find(s => String(s._id) === String(offer.supplier));
    return isEligibleOffer(offer, product, supplier) ? [publicOffer(offer, supplier)] : [];
  }).sort((a, b) => a.price - b.price) })).filter(product => product.offers.length);
}
export function installOfferCatalogue(app) {

  app.get('/api/v1/products/:id/photos/:photo', route(async (req, res) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id) || !mongoose.isObjectIdOrHexString(req.params.photo)) return res.sendStatus(404);
    const [product] = await catalogue(req.params.id);
    if (!product || ![product.photo, ...(product.additionalPhotos || [])].some(row => String(row?.id) === req.params.photo)) return res.sendStatus(404);
    await sendPhoto(res, req.params.photo);
  }));
  app.get('/api/v1/products', route(async (req, res) => {
    if (mongoose.connection.readyState !== 1) throw fail(503, 'Catalogue temporarily unavailable.');
    const registry = await categoryList();
    const filters = parseFilters(req.query, Object.keys(registry));
    const data = filterCatalogue(await catalogue(null, registry), filters);
    res.json({ data, total: data.length, source: 'mongodb' });
  }));
  app.get('/api/v1/products/:id', route(async (req, res) => {
    if (mongoose.connection.readyState !== 1) throw fail(503, 'Catalogue temporarily unavailable.');
    if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid product ID.');
    const [data] = await catalogue(req.params.id); if (!data) throw fail(404, 'Product unavailable.'); res.json({ data });
  }));
}
function input(b) {
  if (typeof b?.price !== 'number' || !Number.isFinite(b.price) || b.price < 0 || b.price > 1e6 || Math.abs(b.price * 100 - Math.round(b.price * 100)) > 0.00001) throw fail(400, 'Price must be 0 to 1,000,000 INR with at most two decimal places.');
  if (typeof b.packLabel !== 'string' || !b.packLabel.trim() || b.packLabel.length > 200 || typeof b.active !== 'boolean') throw fail(400, 'Pack label and active status required.');
  if (b.unitsPerPack !== null && (typeof b.unitsPerPack !== 'number' || !Number.isFinite(b.unitsPerPack) || b.unitsPerPack <= 0 || b.unitsPerPack > 1e12)) throw fail(400, 'Units per pack must be positive or null for an incomplete draft.');
  if (!Number.isInteger(b.minOrderQuantity) || b.minOrderQuantity < 1 || b.minOrderQuantity > 999 || !Number.isInteger(b.minShelfLifeDays) || b.minShelfLifeDays < 0 || b.minShelfLifeDays > 365) throw fail(400, 'MOQ must be 1 to 999 and shelf-life buffer 0 to 365 whole days.');
  return { price: b.price, packLabel: b.packLabel.trim(), unitsPerPack: b.unitsPerPack, minOrderQuantity: b.minOrderQuantity, minShelfLifeDays: b.minShelfLifeDays, active: b.active };
}
export function installAdminOffers(app) {
  const audit = (session, actor, action, before, after) => mongoose.model('AuditLog').create([{ actor, action, before, after }], { session });
  async function validateActive(offer, session) {
    if (!offer.active) return;
    const product = await mongoose.model('Product').findById(offer.product).session(session);
    const supplier = await Supplier.findById(offer.supplier).session(session);
    if (!isEligibleOffer(offer, product, supplier)) throw fail(409, 'Activation requires an active product with an output unit, an approved supplier, and explicit units per pack.');
  }
  app.get('/api/v1/admin/offers', route(async (_req, res) => res.json({ data: await Offer.find().sort({ createdAt: -1 }).limit(500).populate('product', 'name outputUnit category').populate('supplier', 'name status') })));
  app.post('/api/v1/admin/offers', route(async (req, res) => {
    const data = input(req.body); const { product, supplier } = req.body;
    if (!mongoose.isValidObjectId(product) || !mongoose.isValidObjectId(supplier)) throw fail(400, 'Select product and supplier.');
    let result;
    await mongoose.connection.transaction(async session => {
      if (!await mongoose.model('Product').exists({ _id: product }).session(session) || !await Supplier.exists({ _id: supplier }).session(session)) throw fail(404, 'Product or supplier not found.');
      await validateActive({ ...data, product, supplier }, session);
      [result] = await Offer.create([{ ...data, product, supplier }], { session });
      await audit(session, req.auth.sub, 'OFFER_CREATED', null, result.toObject());
    }); res.status(201).json({ data: result });
  }));
  async function mutate(req, change, action) {
    if (!mongoose.isValidObjectId(req.params.id) || !Number.isInteger(req.body?.version)) throw fail(400, 'Valid offer ID and version required.');
    let result;
    await mongoose.connection.transaction(async session => {
      const offer = await Offer.findById(req.params.id).session(session); if (!offer) throw fail(404, 'Offer not found.');
      if (offer.__v !== req.body.version) throw fail(409, 'Offer changed. Reload before saving.');
      const before = offer.toObject(); change(offer); await validateActive(offer, session); await offer.save({ session }); result = offer;
      await audit(session, req.auth.sub, action, before, offer.toObject());
    }); return result;
  }
  app.put('/api/v1/admin/offers/:id', route(async (req, res) => { const data = input(req.body); res.json({ data: await mutate(req, offer => offer.set(data), 'OFFER_UPDATED') }); }));
  const batchData = b => {
    if (typeof b.batchId !== 'string' || !b.batchId.trim() || b.batchId.length > 100 || typeof b.expiresAt !== 'string' || !Number.isFinite(Date.parse(b.expiresAt)) || !Number.isInteger(b.quantityAvailable) || b.quantityAvailable < 0 || b.quantityAvailable > 1e6) throw fail(400, 'Enter batch code, valid expiry, and whole stock quantity from 0 to 1,000,000.');
    return { batchId: b.batchId.trim(), expiresAt: new Date(b.expiresAt), quantityAvailable: b.quantityAvailable };
  };
  app.post('/api/v1/admin/offers/:id/batches', route(async (req, res) => { const data = batchData(req.body); res.status(201).json({ data: await mutate(req, offer => { if (offer.batches.some(b => b.batchId === data.batchId)) throw fail(400, 'Batch code already exists in this offer.'); offer.batches.push(data); }, 'OFFER_BATCH_CREATED') }); }));
  app.put('/api/v1/admin/offers/:id/batches/:batch', route(async (req, res) => {
    const data = batchData(req.body); if (!mongoose.isValidObjectId(req.params.batch)) throw fail(400, 'Invalid batch ID.');
    res.json({ data: await mutate(req, offer => { const batch = offer.batches.id(req.params.batch); if (!batch) throw fail(404, 'Batch not found.'); if (offer.batches.some(b => String(b._id) !== req.params.batch && b.batchId === data.batchId)) throw fail(400, 'Duplicate batch code.'); batch.set(data); }, 'OFFER_BATCH_UPDATED') });
  }));
}
