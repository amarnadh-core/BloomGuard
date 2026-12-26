import mongoose from 'mongoose';
import { categoryList, lockCategories } from './product-library.js';
import { titleKey, missingTitles, currentApproval } from '../../shared/supplier-review.mjs';

const Policy = mongoose.model('DocumentRequirement', new mongoose.Schema({
  _id: String, titles: [String], updatedBy: mongoose.Schema.Types.ObjectId
}, { timestamps: true, optimisticConcurrency: true }));

const fail = (status, message) => Object.assign(new Error(message), { status });

export function installRequirements(app, route) {
  app.get('/api/v1/admin/document-requirements', route(async (_req, res) => {
    res.json({ data: await Policy.find().select('titles __v').lean() });
  }));
  app.put('/api/v1/admin/document-requirements/:category', route(async (req, res) => {
    const { category } = req.params;
    const { titles, version } = req.body || {};
    if (!Object.hasOwn(await categoryList(), category)) throw fail(400, 'Choose a registered category.');
    if (!Number.isInteger(version) || !Array.isArray(titles) || titles.length > 20 ||
        titles.some(t => typeof t !== 'string' || !t.trim() || t.length > 100)) {
      throw fail(400, 'Enter up to 20 document types of 1–100 characters each.');
    }
    const cleaned = titles.map(t => t.trim().replace(/\s+/g, ' '));
    if (new Set(cleaned.map(titleKey)).size !== titles.length) throw fail(400, 'Document types must be unique.');
    const actor = req.auth.sub;
    const conflict = fail(409, 'Requirements changed. Reload before saving.');
    try {
      const saved = await mongoose.connection.transaction(async session => {
        await lockCategories([category], session);
        const existing = await Policy.findById(category).session(session);
        if ((existing?.__v ?? -1) !== version) throw conflict;
        const before = existing?.toObject();
        const rule = existing || new Policy({ _id: category });
        rule.set({ titles: cleaned, updatedBy: actor });
        await rule.save({ session });
        await mongoose.model('AuditLog').create([{ actor, action: 'DOCUMENT_REQUIREMENTS_UPDATED',
          before, after: rule.toObject() }], { session });
        return rule;
      });
      res.json({ data: { _id: category, titles: saved.titles, __v: saved.__v } });
    } catch (error) {
      if (error.code === 11000 || error.name === 'VersionError') throw conflict;
      throw error;
    }
  }));
}

// A category keeps its approved terms until its next approval or renewal.
export async function reviewRequirements(supplier, status, documents, changed, names, session) {
  const now = Date.now();
  const snapshots = new Map((supplier.appliedRequirements || []).map(row => [row.category, row.titles]));
  const active = new Set(documents.filter(doc => currentApproval(doc, now)).map(doc => doc.category));
  if (status === 'VERIFIED' && supplier.status !== 'VERIFIED') {
    for (const category of active) changed.add(category);
  }
  const policies = await Policy.find({ _id: { $in: [...changed] } }).session(session).lean();
  for (const category of changed) {
    snapshots.set(category, policies.find(rule => rule._id === category)?.titles || []);
  }
  const result = [];
  for (const [category, titles] of snapshots) {
    if (!titles.length || !active.has(category)) continue;
    const missing = missingTitles(documents, category, titles, now);
    if (missing.length && (changed.has(category) || status === 'VERIFIED')) {
      throw fail(400, `${names[category]} requires current approved files for ${missing.join(', ')}.`);
    }
    result.push({ category, titles });
  }
  return result;
}
