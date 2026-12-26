import mongoose from 'mongoose';
import { catalogue } from './offers.js';

const environments = ['Open field', 'Polyhouse', 'Greenhouse'];
const conversions = { 'sq m': 1, acre: 4046.8564224, hectare: 10000 };
const schema = new mongoose.Schema({
  key: String, revision: Number, crop: String, pest: String, environment: String,
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  outputUnitsPerSqM: Number, unitsPerPack: Number, outputUnit: String,
  explanation: String, source: String, expert: String,
  status: { type: String, enum: ['DRAFT', 'ACTIVE', 'RETIRED'], default: 'DRAFT' },
  approvedBy: mongoose.Schema.Types.ObjectId, approvedAt: Date
}, { timestamps: true });
schema.index({ key: 1, revision: 1 }, { unique: true });
schema.index({ key: 1 }, { unique: true, partialFilterExpression: { status: 'ACTIVE' } });
export const AdvisoryRule = mongoose.model('AdvisoryRule', schema);
const fail = (status, message) => Object.assign(new Error(message), { status });
const route = fn => async (req, res, next) => { try { await fn(req, res); } catch (err) { if (err.status) return res.status(err.status).json({ error: { message: err.message } }); next(err); } };

export function installAdvisory(app) {
  app.get('/api/v1/admin/rules/:id/history', route(async (req, res) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) throw fail(400, 'Invalid rule ID.');
    const selected = await AdvisoryRule.findById(req.params.id).select('key').lean();
    if (!selected) throw fail(404, 'Rule not found.');
    const revisions = await AdvisoryRule.find({ key: selected.key })
      .select('revision status source expert createdAt approvedBy approvedAt')
      .sort({ revision: -1 }).lean();
    const actions = ['ADVISORY_DRAFT_CREATED', 'ADVISORY_ACTIVE', 'ADVISORY_RETIRED'];
    const events = await mongoose.model('AuditLog').find({
      action: { $in: actions }, 'after._id': { $in: revisions.map(row => row._id) }
    }).select('actor action createdAt after._id').sort({ createdAt: 1, _id: 1 }).lean();
    const byRevision = new Map(revisions.map(row => [String(row._id), { ...row, events: [] }]));
    for (const event of events) {
      byRevision.get(String(event.after._id))?.events.push({
        actor: event.actor, action: event.action, at: event.createdAt
      });
    }
    res.json({ data: [...byRevision.values()] });
  }));
  app.get('/api/v1/admin/rules', route(async (_req, res) => res.json({ data: await AdvisoryRule.find().sort({ createdAt: -1 }).limit(200).populate('product', 'name') })));
  app.post('/api/v1/admin/rules', route(async (req, res) => {
    const b = req.body || {}, data = {};
    for (const field of ['crop', 'pest', 'outputUnit', 'explanation', 'source', 'expert']) {
      if (typeof b[field] !== 'string' || !b[field].trim() || b[field].length > 1000) throw fail(400, `${field} is required, up to 1000 characters.`);
      data[field] = b[field].trim();
    }
    if (!environments.includes(b.environment) || !mongoose.isValidObjectId(b.product)) throw fail(400, 'Select an environment and product.');
    for (const field of ['outputUnitsPerSqM']) {
      if (typeof b[field] !== 'number' || !Number.isFinite(b[field]) || b[field] <= 0 || b[field] > 1e12) throw fail(400, `${field} must be a positive number.`);
      data[field] = b[field];
    }
    data.environment = b.environment; data.product = b.product;
    data.key = JSON.stringify([data.crop.toLowerCase(), data.pest.toLowerCase(), data.environment, String(data.product)]);
    let result;
    await mongoose.connection.transaction(async session => {
      if (!await mongoose.model('Product').exists({ _id: b.product }).session(session)) throw fail(404, 'Product not found.');
      const previous = await AdvisoryRule.findOne({ key: data.key }).sort({ revision: -1 }).session(session);
      [result] = await AdvisoryRule.create([{ ...data, revision: (previous?.revision || 0) + 1 }], { session });
      await mongoose.model('AuditLog').create([{ actor: req.auth.sub, action: 'ADVISORY_DRAFT_CREATED', after: result.toObject() }], { session });
    });
    res.status(201).json({ data: result });
  }));
  app.post('/api/v1/admin/rules/:id/:action', route(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id) || !['activate', 'retire'].includes(req.params.action)) throw fail(400, 'Invalid rule or action.');
    let result;
    await mongoose.connection.transaction(async session => {
      const rule = await AdvisoryRule.findById(req.params.id).session(session);
      if (!rule) throw fail(404, 'Rule not found.');
      const before = rule.toObject();
      if (req.params.action === 'activate') {
        if (rule.status !== 'DRAFT') throw fail(409, 'Only drafts can be activated.');
        const product = await mongoose.model('Product').findOne({ _id: rule.product, active: true }).session(session);
        if (!product) throw fail(409, 'Product must be active.');
        if (product.outputUnit !== rule.outputUnit) throw fail(409, 'Rule output unit must match the canonical product output unit.');
        const previous = await AdvisoryRule.findOne({ key: rule.key, status: 'ACTIVE' }).session(session);
        if (previous) {
          const prior = previous.toObject(); previous.status = 'RETIRED'; await previous.save({ session });
          await mongoose.model('AuditLog').create([{ actor: req.auth.sub, action: 'ADVISORY_RETIRED', before: prior, after: previous.toObject() }], { session });
        }
        rule.status = 'ACTIVE'; rule.approvedBy = req.auth.sub; rule.approvedAt = new Date();
      } else {
        if (rule.status !== 'ACTIVE') throw fail(409, 'Only active rules can be retired.');
        rule.status = 'RETIRED';
      }
      await rule.save({ session }); result = rule;
      await mongoose.model('AuditLog').create([{ actor: req.auth.sub, action: `ADVISORY_${rule.status}`, before, after: rule.toObject() }], { session });
    });
    res.json({ data: result });
  }));
}

