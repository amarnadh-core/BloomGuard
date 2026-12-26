import mongoose from 'mongoose';
import { installRequirements, reviewRequirements } from './document-requirements.js';
import { categoryList, lockCategories } from './product-library.js';
import { attachmentInfo, parseFiles, prepareFile, storeFile, removeFile } from './attachments.js';


import { categories, categoryApproved, currentApproval, needsUpload } from '../../shared/supplier-review.mjs';
export { categories };
export const Supplier = mongoose.model('Supplier', new mongoose.Schema({
  name: { type: String, required: true, maxlength: 200, immutable: true },
  nameKey: { type: String, required: true, unique: true, immutable: true },
  contactEmail: String, status: { type: String, enum: ['PENDING', 'VERIFIED', 'SUSPENDED'], default: 'PENDING' },
  reviewNote: String, reviewedBy: mongoose.Schema.Types.ObjectId, reviewedAt: Date,
  appliedRequirements: [{ _id: false, category: String, titles: [String] }],
  authorisations: [{ title: String, reference: String, category: String, expiresAt: Date,
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' }, reviewNote: String,
    reviewedBy: mongoose.Schema.Types.ObjectId, reviewedAt: Date, attachment: attachmentInfo }]
}, { timestamps: true, optimisticConcurrency: true }));
const fail = (status, message) => Object.assign(new Error(message), { status });
export function eligible(supplier, category, now = Date.now()) {
  return supplier?.status === 'VERIFIED' && categoryApproved(supplier, category, now);
}
export async function checkSupplier(product, session) {
  const query = product.supplierId ? { _id: product.supplierId } : { nameKey: product.supplier?.trim().toLowerCase() };
  const supplier = await Supplier.findOne(query).session(session || null);
  if (!eligible(supplier, product.category)) throw fail(409, 'Supplier approval and a current approved authorisation for this category are required.');
  return supplier;
}
export function installSuppliers(app) {
  const route = fn => async (req, res, next) => { try { await fn(req, res); } catch (err) { if (err.status) return res.status(err.status).json({ error: { message: err.message } }); next(err); } };
  installRequirements(app, route);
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
  app.put('/api/v1/admin/suppliers/:id', parseFiles, route(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id) || !Number.isInteger(req.body?.version)) throw fail(400, 'Valid supplier and version required.');
    const { status, reviewNote, authorisations } = req.body;
    if (!['PENDING', 'VERIFIED', 'SUSPENDED'].includes(status) || typeof reviewNote !== 'string' || !reviewNote.trim() || reviewNote.length > 2000 || !Array.isArray(authorisations) || authorisations.length > 100) throw fail(400, 'Status, review note and authorisation list are required.');
    if (authorisations.some(doc => !doc || typeof doc !== 'object')) throw fail(400, 'Invalid authorisation.');
    const registered = await categoryList();
    const docs = authorisations.map(doc => {
      if (!['title', 'reference', 'reviewNote'].every(key => typeof doc[key] === 'string' && doc[key].trim() && doc[key].length <= 500) || typeof doc.category !== 'string' || !Object.hasOwn(registered, doc.category) || !['PENDING', 'APPROVED', 'REJECTED'].includes(doc.status) || typeof doc.expiresAt !== 'string' || !Number.isFinite(Date.parse(doc.expiresAt))) throw fail(400, 'Each authorisation needs a title, reference, category, expiry, status and review note.');

      return { title: doc.title.trim(), reference: doc.reference.trim(), category: doc.category, expiresAt: new Date(doc.expiresAt), status: doc.status, reviewNote: doc.reviewNote, reviewedBy: req.auth.sub, reviewedAt: new Date() };
    });
    if (status === 'VERIFIED' && !docs.some(doc => doc.status === 'APPROVED' && doc.expiresAt > new Date())) throw fail(400, 'Verification requires a current approved authorisation.');
    let result;
    const uploads = [];
    let total = 0;
    for (const doc of authorisations) {
      const file = await prepareFile(doc.upload);
      total += file?.size || 0;
      if (total > 2097152) throw fail(400, 'Attach up to 2 MB per save.');
      uploads.push(file);
    }
    await mongoose.connection.transaction(async session => {
      const supplier = await Supplier.findById(req.params.id).session(session);
      if (!supplier) throw fail(404, 'Supplier not found.');
      if (supplier.__v !== req.body.version) throw fail(409, 'Supplier changed. Reload before saving.');
      const before = supplier.toObject();
      await lockCategories(docs.map(doc => doc.category), session);
      const historical = supplier.authorisations.filter(doc => !Object.hasOwn(registered, doc.category));
      if (historical.length + docs.length > 100) throw fail(400, 'Supplier document limit reached.');
      const retained = new Set();
      const reviewed = [];
      const changed = new Set();
      for (const [index, doc] of docs.entries()) {
        const input = authorisations[index];
        const prior = input._id && supplier.authorisations.id(input._id);
        if (input._id && (!prior || retained.has(String(prior._id)))) throw fail(400, 'Invalid or duplicate authorisation.');
        if (prior && !Object.hasOwn(registered, prior.category)) throw fail(400, 'Archived evidence is read-only.');
        if (prior) retained.add(String(prior._id));
        if (!currentApproval(doc, Date.now()) && doc.status === 'APPROVED' &&
            (prior?.status !== 'APPROVED' || uploads[index] || needsUpload(doc, prior))) {
          throw fail(400, 'Expired authorisations cannot be approved.');
        }
        if (!uploads[index] && needsUpload(doc, prior)) {
          throw fail(400, `Authorisation ${index + 1} requires a supporting file for approval. Attach a PDF, JPG or PNG.`);
        }
        const attachment = uploads[index]
          ? await storeFile(uploads[index], 'authorisation', req.auth.sub, session)
          : prior?.attachment;
        if (doc.status === 'APPROVED' && (prior?.status !== 'APPROVED' || uploads[index] || needsUpload(doc, prior))) {
          changed.add(doc.category);
        }
        reviewed.push({ ...doc, _id: prior?._id, attachment });
      }
      supplier.appliedRequirements = await reviewRequirements(supplier, status, reviewed, changed, registered, session);
      reviewed.push(...historical.map(doc => doc.toObject()));
      const keep = new Set(reviewed.map(doc => String(doc.attachment?.id)));
      for (const prior of supplier.authorisations) {
        if (prior.attachment && !keep.has(String(prior.attachment.id))) await removeFile(prior.attachment.id, session);
      }
      supplier.set({ status, reviewNote, authorisations: reviewed, reviewedBy: req.auth.sub, reviewedAt: new Date() });
      await supplier.save({ session }); result = supplier;
      await mongoose.model('AuditLog').create([{ actor: req.auth.sub, action: 'SUPPLIER_REVIEWED', before, after: supplier.toObject() }], { session });
    });
    res.json({ data: result });
  }));
}
