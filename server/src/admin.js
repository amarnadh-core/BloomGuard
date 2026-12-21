import mongoose from 'mongoose';
import { installSuppliers } from './suppliers.js';
import { installAdminOffers, Offer } from './offers.js';
import { installAdvisory } from './advisory.js';
import { installAdminContent } from './content.js';
import { installAdminOperations } from './operations.js';

const AuditLog = mongoose.model('AuditLog', new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, required: true }, action: String,
  product: mongoose.Schema.Types.ObjectId, before: mongoose.Schema.Types.Mixed,
  after: mongoose.Schema.Types.Mixed
}, { timestamps: { createdAt: true, updatedAt: false } }));

const categories = ['PREDATOR_MITE', 'TRICHOGRAMMA_CARD', 'PHEROMONE_TRAP'];
const invalid = message => Object.assign(new Error(message), { status: 400 });
function productInput(body) {
  if (typeof body?.name !== 'string' || !body.name.trim() || body.name.length > 200 || !categories.includes(body.category) || typeof body.active !== 'boolean') throw invalid('Name, category and active status required.');
  if (typeof body.outputUnit !== 'string' || body.outputUnit.length > 100) throw invalid('Output unit must be text up to 100 characters.');
  if (!Array.isArray(body.targetPests) || body.targetPests.length > 30 || body.targetPests.some(p => typeof p !== 'string' || !p.trim() || p.length > 100)) throw invalid('Enter valid pest names.');
  return { name: body.name.trim(), category: body.category, outputUnit: body.outputUnit.trim(), active: body.active, targetPests: body.targetPests.map(p => p.trim()) };
}
export function installAdmin(app, requireAuth, requireRole) {
  app.use('/api/v1/admin', requireAuth, requireRole('ADMIN'), (_req, res, next) => {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: { message: 'Admin storage is temporarily unavailable.' } });
    next();
  });
  const route = fn => async (req, res, next) => { try { await fn(req, res); } catch (error) { if (error.status || error.name === 'VersionError') return res.status(error.status || 409).json({ error: { message: error.status ? error.message : 'Product changed. Reload before saving.' } }); next(error); } };
  installSuppliers(app); installAdvisory(app); installAdminContent(app); installAdminOperations(app); installAdminOffers(app);
  app.get('/api/v1/admin/products', route(async (_req, res) => res.json({ data: await mongoose.model('Product').find().select('name category outputUnit targetPests active __v').sort({ createdAt: -1 }).limit(200) })));
  app.get('/api/v1/admin/audit', route(async (_req, res) => res.json({ data: await AuditLog.find().sort({ createdAt: -1 }).limit(100) })));
  app.post('/api/v1/admin/products', route(async (req, res) => {
    const data = productInput(req.body); let product;
    await mongoose.connection.transaction(async session => {
      [product] = await mongoose.model('Product').create([data], { session });
      await AuditLog.create([{ actor: req.auth.sub, action: 'PRODUCT_CREATED', product: product._id, after: product.toObject() }], { session });
    }); res.status(201).json({ data: product });
  }));
  app.put('/api/v1/admin/products/:id', route(async (req, res) => {
    const data = productInput(req.body); if (!mongoose.isValidObjectId(req.params.id) || !Number.isInteger(req.body.version)) throw invalid('Product ID and version required.');
    let result;
    await mongoose.connection.transaction(async session => {
      const product = await mongoose.model('Product').findById(req.params.id).session(session);
      if (!product) throw Object.assign(new Error('Product not found.'), { status: 404 });
      if (product.__v !== req.body.version) throw Object.assign(new Error('Product changed. Reload before saving.'), { status: 409 });
      const linked = await Offer.exists({ product: product._id }).session(session);
      const rules = await mongoose.model('AdvisoryRule').exists({ product: product._id, status: 'ACTIVE' }).session(session);
      if ((linked && product.category !== data.category) || (product.outputUnit && (linked || rules) && product.outputUnit !== data.outputUnit)) throw invalid('Category/output unit cannot change after dependent offers or active rules. Create a new product for a different specification.');
      if (!product.outputUnit && rules && await mongoose.model('AdvisoryRule').exists({ product: product._id, status: 'ACTIVE', outputUnit: { $ne: data.outputUnit } }).session(session)) throw invalid('The initial output unit must match the existing approved rule units.');
      const before = product.toObject(); product.set(data); await product.save({ session }); result = product;
      await AuditLog.create([{ actor: req.auth.sub, action: 'PRODUCT_UPDATED', before, after: product.toObject() }], { session });
    }); res.json({ data: result });
  }));
  app.all('/api/v1/admin/products/:id/batches*', (_req, res) => res.status(409).json({ error: { message: 'Inventory is now managed per supplier offer under /admin/offers.' } }));
}