export function installPublicAdvisory(app) {
  app.use('/api/v1/advisory', (_req, res, next) => {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: { message: 'Advisory data is temporarily unavailable.' } }); next();
  });
  app.get('/api/v1/advisory/reference', route(async (_req, res) => {
    const rows = await AdvisoryRule.find({ status: 'ACTIVE' }).select('crop pest environment').lean();
    res.json({ data: rows });
  }));
  app.post('/api/v1/advisory/recommend', route(async (req, res) => {
    const { crop, pest, environment, area, unit } = req.body || {};
    if (typeof crop !== 'string' || !crop.trim() || crop.length > 1000 || typeof pest !== 'string' || !pest.trim() || pest.length > 1000 || !environments.includes(environment) || !Object.hasOwn(conversions, unit) || typeof area !== 'number' || !Number.isFinite(area) || area <= 0 || area > 1e9) throw fail(400, 'Enter a crop, pest, valid environment, positive area and supported area unit.');
    const rules = await AdvisoryRule.find({ status: 'ACTIVE', environment }).populate('product');
    const recommendations = [];
    const areaInSqM = area * conversions[unit];
    for (const rule of rules) {
      if (rule.crop.toLowerCase() !== crop.trim().toLowerCase() || rule.pest.toLowerCase() !== pest.trim().toLowerCase() || !rule.product?.active || rule.product.outputUnit !== rule.outputUnit) continue;
      const [product] = await catalogue(rule.product._id);
      for (const offer of product?.offers || []) {
        const outputQuantity = areaInSqM * rule.outputUnitsPerSqM;
        const requiredPacks = Math.ceil(outputQuantity / offer.unitsPerPack);
        const quantity = Math.max(requiredPacks, offer.minOrderQuantity);
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) throw fail(400, 'Calculated quantity is outside the supported order range.');
        recommendations.push({ productId: rule.product._id, offerId: offer._id, supplier: offer.supplier, productName: rule.product.name, category: rule.product.category, quantity, requiredPacks, minOrderQuantity: offer.minOrderQuantity, unitsPerPack: offer.unitsPerPack, price: offer.price, availablePacks: offer.availablePacks, unit: 'pack', outputQuantity, outputUnit: rule.outputUnit, ruleId: rule._id, revision: rule.revision, source: rule.source, expert: rule.expert, explanation: rule.explanation, calculation: `${areaInSqM} sq m × ${rule.outputUnitsPerSqM} ${rule.outputUnit}/sq m ÷ ${offer.unitsPerPack} ${rule.outputUnit}/pack; round up to ${requiredPacks} packs, minimum order ${offer.minOrderQuantity}; order ${quantity} packs` });
      }
    }
    res.json({ status: recommendations.length ? 'MATCH' : 'NO_MATCH', recommendations, explanation: recommendations.length ? 'Approved product-specific rules matched.' : 'No approved recommendation is available for this combination.' });
  }));
}
