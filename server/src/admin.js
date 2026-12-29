import mongoose from 'mongoose';
import { installAdminPayments } from './payments.js';
import { categoryList, closeCategory, lockCategories, createCategory, renameCategory, photoInput, setPhoto, sendPhoto } from './product-library.js';
import { parseFiles } from './attachments.js';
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


const invalid = message => Object.assign(new Error(message), { status: 400 });
async function productInput(body) {
  if (typeof body?.name !== 'string' || !body.name.trim() || body.name.length > 200 || typeof body.category !== 'string' || !Object.hasOwn(await categoryList(), body.category) || typeof body.active !== 'boolean') throw invalid('Name, category and active status required.');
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
  app.get('/api/v1/admin/categories', route(async (_req, res) => res.json({ data: await categoryList() })));
  app.get('/api/v1/admin/categories/:code/usage', route(async (req, res) => {
    const count = await mongoose.model('Product').countDocuments({ category: req.params.code });
    res.json({ data: { count } });
  }));
  app.post('/api/v1/admin/categories/:code/close', route(async (req, res) => {
    const data = await mongoose.connection.transaction(async session => {
      const after = await closeCategory(req.params.code, req.body, session);
      const action = after.action === 'merge' ? 'CATEGORY_MERGED' : 'CATEGORY_RETIRED';
      await AuditLog.create([{ actor: req.auth.sub, action, after }], { session });
      return after;
    });
    res.json({ data });
  }));
  app.put('/api/v1/admin/categories/:code', route(async (req, res) => {
    const code = req.params.code;
    const previous = req.body?.previous;
    try {
      const saved = await mongoose.connection.transaction(async session => {
        const after = await renameCategory(code, req.body?.name, previous, session);
        await AuditLog.create([{ actor: req.auth.sub, action: 'CATEGORY_RENAMED',
          before: { code, name: previous }, after }], { session });
        return after;
      });
      res.json({ data: saved });
    } catch (error) {
      if (error.code === 11000) throw Object.assign(new Error('Category already exists.'), { status: 409 });
      throw error;
    }
  }));
  app.post('/api/v1/admin/categories', route(async (req, res) => {
    let category;
    try {
      await mongoose.connection.transaction(async session => {
        category = await createCategory(req.body?.name, req.auth.sub, session);
        await AuditLog.create([{ actor: req.auth.sub, action: 'CATEGORY_CREATED', after: category }], { session });
      });
    } catch (error) {
      if (error.code === 11000) throw Object.assign(new Error('Category already exists.'), { status: 409 });
      throw error;
    }
    res.status(201).json({ data: category });
  }));
  app.get('/api/v1/admin/products/:id/photo/:photo?', route(async (req, res) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.sendStatus(404);
    const product = await mongoose.model('Product').findById(req.params.id).select('photo additionalPhotos');
    const id = req.params.photo || product?.photo?.id;
    if (!id || ![product?.photo, ...(product?.additionalPhotos || [])].some(row => String(row?.id) === String(id))) return res.sendStatus(404);
    await sendPhoto(res, id);
  }));
  installAdminPayments(app);
  installSuppliers(app); installAdvisory(app); installAdminContent(app); installAdminOperations(app); installAdminOffers(app);
  app.get('/api/v1/admin/products', route(async (_req, res) => res.json({ data: await mongoose.model('Product').find().select('name category photo additionalPhotos outputUnit targetPests active __v').sort({ createdAt: -1 }).limit(200) })));
  app.get('/api/v1/admin/audit', route(async (_req, res) => res.json({ data: await AuditLog.find().sort({ createdAt: -1 }).limit(100) })));
  app.post('/api/v1/admin/products', parseFiles, route(async (req, res) => {
    const data = await productInput(req.body);
    const photo = await photoInput(req.body);
    let product;
    await mongoose.connection.transaction(async session => {
      product = new (mongoose.model('Product'))(data);
      await lockCategories([data.category], session);
      await setPhoto(product, photo, session);
      await product.save({ session });
      await AuditLog.create([{ actor: req.auth.sub, action: 'PRODUCT_CREATED', product: product._id, after: product.toObject() }], { session });
    }); res.status(201).json({ data: product });
  }));
  app.put('/api/v1/admin/products/:id', parseFiles, route(async (req, res) => {
    const data = await productInput(req.body);
    const photo = await photoInput(req.body);
    if (!mongoose.isValidObjectId(req.params.id) || !Number.isInteger(req.body.version)) throw invalid('Product ID and version required.');
    let result;
    await mongoose.connection.transaction(async session => {
      const product = await mongoose.model('Product').findById(req.params.id).session(session);
      if (!product) throw Object.assign(new Error('Product not found.'), { status: 404 });
      if (product.__v !== req.body.version) throw Object.assign(new Error('Product changed. Reload before saving.'), { status: 409 });
      const linked = await Offer.exists({ product: product._id }).session(session);
      const rules = await mongoose.model('AdvisoryRule').exists({ product: product._id, status: 'ACTIVE' }).session(session);
      if ((linked && product.category !== data.category) || (product.outputUnit && (linked || rules) && product.outputUnit !== data.outputUnit)) throw invalid('Category/output unit cannot change after dependent offers or active rules. Create a new product for a different specification.');
      if (!product.outputUnit && rules && await mongoose.model('AdvisoryRule').exists({ product: product._id, status: 'ACTIVE', outputUnit: { $ne: data.outputUnit } }).session(session)) throw invalid('The initial output unit must match the existing approved rule units.');
      const before = product.toObject();
      product.set(data);
      await lockCategories([data.category], session);
      await setPhoto(product, photo, session);
      await product.save({ session });
      result = product;
      await AuditLog.create([{ actor: req.auth.sub, action: 'PRODUCT_UPDATED', before, after: product.toObject() }], { session });
    }); res.json({ data: result });
  }));
  app.all('/api/v1/admin/products/:id/batches*', (_req, res) => res.status(409).json({ error: { message: 'Inventory is now managed per supplier offer under /admin/offers.' } }));
}
