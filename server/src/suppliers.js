import mongoose from 'mongoose';

export const categories = ['PREDATOR_MITE', 'TRICHOGRAMMA_CARD', 'PHEROMONE_TRAP'];
export const Supplier = mongoose.model('Supplier', new mongoose.Schema({
  name: { type: String, required: true, maxlength: 200, immutable: true },
  nameKey: { type: String, required: true, unique: true, immutable: true },
  contactEmail: String, status: { type: String, enum: ['PENDING', 'VERIFIED', 'SUSPENDED'], default: 'PENDING' },
  reviewNote: String, reviewedBy: mongoose.Schema.Types.ObjectId, reviewedAt: Date,
  authorisations: [{ title: String, reference: String, category: { type: String, enum: categories }, expiresAt: Date,
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' }, reviewNote: String,
    reviewedBy: mongoose.Schema.Types.ObjectId, reviewedAt: Date }]
}, { timestamps: true, optimisticConcurrency: true }));
const fail = (status, message) => Object.assign(new Error(message), { status });
export function eligible(supplier, category, now = Date.now()) {
  return supplier?.status === 'VERIFIED' && supplier.authorisations.some(doc => doc.category === category && doc.status === 'APPROVED' && new Date(doc.expiresAt).getTime() > now);
}
export async function checkSupplier(product, session) {
  const query = product.supplierId ? { _id: product.supplierId } : { nameKey: product.supplier?.trim().toLowerCase() };
  const supplier = await Supplier.findOne(query).session(session || null);
  if (!eligible(supplier, product.category)) throw fail(409, 'Supplier approval and a current approved authorisation for this category are required.');
  return supplier;
}
export function installSuppliers(app) {
  const route = fn => async (req, res, next) => { try { await fn(req, res); } catch (err) { if (err.status) return res.status(err.status).json({ error: { message: err.message } }); next(err); } };
  app.get('/api/v1/admin/suppliers', route(async (_req, res) => res.json({ data: await Supplier.find().sort({ createdAt: -1 }).limit(200) })));
  app.post('/api/v1/admin/suppliers', route(async (req, res) => {
    const { name, contactEmail = '' } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.length > 200 || typeof contactEmail !== 'string' || contactEmail.length > 254 || (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))) throw fail(400, 'Enter a supplier name and valid contact email.');
    let supplier;
    await mongoose.connection.transaction(async session => {
      [supplier] = await Supplier.create([{ name: name.trim(), nameKey: name.trim().toLowerCase(), contactEmail }], { session });
      await mongoose.model('AuditLog').create([{ actor: req.auth.sub, action: 'SUPPLIER_CREATED', after: supplier.toObject() }], { session });
    });
    res.status(201).json({ data: supplier });
  }));
  app.put('/api/v1/admin/suppliers/:id', route(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id) || !Number.isInteger(req.body?.version)) throw fail(400, 'Valid supplier and version required.');
    const { status, reviewNote, authorisations } = req.body;
    if (!['PENDING', 'VERIFIED', 'SUSPENDED'].includes(status) || typeof reviewNote !== 'string' || !reviewNote.trim() || reviewNote.length > 2000 || !Array.isArray(authorisations) || authorisations.length > 100) throw fail(400, 'Status, review note and authorisation list are required.');
    const docs = authorisations.map(doc => {
      if (!['title', 'reference', 'reviewNote'].every(key => typeof doc[key] === 'string' && doc[key].trim() && doc[key].length <= 500) || !categories.includes(doc.category) || !['PENDING', 'APPROVED', 'REJECTED'].includes(doc.status) || typeof doc.expiresAt !== 'string' || !Number.isFinite(Date.parse(doc.expiresAt))) throw fail(400, 'Each authorisation needs a title, reference, category, expiry, status and review note.');
      if (doc.status === 'APPROVED' && Date.parse(doc.expiresAt) <= Date.now()) throw fail(400, 'Expired authorisations cannot be approved.');
      return { title: doc.title.trim(), reference: doc.reference.trim(), category: doc.category, expiresAt: new Date(doc.expiresAt), status: doc.status, reviewNote: doc.reviewNote, reviewedBy: req.auth.sub, reviewedAt: new Date() };
    });
    if (status === 'VERIFIED' && !docs.some(doc => doc.status === 'APPROVED' && doc.expiresAt > new Date())) throw fail(400, 'Verification requires a current approved authorisation.');
    let result;
    await mongoose.connection.transaction(async session => {
      const supplier = await Supplier.findById(req.params.id).session(session);
      if (!supplier) throw fail(404, 'Supplier not found.');
      if (supplier.__v !== req.body.version) throw fail(409, 'Supplier changed. Reload before saving.');
      const before = supplier.toObject();
      supplier.set({ status, reviewNote, authorisations: docs, reviewedBy: req.auth.sub, reviewedAt: new Date() });
      await supplier.save({ session }); result = supplier;
      await mongoose.model('AuditLog').create([{ actor: req.auth.sub, action: 'SUPPLIER_REVIEWED', before, after: supplier.toObject() }], { session });
    });
    res.json({ data: result });
  }));
}
